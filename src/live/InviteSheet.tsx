import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { addDoc, collection, limit, onSnapshot, query, serverTimestamp } from './db';
import { colors, goldGradient } from '../theme';
import { auth, db } from '../lib/firebase';
import { useHidden } from '../lib/safety';
import { Avatar, usePublicProfile } from '../lib/profiles';
import { Sheet } from '../talk/LiveKit';
import { normSearch } from '../post/discover';
import { useEssai } from './essai/mode';

// « Inviter des amis » dans un live : la liste des personnes que je suis (mes amis d'abord : on s'est ajoutés
// tous les deux). Inviter = invites/{id} ; le serveur prévient la personne (bandeau dans l'app + notification),
// et toucher l'invitation l'amène directement dans le live.

export function InviteSheet({
  room,
  open,
  onClose,
  what,
  onInvited,
}: {
  room: string | null;
  open: boolean;
  onClose: () => void;
  what: string;
  /** la personne a été invitée (table entre amis : elle pourra s'asseoir) */
  onInvited?: (uid: string) => void;
}) {
  const me = auth.currentUser?.uid ?? null;
  const essai = useEssai() && !!room && room.endsWith(`-${me}`);
  const hidden = useHidden();
  const [following, setFollowing] = useState<string[] | null>(null);
  const [followers, setFollowers] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!open || !me) return;
    const a = onSnapshot(query(collection(db, 'users', me, 'following'), limit(300)), (s) => setFollowing(s.docs.map((d) => d.id)), () => setFollowing([]));
    const b = onSnapshot(query(collection(db, 'users', me, 'followers'), limit(500)), (s) => setFollowers(new Set(s.docs.map((d) => d.id))), () => {});
    return () => {
      a();
      b();
    };
  }, [open, me]);
  useEffect(() => {
    if (!open) setSent(new Set());
  }, [open, room]);

  // amis (réciproques) d'abord
  const list = useMemo(
    () => (following ?? []).filter((u) => !hidden.has(u)).sort((x, y) => Number(followers.has(y)) - Number(followers.has(x))),
    [following, followers, hidden],
  );

  const invite = async (to: string) => {
    if (!me || !room || sent.has(to)) return;
    setSent((s) => new Set(s).add(to));
    onInvited?.(to);
    await addDoc(collection(db, 'invites'), { from: me, to, room, createdAt: serverTimestamp() }).catch(() =>
      setSent((s) => {
        const n = new Set(s);
        n.delete(to);
        return n;
      }),
    );
  };

  return (
    <Sheet open={open} onClose={onClose} title="Inviter des amis" subtitle={essai ? 'Répétition : tes amis ne reçoivent rien. Dans un vrai live, ils sont prévenus et arrivent directement.' : `Ils reçoivent ton invitation ${what} et arrivent directement dans ton live.`}>
      <View style={styles.search}>
        <Ionicons name="search" size={16} color={colors.textDim} />
        <TextInput value={q} onChangeText={setQ} placeholder="Rechercher un ami" placeholderTextColor={colors.textFaint} style={styles.searchInput} autoCapitalize="none" />
      </View>
      {following === null ? (
        <ActivityIndicator color={colors.gold} style={{ marginVertical: 30 }} />
      ) : list.length === 0 ? (
        <Text style={styles.empty}>Tu n’as encore ajouté personne. Ajoute des amis depuis leur profil, ou partage ton live.</Text>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(u) => u}
          style={{ maxHeight: 340 }}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => <Row uid={item} friend={followers.has(item)} filter={q} sent={sent.has(item)} onInvite={() => void invite(item)} />}
        />
      )}
      <Pressable
        onPress={() => void Share.share({ message: `Viens me rejoindre en live sur Zembo 🎉 https://zembo-claude.web.app` }).catch(() => {})}
        style={styles.share}
      >
        <Ionicons name="share-outline" size={16} color={colors.gold} />
        <Text style={styles.shareText}>Partager le live ailleurs</Text>
      </Pressable>
    </Sheet>
  );
}

function Row({ uid, friend, filter, sent, onInvite }: { uid: string; friend: boolean; filter: string; sent: boolean; onInvite: () => void }) {
  const p = usePublicProfile(uid);
  const pseudo = p?.pseudo || '';
  const name = p?.name || pseudo || 'Membre Zembo';
  const f = normSearch(filter.trim());
  if (f && !normSearch(`${pseudo} ${name}`).includes(f)) return null;
  return (
    <View style={styles.row}>
      <Avatar uid={uid} name={name} size={42} />
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {pseudo ? `@${pseudo}` : ''}
          {friend ? `${pseudo ? ' · ' : ''}💛 Ami` : ''}
        </Text>
      </View>
      <Pressable onPress={onInvite} disabled={sent}>
        {sent ? (
          <View style={[styles.btn, styles.btnSent]}>
            <Ionicons name="checkmark" size={14} color={colors.text} />
            <Text style={styles.btnSentText}>Invité</Text>
          </View>
        ) : (
          <LinearGradient colors={goldGradient} style={styles.btn}>
            <Text style={styles.btnText}>Inviter</Text>
          </LinearGradient>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 42, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', marginBottom: 8 },
  searchInput: { flex: 1, color: colors.text, fontSize: 14.5 },
  empty: { color: colors.textDim, fontSize: 13.5, textAlign: 'center', marginVertical: 24, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 9 },
  name: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  sub: { color: colors.textDim, fontSize: 12.5, marginTop: 1 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center' },
  btnText: { color: colors.bg, fontSize: 13, fontWeight: '900' },
  btnSent: { backgroundColor: 'rgba(255,255,255,0.08)' },
  btnSentText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  share: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 12, padding: 8 },
  shareText: { color: colors.gold, fontSize: 13.5, fontWeight: '800' },
});
