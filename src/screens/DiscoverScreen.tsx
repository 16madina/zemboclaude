import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { thumbOf, type Post } from '../data/feed';
import { formatCount } from '../utils/format';
import { VideoViewer } from '../components/VideoViewer';
import { PostActionsHost } from '../post/PostActionsHost';
import { useOpenHashtag, type TagCount } from '../post/hashtags';
import { useDiscoverPosts, useMemberByPseudo, useMemberSearch, useTagSearch, useTrendingTags, type FoundMember } from '../post/discover';
import { Avatar } from '../lib/profiles';
import { UserProfile, type ProfileTarget } from '../post/UserProfile';
import { labelOf, useOnAirLives, type OnAirLive } from '../live/onair';
import { ALL, inCategory, liveCategories } from '../live/categories';
import { LiveSwiper } from '../live/LiveSwiper';
import { Initial } from '../live/LiveViewer';
import { normalizePseudo, useSession } from '../lib/session';

// Onglet Découvrir : recherche (pseudo exact, hashtags), lives en cours, tendances et dernières publications.
// Uniquement des données réelles (Firestore).
/** `focusSearch` : change à chaque appui sur la loupe de l'accueil → la barre de recherche s'ouvre avec le clavier */
export function DiscoverScreen({ focusSearch = 0 }: { focusSearch?: number }) {
  // fournit la page d'un hashtag (useOpenHashtag)
  return (
    <PostActionsHost>
      <Discover focusSearch={focusSearch} />
    </PostActionsHost>
  );
}

function Discover({ focusSearch }: { focusSearch: number }) {
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (!focusSearch) return;
    const t = setTimeout(() => inputRef.current?.focus(), 250);
    return () => clearTimeout(t);
  }, [focusSearch]);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { user, requireAuth } = useSession();
  const openHashtag = useOpenHashtag();
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [viewer, setViewer] = useState<{ posts: Post[]; start: number } | null>(null);
  const [profileOf, setProfileOf] = useState<ProfileTarget | null>(null);
  const [swipeAt, setSwipeAt] = useState<number | null>(null);

  const { posts: recent, ready } = useDiscoverPosts(40);
  const trending = useTrendingTags(10);
  // les lives des autres membres (le mien s'ouvre depuis mon propre écran)
  const onAir = useOnAirLives();
  const others = useMemo(() => onAir.filter((l) => l.uid !== user?.uid), [onAir, user?.uid]);
  // catégorie choisie ; si elle n'a plus aucun live, on revient à « Tous »
  const [category, setCategory] = useState(ALL);
  const categories = useMemo(() => liveCategories(others), [others]);
  const picked = categories.includes(category) ? category : ALL;
  const lives = useMemo(() => inCategory(others, picked), [others, picked]);

  // recherche : « #mot » → hashtags ; « @pseudo » ou « pseudo » → membre au pseudo exact + hashtags
  const raw = query.trim();
  const q = raw.replace(/^[#@]/, '').toLowerCase();
  const asPseudo = normalizePseudo(raw);
  const pseudo = !raw.startsWith('#') && asPseudo === q ? asPseudo : '';
  const member = useMemberByPseudo(pseudo);
  // membres par prénom, nom ou pseudo (le pseudo exact en premier)
  const search = useMemberSearch(raw.startsWith('#') ? '' : raw);
  const members = useMemo(() => {
    const list = member ? [member, ...search.members.filter((m) => m.uid !== member.uid)] : search.members;
    return list.filter((m) => m.uid !== user?.uid).slice(0, 20);
  }, [member, search.members, user?.uid]);
  const tagHits = useTagSearch(raw.startsWith('@') ? '' : q.replace(/\s+/g, ''));
  const found = useMemo(
    () => (q ? recent.filter((p) => [p.caption, p.user.handle, p.user.name, ...p.hashtags].some((s) => s.toLowerCase().includes(q))) : recent),
    [q, recent],
  );

  const colW = (width - 12 * 2 - 8) / 2;
  const left = found.filter((_, i) => i % 2 === 0);
  const right = found.filter((_, i) => i % 2 === 1);
  const open = (p: Post) => setViewer({ posts: found, start: found.indexOf(p) });
  const openMember = (m: FoundMember) => setProfileOf({ uid: m.uid, pseudo: m.pseudo, name: m.name || m.pseudo });
  const openLive = (l: OnAirLive) => {
    const i = Math.max(
      0,
      lives.findIndex((x) => x.room === l.room),
    );
    requireAuth('Connecte-toi pour regarder le live.', () => setSwipeAt(i));
  };
  const searching = focused || !!q;
  const nothing = ready && !q && !recent.length && !others.length && !trending.length;
  const noResult = !!q && !members.length && !search.loading && !tagHits.length && !found.length;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 6 }]}>
      {/* barre de recherche */}
      <View style={styles.searchRow}>
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={colors.textDim} />
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={setQuery}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder="Rechercher un nom, un @pseudo, un #hashtag"
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            selectionColor={colors.gold}
          />
          {!!query && (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={colors.textDim} />
            </Pressable>
          )}
        </View>
        {searching && (
          <Pressable
            onPress={() => {
              setQuery('');
              setFocused(false);
            }}
          >
            <Text style={styles.cancel}>Annuler</Text>
          </Pressable>
        )}
      </View>

      <ScrollView
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 24, flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
      >
        {!q && (
          <>
            {/* lives en cours */}
            {lives.length > 0 && (
              <>
                <SectionTitle title="En direct" icon="radio" />
                {categories.length > 2 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cats}>
                    {categories.map((c) => (
                      <Pressable key={c} onPress={() => setCategory(c)} style={[styles.cat, c === picked && styles.catOn]} accessibilityRole="radio" accessibilityState={{ selected: c === picked }}>
                        <Text style={[styles.catText, c === picked && { color: colors.bg }]}>{c}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                )}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.liveRow}>
                  {lives.map((l) => (
                    <LiveTile key={l.room} live={l} onPress={() => openLive(l)} />
                  ))}
                </ScrollView>
              </>
            )}

            {/* hashtags les plus utilisés */}
            {trending.length > 0 && (
              <>
                <SectionTitle title="Tendances" icon="flame" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tags}>
                  {trending.map((t) => (
                    <TagChip key={t.tag} t={t} onPress={() => openHashtag(t.tag)} />
                  ))}
                </ScrollView>
              </>
            )}
          </>
        )}

        {/* membres trouvés : prénom, nom ou pseudo */}
        {!!q && members.length > 0 && (
          <>
            <SectionTitle title="Membres" icon="person" />
            {members.map((m) => (
              <Pressable key={m.uid} onPress={() => openMember(m)} style={styles.personRow}>
                <Avatar uid={m.uid} name={m.name || m.pseudo} size={48} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.personName} numberOfLines={1}>
                    {m.name || `@${m.pseudo}`}
                  </Text>
                  <Text style={styles.personHandle} numberOfLines={1}>
                    @{m.pseudo}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
              </Pressable>
            ))}
          </>
        )}
        {!!q && !members.length && search.loading && !raw.startsWith('#') && <ActivityIndicator color={colors.gold} style={{ marginTop: 18 }} />}

        {/* hashtags trouvés */}
        {!!q && tagHits.length > 0 && (
          <>
            <SectionTitle title="Hashtags" icon="pricetag" />
            {tagHits.map((t) => (
              <Pressable key={t.tag} onPress={() => openHashtag(t.tag)} style={styles.personRow}>
                <View style={styles.tagIcon}>
                  <Text style={styles.tagIconText}>#</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.personName}>#{t.tag}</Text>
                  <Text style={styles.personHandle}>
                    {formatCount(t.count)} publication{t.count > 1 ? 's' : ''}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
              </Pressable>
            ))}
          </>
        )}

        {/* dernières publications (ou celles qui correspondent à la recherche) */}
        {found.length > 0 && (
          <>
            <SectionTitle title={q ? 'Publications' : 'Nouveautés'} icon={q ? 'play' : 'sparkles'} />
            <View style={styles.grid}>
              <View style={{ width: colW, gap: 8 }}>
                {left.map((p, i) => (
                  <VideoCard key={p.id} post={p} w={colW} tall={i % 2 === 0} onPress={() => open(p)} />
                ))}
              </View>
              <View style={{ width: colW, gap: 8 }}>
                {right.map((p, i) => (
                  <VideoCard key={p.id} post={p} w={colW} tall={i % 2 === 1} onPress={() => open(p)} />
                ))}
              </View>
            </View>
          </>
        )}

        {!ready && !q && !lives.length && !trending.length && <ActivityIndicator color={colors.gold} style={{ marginTop: 60 }} />}
        {noResult && <Text style={styles.noResult}>Aucun résultat pour « {raw} »</Text>}
        {nothing && (
          <View style={styles.empty}>
            <LinearGradient colors={goldGradient} style={styles.emptyIcon}>
              <Ionicons name="compass" size={34} color={colors.bg} />
            </LinearGradient>
            <Text style={styles.emptyTitle}>Rien à découvrir pour l’instant</Text>
            <Text style={styles.emptyText}>Publie la première vidéo et lance la communauté Zembo !</Text>
          </View>
        )}
      </ScrollView>

      <VideoViewer posts={viewer?.posts ?? []} start={viewer?.start ?? null} onClose={() => setViewer(null)} />
      <LiveSwiper lives={lives} start={swipeAt} onClose={() => setSwipeAt(null)} />
      <UserProfile target={profileOf} onClose={() => setProfileOf(null)} />
    </View>
  );
}

/** Un live en cours : sa photo de couverture, sinon la photo de l'hôte */
function LiveTile({ live: l, onPress }: { live: OnAirLive; onPress: () => void }) {
  const name = l.pseudo || l.name;
  return (
    <Pressable onPress={onPress} style={styles.liveItem} accessibilityRole="button" accessibilityLabel={`Live de ${name}`}>
      {l.cover ? (
        <Image source={l.cover} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.livePlain]}>
          <Avatar uid={l.uid} name={name} size={66} />
        </View>
      )}
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.85)']} locations={[0.45, 1]} style={StyleSheet.absoluteFill} />
      <View style={styles.liveTop}>
        <LinearGradient colors={goldGradient} style={styles.liveTag}>
          <Text style={styles.liveTagText}>LIVE</Text>
        </LinearGradient>
        <View style={styles.liveEye}>
          <Ionicons name="eye" size={10} color={colors.text} />
          <Text style={styles.liveViewers}>{formatCount(l.viewers)}</Text>
        </View>
      </View>
      <View style={styles.liveFoot}>
        <Text style={styles.liveTitle} numberOfLines={2}>
          {l.title && l.title !== 'Live' ? l.title : labelOf(l)}
        </Text>
        <Text style={styles.liveName} numberOfLines={1}>
          @{name}
        </Text>
      </View>
    </Pressable>
  );
}

function SectionTitle({ title, icon }: { title: string; icon: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={styles.section}>
      <Ionicons name={icon} size={15} color={colors.gold} />
      <Text style={styles.sectionText}>{title}</Text>
    </View>
  );
}

function TagChip({ t, onPress }: { t: TagCount; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.tag}>
      <Text style={styles.tagText}>#{t.tag}</Text>
      <Text style={styles.tagCount}>{formatCount(t.count)}</Text>
    </Pressable>
  );
}

function VideoCard({ post, w, tall, onPress }: { post: Post; w: number; tall: boolean; onPress: () => void }) {
  // légende vide : on montre les hashtags
  const text = post.caption || post.hashtags.map((h) => `#${h}`).join(' ');
  return (
    <Pressable onPress={onPress} style={styles.card}>
      <View>
        <Image
          source={thumbOf(post)}
          style={{ width: w, height: w * (tall ? 1.55 : 1.25), backgroundColor: colors.surface2 }}
          contentFit="cover"
          transition={200}
        />
        <View style={styles.cardKind}>
          <Ionicons name={post.kind === 'photo' ? 'image' : 'play'} size={12} color={colors.white} />
        </View>
      </View>
      <View style={styles.cardBody}>
        {!!text && (
          <Text style={styles.cardCaption} numberOfLines={2}>
            {text}
          </Text>
        )}
        <View style={styles.cardFoot}>
          <Avatar uid={post.uid} name={post.user.handle} size={18} />
          <Text style={styles.cardUser} numberOfLines={1}>
            {post.user.handle}
          </Text>
          <Ionicons name="heart-outline" size={13} color={colors.textDim} />
          <Text style={styles.cardLikes}>{formatCount(post.likes)}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingBottom: 8 },
  search: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: 0 },
  cancel: { color: colors.gold, fontSize: 15, fontWeight: '700' },
  section: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, marginTop: 16, marginBottom: 10 },
  sectionText: { color: colors.text, fontSize: 16, fontWeight: '800' },
  cats: { paddingHorizontal: 12, gap: 8, paddingBottom: 10 },
  cat: { height: 32, borderRadius: 16, paddingHorizontal: 13, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(243,210,122,0.4)' },
  catOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  catText: { color: colors.text, fontSize: 12.5, fontWeight: '800' },
  liveRow: { paddingHorizontal: 12, gap: 10 },
  liveItem: { width: 124, height: 168, borderRadius: 16, overflow: 'hidden', backgroundColor: '#1A1410', borderWidth: 1, borderColor: 'rgba(212,175,55,0.45)' },
  livePlain: { alignItems: 'center', paddingTop: 36, backgroundColor: '#2A1F0C' },
  liveTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 7 },
  liveTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
  liveTagText: { color: colors.bg, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 },
  liveEye: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, height: 18, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.55)' },
  liveViewers: { color: colors.text, fontSize: 10.5, fontWeight: '800' },
  liveFoot: { position: 'absolute', left: 8, right: 8, bottom: 8 },
  liveTitle: { color: '#fff', fontSize: 12.5, fontWeight: '800', lineHeight: 16 },
  liveName: { color: colors.goldLight, fontSize: 11.5, fontWeight: '700', marginTop: 2 },
  tags: { paddingHorizontal: 12, gap: 8 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tagText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  tagCount: { color: colors.gold, fontSize: 11.5, fontWeight: '700' },
  tagIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tagIconText: { color: colors.gold, fontSize: 22, fontWeight: '900' },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 8 },
  personName: { color: colors.text, fontSize: 15, fontWeight: '800' },
  personHandle: { color: colors.textDim, fontSize: 12.5, marginTop: 1 },
  grid: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12 },
  card: { borderRadius: 8, overflow: 'hidden', backgroundColor: colors.surface },
  cardKind: { position: 'absolute', left: 6, bottom: 6, padding: 4, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.45)' },
  cardBody: { padding: 8, gap: 7 },
  cardCaption: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '600' },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cardUser: { flex: 1, color: colors.textDim, fontSize: 11.5 },
  cardLikes: { color: colors.textDim, fontSize: 11.5 },
  noResult: { color: colors.textDim, textAlign: 'center', marginTop: 30, fontSize: 14, paddingHorizontal: 24 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingVertical: 60, gap: 10 },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.textDim, fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
