import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { collection, doc, getDoc, limit, onSnapshot, orderBy, query, Timestamp, writeBatch } from 'firebase/firestore';
import { colors, goldGradient } from '../theme';
import { db } from '../lib/firebase';
import { useSession } from '../lib/session';
import { useHidden } from '../lib/safety';
import { Initial } from '../live/LiveViewer';
import { toPost } from '../post/posts';
import { ago } from '../post/social';
import { VideoViewer } from '../components/VideoViewer';
import { UserProfile, type ProfileTarget } from '../post/UserProfile';
import type { Post } from '../data/feed';
import { Avatar } from '../lib/profiles';

// Onglet Activité : j'aime, commentaires et nouveaux abonnés (users/{moi}/activity, écrit par le serveur),
// et les messages de l'équipe Zembo (users/{moi}/notices).

type Item = {
  id: string;
  kind: 'like' | 'comment' | 'follow' | 'zembo';
  from: string;
  pseudo: string;
  text: string;
  postId?: string;
  read: boolean;
  at: number;
};

const LINE: Record<Item['kind'], string> = {
  like: 'a aimé ta publication ❤️',
  comment: 'a commenté',
  follow: 'a commencé à te suivre',
  zembo: '',
};

type Seg = 'activity' | 'messages';

export function InboxScreen({ onUnread, focused = false }: { onUnread: (n: number) => void; focused?: boolean }) {
  // l'onglet Messages contient deux parties : l'activité (j'aime, commentaires, abonnés) et les messages privés
  const [seg, setSeg] = useState<Seg>('activity');
  const insets = useSafeAreaInsets();
  const { user, requireAuth } = useSession();
  const me = user?.uid ?? null;
  const hidden = useHidden();
  const [activity, setActivity] = useState<{ me: string; items: Item[] } | null>(null);
  const [notices, setNotices] = useState<Item[]>([]);
  const [viewer, setViewer] = useState<Post[] | null>(null);
  const [profileOf, setProfileOf] = useState<ProfileTarget | null>(null);

  useEffect(() => {
    if (!me) return;
    return onSnapshot(
      query(collection(db, 'users', me, 'activity'), orderBy('createdAt', 'desc'), limit(80)),
      (s) =>
        setActivity({
          me,
          items: s.docs.map((d) => {
            const x = d.data();
            return {
              id: d.id,
              kind: x.kind === 'like' || x.kind === 'comment' || x.kind === 'follow' ? x.kind : 'like',
              from: String(x.from ?? ''),
              pseudo: String(x.pseudo ?? ''),
              text: String(x.text ?? ''),
              postId: x.postId ? String(x.postId) : undefined,
              read: !!x.read,
              at: x.createdAt instanceof Timestamp ? x.createdAt.toMillis() : Date.now(),
            };
          }),
        }),
      () => setActivity({ me, items: [] }),
    );
  }, [me]);

  // messages de Zembo (réponses de l'équipe, avertissements, annonces personnelles)
  useEffect(() => {
    if (!me) return;
    return onSnapshot(
      query(collection(db, 'users', me, 'notices'), orderBy('createdAt', 'desc'), limit(20)),
      (s) =>
        setNotices(
          s.docs.map((d) => {
            const x = d.data();
            return {
              id: `n-${d.id}`,
              kind: 'zembo' as const,
              from: '',
              pseudo: String(x.title ?? 'Zembo'),
              text: String(x.text ?? ''),
              read: true,
              at: x.createdAt instanceof Timestamp ? x.createdAt.toMillis() : Date.now(),
            };
          }),
        ),
      () => setNotices([]),
    );
  }, [me]);

  const mine = me && activity?.me === me ? activity.items : null;
  const items = useMemo(
    () => [...(mine ?? []).filter((a) => !hidden.has(a.from)), ...(me ? notices : [])].sort((a, b) => b.at - a.at),
    [mine, notices, hidden, me],
  );
  const unread = items.filter((a) => !a.read).length;
  useEffect(() => onUnread(unread), [unread, onUnread]);

  // onglet ouvert : tout passe en « lu » après un instant
  useEffect(() => {
    if (!focused || seg !== 'activity' || !me || !unread) return;
    const t = setTimeout(() => {
      const b = writeBatch(db);
      (mine ?? []).filter((a) => !a.read).forEach((a) => b.update(doc(db, 'users', me, 'activity', a.id), { read: true }));
      void b.commit().catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [focused, seg, me, unread, mine]);

  const open = async (a: Item) => {
    if (a.kind === 'follow' && a.from) return setProfileOf({ uid: a.from, pseudo: a.pseudo, name: a.pseudo });
    if (a.postId) {
      const snap = await getDoc(doc(db, 'posts', a.postId)).catch(() => null);
      if (snap?.exists()) setViewer([toPost(snap.id, snap.data())]);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Messages</Text>
      </View>
      <View style={styles.segs}>
        {(
          [
            ['activity', 'Activité'],
            ['messages', 'Messages'],
          ] as [Seg, string][]
        ).map(([k, label]) => (
          <Pressable key={k} onPress={() => setSeg(k)} style={[styles.seg, seg === k && styles.segOn]}>
            <Text style={[styles.segText, seg === k && styles.segTextOn]}>{label}</Text>
            {k === 'activity' && unread > 0 && seg !== 'activity' && <View style={styles.segDot} />}
          </Pressable>
        ))}
      </View>

      {seg === 'messages' ? (
        <View style={styles.empty}>
          <Ionicons name="chatbubbles-outline" size={44} color={colors.gold} />
          <Text style={styles.emptyTitle}>Tes messages privés</Text>
          <Text style={styles.emptyText}>Bientôt sur Zembo : écris en privé aux personnes que tu suis. En attendant, retrouve tes j’aime, commentaires et nouveaux abonnés dans Activité.</Text>
        </View>
      ) : !me ? (
        <View style={styles.empty}>
          <Ionicons name="notifications-outline" size={44} color={colors.gold} />
          <Text style={styles.emptyTitle}>Ton activité</Text>
          <Text style={styles.emptyText}>Connecte-toi pour voir qui aime tes publications, les commente et te suit.</Text>
          <Pressable onPress={() => requireAuth('Connecte-toi pour voir ton activité.')} style={{ marginTop: 18 }}>
            <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
              <Text style={styles.ctaText}>Se connecter</Text>
            </LinearGradient>
          </Pressable>
        </View>
      ) : !mine ? (
        <ActivityIndicator color={colors.gold} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(a) => a.id}
          contentContainerStyle={{ paddingBottom: 24, flexGrow: 1 }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="notifications-outline" size={44} color={colors.gold} />
              <Text style={styles.emptyTitle}>Rien pour l’instant</Text>
              <Text style={styles.emptyText}>Les j’aime, commentaires et nouveaux abonnés apparaîtront ici.</Text>
            </View>
          }
          renderItem={({ item: a }) => (
            <Pressable style={[styles.row, !a.read && styles.rowUnread]} onPress={() => void open(a)} disabled={a.kind === 'zembo'}>
              {a.kind === 'zembo' ? (
                <LinearGradient colors={goldGradient} style={styles.zembo}>
                  <Ionicons name="shield-checkmark" size={22} color={colors.bg} />
                </LinearGradient>
              ) : (
                <Avatar uid={a.from} name={a.pseudo} size={46} />
              )}
              <View style={styles.rowBody}>
                {a.kind === 'zembo' ? (
                  <>
                    <Text style={styles.rowTitle}>{a.pseudo}</Text>
                    <Text style={styles.rowSub} numberOfLines={3}>
                      {a.text}
                    </Text>
                  </>
                ) : (
                  <Text style={styles.rowSub} numberOfLines={3}>
                    <Text style={styles.rowTitle}>@{a.pseudo} </Text>
                    {LINE[a.kind]}
                    {a.kind === 'comment' && a.text ? ` : « ${a.text} »` : ''}
                  </Text>
                )}
                <Text style={styles.time}>{ago(a.at)}</Text>
              </View>
              {!a.read && <View style={styles.dot} />}
            </Pressable>
          )}
        />
      )}

      <VideoViewer posts={viewer ?? []} start={viewer ? 0 : null} onClose={() => setViewer(null)} />
      <UserProfile target={profileOf} onClose={() => setProfileOf(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { alignItems: 'center', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  headerTitle: { color: colors.text, fontSize: 17, fontWeight: '900' },
  segs: { flexDirection: 'row', gap: 6, padding: 4, marginHorizontal: 16, marginVertical: 10, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)' },
  seg: { flex: 1, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  segOn: { backgroundColor: colors.gold },
  segText: { color: colors.textDim, fontSize: 14, fontWeight: '800' },
  segTextOn: { color: colors.bg, fontWeight: '900' },
  segDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#FF4D4D' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  rowUnread: { backgroundColor: 'rgba(212,175,55,0.06)' },
  rowBody: { flex: 1 },
  rowTitle: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  rowSub: { color: colors.textDim, fontSize: 14, lineHeight: 19 },
  time: { color: colors.textFaint, fontSize: 12, marginTop: 3 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.gold },
  zembo: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, paddingVertical: 60 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 14, textAlign: 'center' },
  emptyText: { color: colors.textDim, fontSize: 14, lineHeight: 20, marginTop: 8, textAlign: 'center' },
  cta: { height: 46, paddingHorizontal: 28, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1D1405', fontSize: 15, fontWeight: '900' },
});
