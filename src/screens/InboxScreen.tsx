import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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
import { Avatar, usePublicProfile } from '../lib/profiles';
import { ChatRoom, type ChatWith } from '../chat/ChatRoom';
import { unreadTotal, useChatList, type ChatRow } from '../chat/chat';
import { useFriendList } from '../games/GameSetup';
import { useOnAirLives } from '../live/onair';

// Onglet Activité (users/{moi}/activity, écrit par le serveur) : j'aime, commentaires, nouveaux abonnés,
// demandes pour monter sur scène, invitations et lives partagés, amis en live, Hellos de Zembo Meet ;
// et les messages de l'équipe Zembo (users/{moi}/notices).

type Item = {
  id: string;
  kind: Kind;
  from: string;
  pseudo: string;
  text: string;
  postId?: string;
  room?: string;
  read: boolean;
  at: number;
};

const KINDS = ['like', 'comment', 'follow', 'request', 'invite', 'live', 'hello'] as const;
type Kind = (typeof KINDS)[number] | 'zembo';

const LINE: Record<Kind, string> = {
  like: 'a aimé ta publication ❤️',
  comment: 'a commenté',
  follow: 'a commencé à te suivre',
  request: 'veut monter sur scène',
  invite: 't’invite à son live',
  live: 'est en live 🔴',
  hello: 't’a envoyé un Hello 👋',
  zembo: '',
};
// petite icône posée sur la photo, pour reconnaître le genre d'activité
const BADGE: Partial<Record<Kind, { icon: React.ComponentProps<typeof Ionicons>['name']; bg: string }>> = {
  like: { icon: 'heart', bg: '#FF4D6D' },
  comment: { icon: 'chatbubble', bg: '#3B82F6' },
  follow: { icon: 'person-add', bg: '#22C55E' },
  request: { icon: 'hand-left', bg: '#F59E0B' },
  invite: { icon: 'mail', bg: '#A855F7' },
  live: { icon: 'radio', bg: '#FF4D4D' },
};

type Seg = 'activity' | 'messages';

export function InboxScreen({
  onUnread,
  focused = false,
  openChat,
  onOpenLive,
  onOpenMeet,
}: {
  onUnread: (n: number) => void;
  focused?: boolean;
  /** une notification de message touchée : ouvrir cette conversation */
  openChat?: { uid: string; pseudo?: string; n: number } | null;
  /** ouvrir un live (invitation, ami en direct, demande pour monter sur scène) */
  onOpenLive?: (room: string) => void;
  /** ouvrir Zembo Meet, onglet des Hellos */
  onOpenMeet?: () => void;
}) {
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
  const chats = useChatList(me);
  // les lives encore en direct (une invitation vers un live terminé ne s'ouvre plus)
  const onAirRooms = new Set(useOnAirLives().map((l) => l.room));
  const dmUnread = unreadTotal(chats);
  const [chat, setChat] = useState<ChatWith | null>(null);
  const [picker, setPicker] = useState(false);
  useEffect(() => {
    if (!openChat?.uid) return;
    setSeg('messages');
    setChat({ uid: openChat.uid, pseudo: openChat.pseudo });
  }, [openChat?.n, openChat?.uid, openChat?.pseudo]);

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
              kind: (KINDS as readonly string[]).includes(x.kind) ? (x.kind as Kind) : 'like',
              from: String(x.from ?? ''),
              pseudo: String(x.pseudo ?? ''),
              text: String(x.text ?? ''),
              postId: x.postId ? String(x.postId) : undefined,
              room: x.room ? String(x.room) : undefined,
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
  useEffect(() => onUnread(unread + dmUnread), [unread, dmUnread, onUnread]);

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
    if (a.kind === 'hello') return onOpenMeet?.();
    if (a.kind === 'live' || a.kind === 'invite' || a.kind === 'request') {
      if (a.room && onAirRooms.has(a.room)) return onOpenLive?.(a.room);
      // live terminé : le profil de la personne
      if (a.from) return setProfileOf({ uid: a.from, pseudo: a.pseudo, name: a.pseudo });
      return;
    }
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
            {k === 'messages' && dmUnread > 0 && (
              <View style={styles.segBadge}>
                <Text style={styles.segBadgeText}>{dmUnread > 99 ? '99+' : dmUnread}</Text>
              </View>
            )}
          </Pressable>
        ))}
      </View>

      {seg === 'messages' ? (
        !me ? (
          <View style={styles.empty}>
            <Ionicons name="chatbubbles-outline" size={44} color={colors.gold} />
            <Text style={styles.emptyTitle}>Tes messages privés</Text>
            <Text style={styles.emptyText}>Connecte-toi pour écrire en privé à tes amis.</Text>
            <Pressable onPress={() => requireAuth('Connecte-toi pour voir tes messages.')} style={{ marginTop: 18 }}>
              <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
                <Text style={styles.ctaText}>Se connecter</Text>
              </LinearGradient>
            </Pressable>
          </View>
        ) : !chats ? (
          <ActivityIndicator color={colors.gold} style={{ marginTop: 40 }} />
        ) : (
          <FlatList
            data={chats}
            keyExtractor={(c) => c.id}
            contentContainerStyle={{ paddingBottom: 24, flexGrow: 1 }}
            ListHeaderComponent={
              <Pressable onPress={() => setPicker(true)} style={({ pressed }) => [styles.newRow, pressed && { opacity: 0.7 }]}>
                <LinearGradient colors={goldGradient} style={styles.newIcon}>
                  <Ionicons name="create-outline" size={22} color={colors.bg} />
                </LinearGradient>
                <Text style={styles.rowTitle}>Nouveau message</Text>
              </Pressable>
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                <Ionicons name="chatbubbles-outline" size={44} color={colors.gold} />
                <Text style={styles.emptyTitle}>Pas encore de message</Text>
                <Text style={styles.emptyText}>Écris à un ami avec « Nouveau message », ou depuis son profil avec le bouton « Message ».</Text>
              </View>
            }
            renderItem={({ item: c }) => <ChatLine c={c} me={me} onPress={(pseudo) => setChat({ uid: c.with, pseudo })} />}
          />
        )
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
              <Text style={styles.emptyText}>Les j’aime, commentaires, nouveaux abonnés, invitations et demandes apparaîtront ici.</Text>
            </View>
          }
          renderItem={({ item: a }) => (
            <Pressable style={[styles.row, !a.read && styles.rowUnread]} onPress={() => void open(a)} disabled={a.kind === 'zembo'}>
              {a.kind === 'zembo' ? (
                <LinearGradient colors={goldGradient} style={styles.zembo}>
                  <Ionicons name="shield-checkmark" size={22} color={colors.bg} />
                </LinearGradient>
              ) : a.kind === 'hello' ? (
                // Zembo Meet garde l'identité cachée : pas de vraie photo ici
                <LinearGradient colors={['#FF7AB6', '#A855F7']} style={styles.zembo}>
                  <Text style={{ fontSize: 22 }}>👋</Text>
                </LinearGradient>
              ) : (
                <View>
                  <Avatar uid={a.from} name={a.pseudo} size={46} />
                  {BADGE[a.kind] && (
                    <View style={[styles.kindBadge, { backgroundColor: BADGE[a.kind]!.bg }]}>
                      <Ionicons name={BADGE[a.kind]!.icon} size={10} color="#fff" />
                    </View>
                  )}
                </View>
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
                    {a.kind === 'comment' || a.kind === 'like' || a.kind === 'follow' ? LINE[a.kind] : a.text || LINE[a.kind]}
                    {a.kind === 'comment' && a.text ? ` : « ${a.text} »` : ''}
                  </Text>
                )}
                <Text style={styles.time}>
                  {ago(a.at)}
                  {(a.kind === 'live' || a.kind === 'invite' || a.kind === 'request') && a.room
                    ? onAirRooms.has(a.room)
                      ? ' · En direct'
                      : ' · Live terminé'
                    : ''}
                </Text>
              </View>
              {(a.kind === 'live' || a.kind === 'invite' || a.kind === 'request') && a.room && onAirRooms.has(a.room) ? (
                <LinearGradient colors={goldGradient} style={styles.join}>
                  <Text style={styles.joinText}>{a.kind === 'request' ? 'Voir' : 'Rejoindre'}</Text>
                </LinearGradient>
              ) : (
                !a.read && <View style={styles.dot} />
              )}
            </Pressable>
          )}
        />
      )}

      <VideoViewer posts={viewer ?? []} start={viewer ? 0 : null} onClose={() => setViewer(null)} />
      <UserProfile target={profileOf} onClose={() => setProfileOf(null)} />
      <ChatRoom other={chat} onClose={() => setChat(null)} onOpenProfile={(uid, pseudo) => setProfileOf({ uid, pseudo, name: pseudo })} />
      <NewMessage
        open={picker}
        onClose={() => setPicker(false)}
        onPick={(uid, pseudo) => {
          setPicker(false);
          setTimeout(() => setChat({ uid, pseudo }), 350);
        }}
      />
    </View>
  );
}

/** Une conversation dans la liste : photo, nom, dernier message, heure, non lus */
function ChatLine({ c, me, onPress }: { c: ChatRow; me: string; onPress: (pseudo: string) => void }) {
  const p = usePublicProfile(c.with);
  const pseudo = p?.pseudo || 'membre';
  const name = p?.name || pseudo;
  const unread = c.unread > 0;
  return (
    <Pressable style={[styles.row, unread && styles.rowUnread]} onPress={() => onPress(pseudo)}>
      <Avatar uid={c.with} name={name} size={50} />
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {name}
        </Text>
        <Text style={[styles.rowSub, unread && { color: colors.text, fontWeight: '700' }]} numberOfLines={1}>
          {c.lastFrom === me ? 'Toi : ' : ''}
          {c.last}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text style={styles.time}>{ago(c.at)}</Text>
        {unread ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{c.unread > 99 ? '99+' : c.unread}</Text>
          </View>
        ) : (
          <View style={{ height: 18 }} />
        )}
      </View>
    </Pressable>
  );
}

/** « Nouveau message » : choisir un ami (les personnes que je suis, amis en premier) */
function NewMessage({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (uid: string, pseudo: string) => void }) {
  const insets = useSafeAreaInsets();
  const { list, friends, loading } = useFriendList(open);
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.sheetHead}>
            <Text style={styles.headerTitle}>Nouveau message</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.sheetClose} accessibilityLabel="Fermer">
              <Ionicons name="close" size={20} color={colors.text} />
            </Pressable>
          </View>
          {loading ? (
            <ActivityIndicator color={colors.gold} style={{ marginVertical: 30 }} />
          ) : list.length === 0 ? (
            <Text style={[styles.emptyText, { marginVertical: 30 }]}>Ajoute des amis pour leur écrire en privé.</Text>
          ) : (
            <ScrollView style={{ maxHeight: 440 }}>
              {list.map((uid) => (
                <PickRow key={uid} uid={uid} friend={friends.has(uid)} onPick={onPick} />
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

function PickRow({ uid, friend, onPick }: { uid: string; friend: boolean; onPick: (uid: string, pseudo: string) => void }) {
  const p = usePublicProfile(uid);
  const pseudo = p?.pseudo || 'membre';
  return (
    <Pressable onPress={() => onPick(uid, pseudo)} style={({ pressed }) => [styles.pickRow, pressed && { opacity: 0.7 }]}>
      <Avatar uid={uid} name={p?.name || pseudo} size={44} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {p?.name || pseudo}
        </Text>
        <Text style={styles.rowSub} numberOfLines={1}>
          @{pseudo}
          {friend ? ' · Amis' : ''}
        </Text>
      </View>
      <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.gold} />
    </Pressable>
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
  kindBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.bg,
  },
  join: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14 },
  joinText: { color: colors.bg, fontSize: 12.5, fontWeight: '900' },
  segDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#FF4D4D' },
  segBadge: { minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: '#FF4D4D', alignItems: 'center', justifyContent: 'center' },
  segBadgeText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  badge: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: colors.bg, fontSize: 11.5, fontWeight: '900' },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  newIcon: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 8,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 14 },
  sheetClose: {
    position: 'absolute',
    right: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, paddingVertical: 9 },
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
