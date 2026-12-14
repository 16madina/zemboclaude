import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { auth, db } from '../lib/firebase';
import { Avatar, usePublicProfile } from '../lib/profiles';
import { useHidden } from '../lib/safety';
import { Sheet, liveStyles as L, tap } from '../talk/LiveKit';
import { colors, goldGradient } from '../theme';
import { CallSheet } from './CallSheet';
import { useHostCalls, useMyCall } from './calls';
import { collection, limit, onSnapshot, orderBy, query } from './db';
import type { Extra, Target } from './mod/Moderation';
import { hourText } from './mod/words';
import type { Stage } from './stage';

// « Qui prend cette place ? » : l'hôte touche une place libre et choisit. Trois façons, toujours les mêmes :
// accepter quelqu'un qui demande, inviter quelqu'un qui regarde déjà, ou appeler un ami qui n'est pas là.

/** Les personnes qui regardent ce live en ce moment (null : pas encore lues) */
function useWatchers(room: string | null, on: boolean) {
  const [list, setList] = useState<string[] | null>(null);
  useEffect(() => {
    if (!room || !on) return;
    return onSnapshot(
      query(collection(db, 'onAir', room, 'viewers'), orderBy('createdAt', 'desc'), limit(60)),
      (s) => setList(s.docs.map((d) => d.id)),
      () => setList([]),
    );
  }, [room, on]);
  const hidden = useHidden();
  return list?.filter((u) => u !== auth.currentUser?.uid && !hidden.has(u)) ?? null;
}

/**
 * Inviter une personne du public à prendre une place. Chez l'hôte : qui est appelé, et la personne s'installe dès qu'elle dit oui.
 * Chez le spectateur : la fenêtre « @hôte t'invite à monter » (à poser en dernier dans l'écran : `sheet`).
 */
export function useInviteUp({ room, stage, pseudo, hostName, ended, say, seat }: { room: string | null; stage: Stage; pseudo: string; hostName: string; ended: boolean; say: (t: string) => void; seat: (uid: string, name: string) => void }) {
  const isHost = stage.role === 'host';
  const calls = useHostCalls(room, isHost, (name) => say(`${name} préfère rester spectateur`));
  const mine = useMyCall(room, stage.me, (stage.role === 'viewer' || stage.role === 'requested') && !ended);
  const yes = isHost ? stage.requests.find((r) => calls.called.has(r.uid)) : undefined;
  useEffect(() => {
    if (!yes) return;
    calls.endCall(yes.uid);
    if (!stage.stage.includes(yes.uid)) seat(yes.uid, yes.pseudo || 'Invité');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yes?.uid]);
  return {
    called: calls.called,
    /** appelle la personne, ou annule l'appel */
    toggle: (uid: string, name: string) => {
      if (calls.called.has(uid)) return calls.endCall(uid);
      calls.call(uid, name).then(
        () => say(`Invitation envoyée à ${name}`),
        () => say('Invitation non envoyée. Réessaie.'),
      );
    },
    sheet: isHost ? null : (
      <CallSheet
        left={mine.left}
        host={hostName}
        hostUid={stage.hostUid}
        audio={false}
        onAnswer={async (ok) => {
          try {
            if (!ok) return await mine.refuse();
            if (stage.role !== 'requested') await stage.request(pseudo);
            mine.accepted();
          } catch {
            say('Action impossible pour le moment');
          }
        }}
      />
    ),
  };
}
export type InviteUp = Pick<ReturnType<typeof useInviteUp>, 'called' | 'toggle'>;

/** Dans la fiche d'une personne du public : l'inviter à prendre une place */
export const inviteRow = (up: InviteUp | undefined, t: Target, seated: boolean, label: string): Extra[] => {
  if (!up || seated) return [];
  const sent = up.called.has(t.uid);
  return [{ icon: sent ? 'timer-sand' : 'account-voice', label: sent ? 'Invitation envoyée' : label, sub: sent ? 'Touche pour l’annuler' : 'La personne accepte ou refuse', onPress: () => up.toggle(t.uid, t.name) }];
};

/** Les lignes « Dans ton live » : chaque spectateur, avec « Inviter » */
export function Watchers({ room, on, up, skip }: { room: string | null; on: boolean; up: InviteUp; skip: string[] }) {
  const list = useWatchers(room, on);
  const shown = list?.filter((u) => !skip.includes(u)) ?? null;
  return (
    <>
      <Text style={styles.head}>{`ILS REGARDENT TON LIVE${shown?.length ? ` · ${shown.length}` : ''}`}</Text>
      {!shown ? <ActivityIndicator color={colors.gold} style={{ marginVertical: 14 }} /> : shown.map((u) => <Watcher key={u} uid={u} up={up} />)}
      {shown?.length === 0 && <Text style={styles.empty}>Personne pour le moment. Invite un ami avec le bouton en dessous.</Text>}
    </>
  );
}
function Watcher({ uid, up }: { uid: string; up: InviteUp }) {
  const p = usePublicProfile(uid);
  const name = p?.pseudo || p?.name || 'Membre Zembo';
  const sent = up.called.has(uid);
  return (
    <View style={styles.row}>
      <Avatar uid={uid} name={name} size={40} />
      <Text style={[L.name, { flex: 1 }]} numberOfLines={1}>
        {name}
      </Text>
      <Act label={sent ? 'Invité…' : 'Inviter'} dim={sent} onPress={() => up.toggle(uid, name)} />
    </View>
  );
}
function Act({ label, dim, off, onPress }: { label: string; dim?: boolean; off?: boolean; onPress: () => void }) {
  const text = <Text style={[styles.actText, dim && { color: colors.text }]}>{label}</Text>;
  return (
    <Pressable onPress={() => (tap(), onPress())} disabled={off} hitSlop={4} accessibilityRole="button" style={off && { opacity: 0.4 }}>
      {dim ? (
        <View style={[styles.act, styles.dim]}>{text}</View>
      ) : (
        <LinearGradient colors={goldGradient} style={styles.act}>
          {text}
        </LinearGradient>
      )}
    </Pressable>
  );
}

/** Une demande, dans la liste de l'hôte : photo, pseudo, heure, Refuser, Accepter. La même dans tous les formats */
export function AskRow({ uid, name, at, what = 'demande à monter', yes = 'Accepter', off, onAccept, onDecline }: { uid: string; name: string; at?: number; what?: string; yes?: string; /** plus de place */ off?: boolean; onAccept: () => void; onDecline: () => void }) {
  return (
    <View style={styles.row}>
      <Avatar uid={uid} name={name} size={42} />
      <View style={{ flex: 1 }}>
        <Text style={L.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={L.sub} numberOfLines={1}>
          {at ? `${what} · ${hourText(at)}` : what}
        </Text>
      </View>
      <Act label="Refuser" dim onPress={onDecline} />
      <Act label={yes} off={off} onPress={onAccept} />
    </View>
  );
}

export function SeatSheet({
  open,
  onClose,
  room,
  free,
  asks,
  seated,
  up,
  onAccept,
  onDecline,
  onFriends,
}: {
  open: boolean;
  onClose: () => void;
  room: string | null;
  /** places libres */
  free: number;
  asks: { id: string; name: string; at?: number }[];
  /** déjà installés : pas besoin de les proposer */
  seated: string[];
  up?: InviteUp;
  onAccept: (uid: string, name: string) => void;
  onDecline: (uid: string) => void;
  onFriends: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Qui prend une place ?" subtitle={free ? `${free} place${free > 1 ? 's' : ''} libre${free > 1 ? 's' : ''}` : 'Toutes les places sont prises : fais descendre quelqu’un d’abord'}>
      <ScrollView style={{ maxHeight: 400 }}>
        <Text style={styles.head}>{`ILS DEMANDENT UNE PLACE${asks.length ? ` · ${asks.length}` : ''}`}</Text>
        {asks.map((a) => (
          <AskRow key={a.id} uid={a.id} name={a.name} at={a.at} what="veut une place" off={!free} onAccept={() => onAccept(a.id, a.name)} onDecline={() => onDecline(a.id)} />
        ))}
        {!asks.length && <Text style={styles.empty}>Aucune demande pour le moment.</Text>}
        {up && <Watchers room={room} on={open} up={up} skip={[...seated, ...asks.map((a) => a.id)]} />}
      </ScrollView>
      <Pressable onPress={() => (tap(), onClose(), setTimeout(onFriends, 260))} style={styles.friends} accessibilityRole="button">
        <Ionicons name="person-add" size={17} color={colors.goldLight} />
        <Text style={styles.friendsText}>Inviter un ami qui n’est pas là</Text>
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { color: colors.goldLight, fontSize: 12, fontWeight: '900', letterSpacing: 0.8, marginTop: 12, marginBottom: 4 },
  empty: { color: colors.textDim, fontSize: 13.5, lineHeight: 19, paddingVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 },
  act: { height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dim: { backgroundColor: 'rgba(255,255,255,0.09)' },
  actText: { color: '#1D1405', fontSize: 13, fontWeight: '900' },
  friends: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 24, marginTop: 12, borderWidth: 1.5, borderColor: colors.gold },
  friendsText: { color: colors.goldLight, fontSize: 15, fontWeight: '800' },
});
