import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addDoc, collection, limit, onSnapshot, query, serverTimestamp } from 'firebase/firestore';
import { colors } from '../theme';
import { auth, db } from '../lib/firebase';
import { useHidden } from '../lib/safety';
import { Avatar, usePublicProfile } from '../lib/profiles';

// Le départ commun des jeux (Lettres d'Or, Mot d'Or) :
// - trois onglets : Solo (contre l'ordinateur, sans live), Duo (2 joueurs), Groupe (jusqu'à 4) ;
// - en Duo et en Groupe, chaque place est soit pour un ami invité, soit ouverte à tous.
//   Place pour un ami : seule cette personne peut s'y asseoir (elle reçoit une invitation).
//   Place ouverte : n'importe quel spectateur peut la prendre ou demander à monter.

export type PlayMode = 'solo' | 'duo' | 'groupe';
/** Une place à côté de l'hôte : un ami précis, ou null = ouverte à tous */
export type SeatPick = { uid: string; pseudo: string } | null;

export const MODE_INFO: Record<PlayMode, { t: string; d: string }> = {
  solo: { t: '🎯 Solo', d: 'Toi contre l’ordinateur' },
  duo: { t: '⚔️ Duo', d: 'Un face-à-face en live' },
  groupe: { t: '👥 Groupe', d: 'Jusqu’à 4 en live' },
};

/** Les trois onglets du haut */
export function ModeTabs({ value, onChange, gold, ink }: { value: PlayMode; onChange: (m: PlayMode) => void; gold: string; ink: string }) {
  return (
    <View style={[styles.tabs, { borderColor: gold }]}>
      {(['solo', 'duo', 'groupe'] as PlayMode[]).map((m) => {
        const on = m === value;
        return (
          <Pressable key={m} onPress={() => onChange(m)} style={[styles.tab, on && { backgroundColor: gold }]}>
            <Text style={[styles.tabText, { color: on ? ink : gold }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {MODE_INFO[m].t}
            </Text>
            <Text style={[styles.tabDesc, on && { color: ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {MODE_INFO[m].d}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Les places à côté de l'hôte : on touche une place pour la réserver à un ami, ou la laisser ouverte */
export function SeatPlanner({ seats, onChange, gold }: { seats: SeatPick[]; onChange: (s: SeatPick[]) => void; gold: string }) {
  const [editing, setEditing] = useState<number | null>(null);
  const taken = seats.filter(Boolean).map((s) => s!.uid);
  return (
    <View>
      {seats.map((s, i) => (
        <Pressable key={i} onPress={() => setEditing(i)} style={[styles.seat, { borderColor: s ? gold : 'rgba(255,255,255,0.18)' }]}>
          {s ? (
            <Avatar uid={s.uid} name={s.pseudo} size={34} />
          ) : (
            <View style={[styles.seatIcon, { borderColor: gold }]}>
              <Ionicons name="globe-outline" size={17} color={gold} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.seatTitle} numberOfLines={1}>
              {s ? `@${s.pseudo}` : 'Place ouverte'}
            </Text>
            <Text style={styles.seatSub} numberOfLines={1}>
              {s ? 'Réservée à ton ami · il reçoit une invitation' : 'Un spectateur la prend ou demande à monter'}
            </Text>
          </View>
          <Text style={[styles.seatEdit, { color: gold }]}>{s ? 'Changer' : 'Inviter un ami'}</Text>
        </Pressable>
      ))}
      <FriendPicker
        open={editing !== null}
        exclude={taken.filter((u) => u !== seats[editing ?? -1]?.uid)}
        current={editing !== null ? seats[editing] : null}
        gold={gold}
        onClose={() => setEditing(null)}
        onPick={(p) => {
          if (editing === null) return;
          const next = [...seats];
          next[editing] = p;
          onChange(next);
          setEditing(null);
        }}
      />
    </View>
  );
}

/** Les personnes que je suis, mes amis (on s'est ajoutés tous les deux) en premier */
export function useFriendList(active: boolean) {
  const me = auth.currentUser?.uid ?? null;
  const hidden = useHidden();
  const [following, setFollowing] = useState<string[] | null>(null);
  const [followers, setFollowers] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!active || !me) return;
    const a = onSnapshot(query(collection(db, 'users', me, 'following'), limit(300)), (s) => setFollowing(s.docs.map((d) => d.id)), () => setFollowing([]));
    const b = onSnapshot(query(collection(db, 'users', me, 'followers'), limit(500)), (s) => setFollowers(new Set(s.docs.map((d) => d.id))), () => {});
    return () => {
      a();
      b();
    };
  }, [active, me]);
  const list = useMemo(
    () => (following ?? []).filter((u) => !hidden.has(u)).sort((x, y) => Number(followers.has(y)) - Number(followers.has(x))),
    [following, followers, hidden],
  );
  return { list, friends: followers, loading: following === null };
}

function FriendPicker({
  open,
  exclude,
  current,
  gold,
  onClose,
  onPick,
}: {
  open: boolean;
  exclude: string[];
  current: SeatPick;
  gold: string;
  onClose: () => void;
  onPick: (p: SeatPick) => void;
}) {
  const insets = useSafeAreaInsets();
  const { list, friends, loading } = useFriendList(open);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!open) setQ('');
  }, [open]);
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.grabber} />
          <Text style={styles.sheetTitle}>Qui prend cette place ?</Text>
          <Pressable onPress={() => onPick(null)} style={[styles.openRow, !current && { borderColor: gold }]}>
            <Ionicons name="globe-outline" size={20} color={gold} />
            <View style={{ flex: 1 }}>
              <Text style={styles.seatTitle}>Laisser la place ouverte</Text>
              <Text style={styles.seatSub}>N’importe quel spectateur peut venir jouer</Text>
            </View>
            {!current && <Ionicons name="checkmark-circle" size={20} color={gold} />}
          </Pressable>
          <View style={styles.search}>
            <Ionicons name="search" size={16} color={colors.textDim} />
            <TextInput value={q} onChangeText={setQ} placeholder="Rechercher un ami" placeholderTextColor={colors.textFaint} style={styles.searchInput} autoCapitalize="none" />
          </View>
          {loading ? (
            <ActivityIndicator color={gold} style={{ marginVertical: 30 }} />
          ) : list.length === 0 ? (
            <Text style={styles.empty}>Tu n’as encore ajouté personne. Ajoute des amis depuis leur profil.</Text>
          ) : (
            <FlatList
              data={list.filter((u) => !exclude.includes(u))}
              keyExtractor={(u) => u}
              style={{ maxHeight: 320 }}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => <FriendRow uid={item} friend={friends.has(item)} filter={q} on={current?.uid === item} gold={gold} onPick={onPick} />}
            />
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function FriendRow({ uid, friend, filter, on, gold, onPick }: { uid: string; friend: boolean; filter: string; on: boolean; gold: string; onPick: (p: SeatPick) => void }) {
  const p = usePublicProfile(uid);
  const pseudo = p?.pseudo || '';
  const name = p?.name || pseudo || 'Membre Zembo';
  const f = filter.trim().toLowerCase();
  if (f && !`${pseudo} ${name}`.toLowerCase().includes(f)) return null;
  return (
    <Pressable onPress={() => pseudo && onPick({ uid, pseudo })} style={styles.row} disabled={!pseudo}>
      <Avatar uid={uid} name={name} size={40} />
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.seatSub} numberOfLines={1}>
          {pseudo ? `@${pseudo}` : 'Profil en cours de chargement…'}
          {friend ? ' · 💛 Ami' : ''}
        </Text>
      </View>
      <Ionicons name={on ? 'checkmark-circle' : 'add-circle-outline'} size={22} color={gold} />
    </Pressable>
  );
}

/** Choisir plusieurs amis d'un coup (Zembo Table entre amis) */
export function FriendMultiPicker({
  open,
  max,
  picked,
  gold,
  onClose,
  onDone,
}: {
  open: boolean;
  max: number;
  picked: { uid: string; pseudo: string }[];
  gold: string;
  onClose: () => void;
  onDone: (p: { uid: string; pseudo: string }[]) => void;
}) {
  const insets = useSafeAreaInsets();
  const { list, friends, loading } = useFriendList(open);
  const [sel, setSel] = useState(picked);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (open) {
      setSel(picked);
      setQ('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const toggle = (p: SeatPick) => {
    if (!p) return;
    setSel((cur) => (cur.some((x) => x.uid === p.uid) ? cur.filter((x) => x.uid !== p.uid) : cur.length >= max ? cur : [...cur, p]));
  };
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.grabber} />
          <Text style={styles.sheetTitle}>Tes amis à la table</Text>
          <Text style={[styles.seatSub, { marginTop: -6, marginBottom: 10 }]}>
            {sel.length}/{max} · ils reçoivent une invitation et s’assoient directement
          </Text>
          <View style={styles.search}>
            <Ionicons name="search" size={16} color={colors.textDim} />
            <TextInput value={q} onChangeText={setQ} placeholder="Rechercher un ami" placeholderTextColor={colors.textFaint} style={styles.searchInput} autoCapitalize="none" />
          </View>
          {loading ? (
            <ActivityIndicator color={gold} style={{ marginVertical: 30 }} />
          ) : list.length === 0 ? (
            <Text style={styles.empty}>Tu n’as encore ajouté personne. Ajoute des amis depuis leur profil.</Text>
          ) : (
            <FlatList
              data={list}
              keyExtractor={(u) => u}
              style={{ maxHeight: 300 }}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => <FriendRow uid={item} friend={friends.has(item)} filter={q} on={sel.some((x) => x.uid === item)} gold={gold} onPick={toggle} />}
            />
          )}
          <Pressable onPress={() => onDone(sel)} style={[styles.done, { backgroundColor: gold }]}>
            <Text style={styles.doneText}>Valider</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Hôte : envoie les invitations des places réservées une fois le live en ligne
 * (le serveur refuse une invitation pour un live qui n'existe pas encore : on réessaie quelques fois).
 */
export function useSendSeatInvites(room: string | null, seats: SeatPick[], active: boolean) {
  const sent = useRef(new Set<string>());
  const key = seats.map((s) => s?.uid ?? '').join(',');
  useEffect(() => {
    if (!room || !active) return;
    const me = auth.currentUser?.uid;
    if (!me) return;
    let stop = false;
    const todo = seats.filter((s): s is NonNullable<SeatPick> => !!s && !sent.current.has(`${room}:${s.uid}`));
    if (!todo.length) return;
    const send = async (tries: number) => {
      for (const s of todo) {
        const k = `${room}:${s.uid}`;
        if (stop || sent.current.has(k)) continue;
        try {
          await addDoc(collection(db, 'invites'), { from: me, to: s.uid, room, createdAt: serverTimestamp() });
          sent.current.add(k);
        } catch {
          /* le live n'est peut-être pas encore en ligne */
        }
      }
      if (!stop && tries > 0 && todo.some((s) => !sent.current.has(`${room}:${s.uid}`))) setTimeout(() => void send(tries - 1), 3000);
    };
    const t = setTimeout(() => void send(5), 1500);
    return () => {
      stop = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, active, key]);
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', borderWidth: 1.5, borderRadius: 16, padding: 3, gap: 3, marginBottom: 14 },
  tab: { flex: 1, borderRadius: 13, paddingVertical: 8, paddingHorizontal: 4, alignItems: 'center' },
  tabText: { fontSize: 14, fontWeight: '900' },
  tabDesc: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '700', marginTop: 2 },
  seat: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 14, borderWidth: 1, marginBottom: 8, backgroundColor: 'rgba(255,255,255,0.04)' },
  seatIcon: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  seatTitle: { color: '#fff', fontSize: 14, fontWeight: '900' },
  seatSub: { color: 'rgba(255,255,255,0.65)', fontSize: 11.5, marginTop: 1 },
  seatEdit: { fontSize: 12, fontWeight: '900' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: 1, borderColor: colors.border, paddingHorizontal: 16 },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginTop: 8 },
  sheetTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 12, marginBottom: 10 },
  openRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, marginBottom: 10 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 42, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', marginBottom: 6 },
  searchInput: { flex: 1, color: colors.text, fontSize: 14.5 },
  empty: { color: colors.textDim, fontSize: 13.5, textAlign: 'center', marginVertical: 24, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 9 },
  name: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  done: { marginTop: 12, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  doneText: { color: colors.bg, fontSize: 15.5, fontWeight: '900' },
});
