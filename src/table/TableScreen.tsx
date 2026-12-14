import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { type TableConfig } from './data';
import { ThrowFx, useThrowHaptics } from './ThrowFx';
import { seatPoints, tableGeom } from './layout';
import { TableCanvas } from './TableCanvas';
import { SeatBubble, SeatHand, seatSize } from './SeatBubble';
import { useTableLive, type TableLive } from './useTableLive';
import { useRealTable } from './useRealTable';
import { QueueSheet, SeatMenuSheet, SpectatorsSheet } from './TableSheets';
import { UserProfile, type ProfileTarget } from '../post/UserProfile';
import { useSession } from '../lib/session';
import type { OnAirLive } from '../live/onair';
import { GuestPrepare } from '../live/GuestPrepare';
import { SeatSheet, inviteRow } from '../live/inviteUp';
import { BarButton, chatMsg, useLiveDock, type LiveDock } from '../live/LiveDock';
import { WithReport, type LiveOver } from '../live/LiveReport';
import { LiveChat, type LiveMsg } from '../talk/LiveKit';
import { auth } from '../lib/firebase';

// Affiché par-dessus l'app, avec une glissade depuis le bas
export function TableScreen({ config, onClose }: { config: TableConfig | null; onClose: () => void }) {
  const slide = useRef(new Animated.Value(1)).current;
  const [shown, setShown] = useState<TableConfig | null>(config);
  const { height } = useWindowDimensions();

  useEffect(() => {
    if (config) {
      setShown(config);
      Animated.timing(slide, { toValue: 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else if (shown) {
      Animated.timing(slide, { toValue: 1, duration: 260, useNativeDriver: true }).start(() => setShown(null));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  if (!shown) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 50, transform: [{ translateY: Animated.multiply(slide, height) }] }]}>
      <TableRoom config={shown} onClose={onClose} />
    </Animated.View>
  );
}

const BUBBLE: Record<number, number> = { 2: 84, 4: 78, 6: 70, 8: 62 };
const INPUT_H = 50;

export function TableRoom({ config, onClose, hostRoom }: { config: TableConfig; onClose: () => void; hostRoom?: string }) {
  const { user } = useSession();
  // live réel dès qu'on est connecté ; sinon (mode test sans compte) la table de démonstration
  return user ? <WithReport onClose={onClose}>{(end) => <RealTableRoom config={config} onClose={onClose} onEnd={end} hostRoom={hostRoom} />}</WithReport> : <DemoTableRoom config={config} onClose={onClose} />;
}

/** `feed` : aperçu dans le fil d'accueil (seulement la table et ses invités) */
export function DemoTableRoom({
  config,
  onClose,
  host,
  feed,
}: {
  config: TableConfig;
  onClose: () => void;
  host?: { name: string; photo?: string | number };
  feed?: boolean;
}) {
  const live = useTableLive(config, host);
  return <TableView live={live} onClose={onClose} feed={feed} />;
}

function RealTableRoom({ config, onClose, onEnd, hostRoom }: { config: TableConfig; onClose: () => void; onEnd: (o: LiveOver) => void; hostRoom?: string }) {
  const live = useRealTable(config, hostRoom);
  return <TableView live={live} onClose={onClose} onEnd={onEnd} />;
}

/** Entrer comme spectateur dans la table d'un autre membre (depuis l'accueil) */
export function TableViewer({ live, onClose }: { live: OnAirLive | null; onClose: () => void }) {
  return (
    <Modal visible={!!live} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>
        {live && <TableRoom key={live.room} config={{ title: live.title, capacity: 6 }} hostRoom={live.room} onClose={onClose} />}
      </SafeAreaProvider>
    </Modal>
  );
}

function TableView({ live, onClose, onEnd, feed }: { live: TableLive; onClose: () => void; onEnd?: (o: LiveOver) => void; feed?: boolean }) {
  const config = live.config;
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const g = useMemo(() => tableGeom(W, H, insets.top, insets.bottom), [W, H, insets.top, insets.bottom]);
  const points = useMemo(() => seatPoints(g, config.capacity), [g, config.capacity]);
  // la personne visée par un lancer sent le coup (vibration)
  useThrowHaptics(live.throws, live.seats);
  // la modération Zembo a arrêté le live : on ferme
  useEffect(() => {
    if (live.stopped) onClose();
  }, [live.stopped, onClose]);

  const [menuSeat, setMenuSeat] = useState<number | null>(null);
  // vrai profil d'une personne à la table (pour l'ajouter en ami)
  const [profileOf, setProfileOf] = useState<ProfileTarget | null>(null);
  const [sheet, setSheet] = useState<'spectators' | 'queue' | null>(null);
  const host = live.role === 'host' || live.role === 'demo';

  // place libre : l'hôte ouvre les demandes ; un spectateur demande à s'asseoir
  const [wanted, setWanted] = useState<number | undefined>(undefined);
  const onEmptySeat = (n: number) => {
    setWanted(n);
    if (host) return setSheet('queue');
    if (live.role === 'viewer') live.request?.();
    else if (live.role === 'requested') live.post({ name: 'Zembo', text: 'Ta demande est en attente de l’hôte…', system: true });
  };
  // bouton main levée
  const onHand = () => {
    setWanted(undefined);
    if (host) return setSheet('queue');
    if (live.role === 'viewer') live.request?.();
    else if (live.role === 'requested') live.cancelRequest?.();
    else if (live.raiseHand) live.raiseHand(); // assis : je lève (ou baisse) la main pour demander la parole
  };
  const hostSeat = live.seats.find((x) => x.host);
  const dock = useLiveDock({
    room: live.real ? (live.room ?? null) : null,
    isHost: live.role === 'host',
    hostUid: hostSeat?.uid ?? '',
    hostName: hostSeat?.name ?? 'Hôte',
    title: config.title,
    media: live.media,
    onSend: live.say,
    ended: live.ended,
    off: feed,
    onClose,
    onEnd,
    inviteText: 'à s’asseoir à ta Zembo Table',
    onInvited: live.addInvited,
    extra: (t) => inviteRow(live.up, t, live.seats.some((s) => s.uid === t.uid), 'Inviter à s’asseoir'),
    ask: (live.role === 'viewer' && live.canRequest !== false) || live.role === 'requested' ? { label: 'Demander une place', asked: live.role === 'requested', cancels: true, onPress: onHand } : null,
    // l'hôte voit qui veut s'asseoir ; un spectateur demande une place ; une personne assise lève la main
    tools: host ? (
      <BarButton icon="people-outline" label="Demandes et invitations" badge={live.queue.length} onPress={onHand} />
    ) : live.role === 'stage' ? (
      <BarButton icon={live.myHand ? 'hand-left' : 'hand-left-outline'} label={live.myHand ? 'Baisser la main' : 'Demander la parole'} on={live.myHand} onPress={onHand} />
    ) : (
      <BarButton icon={live.role === 'requested' ? 'time-outline' : 'person-add-outline'} label={live.role === 'requested' ? 'Annuler ma demande' : 'Demander une place'} on={live.role === 'requested'} onPress={onHand} />
    ),
  });

  return (
    <View style={styles.root}>
      {/* la table, dessinée en natif, prend tout l'écran */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <TableCanvas W={W} H={H} g={g} seats={points.map((p, i) => ({ ...p, occupied: !!live.seats[i]?.name }))} />
      </View>

      {/* titre du jour imprimé sur le feutre, sous le logo */}
      <View pointerEvents="none" style={[styles.feltText, { left: g.cx - g.w * 0.3, width: g.w * 0.6, top: g.cy - g.h * 0.16 + 38 }]}>
        <Text style={styles.wordmark}>Z E M B O</Text>
        <View style={styles.feltRule} />
        <Text style={styles.feltLabel}>TITRE DU JOUR</Text>
        <Text style={styles.feltTitle} numberOfLines={4}>
          {config.title}
        </Text>
        {/* la règle de la table, imprimée sur le feutre plutôt que dans le chat */}
        <Text style={styles.feltRules} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>Respect · bienveillance · chacun son tour</Text>
      </View>

      {/* invités autour de la table */}
      {points.map((p, i) => {
        const s = live.seats[i];
        if (!s) return null;
        return (
          <SeatBubble
            key={s.n}
            seat={s}
            p={{ x: p.x, y: p.y, scale: 1, depth: 0 }}
            base={BUBBLE[config.capacity] ?? 70}
            speaking={live.speaking === i && !live.isMuted(s)}
            muted={live.isMuted(s)}
            camera={live.camera?.(s) ?? null}
            hit={[...live.throws].reverse().find((e) => e.n === s.n)?.id}
            away={s.uid ? live.awayEnds?.[s.uid] : undefined}
            empty={live.role === 'viewer' && live.canRequest !== false ? 'Demander' : live.role === 'requested' ? 'En attente' : live.role === 'host' ? 'Inviter' : undefined}
            onPress={() => (s.name ? setMenuSeat(s.n) : onEmptySeat(s.n))}
            onMic={() => (host || s.you ? live.toggleMute(s.n) : setMenuSeat(s.n))}
          />
        );
      })}

      {/* mains levées, au-dessus des bulles (l'hôte les touche pour donner la parole) */}
      {points.map((p, i) => {
        const s = live.seats[i];
        if (!s?.name || !s.hand) return null;
        return <SeatHand key={`hand-${s.n}`} p={p} size={seatSize(BUBBLE[config.capacity] ?? 70)} onPress={host && live.giveFloor ? () => live.giveFloor!(s.n) : undefined} />;
      })}

      {/* en-tête (masqué dans l'aperçu du fil d'accueil) */}
      {!feed && (
      <LinearGradient colors={['rgba(5,3,2,0.9)', 'rgba(5,3,2,0)']} style={[styles.header, { paddingTop: insets.top + 4 }]} pointerEvents="box-none">
        <Pressable onPress={dock.quit} style={styles.quit} hitSlop={8}>
          <Ionicons name="chevron-down" size={18} color={colors.goldLight} />
          <Text style={styles.quitText}>Quitter</Text>
        </Pressable>
        <View style={styles.titleBox} pointerEvents="none">
          <Text style={styles.title}>ZEMBO TABLE</Text>
          <View style={styles.countRow}>
            <View style={styles.liveBadge}>
              <Text style={styles.liveText}>LIVE</Text>
            </View>
            <Ionicons name="people" size={12} color={colors.gold} />
            <Text style={styles.count}>
              {live.occupied}/{config.capacity}
            </Text>
          </View>
        </View>
        <Pressable onPress={() => setSheet('spectators')} style={styles.headBtn} hitSlop={6}>
          <Ionicons name="eye" size={15} color={colors.goldLight} />
          <Text style={styles.headBtnText}>{live.viewers}</Text>
        </Pressable>
      </LinearGradient>
      )}

      {!!live.status && (
        <View style={[styles.statusPill, { top: g.cy + g.h * 0.24 }]} pointerEvents="none">
          <Text style={styles.statusText}>{live.status}</Text>
        </View>
      )}

      {/* lancers : l'objet part d'en bas (les spectateurs) et vole jusqu'à la bulle visée */}
      {live.throws.map((e) => {
        const i = live.seats.findIndex((x) => x.n === e.n);
        const pt = points[i];
        return pt ? <ThrowFx key={e.id} kind={e.kind} from={{ x: W / 2, y: H - 170 }} to={{ x: pt.x, y: pt.y }} size={seatSize(BUBBLE[config.capacity] ?? 70)} /> : null;
      })}

      {/* commentaires + saisie, par-dessus le bas de la table */}
      {!feed && <LiveFooter live={live} dock={dock} />}

      <SpectatorsSheet live={live} visible={sheet === 'spectators'} onClose={() => setSheet(null)} />
      {live.real ? (
        <SeatSheet
          open={sheet === 'queue'}
          onClose={() => setSheet(null)}
          room={live.room ?? null}
          free={live.freeSeats}
          asks={live.queue}
          seated={live.seats.flatMap((s) => s.uid ?? [])}
          up={live.up}
          onAccept={(uid) => live.accept(uid, wanted)}
          onDecline={live.decline}
          onFriends={dock.openInvite}
        />
      ) : (
        <QueueSheet live={live} visible={sheet === 'queue'} onClose={() => setSheet(null)} />
      )}
      <SeatMenuSheet live={live} seatN={menuSeat} onClose={() => setMenuSeat(null)} onQuit={dock.quit} onBan={dock.mod.askBan} onProfile={(uid, name) => setProfileOf({ uid, pseudo: name, name })} />
      {!feed && live.prepare && <GuestPrepare {...live.prepare} mic={false} />}
      {!feed && dock.layer}
      {!feed && live.callSheet}
      <UserProfile target={profileOf} onClose={() => setProfileOf(null)} />

    </View>
  );
}

// ─── Bas de l'écran : les commentaires, puis la barre commune à tous les lives ─────────
function LiveFooter({ live, dock }: { live: TableLive; dock: LiveDock }) {
  const me = auth.currentUser?.uid ?? '';
  const msgs: LiveMsg[] = useMemo(
    () =>
      live.chat.slice(-12).map((m, i) =>
        m.real && m.uid && !m.system
          ? chatMsg({ id: m.id, uid: m.uid, pseudo: m.name, text: m.text, at: m.at ?? 0, reply: m.reply }, me, i)
          : { id: m.id, user: m.name, text: m.text, tint: colors.goldLight, system: m.system },
      ),
    [live.chat, me],
  );
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.footer} pointerEvents="box-none">
      {!dock.kbOpen && dock.mod.notice}
      <View style={styles.chatBox} pointerEvents="box-none">
        <LiveChat msgs={msgs} max={6} {...dock.chat} style={{ paddingLeft: 2 }} />
      </View>
      <View style={styles.inputRow}>{dock.bar}</View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  headBtnOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  statusPill: { position: 'absolute', alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 5 },
  statusText: { color: colors.goldLight, fontSize: 12, fontWeight: '700' },
  endWrap: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.72)', alignItems: 'center', justifyContent: 'center', padding: 30, zIndex: 20 },
  endCard: { alignSelf: 'stretch', alignItems: 'center', gap: 10, backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 24 },
  endTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  endText: { color: colors.textDim, fontSize: 14, textAlign: 'center', marginBottom: 8 },
  endBtn: { height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  endBtnText: { color: colors.bg, fontWeight: '800', fontSize: 15 },
  root: { flex: 1, backgroundColor: '#050302' },
  header: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 16, gap: 8 },
  quit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.55)',
    borderRadius: 16,
    paddingHorizontal: 9,
    height: 32,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  quitText: { color: colors.goldLight, fontSize: 12, fontWeight: '700' },
  titleBox: { flex: 1, alignItems: 'center' },
  title: { color: colors.white, fontSize: 15, fontWeight: '900', letterSpacing: 1.5 },
  countRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  liveBadge: { backgroundColor: '#E5533D', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, marginRight: 4 },
  liveText: { color: colors.white, fontSize: 9, fontWeight: '900', letterSpacing: 0.5 },
  count: { color: colors.textDim, fontSize: 11, fontWeight: '700' },
  headBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.55)',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  headBtnRound: { width: 32, paddingHorizontal: 0, justifyContent: 'center' },
  headBtnText: { color: colors.goldLight, fontSize: 12, fontWeight: '800' },
  badge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 3,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#050302',
  },
  badgeText: { color: colors.bg, fontSize: 9.5, fontWeight: '900' },
  feltText: { position: 'absolute', alignItems: 'center' },
  wordmark: { color: '#f0c95a', fontSize: 15, fontWeight: '900', letterSpacing: 2 },
  feltRule: { width: 46, height: 1, backgroundColor: 'rgba(212,175,55,0.6)', marginVertical: 7 },
  feltLabel: { color: 'rgba(212,175,55,0.8)', fontSize: 8.5, fontWeight: '800', letterSpacing: 2.2, marginBottom: 4 },
  feltRules: { color: 'rgba(212,175,55,0.75)', fontSize: 9.5, fontWeight: '700', marginTop: 8, textAlign: 'center' },
  feltTitle: { color: 'rgba(247,236,205,0.95)', fontSize: 16, fontWeight: '800', textAlign: 'center', lineHeight: 21 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  // les messages s'arrêtent net au-dessus du champ (rien ne passe dessous)
  chatBox: { height: 124, width: '78%', paddingLeft: 10, marginBottom: 6, overflow: 'hidden', justifyContent: 'flex-end' },
  line: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    alignSelf: 'flex-start',
    gap: 6,
    maxWidth: '100%',
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 14,
    paddingVertical: 5,
    paddingLeft: 5,
    paddingRight: 10,
    marginTop: 4,
  },
  lineGift: { backgroundColor: 'rgba(212,175,55,0.3)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.7)' },
  lineAvatar: { width: 22, height: 22, borderRadius: 11, marginTop: 1 },
  lineName: { color: 'rgba(243,210,122,0.95)', fontWeight: '800' },
  lineText: { color: colors.white, fontSize: 13.5, lineHeight: 18, flexShrink: 1 },
  sysLine: { alignSelf: 'flex-start', backgroundColor: 'rgba(212,175,55,0.16)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, marginTop: 4 },
  sysText: { color: colors.goldLight, fontSize: 12.5, lineHeight: 17 },
  floatZone: { position: 'absolute', right: 30, bottom: INPUT_H + 60, width: 30, height: 1 },
  emojiBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: 10,
    marginTop: 6,
    padding: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(20,16,10,0.95)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.25)',
  },
  inputRow: { paddingTop: 8, backgroundColor: 'rgba(5,3,2,0.92)' },
  inputBox: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    gap: 4,
  },
  inputIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, color: colors.white, fontSize: 14 },
  sendBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  roundBtn: { width: 44, height: 44 },
  roundFill: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  roundDark: { backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(212,175,55,0.45)' },
});
