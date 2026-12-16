import { useEffect, useId, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { auth } from '../lib/firebase';
import { STORE } from '../lib/edition';
import { useKeyboardOpen } from '../lib/keyboard';
import { useSafety } from '../lib/safety';
import { ChatInput, Sheet, TINTS, tap, useFloaters, type LiveMsg } from '../talk/LiveKit';
import { colors } from '../theme';
import { showLiveInfo, useChatAccess } from './chatAccess';
import { GiftDrawer } from './GiftDrawer';
import { GIFT_FX, GiftFxLayer, playGiftFx, type GiftFxKind } from '../gifts/GiftFx';
import { InviteSheet } from './InviteSheet';
import { LiveEndedScreen } from './LiveEnded';
import type { LiveOver } from './LiveReport';
import { ZemboShareSheet, type ShareTarget } from '../share/ZemboShareSheet';
import { AskPanel, useAskEnd, type AskUp } from './AskPanel';
import { useModeration, type Extra, type Target } from './mod/Moderation';
import { Glass, M, Row } from './mod/ui';
import { Scroll } from './mod/forms';
import { useOnAirLive, type LiveChatMsg, type LiveReply, type OnAirLive } from './onair';
import { useReacts } from './reacts';
import { useEssai } from './essai/mode';
import { fakeRoom } from './essai/people';

// Le bas d'un live, le même dans tous les formats (live, salon audio, Table, Micro Ouvert, Mic d'Or, Karaoké, jeux,
// Défi des Champions) : le champ « Commenter… », la rose, les cadeaux, le partage et les trois points ; avec, derrière,
// la réponse à un commentaire, la modération, l'invitation, le signalement, la fin du live et l'écran « terminé ».
// Un format n'ajoute que ce qui lui est propre : ses boutons (`tools`) et ses lignes dans les trois points (`more`).

/** une rose envoyée : elle s'envole sur tous les téléphones du live (gratuit, rien n'est enregistré) */
const ROSE_TOPIC = 'zembo-rose';
/** un grand cadeau (dragon…) : son animation plein écran joue sur tous les téléphones du live.
 *  Pour l'instant un test gratuit (hors version des magasins) : rien n'est payé ni enregistré. */
const GIFT_TOPIC = 'zembo-gift';
const isGiftFx = (v: unknown): v is GiftFxKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(GIFT_FX, v);

type Media = { sendData: (topic: string, data: unknown, reliable?: boolean) => boolean; subscribeData: (topic: string, cb: (data: unknown, from: string) => void) => () => void };

export type DockOptions = {
  /** la salle du live ; null : pas (encore) en direct */
  room: string | null;
  isHost: boolean;
  hostUid: string;
  hostName: string;
  /** titre du live, ou nom du format */
  title: string;
  /** le live tel qu'il était en entrant (spectateur) */
  start?: OnAirLive | null;
  media?: Media | null;
  onSend: (text: string, reply?: LiveReply) => void;
  /** spectateur : le petit bonhomme « + » ouvre le panneau pour demander à participer ; null quand je suis déjà monté */
  ask?: AskUp | null;
  /** les boutons propres au format, avant la rose */
  tools?: ReactNode;
  /** les lignes propres au format, en haut des trois points */
  more?: Extra[];
  /** des outils au-dessus des lignes (beauté, caméra…) ; `leave` ferme le menu puis fait l'action */
  moreTop?: (leave: (f: () => void) => void) => ReactNode;
  /** ce que l'hôte peut faire sur une personne, propre au format */
  extra?: (t: Target) => Extra[];
  /** « à ton live », « à jouer à Mot d'Or » */
  inviteText?: string;
  onInvited?: (uid: string) => void;
  /** pas de rose (salon audio : place comptée) */
  noRose?: boolean;
  /** l'hôte a coupé les cadeaux et les réactions */
  noGifts?: boolean;
  /** le live est fini (spectateur) */
  ended?: boolean;
  /** …parce que l'hôte a perdu la connexion et n'est pas revenu */
  lost?: boolean;
  onClose: () => void;
  /** l'hôte a terminé : le live se ferme et son bilan s'affiche (voir WithReport) */
  onEnd?: (o: LiveOver) => void;
  /** chiffres propres au format, pour le bilan (parties gagnées…) */
  recap?: () => { label: string; value: string }[];
  /** place comptée (gros bouton BUZZ) : seulement les boutons du format et les trois points */
  tight?: boolean;
  off?: boolean;
};

export function useLiveDock(o: DockOptions) {
  const insets = useSafeAreaInsets();
  const kbOpen = useKeyboardOpen();
  const safety = useSafety();
  const fly = useFloaters();
  const me = auth.currentUser?.uid ?? '';
  const room = o.off ? null : o.room;
  const air = useOnAirLive(room);
  const access = useChatAccess(air ?? o.start, o.isHost);
  const reacts = useReacts(o.ended ? null : room);
  // répétition : mon live, avec un public fictif (voir essai/)
  const essai = useEssai() && !!room && (o.isHost || fakeRoom(room));

  // quand le live a commencé (heure du serveur) : sert au bilan
  const [from, setFrom] = useState(0);
  if (air?.startedAt && !from) setFrom(air.startedAt);

  // ── répondre à un commentaire : le champ s'ouvre avec le commentaire choisi au-dessus ──
  const [replyTo, setReplyTo] = useState<LiveReply | null>(null);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [sheet, setSheet] = useState<'more' | 'gifts' | 'invite' | 'share' | null>(null);
  const [giftFor, setGiftFor] = useState<{ name: string; gift?: string } | null>(null);
  const close = () => setSheet(null);
  /** ferme le menu, puis fait l'action (une fenêtre à la fois) */
  const leave = (f: () => void) => {
    close();
    setTimeout(f, 260);
  };
  const openInvite = () => setSheet('invite');
  const openShare = () => setSheet('share');
  const openGifts = () => {
    setGiftFor(null);
    setSheet('gifts');
  };

  const mod = useModeration(room, o.isHost, {
    off: o.ended,
    extra: o.extra,
    onReply: access.canChat
      ? (t) => {
          if (!t.said) return;
          setReplyTo({ id: t.said.id, uid: t.uid, pseudo: t.name, text: t.said.text });
          setTimeout(() => inputRef.current?.focus(), 60);
        }
      : undefined,
    onGift: STORE
      ? undefined
      : (t, gift) => {
          setGiftFor({ name: t.name, gift });
          setSheet('gifts');
        },
  });

  // ── demander à participer : un seul panneau pour tous les formats ──
  const ask = o.ended ? null : (o.ask ?? null);
  const [asking, setAsking] = useState(false);
  const asked = !!ask?.asked;
  const fate = useAskEnd(asked, !ask);
  const openAsk = () => {
    if (ask) setAsking(true);
  };
  // l'hôte a répondu non pendant que le panneau était fermé
  const told = useRef(mod.say);
  useEffect(() => {
    told.current = mod.say;
  });
  useEffect(() => {
    if (fate.end && !asking) told.current(fate.end === 'refused' ? 'L’hôte n’a pas accepté ta demande cette fois' : 'Ta demande a expiré : tu peux redemander');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fate.end]);

  // ── rose : elle s'envole chez tout le monde ──
  const add = useRef(fly.add);
  useEffect(() => {
    add.current = fly.add;
  });
  const listen = o.media?.subscribeData;
  const hasMedia = !!listen;
  useEffect(() => listen?.(ROSE_TOPIC, () => add.current('🌹')), [hasMedia]); // eslint-disable-line react-hooks/exhaustive-deps
  /** la couche des grands cadeaux de CE live, posée dans sa barre du bas */
  const giftBar = useId();
  // un grand cadeau reçu d'un autre téléphone
  useEffect(
    () =>
      listen?.(GIFT_TOPIC, (data) => {
        const fx = (data as { fx?: unknown } | null)?.fx;
        if (isGiftFx(fx)) playGiftFx(fx, giftBar);
      }),
    [hasMedia], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const lastGift = useRef(0);
  /** j'envoie un grand cadeau : il joue chez moi tout de suite, et chez les autres par le live (un toutes les 7 s au plus) */
  const sendGift = (fx: GiftFxKind) => {
    if (Date.now() - lastGift.current < 7000) return;
    lastGift.current = Date.now();
    playGiftFx(fx, giftBar);
    o.media?.sendData(GIFT_TOPIC, { fx }, true);
  };
  const lastRose = useRef(0);
  const rose = () => {
    if (Date.now() - lastRose.current < 250) return;
    lastRose.current = Date.now();
    fly.add('🌹');
    o.media?.sendData(ROSE_TOPIC, 1);
  };
  /** un cœur : il s'envole, et compte comme un like dans le bilan de l'hôte */
  const like = (x?: number, y?: number) => {
    tap();
    fly.add('❤️', x, y);
    liked();
  };
  const liked = () => void (!o.isHost && reacts.add('likes'));

  // ── fin : l'hôte confirme, le live se ferme pour tout le monde, puis son bilan ──
  const quit = () => {
    if (!o.isHost || !room) return o.onClose();
    // pas de bilan après une répétition : il n'y avait personne
    if (essai)
      return Alert.alert('Terminer la répétition ?', 'Personne n’a regardé, et rien n’est gardé.', [
        { text: 'Continuer', style: 'cancel' },
        { text: 'Terminer', style: 'destructive', onPress: o.onClose },
      ]);
    Alert.alert('Terminer le live ?', 'Le live s’arrête pour tout le monde.', [
      { text: 'Continuer', style: 'cancel' },
      {
        text: 'Terminer',
        style: 'destructive',
        onPress: () => (o.onEnd && from ? o.onEnd({ room, title: air?.title || o.title, startedAt: from, from, to: Date.now(), extra: o.recap?.() }) : o.onClose()),
      },
    ]);
  };

  const buttons = (
    <View style={styles.buttons}>
      {ask && <BarButton icon="person-add-outline" label={asked ? 'Ma demande est en attente' : ask.title} on={asked} dot={asked} onPress={openAsk} />}
      {o.tools}
      {/* la modération est dans les trois points, pas ici (décision de Madina) */}
      {!o.isHost && !o.noRose && !o.noGifts && !o.tight && <BarButton emoji="🌹" label="Envoyer une rose" onPress={rose} />}
      {!STORE && !o.noGifts && !o.tight && <BarButton emoji="🎁" label="Cadeaux" onPress={openGifts} />}
      {!o.tight && <BarButton icon="arrow-redo-outline" label="Partager" onPress={openShare} />}
      <BarButton icon="ellipsis-horizontal" label="Plus d’options" onPress={() => setSheet('more')} />
    </View>
  );

  const controls = access.canChat ? (
    <>
      {!!replyTo && (
        <View style={styles.reply}>
          <Ionicons name="arrow-undo" size={15} color={colors.goldLight} />
          <Text style={styles.replyText} numberOfLines={1}>
            <Text style={{ color: colors.goldLight, fontWeight: '800' }}>{`Réponse à ${replyTo.pseudo}  `}</Text>
            {replyTo.text}
          </Text>
          <Pressable onPress={() => setReplyTo(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Ne plus répondre">
            <Ionicons name="close" size={18} color="rgba(255,255,255,0.75)" />
          </Pressable>
        </View>
      )}
      <ChatInput
        ref={inputRef}
        onSend={(t) => {
          o.onSend(t, replyTo ?? undefined);
          setReplyTo(null);
        }}
        placeholder={replyTo ? 'Ta réponse…' : 'Commenter…'}
        smileyEnd
        right={kbOpen ? null : buttons}
      />
    </>
  ) : (
    <View style={[styles.closedRow, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <Text style={styles.closed} numberOfLines={2}>
        {access.note}
      </Text>
      {buttons}
    </View>
  );

  /** à poser tout en bas de l'écran du live ; les grands cadeaux passent devant les commentaires et derrière les boutons */
  const bar = (
    <View>
      <GiftFxLayer bar={giftBar} />
      {controls}
    </View>
  );

  const rows: (Extra | false)[] = [
    ...(o.more ?? []),
    mod.can && { icon: 'shield-check-outline', label: 'Modération', sub: o.isHost ? 'Modérateurs, sourdines, exclus, filtres' : 'Tu es modérateur de ce live', onPress: () => mod.openPanel() },
    { icon: 'account-plus-outline', label: 'Inviter des amis', sub: 'Ils reçoivent ton invitation et arrivent dans le live', onPress: openInvite },
    { icon: 'file-document-outline', label: 'Règles du live', onPress: () => showLiveInfo(air?.title || o.title, air?.description, air?.rules) },
    o.isHost && { icon: 'account-cancel-outline', label: 'Comptes bloqués', sub: 'Voir et débloquer les comptes que tu as bloqués', onPress: safety.openBlockedList },
    !o.isHost && { icon: 'flag-outline', label: 'Signaler le live', sub: 'Prévenir la modération Zembo', onPress: () => safety.report({ type: 'live', ref: room ?? 'live', uid: o.hostUid, pseudo: o.hostName }) },
    o.isHost ? { icon: 'stop-circle-outline', label: 'Terminer le live', sub: 'Il s’arrête pour tout le monde', red: true, onPress: quit } : { icon: 'exit-to-app', label: 'Quitter', sub: 'Sortir du live', red: true, onPress: o.onClose },
  ];
  const shown = rows.filter((r): r is Extra => !!r);

  // « Envoyer à » : le live (sa salle, son hôte, sa couverture) pour le panneau de partage
  const hostUid = o.hostUid || (o.isHost ? me : '');
  const cover = typeof air?.cover === 'string' ? air.cover : undefined;
  const shareTitle = air?.title || o.title;
  const shareTarget = useMemo<ShareTarget>(
    () => ({ kind: 'live', room, hostUid, hostPseudo: o.hostName, title: shareTitle, thumb: cover }),
    [room, hostUid, o.hostName, shareTitle, cover],
  );

  /** à poser en dernier dans l'écran du live : les panneaux glissent par-dessus */
  const layer = (
    <>
      {fly.layer}
      <GiftDrawer open={sheet === 'gifts'} onClose={close} to={`@${giftFor?.name ?? o.hostName}`} first={giftFor?.gift} onSend={STORE ? undefined : sendGift} />
      <InviteSheet
        room={room}
        open={sheet === 'invite'}
        onClose={close}
        what={o.inviteText ?? (o.isHost ? 'à ton live' : 'à ce live')}
        onInvited={(uid) => {
          reacts.add('shares');
          o.onInvited?.(uid);
        }}
      />
      <ZemboShareSheet
        open={sheet === 'share'}
        onClose={close}
        target={shareTarget}
        onShared={() => reacts.add('shares')}
        onModerate={mod.can ? () => mod.openPanel() : undefined}
        onInvite={openInvite}
      />
      <Sheet open={sheet === 'more'} onClose={close} title="Options du live" dark>
        <Scroll>
          <View style={{ gap: 11 }}>
            {o.moreTop?.(leave)}
            <Glass>
              {shown.map((r, i) => (
                <View key={r.label} style={i > 0 && styles.line}>
                  <Row icon={r.icon} label={r.label} sub={r.sub} red={r.red} badge={r.badge} onPress={() => leave(r.onPress)} />
                </View>
              ))}
            </Glass>
          </View>
        </Scroll>
      </Sheet>
      <AskPanel
        open={asking}
        onClose={() => {
          setAsking(false);
          fate.clear();
        }}
        ask={ask}
        order={mod.asks}
        host={{ uid: o.hostUid, name: o.hostName }}
        end={fate.end}
        onCancel={fate.cancelled}
        say={mod.say}
      />
      {/* répétition : rappelé tout en haut, sans rien prendre sur les commentaires */}
      {essai && (
        <Text style={[styles.essai, { top: insets.top - 13 }]} pointerEvents="none">
          RÉPÉTITION · TOUT EST FICTIF
        </Text>
      )}
      {mod.layer}
      {o.ended && <LiveEndedScreen host={o.hostName} onClose={o.onClose} lost={o.lost} />}
    </>
  );

  return {
    mod,
    bar,
    layer,
    air,
    access,
    kbOpen,
    /** un émoji s'envole (chez moi) */
    fly: fly.add,
    like,
    /** compter un like sans cœur qui s'envole (réaction propre au format) */
    liked,
    quit,
    openInvite,
    openShare,
    openGifts,
    openMore: () => setSheet('more'),
    /** ouvre le panneau « demander à participer » (place vide touchée, par exemple) */
    openAsk,
    closeAsk: () => setAsking(false),
    /** à donner à LiveChat : toucher un commentaire ouvre la fiche, bouclier des modérateurs */
    chat: { stacked: true as const, onPress: mod.openMsg, onLongPress: mod.openMsg, mods: mod.mods },
  };
}
/** Les commentaires reçus, prêts pour LiveChat (couleurs, « toi », réponse citée) */
export function useChatMsgs(feed: LiveChatMsg[]): LiveMsg[] {
  const me = auth.currentUser?.uid ?? '';
  return useMemo(() => feed.map((m, i) => chatMsg(m, me, i)), [feed, me]);
}
export const chatMsg = (m: LiveChatMsg, me: string, i: number): LiveMsg => ({
  id: m.id,
  uid: m.uid,
  user: m.pseudo,
  text: m.text,
  tint: m.uid === me ? colors.gold : TINTS[(i + 1) % TINTS.length],
  me: m.uid === me,
  real: true,
  reply: quoted(m),
});
/** La réponse citée d'un message reçu, pour les jeux qui gardent leur propre copie du chat */
export const quoted = (m: LiveChatMsg) => m.reply && { user: m.reply.uid === auth.currentUser?.uid ? 'toi' : m.reply.pseudo, text: m.reply.text };
export type LiveDock = ReturnType<typeof useLiveDock>;

export function BarButton({
  icon,
  emoji,
  node,
  label,
  onPress,
  on,
  off,
  badge,
  dot,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  emoji?: string;
  /** un dessin à la place de l'icône */
  node?: ReactNode;
  label: string;
  onPress: () => void;
  on?: boolean;
  /** coupé : en rouge */ off?: boolean;
  badge?: number;
  /** quelque chose est en cours (ma demande attend) */
  dot?: boolean;
}) {
  return (
    <Pressable
      onPress={() => (tap(), onPress())}
      hitSlop={4}
      style={({ pressed }) => [styles.barBtn, pressed && { transform: [{ scale: 0.88 }] }]}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label}, ${badge} demande(s)` : label}
    >
      {node ?? (emoji ? <Text style={styles.barEmoji}>{emoji}</Text> : <Ionicons name={icon} size={25} color={off ? '#FF8A80' : on ? colors.goldLight : '#fff'} style={styles.barIcon} />)}
      {!!badge && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      )}
      {dot && <View style={styles.dot} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  barBtn: { width: 35, height: 42, alignItems: 'center', justifyContent: 'center' },
  barIcon: { textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 3 },
  barEmoji: { fontSize: 24 },
  badge: { position: 'absolute', top: 0, right: -2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: '#FF2D55', alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 5, right: 1, width: 11, height: 11, borderRadius: 6, backgroundColor: colors.gold, borderWidth: 2, borderColor: '#120D06' },
  essai: { position: 'absolute', left: 0, right: 0, textAlign: 'center', color: colors.goldLight, fontSize: 9, fontWeight: '800', letterSpacing: 1.2, zIndex: 70 },
  badgeText: { color: '#fff', fontSize: 10.5, fontWeight: '900' },
  reply: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(29,20,5,0.95)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.5)',
  },
  replyText: { flex: 1, color: 'rgba(255,255,255,0.8)', fontSize: 13 },
  closedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  closed: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '700', flex: 1 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: M.line },
});
