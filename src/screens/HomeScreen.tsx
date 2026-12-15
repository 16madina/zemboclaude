import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { colors } from '../theme';
import type { Post } from '../data/feed';
import { HomeFeed } from '../components/HomeFeed';
import { TABS, TopTabs, placeOf, type FeedTab } from '../components/TopTabs';
import { CommentsSheet } from '../components/CommentsSheet';
import { ZemboShareSheet } from '../share/ZemboShareSheet';
import { useFeedPosts } from '../post/posts';
import { useFollowingFeed, useNotInterestedIds } from '../post/social';
import { UserProfile, type ProfileTarget } from '../post/UserProfile';
import { useSession } from '../lib/session';
import { PostActionsHost } from '../post/PostActionsHost';
import { useOnAirLives, type OnAirLive } from '../live/onair';
import { aboutGame, isGame, isTable } from '../live/categories';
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

/**
 * Les lives montrés dans une page. La liste ne change que tout en haut : plus bas, un live qui commence ou se termine
 * décalerait la vidéo qu'on regarde. Les chiffres (spectateurs, titre) restent à jour.
 */
function useSteadyLives(onAir: OnAirLive[], atTop: boolean) {
  const [rooms, setRooms] = useState<string[]>([]);
  useEffect(() => {
    if (!atTop) return;
    const next = onAir.map((l) => l.room);
    setRooms((cur) => (cur.join() === next.join() ? cur : next));
  }, [atTop, onAir]);
  const lastKnown = useRef(new Map<string, OnAirLive>());
  onAir.forEach((l) => lastKnown.current.set(l.room, l));
  return useMemo(
    () => rooms.map((r) => lastKnown.current.get(r)).filter((l): l is OnAirLive => !!l),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rooms, onAir],
  );
}

// Page d'accueil : des pages côte à côte. On commence sur Pour toi, tout à droite ; vers la gauche : Suivis, Z Game, Table. On touche un onglet, ou on glisse l'écran
// sur le côté ; dans chaque page, les vidéos et les lives plein écran défilent vers le haut.
export function HomeScreen({
  focused,
  jumpTop = 0,
  openRoom,
  onSearch,
}: {
  /** la loupe : ouvre la recherche (Découvrir) */
  onSearch?: () => void;
  focused: boolean;
  jumpTop?: number;
  /** une alerte « … est en live » touchée : ce live s'ouvre directement */
  openRoom?: { room: string; n: number } | null;
}) {
  const [tab, setTab] = useState<FeedTab>('foryou');
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width, height } = size;
  const [commentsFor, setCommentsFor] = useState<Post | null>(null);
  const [shareFor, setShareFor] = useState<Post | null>(null);
  const [noLive, setNoLive] = useState(false);

  const { user, requireAuth } = useSession();
  // « Pas intéressé(e) » : ces publications ne reviennent plus dans mes fils
  const notFor = useNotInterestedIds(user?.uid);
  const all = useFeedPosts();
  const real = useMemo(() => {
    if (!notFor.length) return all;
    const off = new Set(notFor);
    return all.filter((p) => !off.has(p.id));
  }, [all, notFor]);
  // les vrais lives en cours des autres membres
  const onAir = useOnAirLives();
  const others = useMemo(() => onAir.filter((l) => l.uid !== user?.uid), [onAir, user?.uid]);
  const games = useMemo(() => others.filter(isGame), [others]);
  const tables = useMemo(() => others.filter(isTable), [others]);
  const [topOf, setTopOf] = useState<Partial<Record<FeedTab, boolean>>>({});
  const swipeList = useSteadyLives(others, topOf.foryou !== false);
  const gameList = useSteadyLives(games, topOf.games !== false);
  const tableList = useSteadyLives(tables, topOf.table !== false);
  // un live ouvert depuis Z Game ou Table : en glissant vers le haut, on reste dans les jeux, ou dans les tables
  const livesOf = useCallback((t: FeedTab) => (t === 'games' ? gameList : t === 'table' ? tableList : swipeList), [gameList, tableList, swipeList]);
  // l'univers des lives : on entre dans un live, puis on glisse vers le haut pour passer au suivant
  const [swipeAt, setSwipeAt] = useState<number | null>(null);
  const [within, setWithin] = useState<FeedTab>('foryou');
  // en sortant d'un live, sa carte dans le fil ne reprend pas le son (jusqu'au prochain glissement)
  const [hushed, setHushed] = useState(false);
  const openRealLive = useCallback(
    (l: OnAirLive, from: FeedTab = 'foryou') => {
      const i = Math.max(
        0,
        livesOf(from).findIndex((x) => x.room === l.room),
      );
      requireAuth('Connecte-toi pour regarder le live.', () => {
        setWithin(from);
        setSwipeAt(i);
      });
    },
    [requireAuth, livesOf],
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
  const followedAll = useFollowingFeed(user?.uid);
  const followed = useMemo(() => {
    if (!notFor.length) return followedAll;
    const off = new Set(notFor);
    return followedAll.filter((p) => !off.has(p.id));
  }, [followedAll, notFor]);
  const [profileOf, setProfileOf] = useState<ProfileTarget | null>(null);
  const [tagOf, setTagOf] = useState(false);
  const openProfile = useCallback((p: Post) => p.uid && setProfileOf({ uid: p.uid, pseudo: p.user.handle, name: p.user.name }), []);
  // Pour toi : tout, les plus récentes d'abord ; Suivis : seulement les membres que je suis ;
  // Z Game : les parties en direct, puis les vidéos qui parlent des jeux ; Table : seulement les Zembo Tables en direct
  const data = useMemo<Record<FeedTab, Post[]>>(
    () => ({ foryou: withLives(real, swipeList.map(liveItem)), following: followed, games: [...gameList.map(liveItem), ...real.filter(aboutGame)], table: tableList.map(liveItem) }),
    [real, followed, swipeList, gameList, tableList],
  );
  // (la même valeur à chaque affichage : sinon la page reviendrait d'elle-même sur Pour toi)
  const start = useMemo(() => ({ x: placeOf('foryou') * width, y: 0 }), [width]);
  const playing = focused && swipeAt === null && !profileOf && !tagOf;

  // ── passer d'une page à l'autre : en glissant sur le côté, ou en touchant un onglet ──
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  /** un onglet touché : on glisse jusqu'à lui sans s'arrêter sur celui du milieu */
  const going = useRef<number | null>(null);
  const show = useCallback((t: FeedTab) => {
    setTab(t);
    setHushed(false);
  }, []);
  const changeTab = (t: FeedTab, animated = true) => {
    const i = placeOf(t);
    going.current = t === tab ? null : i;
    show(t);
    pager.current?.scrollTo({ x: i * width, animated });
  };
  const onSide = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    if (!width) return;
    if (going.current !== null) {
      if (Math.abs(x - going.current * width) < 2) going.current = null;
      return;
    }
    // la page qui occupe plus de la moitié de l'écran devient la page en cours : sa vidéo démarre
    const t = TABS[Math.max(0, Math.min(TABS.length - 1, Math.round(x / width)))].key;
    if (t !== tab) show(t);
  };

  // après une publication : Pour toi, tout en haut
  useEffect(() => {
    if (!jumpTop) return;
    going.current = null;
    setTab('foryou');
    pager.current?.scrollTo({ x: placeOf('foryou') * width, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpTop]);

  const openComments = useCallback((p: Post) => setCommentsFor(p), []);
  const openShare = useCallback((p: Post) => setShareFor(p), []);
  const shareTarget = useMemo(() => (shareFor ? { kind: 'post' as const, post: shareFor } : null), [shareFor]);
  const openCard = useCallback((l: OnAirLive) => openRealLive(l, tab), [openRealLive, tab]);
  const openLive = useCallback((p: Post) => p.onAir && openRealLive(p.onAir), [openRealLive]);
  // qui est en live en ce moment : l'anneau doré clignote sur sa photo, dans ses vidéos
  const liveMap = useMemo(() => new Map(others.map((l) => [l.uid, l])), [others]);
  const liveOf = useCallback((uid?: string) => (uid ? liveMap.get(uid) : undefined), [liveMap]);
  // bouton LIVE en haut : le premier live en cours, sinon un petit message
  const goLive = () => {
    if (swipeList[0]) return openRealLive(swipeList[0]);
    setNoLive(true);
    setTimeout(() => setNoLive(false), 2600);
  };

  return (
    <PostActionsHost onBusy={setTagOf}>
      <View style={styles.root} onLayout={(e) => setSize({ width: Math.round(e.nativeEvent.layout.width), height: Math.round(e.nativeEvent.layout.height) })}>
        {height > 0 && (
          <ScrollView
            ref={pager}
            horizontal
            pagingEnabled
            // on arrive sur Pour toi, la page de droite
            contentOffset={start}
            bounces={false}
            overScrollMode="never"
            directionalLockEnabled
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={onSide}
            onScrollBeginDrag={() => {
              going.current = null;
            }}
          >
            {TABS.map(({ key }) => (
              <HomeFeed
                key={key}
                tab={key}
                data={data[key]}
                width={width}
                height={height}
                playing={playing && key === tab}
                muted={hushed}
                toTop={key === 'foryou' ? jumpTop : 0}
                onTop={(top) => setTopOf((m) => (m[key] === top ? m : { ...m, [key]: top }))}
                onMove={() => setHushed(false)}
                onComments={openComments}
                onShare={openShare}
                onOpenCard={openCard}
                onOpenLive={openLive}
                onProfile={openProfile}
                liveOf={liveOf}
              />
            ))}
          </ScrollView>
        )}

        <TopTabs value={tab} onChange={changeTab} onLive={goLive} onSearch={onSearch} />
        {noLive && (
          <View style={styles.toast} pointerEvents="none">
            <Text style={styles.toastText}>Aucun live en ce moment. Lance le tien avec le bouton + !</Text>
          </View>
        )}

        <CommentsSheet post={commentsFor} onClose={() => setCommentsFor(null)} />
        <ZemboShareSheet open={!!shareFor} target={shareTarget} onClose={() => setShareFor(null)} />
        <LiveSwiper
          lives={livesOf(within)}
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
