import { useEffect, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { formatCount } from '../utils/format';
import { thumbOf } from '../data/feed';
import { useSession } from '../lib/session';
import { VideoViewer } from '../components/VideoViewer';
import { useUserPosts } from './posts';
import { setFollow, useFollows, useRepostedPosts, useStats } from './social';
import { showMenu, useHidden, useSafety } from '../lib/safety';
import { FORMAT_LABEL, labelOf, useOnAirLives } from '../live/onair';
import { Avatar, usePublicProfile } from '../lib/profiles';
import { ChatRoom, type ChatWith } from '../chat/ChatRoom';
import { isFake } from '../live/essai/people';

// Profil public d'un membre, ouvert en touchant sa photo sur une publication

export type ProfileTarget = { uid: string; pseudo: string; name: string };

/** Le live d'un membre ouvert depuis son profil (chargé seulement à ce moment : évite une boucle d'imports avec les jeux) */
function LiveFromProfile({ live, onClose }: { live: NonNullable<ReturnType<typeof useOnAirLives>[number]>; onClose: () => void }) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { LiveSwiper } = require('../live/LiveSwiper') as typeof import('../live/LiveSwiper');
  return <LiveSwiper lives={[live]} start={0} onClose={onClose} />;
}

/** `overLive` : ouvert pendant un live ; le profil glisse par-dessus (on le referme en tirant vers le bas), le live continue */
export function UserProfile({ target: asked, onClose, overLive }: { target: ProfileTarget | null; onClose: () => void; overLive?: boolean }) {
  // public fictif d'une répétition : pas de vrai profil à ouvrir
  const fake = isFake(asked?.uid);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!fake) return;
    Alert.alert('Personne fictive', 'Dans un vrai live, son profil s’ouvrirait ici.');
    close.current();
  }, [fake]);
  const target = fake ? null : asked;
  return (
    <Modal visible={!!target} animationType="slide" presentationStyle={overLive ? 'pageSheet' : 'fullScreen'} onRequestClose={onClose} onDismiss={overLive ? onClose : undefined}>
      <SafeAreaProvider>{target && <Body target={target} onClose={onClose} overLive={overLive} />}</SafeAreaProvider>
    </Modal>
  );
}

function Body({ target, onClose, overLive }: { target: ProfileTarget; onClose: () => void; overLive?: boolean }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { user, guest, requireAuth } = useSession();
  const me = user?.uid ?? null;
  const own = useUserPosts(target.uid);
  // onglets : ses publications, et celles qu'il a republiées
  const reposted = useRepostedPosts(target.uid);
  const [tab, setTab] = useState<'posts' | 'reposts'>('posts');
  const posts = tab === 'posts' ? own : reposted;
  const stats = useStats(target.uid);
  const follows = useFollows(me, target.uid);
  // amis = on s'est ajoutés tous les deux
  const followsMe = useFollows(target.uid, me);
  const pub = usePublicProfile(target.uid);
  const [viewer, setViewer] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const isMe = me === target.uid;
  const cell = (width - 2) / 3;
  const safety = useSafety();
  const hidden = useHidden();
  const iBlocked = safety.isBlocked(target.uid);
  // en direct en ce moment : on peut le rejoindre d'ici (regarder, demander à jouer)
  // (pas depuis un live : on ouvrirait un deuxième live par-dessus le premier)
  const onAir = useOnAirLives().find((l) => l.uid === target.uid) ?? null;
  const live = overLive ? null : onAir;
  const [watching, setWatching] = useState(false);
  // « Message » : la conversation privée avec ce membre
  const [chat, setChat] = useState<ChatWith | null>(null);
  const openChat = () => {
    if (!me) {
      if (guest) Alert.alert('Crée ton compte', 'En mode test sans compte, tu ne peux pas envoyer de message.');
      else requireAuth('Connecte-toi pour envoyer un message.');
      return;
    }
    setChat({ uid: target.uid, pseudo: target.pseudo });
  };
  // bloqué dans un sens ou dans l'autre : on ne montre plus ses publications
  const off = !isMe && hidden.has(target.uid);

  const more = () =>
    showMenu(`@${target.pseudo}`, [
      { label: 'Signaler ce compte', onPress: () => safety.report({ type: 'user', ref: target.uid, uid: target.uid, pseudo: target.pseudo }) },
      iBlocked
        ? { label: 'Débloquer', onPress: () => void safety.unblock(target.uid).catch(() => {}) }
        : { label: `Bloquer @${target.pseudo}`, destructive: true, onPress: () => safety.block(target.uid, target.pseudo) },
    ]);

  const toggle = async () => {
    if (me && follows && !busy) {
      return Alert.alert(followsMe ? `Retirer @${target.pseudo} de tes amis ?` : `Ne plus suivre @${target.pseudo} ?`, undefined, [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Retirer', style: 'destructive', onPress: () => void doToggle() },
      ]);
    }
    return doToggle();
  };
  const doToggle = async () => {
    if (!me) {
      if (guest) Alert.alert('Crée ton compte', 'En mode test sans compte, tu ne peux pas t’abonner.');
      else requireAuth('Connecte-toi pour t’abonner.');
      return;
    }
    if (busy) return;
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    await setFollow(me, target.uid, !follows).catch(() => {});
    setBusy(false);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.back}>
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.topName} numberOfLines={1}>
          {target.name || target.pseudo}
        </Text>
        {isMe ? (
          <View style={styles.back} />
        ) : (
          <Pressable onPress={more} hitSlop={10} style={styles.back} accessibilityLabel="Signaler ou bloquer">
            <Ionicons name="ellipsis-horizontal" size={24} color={colors.text} />
          </Pressable>
        )}
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 30 }} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.ring}>
            <View style={styles.avatar}>
              <Avatar uid={target.uid} name={pub?.name || target.name || target.pseudo} size={92} />
            </View>
          </LinearGradient>
          <Text style={styles.handle}>@{target.pseudo}</Text>
          {!off && !!pub?.bio && <Text style={styles.bio}>{pub.bio}</Text>}

          <View style={styles.stats}>
            <Stat n={stats.following} label="Abonnements" />
            <View style={styles.sep} />
            <Stat n={stats.followers} label="Abonnés" />
            <View style={styles.sep} />
            <Stat n={stats.likes} label="J’aime" />
          </View>

          {off && (
            <View style={styles.blockedBox}>
              <Ionicons name="ban" size={18} color="#F7A49B" />
              <Text style={styles.blockedText}>{iBlocked ? `Tu as bloqué @${target.pseudo}.` : 'Ce compte n’est pas disponible.'}</Text>
              {iBlocked && (
                <Pressable onPress={() => void safety.unblock(target.uid).catch(() => {})} hitSlop={8}>
                  <Text style={styles.unblockText}>Débloquer</Text>
                </Pressable>
              )}
            </View>
          )}

          {!isMe && !off && live && (
            <Pressable
              onPress={() => requireAuth('Connecte-toi pour rejoindre ce live.', () => setWatching(true))}
              style={({ pressed }) => [styles.liveBox, pressed && { opacity: 0.85 }]}
            >
              <View style={styles.liveDot} />
              <View style={{ flex: 1 }}>
                <Text style={styles.liveTitle}>En direct · {labelOf(live)}</Text>
                {!!live.title && live.title !== FORMAT_LABEL[live.format] && (
                  <Text style={styles.liveSub} numberOfLines={1}>
                    {live.title}
                  </Text>
                )}
              </View>
              <LinearGradient colors={goldGradient} style={styles.liveBtn}>
                <Text style={styles.liveBtnText}>{live.format === 'lettres' || live.format === 'motdor' || live.format === 'champions' ? 'Rejoindre la partie' : 'Rejoindre'}</Text>
              </LinearGradient>
            </Pressable>
          )}

          {!isMe && !off && (
            <View style={styles.actions}>
              <Pressable onPress={toggle} disabled={busy} style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.85 }]}>
                {follows ? (
                  <View style={[styles.followBtn, styles.followingBtn]}>
                    <Ionicons name={followsMe ? 'heart' : 'checkmark'} size={18} color={followsMe ? colors.gold : colors.text} />
                    <Text style={[styles.followText, { color: colors.text }]}>{followsMe ? 'Amis' : 'Ajouté·e'}</Text>
                  </View>
                ) : (
                  <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.followBtn}>
                    <Ionicons name="person-add" size={16} color={colors.bg} />
                    <Text style={styles.followText}>{followsMe ? 'Ajouter en retour' : 'Ajouter en ami'}</Text>
                  </LinearGradient>
                )}
              </Pressable>
              <Pressable
                onPress={openChat}
                style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.85 }]}
                accessibilityLabel={`Envoyer un message à @${target.pseudo}`}
              >
                <View style={[styles.followBtn, styles.followingBtn]}>
                  <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.text} />
                  <Text style={[styles.followText, { color: colors.text }]}>Message</Text>
                </View>
              </Pressable>
            </View>
          )}
        </View>

        <View style={styles.gridHead}>
          {(
            [
              ['posts', 'grid', `${own.length} publication${own.length > 1 ? 's' : ''}`],
              ['reposts', 'repeat', 'Republiés'],
            ] as const
          ).map(([k, icon, label]) => {
            const on = tab === k;
            return (
              <Pressable key={k} onPress={() => setTab(k)} style={styles.gridTab} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                <Ionicons name={on ? icon : `${icon}-outline`} size={19} color={on ? colors.text : colors.textFaint} />
                <Text style={[styles.gridHeadText, !on && { color: colors.textFaint }]}>{label}</Text>
                {on && <View style={styles.gridTabLine} />}
              </Pressable>
            );
          })}
        </View>

        {off ? null : posts.length === 0 ? (
          <Text style={styles.empty}>{tab === 'posts' ? 'Pas encore de publication.' : 'Aucune republication pour l’instant.'}</Text>
        ) : (
          <View style={styles.grid}>
            {posts.map((p, i) => (
              <Pressable key={`${tab}-${p.id}`} onPress={() => setViewer(i)} style={{ width: cell, height: cell * 1.33 }}>
                <Image source={thumbOf(p)} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
                <View style={styles.cellViews}>
                  <Ionicons name="play-outline" size={12} color={colors.white} />
                  <Text style={styles.cellViewsText}>{formatCount(p.views ?? 0)}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>

      <VideoViewer posts={off ? [] : posts} start={viewer} onClose={() => setViewer(null)} />
      {live && watching && <LiveFromProfile live={live} onClose={() => setWatching(false)} />}
      <ChatRoom other={chat} onClose={() => setChat(null)} />
    </View>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <View style={{ alignItems: 'center', minWidth: 80 }}>
      <Text style={styles.statN}>{formatCount(n)}</Text>
      <Text style={styles.statL}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bio: { color: colors.text, fontSize: 14, textAlign: 'center', lineHeight: 19, marginTop: 8, paddingHorizontal: 30 },
  liveBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    alignSelf: 'stretch',
    marginTop: 16,
    marginHorizontal: 16,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,77,77,0.5)',
    backgroundColor: 'rgba(255,77,77,0.08)',
  },
  liveDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF4D4D' },
  liveTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  liveSub: { color: colors.textDim, fontSize: 12.5, marginTop: 2 },
  liveBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16 },
  liveBtnText: { color: colors.bg, fontSize: 12.5, fontWeight: '900' },
  blockedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(240,113,103,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(240,113,103,0.3)',
  },
  blockedText: { color: '#F7A49B', fontSize: 13.5, fontWeight: '700' },
  unblockText: { color: colors.goldLight, fontSize: 13.5, fontWeight: '900', marginLeft: 6 },
  root: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, height: 48 },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  topName: { flex: 1, textAlign: 'center', color: colors.text, fontSize: 17, fontWeight: '800' },
  head: { alignItems: 'center', paddingTop: 10, paddingBottom: 18 },
  ring: { width: 100, height: 100, borderRadius: 50, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 92, height: 92, borderRadius: 46, backgroundColor: colors.surface, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  handle: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 10 },
  stats: { flexDirection: 'row', alignItems: 'center', marginTop: 16 },
  sep: { width: StyleSheet.hairlineWidth, height: 26, backgroundColor: colors.border },
  statN: { color: colors.text, fontSize: 18, fontWeight: '900' },
  statL: { color: colors.textDim, fontSize: 12.5, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 8, alignSelf: 'stretch', marginTop: 16, paddingHorizontal: 24 },
  followBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, borderRadius: 10 },
  followingBtn: { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
  followText: { color: colors.bg, fontSize: 15.5, fontWeight: '900' },
  gridTab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 12 },
  gridTabLine: { position: 'absolute', bottom: 0, width: 40, height: 2, borderRadius: 1, backgroundColor: colors.text },
  gridHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  gridHeadText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 1 },
  cellViews: { position: 'absolute', left: 6, bottom: 5, flexDirection: 'row', alignItems: 'center', gap: 3 },
  cellViewsText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  empty: { color: colors.textDim, textAlign: 'center', marginTop: 40, fontSize: 14 },
});
