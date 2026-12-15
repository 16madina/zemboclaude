import { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Post } from '../data/feed';
import { LiveFeedCard } from '../live/LiveFeedCard';
import type { OnAirLive } from '../live/onair';
import { colors } from '../theme';
import type { FeedTab } from './TopTabs';
import { VideoPost } from './VideoPost';

// Une page de l'accueil (Pour toi, Suivis, Z Game ou Table) : des vidéos et des lives plein écran, qui défilent vers le haut.
// Les pages sont côte à côte (voir HomeScreen) ; chacune garde sa place quand on glisse vers une autre.

const EMPTY: Record<FeedTab, { icon: keyof typeof Ionicons.glyphMap; title: string; text: string }> = {
  foryou: { icon: 'videocam-outline', title: 'Pas encore de vidéos', text: 'Publie la première vidéo avec le bouton + et lance la communauté Zembo !' },
  following: { icon: 'people-outline', title: 'Rien de tes abonnements', text: 'Abonne-toi à des membres pour voir leurs vidéos ici.' },
  games: {
    icon: 'game-controller-outline',
    title: 'Aucun jeu pour l’instant',
    text: 'Lettres d’Or, Mot d’Or, Défi des Champions : les parties en direct et les vidéos de jeux s’affichent ici. Lance ta partie avec le bouton + !',
  },
  table: { icon: 'people-circle-outline', title: 'Aucune table en direct', text: 'Les Zembo Tables en direct s’affichent ici. Ouvre la tienne avec le bouton + !' },
};

export function HomeFeed({
  tab,
  data,
  width,
  height,
  playing,
  muted,
  toTop = 0,
  onTop,
  onMove,
  onComments,
  onShare,
  onOpenCard,
  onOpenLive,
  onProfile,
  liveOf,
}: {
  tab: FeedTab;
  data: Post[];
  width: number;
  height: number;
  /** cette page est à l'écran, et rien ne la recouvre */
  playing: boolean;
  muted: boolean;
  /** change : on remonte tout en haut (après une publication) */
  toTop?: number;
  /** tout en haut de la page, ou plus bas */
  onTop: (top: boolean) => void;
  /** on est passé à une autre vidéo */
  onMove: () => void;
  onComments: (p: Post) => void;
  onShare: (p: Post) => void;
  onOpenCard: (l: OnAirLive) => void;
  onOpenLive: (p: Post) => void;
  onProfile: (p: Post) => void;
  /** le live en cours d'un membre (pour l'anneau doré sur sa photo, dans ses vidéos) */
  liveOf?: (uid?: string) => OnAirLive | undefined;
}) {
  const [active, setActive] = useState(0);
  const list = useRef<FlatList<Post>>(null);
  const tell = useRef(onTop);
  useEffect(() => {
    tell.current = onTop;
  });
  const top = active === 0;
  useEffect(() => tell.current(top), [top]);
  useEffect(() => {
    if (!toTop) return;
    setActive(0);
    requestAnimationFrame(() => list.current?.scrollToOffset({ offset: 0, animated: false }));
  }, [toTop]);

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.y / height);
    if (i === active) return;
    setActive(i);
    onMove();
  };
  const empty = EMPTY[tab];
  return (
    <FlatList
      ref={list}
      style={{ width, height }}
      data={data}
      keyExtractor={(p) => `${tab}-${p.id}`}
      renderItem={({ item, index }) =>
        item.onAir ? (
          <LiveFeedCard live={item.onAir} height={height} isActive={playing && index === active} near={playing && Math.abs(index - active) === 1} muted={muted} onOpen={onOpenCard} />
        ) : (
          <VideoPost post={item} height={height} isActive={playing && index === active} onComments={onComments} onShare={onShare} onOpenLive={onOpenLive} onProfile={onProfile} repostBy={item.repostBy} authorLive={liveOf?.(item.uid)} />
        )
      }
      pagingEnabled
      decelerationRate="fast"
      showsVerticalScrollIndicator={false}
      onMomentumScrollEnd={onScrollEnd}
      getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
      // les pages d'à côté ne préparent que leur vidéo en cours
      initialNumToRender={1}
      maxToRenderPerBatch={2}
      windowSize={playing ? 3 : 1}
      removeClippedSubviews
      ListEmptyComponent={
        <View style={[styles.empty, { height }]}>
          <Ionicons name={empty.icon} size={44} color={colors.gold} />
          <Text style={styles.emptyTitle}>{empty.title}</Text>
          <Text style={styles.emptyText}>{empty.text}</Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 14, textAlign: 'center' },
  emptyText: { color: colors.textDim, fontSize: 14, lineHeight: 20, marginTop: 8, textAlign: 'center' },
});
