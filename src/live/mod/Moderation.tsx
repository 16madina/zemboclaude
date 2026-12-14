import { useMemo, useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { auth } from '../../lib/firebase';
import { useSafety } from '../../lib/safety';
import { UserProfile, type ProfileTarget } from '../../post/UserProfile';
import { Sheet, Toast, tap, useToast } from '../../talk/LiveKit';
import { GuestHead } from '../GuestCard';
import { useLiveChatFeed } from '../onair';
import { liveMod, modError, type MciName, type Mod } from './api';
import { useControl, useMyPerms, useMods } from './data';
import { BanForm, MuteForm, NameForm, PermsForm, PickPerson, Scroll, type Who } from './forms';
import { Panel, type PanelTab } from './Panel';
import { Empty, Glass, M, Person, Row } from './ui';
import { minutesText } from './words';

// La modération d'un live, la même dans tous les formats. Chaque écran de live appelle useModeration(), puis :
// - pose `mod.layer` tout en haut de son écran (les panneaux glissent par-dessus, la vidéo continue) ;
// - pose `mod.notice` au-dessus de ses commentaires (commentaire épinglé, mode lent) ;
// - ouvre `mod.open({ uid, name, said })` quand on touche une personne ou son commentaire.

/** La personne touchée ; `said` : son commentaire, si c'est lui qu'on a touché */
export type Target = Who & { said?: { id: string; text: string } };
/** Une action propre au format (inviter à monter, couper son micro…) */
export type Extra = { icon: MciName; label: string; sub?: string; red?: boolean; badge?: number; onPress: () => void };
type View_ =
  | { k: 'person'; t: Target }
  | { k: 'mute' | 'ban' | 'name'; t: Who }
  | { k: 'perms'; m: Mod }
  | { k: 'panel' }
  | { k: 'pick'; why: 'mute' | 'ban' | 'name' }
  | { k: 'pin' };
const TITLE: Partial<Record<View_['k'], string>> = { mute: 'Mettre en sourdine', ban: 'Exclure du LIVE', name: 'Nommer un modérateur', perms: 'Permissions du modérateur', panel: 'Modération du LIVE', pin: 'Épingler un commentaire' };

export function useModeration(
  room: string | null | undefined,
  isHost: boolean,
  opts: {
    extra?: (t: Target) => Extra[];
    onReply?: (t: Target) => void;
    onGift?: (t: Target, gift: string) => void;
    /** le live est fini, ou démonstration : rien à modérer */
    off?: boolean;
    /** répétition : le public est fictif */
    essai?: boolean;
    /** spectateur : le bouton écrit en toutes lettres pour demander à monter ou à jouer */
    ask?: AskUp | null;
  } = {},
) {
  const live = opts.off ? null : (room ?? null);
  const me = auth.currentUser?.uid ?? '';
  const hostUid = live ? live.slice(live.indexOf('-') + 1) : '';
  const control = useControl(live);
  const perms = useMyPerms(live, isHost, control.mods.has(me));
  const safety = useSafety();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [stack, setStack] = useState<View_[]>([]);
  const [tab, setTab] = useState<PanelTab>('mods');
  const [profile, setProfile] = useState<ProfileTarget | null>(null);
  const view = stack[stack.length - 1] ?? null;
  // le panneau garde son contenu pendant qu'il descend
  const [last, setLast] = useState<View_ | null>(null);
  if (view && view !== last) setLast(view);
  const shown = view ?? last;

  const close = () => setStack([]);
  const push = (v: View_) => setStack((s) => [...s, v]);
  const back = () => setStack((s) => s.slice(0, -1));
  /** ferme le panneau, puis fait l'action (une fenêtre à la fois) */
  const leave = (f: () => void) => () => {
    close();
    setTimeout(f, 260);
  };
  /** demande au serveur ; `done` : ce qu'on dit quand c'est fait */
  const ask = async (q: Parameters<typeof liveMod>[0], done?: string) => {
    try {
      await liveMod(q);
      if (done) toast.show(done);
    } catch (e) {
      toast.show(modError(e));
      throw e;
    }
  };
  const quiet = (p: Promise<unknown>) => void p.catch(() => {});

  const open = (t: Target) => {
    if (!t.uid || t.uid === me) return;
    tap();
    setStack([{ k: 'person', t }]);
  };
  /** depuis un commentaire ; `did` : son identifiant dans la base, quand l'écran garde sa propre copie (jeux) */
  const openMsg = (m: { id: string | number; did?: string; uid?: string; user: string; text: string }) => {
    const id = m.did ?? (typeof m.id === 'string' ? m.id : undefined);
    if (m.uid) open({ uid: m.uid, name: m.user, ...(id ? { said: { id, text: m.text } } : {}) });
  };
  const openPanel = (at: PanelTab = 'mods') => {
    setTab(at);
    setStack([{ k: 'panel' }]);
  };
  /** Exclure directement, depuis un menu du format */
  const askBan = (t: Who) => setStack([{ k: 'ban', t }]);

  const person = (t: Target) => {
    const said = t.said;
    const isMod = control.mods.has(t.uid);
    const hostThere = t.uid === hostUid;
    // un modérateur ne touche ni au créateur, ni aux autres modérateurs
    const may = (p: 'mute' | 'ban') => !!live && perms.has(p) && !hostThere && (isHost || !isMod);
    const pinned = !!said && control.pin?.id === said.id;
    const group = (rows: ReactNode[]) => {
      const list = rows.filter(Boolean);
      return list.length ? <Glass>{list.map((r, i) => <View key={i} style={i > 0 && styles.line}>{r}</View>)}</Glass> : null;
    };
    return (
      <View style={{ gap: 11 }}>
        <GuestHead person={t} onProfile={leave(() => setProfile({ uid: t.uid, pseudo: t.name, name: t.name }))} onGift={opts.onGift && ((g) => leave(() => opts.onGift!(t, g))())} />
        {!!said && <Text style={styles.said} numberOfLines={2}>« {said.text} »</Text>}
        {group([
          !!said && opts.onReply && <Row icon="reply-outline" label="Répondre" onPress={leave(() => opts.onReply!(t))} />,
          !!said && !!live && perms.has('pin') && (
            <Row
              icon={pinned ? 'pin-off-outline' : 'pin-outline'}
              label={pinned ? 'Retirer l’épingle' : 'Épingler le commentaire'}
              onPress={() => (close(), quiet(pinned ? ask({ action: 'unpin', room: live }, 'Épingle retirée') : ask({ action: 'pin', room: live, id: said.id }, 'Commentaire épinglé')))}
            />
          ),
          !!said && !!live && perms.has('delete') && (isHost || (!isMod && !hostThere)) && (
            <Row icon="trash-can-outline" label="Supprimer le commentaire" red onPress={() => (close(), quiet(ask({ action: 'delete', room: live, id: said.id }, 'Commentaire supprimé')))} />
          ),
        ])}
        {group([
          ...(opts.extra?.(t) ?? []).map((x) => <Row key={x.label} icon={x.icon} label={x.label} sub={x.sub} red={x.red} onPress={leave(x.onPress)} />),
          isHost && !!live && !isMod && <Row icon="shield-plus-outline" label="Nommer modérateur" sub="Pour t’aider à gérer tes LIVE" onPress={() => push({ k: 'name', t })} />,
          isHost && !!live && isMod && <Row icon="shield-check-outline" label="Modérateur" sub="Voir ton équipe et ses permissions" onPress={() => (setTab('mods'), push({ k: 'panel' }))} />,
        ])}
        {group([
          may('mute') && <Row icon="comment-off-outline" label="Mettre en sourdine" sub="Ne peut plus commenter, mais regarde toujours" onPress={() => push({ k: 'mute', t })} />,
          may('ban') && <Row icon="cancel" label="Exclure du LIVE" sub="Jusqu’à la fin de ce LIVE" red onPress={() => push({ k: 'ban', t })} />,
          <Row key="bloquer" icon="account-cancel-outline" label="Bloquer l’utilisateur" sub="Définitif, dans tout Zembo" red onPress={leave(() => safety.block(t.uid, t.name))} />,
          <Row
            key="signaler"
            icon="flag-outline"
            label="Signaler"
            sub="À la modération Zembo"
            onPress={leave(() => safety.report(said ? { type: 'message', ref: said.id, uid: t.uid, pseudo: t.name, text: said.text } : { type: 'user', ref: t.uid, uid: t.uid, pseudo: t.name }))}
          />,
        ])}
      </View>
    );
  };

  const body = (v: View_) => {
    if (v.k === 'person') return person(v.t);
    if (!live) return null;
    switch (v.k) {
      case 'mute':
        return <MuteForm who={v.t} onDone={async (minutes, reason) => (await ask({ action: 'mute', room: live, uid: v.t.uid, minutes, reason }, `@${v.t.name} est en sourdine ${minutes ? `pendant ${minutesText(minutes)}` : minutesText(0)}`), close())} />;
      case 'ban':
        return <BanForm who={v.t} onDone={async (reason) => (await ask({ action: 'ban', room: live, uid: v.t.uid, reason }, `@${v.t.name} est exclu du LIVE`), close())} />;
      case 'name':
        return <NameForm who={v.t} inLive onCancel={back} onDone={async (scope, p) => (await ask({ action: 'name', uid: v.t.uid, scope, room: live, perms: p }, `@${v.t.name} est modérateur`), setTab('mods'), setStack([{ k: 'panel' }]))} />;
      case 'perms':
        return <PermsForm who={{ uid: v.m.uid, name: v.m.pseudo }} start={v.m.perms} onDone={async (p) => (await ask({ action: 'perms', uid: v.m.uid, perms: p }, 'Permissions enregistrées'), back())} />;
      case 'pin':
        return <PickComment room={live} onPick={(id) => (close(), quiet(ask({ action: 'pin', room: live, id }, 'Commentaire épinglé')))} />;
      case 'pick':
        return <PickHere room={live} why={v.why} skip={[me, hostUid, ...(v.why === 'name' || !isHost ? control.mods : [])]} onPick={(t) => push({ k: v.why, t })} />;
      case 'panel':
        return (
          <Panel
            room={live}
            isHost={isHost}
            perms={perms}
            control={control}
            tab={tab}
            onTab={setTab}
            acts={{
              addMod: () => push({ k: 'pick', why: 'name' }),
              editMod: (m) => push({ k: 'perms', m }),
              removeMod: (m) => quiet(ask({ action: 'unname', uid: m.uid }, `@${m.pseudo} n’est plus modérateur`)),
              unmute: (uid) => quiet(ask({ action: 'unmute', room: live, uid }, 'Sourdine annulée')),
              unban: (uid, pseudo) =>
                Alert.alert(`Réintégrer @${pseudo} ?`, 'La personne pourra de nouveau entrer dans ce LIVE.', [
                  { text: 'Annuler', style: 'cancel' },
                  { text: 'Réintégrer', onPress: () => quiet(ask({ action: 'unban', room: live, uid }, `@${pseudo} peut revenir`)) },
                ]),
              pickMute: () => push({ k: 'pick', why: 'mute' }),
              pickBan: () => push({ k: 'pick', why: 'ban' }),
              pickPin: () => push({ k: 'pin' }),
              unpin: () => quiet(ask({ action: 'unpin', room: live }, 'Épingle retirée')),
              slow: (secs) => quiet(ask({ action: 'slow', room: live, secs }, secs ? `Mode lent : ${secs} s entre deux messages` : 'Mode lent arrêté')),
              word: (word, off) => ask({ action: 'words', room: live, word, off }),
              spam: (on) => quiet(ask({ action: 'spam', room: live, on }, on ? 'Anti-spam activé' : 'Anti-spam arrêté')),
              comments: (mode) => quiet(ask({ action: 'comments', room: live, mode }, mode === 'none' ? 'Commentaires fermés' : 'Réglage enregistré')),
              answer: (uid, yes) => quiet(ask({ action: yes ? 'accept' : 'decline', room: live, uid }, yes ? 'La personne peut monter' : 'Demande refusée')),
            }}
          />
        );
    }
  };
  const title = shown?.k === 'pick' ? (shown.why === 'name' ? 'Ajouter un modérateur' : TITLE[shown.why]) : shown ? TITLE[shown.k] : undefined;

  const layer = (
    <>
      <Sheet open={!!view} onClose={close} title={title} dark icon={shown?.k === 'panel' ? 'shield-check-outline' : undefined} onBack={stack.length > 1 ? back : undefined}>
        {shown && <Scroll key={`${shown.k}-${stack.length}`}>{body(shown)}</Scroll>}
      </Sheet>
      <Toast text={toast.text} top={insets.top + 64} />
      <UserProfile target={profile} onClose={() => setProfile(null)} overLive />
    </>
  );
  /** j'ai au moins une chose à modérer ici */
  const can = !!live && perms.size > 0;
  /** au-dessus des commentaires : le bouton Modération (créateur et modérateurs), le commentaire épinglé, le mode lent */
  const notice =
    can || opts.ask || opts.essai || control.pin || control.slow ? (
      <Notice
        pin={control.pin}
        slow={isHost ? 0 : control.slow}
        essai={opts.essai}
        ask={opts.ask}
        onPanel={can ? () => (tap(), openPanel()) : undefined}
        onPin={(p) => open({ uid: p.uid, name: p.pseudo, said: { id: p.id, text: p.text } })}
      />
    ) : null;
  return { layer, notice, open, openMsg, openPanel, askBan, mods: control.mods, can };
}
export type Moderation = ReturnType<typeof useModeration>;

/** Demander à monter (ou à jouer) ; `asked` : ma demande est partie */
export type AskUp = { label: string; asked: boolean; onPress: () => void; /** une fois la demande partie, toucher le bouton la retire : on confirme d'abord */ cancels?: boolean };
const pressAsk = (ask: AskUp) => {
  tap();
  if (!ask.asked || !ask.cancels) return ask.onPress();
  Alert.alert('Ta demande est envoyée', 'L’hôte va te répondre. Tu veux la retirer ?', [
    { text: 'Attendre', style: 'cancel' },
    { text: 'Retirer ma demande', style: 'destructive', onPress: ask.onPress },
  ]);
};
type PinInfo = { id: string; uid: string; pseudo: string; text: string };
function Notice({ pin, slow, essai, ask, onPanel, onPin, style }: { pin: PinInfo | null; slow: number; essai?: boolean; ask?: AskUp | null; onPanel?: () => void; onPin: (p: PinInfo) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.notice, style]} pointerEvents="box-none">
      {(essai || !!onPanel || !!ask) && (
        <View style={styles.chips} pointerEvents="box-none">
          {!!ask && (
            <Pressable onPress={() => pressAsk(ask)} hitSlop={6} style={[styles.ask, ask.asked && styles.asked]} accessibilityRole="button">
              <MaterialCommunityIcons name={ask.asked ? 'timer-sand' : 'account-plus'} size={17} color={ask.asked ? M.goldLight : M.ink} />
              <Text style={[styles.askText, ask.asked && { color: M.goldLight }]}>{ask.asked ? 'Demande envoyée' : ask.label}</Text>
            </Pressable>
          )}
          {!!onPanel && (
            <Pressable onPress={onPanel} hitSlop={8} style={styles.chip} accessibilityRole="button" accessibilityLabel="Modération du live">
              <MaterialCommunityIcons name="shield-check-outline" size={15} color={M.gold} />
              <Text style={styles.chipText}>Modération</Text>
            </Pressable>
          )}
          {essai && (
            <View style={[styles.chip, !ask && { backgroundColor: M.gold }]}>
              <Text style={[styles.chipText, !ask && { color: M.ink }]}>{ask ? 'Répétition' : 'Répétition · public fictif'}</Text>
            </View>
          )}
        </View>
      )}
      {!!pin && (
        <Pressable onPress={() => onPin(pin)} style={styles.pin} accessibilityLabel={`Commentaire épinglé de ${pin.pseudo} : ${pin.text}`}>
          <MaterialCommunityIcons name="pin" size={15} color={M.gold} />
          <Text style={styles.pinText} numberOfLines={2}>
            <Text style={{ color: M.goldLight, fontWeight: '800' }}>{pin.pseudo} </Text>
            {pin.text}
          </Text>
        </Pressable>
      )}
      {!!slow && (
        <View style={[styles.pin, { alignSelf: 'flex-start' }]}>
          <MaterialCommunityIcons name="timer-outline" size={14} color={M.gold} />
          <Text style={styles.pinText}>Mode lent : un message toutes les {slow} s</Text>
        </View>
      )}
    </View>
  );
}

/** Les personnes qui viennent d'écrire dans ce live (et mes amis, pour nommer un modérateur) */
function PickHere({ room, why, skip, onPick }: { room: string; why: 'mute' | 'ban' | 'name'; skip: string[]; onPick: (w: Who) => void }) {
  const feed = useLiveChatFeed(room, 40);
  const mine = useMods(why === 'name');
  const here = useMemo(() => [...feed].reverse().map((m) => ({ uid: m.uid, name: m.pseudo })), [feed]);
  const out = useMemo(() => new Set([...skip, ...(mine ?? []).map((m) => m.uid)]), [skip, mine]);
  return <PickPerson here={here} skip={out} friends={why === 'name'} onPick={onPick} empty={why === 'name' ? 'Personne à proposer pour le moment.' : 'Personne n’a encore commenté. Touche une personne dans le LIVE pour agir.'} />;
}
function PickComment({ room, onPick }: { room: string; onPick: (id: string) => void }) {
  const feed = useLiveChatFeed(room, 30);
  return (
    <Glass>
      {[...feed].reverse().map((m) => (
        <Person key={m.id} uid={m.uid} name={m.pseudo} size={38} note={m.text} onPress={() => onPick(m.id)} />
      ))}
      {!feed.length && <Empty>Aucun commentaire à épingler pour le moment.</Empty>}
    </Glass>
  );
}

const styles = StyleSheet.create({
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: M.line },
  said: { color: M.dim, fontSize: 13.5, fontStyle: 'italic' },
  notice: { gap: 6, marginBottom: 6, paddingHorizontal: 12, maxWidth: 420 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 38, paddingHorizontal: 15, borderRadius: 19, backgroundColor: M.gold, borderWidth: 1, borderColor: M.gold },
  asked: { backgroundColor: 'rgba(13,13,15,0.78)', borderColor: M.goldLine },
  askText: { color: M.ink, fontSize: 14.5, fontWeight: '900' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: 'rgba(13,13,15,0.78)', borderWidth: 1, borderColor: M.goldLine },
  chipText: { color: M.goldLight, fontSize: 12, fontWeight: '800' },
  pin: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 12, backgroundColor: 'rgba(13,13,15,0.78)', borderWidth: 1, borderColor: M.goldLine },
  pinText: { flexShrink: 1, color: M.text, fontSize: 13, lineHeight: 17 },
});
