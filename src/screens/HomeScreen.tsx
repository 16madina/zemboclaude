import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';
import type { Post } from '../data/feed';
import { VideoPost } from '../components/VideoPost';
import { TopTabs, type FeedTab } from '../components/TopTabs';
import { CommentsSheet } from '../components/CommentsSheet';
import { ShareSheet } from '../components/ShareSheet';
import { useFeedPosts } from '../post/posts';
import { useFollowingFeed } from '../post/social';
import { UserProfile, type ProfileTarget } from '../post/UserProfile';
import { useSession } from '../lib/session';
import { PostActionsHost } from '../post/PostActionsHost';
import { useOnAirLives, type OnAirLive } from '../live/onair';
import { isGame } from '../live/categories';
import { LiveFeedCard } from '../live/LiveFeedCard';
import { LiveSwiper } from '../live/LiveSwiper';

/** Un live en cours présenté comme une carte du fil */
const liveItem = (l: OnAirLive): Post => ({
  id: `live-${l.room}`,
  kind: 'live',
  video: '',
  uid: l.uid,
  user: { handle: l.pseudo, name: l.name || l.pseudo, avatar: '' },
  caption: l.title,
  hashtags: [],
  sound: 'LIVE',
  likes: 0,
  comments: 0,
  saves: 0,
  shares: 0,
  viewers: l.viewers,
  liveTitle: l.title,
  onAir: l,
});

/** Glisse les lives dans le fil : un en 2e position, puis un toutes les 4 vidéos */
function withLives(posts: Post[], lives: Post[]) {
  if (!lives.length) return posts;
  const out: Post[] = [];
  let k = 0;
  posts.forEach((p, i) => {
    out.push(p);
    if (k < lives.length && (i === 0 || (i > 0 && i % 4 === 0))) out.push(lives[k++]);
  });
  while (k < lives.length) out.push(lives[k++]);
  return out;
}

// Page d'accueil : vidéos plein écran qui défilent verticalement
export function HomeScreen({
  focused,
  jumpTop = 0,
  openRoom,
  onSearch,
}: {
  /** la loupe : ouvre la recherche (Explorer) */
  onSearch?: () => void;
  focused: boolean;
  jumpTop?: number;
  /** une alerte « … est en live » touchée : ce live s'ouvre directement */
  openRoom?: { room: string; n: number } | null;
}) {
  const [tab, setTab] = useState<FeedTab>('foryou');
  const [height, setHeight] = useState(0);
  const [active, setActive] = useState(0);
  const [commentsFor, setCommentsFor] = useState<Post | null>(null);
  const [shareFor, setShareFor] = useState<Post | null>(null);
  const [noLive, setNoLive] = useState(false);

  const real = useFeedPosts();
  const { user, requireAuth } = useSession();
  // les vrais lives en cours des autres membres
  const onAir = useOnAirLives();
  // La liste des lives du fil ne change que tout en haut : plus bas, un live qui commence ou se
  // termine décalerait la vidéo qu'on regarde. Les chiffres (spectateurs, titre) restent à jour.
  const others = useMemo(() => onAir.filter((l) => l.uid !== user?.uid), [onAir, user?.uid]);
  const [shownRooms, setShownRooms] = useState<string[]>([]);
  const atTop = active === 0;
  useEffect(() => {
    if (!atTop) return;
    const next = others.map((l) => l.room);
    setShownRooms((cur) => (cur.join() === next.join() ? cur : next));
  }, [atTop, others]);
  const lastKnown = useRef(new Map<string, OnAirLive>());
  others.forEach((l) => lastKnown.current.set(l.room, l));
  const lives = useMemo(
    () =>
      shownRooms
        .map((r) => lastKnown.current.get(r))
        .filter((l): l is OnAirLive => !!l)
        .map(liveItem),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shownRooms, others],
  );
  // l'univers des lives : on entre dans un live, puis on glisse vers le haut pour passer au suivant
  const swipeList = useMemo(() => lives.map((p) => p.onAir!).filter(Boolean), [lives]);
  const [swipeAt, setSwipeAt] = useState<number | null>(null);
  // ouvert depuis Zembo Game : en glissant, on reste dans les jeux
  const gameList = useMemo(() => swipeList.filter(isGame), [swipeList]);
  const [onlyGames, setOnlyGames] = useState(false);
  // en sortant d'un live, sa carte dans le fil ne reprend pas le son (jusqu'au prochain glissement)
  const [hushed, setHushed] = useState(false);
  const openRealLive = useCallback(
    (l: OnAirLive, games = false) => {
      const i = Math.max(
        0,
        (games ? gameList : swipeList).findIndex((x) => x.room === l.room),
      );
      requireAuth('Connecte-toi pour regarder le live.', () => {
        setOnlyGames(games);
        setSwipeAt(i);
      });
    },
    [requireAuth, swipeList, gameList],
  );
  // alerte « en live » touchée : on ouvre ce live dès qu'il apparaît dans le fil
  const opened = useRef(0);
  useEffect(() => {
    if (!openRoom || opened.current === openRoom.n) return;
    const l = swipeList.find((x) => x.room === openRoom.room);
    if (!l) return;
    opened.current = openRoom.n;
    openRealLive(l);
  }, [openRoom, swipeList, openRealLive]);
  const followed = useFollowingFeed(user?.uid);
  const [profileOf, setProfileOf] = useState<ProfileTarget | null>(null);
  const [tagOf, setTagOf] = useState(false);
  const openProfile = useCallback((p: Post) => p.uid && setProfileOf({ uid: p.uid, pseudo: p.user.handle, name: p.user.name }), []);
  const listRef = useRef<FlatList<Post>>(null);
  // Pour toi : les plus récentes ; Zembo Game : seulement les parties en direct ; Explorer : les plus aimées ; Suivis : les membres que je suis
  const data = useMemo(
    () =>
      tab === 'foryou'
        ? withLives(real, lives)
        : tab === 'explore'
          ? withLives(
              [...real].sort((a, b) => b.likes - a.likes),
              lives,
            )
          : tab === 'games'
            ? lives.filter((p) => p.onAir && isGame(p.onAir))
            : followed,
    [tab, real, followed, lives],
  );

  // après une publication : onglet Pour toi, tout en haut
  useEffect(() => {
    if (!jumpTop) return;
    setTab('foryou');
    setActive(0);
    requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: 0, animated: false }));
  }, [jumpTop]);
  const playing = focused && swipeAt === null && !profileOf && !tagOf;

  const changeTab = (t: FeedTab) => {
    setTab(t);
    setHushed(false);
    setActive(0);
  };

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!height) return;
    const i = Math.round(e.nativeEvent.contentOffset.y / height);
    if (i !== active) setHushed(false);
    setActive(i);
  };

  const openComments = useCallback((p: Post) => setCommentsFor(p), []);
  const openShare = useCallback((p: Post) => setShareFor(p), []);
  const openCard = useCallback((l: OnAirLive) => openRealLive(l, tab === 'games'), [openRealLive, tab]);
  const openLive = useCallback((p: Post) => p.onAir && openRealLive(p.onAir), [openRealLive]);
  // bouton LIVE en haut : le premier live en cours, sinon un petit message
  const goLive = () => {
    if (swipeList[0]) return openRealLive(swipeList[0]);
    setNoLive(true);
    setTimeout(() => setNoLive(false), 2600);
  };

  return (
    <PostActionsHost onBusy={setTagOf}>
      <View style={styles.root} onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
        {height > 0 && (
          <FlatList
            ref={listRef}
            key={tab}
            data={data}
            keyExtractor={(p) => `${tab}-${p.id}`}
            renderItem={({ item, index }) =>
              item.onAir ? (
                <LiveFeedCard
                  live={item.onAir}
                  height={height}
                  isActive={playing && index === active}
                  near={playing && Math.abs(index - active) === 1}
                  muted={hushed}
                  onOpen={openCard}
                />
              ) : (
                <VideoPost
                  post={item}
                  height={height}
                  isActive={playing && index === active}
                  onComments={openComments}
                  onShare={openShare}
                  onOpenLive={openLive}
                  onProfile={openProfile}
                />
              )
            }
            pagingEnabled
            decelerationRate="fast"
            showsVerticalScrollIndicator={false}
            onMomentumScrollEnd={onScrollEnd}
            getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
            initialNumToRender={2}
            maxToRenderPerBatch={2}
            windowSize={3}
            removeClippedSubviews
            ListEmptyComponent={
              <View style={[styles.empty, { height }]}>
                <Ionicons name={tab === 'following' ? 'people-outline' : tab === 'games' ? 'game-controller-outline' : 'videocam-outline'} size={44} color={colors.gold} />
                <Text style={styles.emptyTitle}>{tab === 'following' ? 'Rien de tes abonnements' : tab === 'games' ? 'Aucun jeu en direct' : 'Pas encore de vidéos'}</Text>
                <Text style={styles.emptyText}>
                  {tab === 'following'
                    ? 'Abonne-toi à des membres pour voir leurs vidéos ici.'
                    : tab === 'games'
                      ? 'Lettres d’Or, Mot d’Or, Défi des Champions : les parties en direct s’affichent ici. Lance la tienne avec le bouton + !'
                      : 'Publie la première vidéo avec le bouton + et lance la communauté Zembo !'}
                </Text>
              </View>
            }
          />
        )}

        <TopTabs value={tab} onChange={changeTab} onLive={goLive} onSearch={onSearch} />
        {noLive && (
          <View style={styles.toast} pointerEvents="none">
            <Text style={styles.toastText}>Aucun live en ce moment. Lance le tien avec le bouton + !</Text>
          </View>
        )}

        <CommentsSheet post={commentsFor} onClose={() => setCommentsFor(null)} />
        <ShareSheet post={shareFor} onClose={() => setShareFor(null)} />
        <LiveSwiper
          lives={onlyGames ? gameList : swipeList}
          start={swipeAt}
          onClose={() => {
            setHushed(true);
            setSwipeAt(null);
          }}
        />
        <UserProfile target={profileOf} onClose={() => setProfileOf(null)} />
      </View>
    </PostActionsHost>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  empty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 14, textAlign: 'center' },
  emptyText: { color: colors.textDim, fontSize: 14, lineHeight: 20, marginTop: 8, textAlign: 'center' },
  toast: {
    position: 'absolute',
    top: 110,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(20,16,10,0.92)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.4)',
  },
  toastText: { color: colors.text, fontSize: 13, fontWeight: '700' },
});
