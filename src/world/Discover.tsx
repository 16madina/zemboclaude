import { memo, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, FlatList, Modal, Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { useSafety, showMenu } from '../lib/safety';
import { DEFAULT_FILTERS, GLOBE, INTENTIONS, LANGUAGES, REGIONS, presence, type Filters, type WorldPerson } from './data';
import { tap, useWorld } from './store';
import { Chip, GoldButton, OutlineButton, PersonBackdrop, WorldTitle, worldBg } from './ui';

// Découverte : une vraie personne à la fois, plein écran. Glisser vers le haut = profil suivant.
// Passer la retire de la liste (30 jours) ; dire Hello aussi (elle passe dans « Envoyés »).

/** Menu « … » d'un profil : signaler ou bloquer */
export function usePersonMenu() {
  const safety = useSafety();
  return (p: WorldPerson, after?: () => void) =>
    showMenu(`@${p.name}`, [
      { label: 'Signaler ce profil', onPress: () => safety.report({ type: 'user', ref: `meet:${p.id}`, uid: p.id, pseudo: p.name }) },
      {
        label: `Bloquer @${p.name}`,
        destructive: true,
        onPress: () => {
          safety.block(p.id, p.name);
          after?.();
        },
      },
    ]);
}

export function WorldDiscover() {
  const insets = useSafeAreaInsets();
  const w = useWorld();
  const menu = usePersonMenu();
  const [height, setHeight] = useState(0);
  const [details, setDetails] = useState<WorldPerson | null>(null);
  const [full, setFull] = useState<WorldPerson | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const list = useRef<FlatList<WorldPerson>>(null);
  const people = w.people;

  const pass = (p: WorldPerson) => {
    setDetails(null);
    w.pass(p.id);
  };
  const hello = async (p: WorldPerson) => {
    setDetails(null);
    const theyAsked = w.pending.some((h) => h.person.id === p.id);
    try {
      await w.sendHello(p.id);
      w.showToast(theyAsked ? `👋 Hello mutuel avec @${p.name} !` : `👋 Hello envoyé à @${p.name}`);
    } catch {
      w.showToast('Le Hello n’est pas parti. Réessaie.');
    }
  };

  const filtered = JSON.stringify(w.filters) !== JSON.stringify(DEFAULT_FILTERS);

  return (
    <View style={styles.root} onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
      {height > 0 && people.length > 0 && (
        <FlatList
          ref={list}
          data={people}
          keyExtractor={(p) => p.id}
          renderItem={({ item }) => (
            <Card
              p={item}
              h={height}
              top={insets.top}
              onDetails={() => setDetails(item)}
              onFull={() => setFull(item)}
              onMenu={() => menu(item)}
              onPass={() => pass(item)}
              onHello={() => void hello(item)}
            />
          )}
          pagingEnabled
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
          onMomentumScrollEnd={() => setDetails(null)}
          windowSize={3}
          initialNumToRender={2}
        />
      )}
      {height > 0 && people.length === 0 && (
        <Empty
          top={insets.top}
          loading={w.peopleLoading}
          passed={w.passedCount}
          filtered={filtered}
          onRefresh={w.refreshPeople}
          onPassed={() => {
            void w.clearPassed();
            w.showToast('Les profils passés reviennent');
          }}
          onFilters={() => setFiltersOpen(true)}
        />
      )}

      {/* en-tête */}
      <View style={[styles.header, { paddingTop: insets.top + 4 }]} pointerEvents="box-none">
        <RoundIcon icon="options" label={filtered ? 'Filtres •' : 'Filtres'} onPress={() => setFiltersOpen(true)} />
        <WorldTitle size={19} />
        <RoundIcon
          icon="refresh"
          label="Actualiser"
          onPress={() => {
            w.refreshPeople();
            list.current?.scrollToOffset({ offset: 0, animated: false });
          }}
        />
      </View>

      <DetailsPanel p={details} onClose={() => setDetails(null)} />

      <FullProfile
        p={full}
        onClose={() => setFull(null)}
        onMenu={(p) => menu(p, () => setFull(null))}
        onPass={(p) => {
          setFull(null);
          pass(p);
        }}
        onHello={(p) => {
          setFull(null);
          void hello(p);
        }}
      />

      <FiltersSheet
        visible={filtersOpen}
        value={w.filters}
        myCountry={w.profile.country}
        onClose={() => setFiltersOpen(false)}
        onApply={(f) => {
          setFiltersOpen(false);
          w.setFilters(f);
          list.current?.scrollToOffset({ offset: 0, animated: false });
        }}
      />
    </View>
  );
}

function Empty({
  top,
  loading,
  passed,
  filtered,
  onRefresh,
  onPassed,
  onFilters,
}: {
  top: number;
  loading: boolean;
  passed: number;
  filtered: boolean;
  onRefresh: () => void;
  onPassed: () => void;
  onFilters: () => void;
}) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 9000, useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [spin]);
  return (
    <View style={[styles.empty, { paddingTop: top + 90 }]}>
      <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
        <Image source={GLOBE} style={{ width: 150, height: 150 }} contentFit="contain" />
      </Animated.View>
      {loading ? (
        <ActivityIndicator color={colors.gold} style={{ marginTop: 24 }} />
      ) : (
        <>
          <Text style={styles.emptyTitle}>{filtered ? 'Personne avec ces filtres' : 'Tu as fait le tour du monde !'}</Text>
          <Text style={styles.emptyText}>
            {filtered
              ? 'Élargis tes filtres pour voir plus de monde.'
              : 'Il n’y a pas de nouveau profil pour l’instant. Zembo Meet vient d’ouvrir : de nouvelles personnes arrivent chaque jour.'}
          </Text>
          <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 24 }}>
            {filtered && <GoldButton label="Changer les filtres" onPress={onFilters} />}
            <GoldButton
              label="Inviter des amis"
              onPress={() =>
                void Share.share({
                  message: 'Rejoins-moi sur Zembo Meet : des rencontres dans le monde entier, un Hello à la fois 🌍 https://zembo-claude.web.app',
                })
              }
            />
            <OutlineButton label="Actualiser" onPress={onRefresh} />
            {passed > 0 && <OutlineButton label={`Revoir les profils passés (${passed})`} onPress={onPassed} />}
          </View>
        </>
      )}
    </View>
  );
}

const Card = memo(function Card({
  p,
  h,
  top,
  onDetails,
  onFull,
  onMenu,
  onPass,
  onHello,
}: {
  p: WorldPerson;
  h: number;
  top: number;
  onDetails: () => void;
  onFull: () => void;
  onMenu: () => void;
  onPass: () => void;
  onHello: () => void;
}) {
  const status = presence(p);
  return (
    <View style={{ height: h, backgroundColor: worldBg }}>
      <PersonBackdrop photo={p.photo} />
      <LinearGradient colors={['rgba(0,0,0,0.65)', 'transparent']} style={[styles.shade, { top: 0, height: 200 }]} />
      <LinearGradient colors={['transparent', 'rgba(8,6,3,0.55)', 'rgba(8,6,3,0.96)']} style={[styles.shade, { bottom: 0, height: h * 0.5 }]} />

      {/* vignette « Voir le profil » */}
      <Pressable
        onPress={() => {
          tap();
          onFull();
        }}
        style={[styles.thumbWrap, { top: top + 74 }]}
      >
        <View style={styles.thumbRing}>
          <Image source={p.moments[0] ?? p.photo} style={styles.thumb} />
          <View style={styles.thumbEye}>
            <Ionicons name="eye" size={16} color={colors.white} />
          </View>
        </View>
        <Text style={styles.thumbText}>Voir le profil</Text>
      </Pressable>
      <Pressable
        onPress={() => {
          tap();
          onMenu();
        }}
        hitSlop={10}
        style={[styles.menuBtn, { top: top + 186 }]}
      >
        <Ionicons name="ellipsis-horizontal" size={18} color={colors.text} />
      </Pressable>

      {/* l'essentiel */}
      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={1}>
          @{p.name}
          {p.age !== null ? `, ${p.age}` : ''}
        </Text>
        <Text style={styles.place}>
          📍 {p.flag} {[p.city, p.country].filter(Boolean).join(', ')}
        </Text>
        <View style={styles.tags}>
          {!!p.intent && (
            <View style={styles.intent}>
              <Text style={styles.intentText}>{p.intent}</Text>
            </View>
          )}
          {!!status && (
            <View style={styles.online}>
              {p.online && <View style={styles.onlineDot} />}
              <Text style={styles.onlineText}>{status}</Text>
            </View>
          )}
        </View>
        <Pressable
          onPress={() => {
            tap();
            onDetails();
          }}
          style={styles.more}
          hitSlop={8}
        >
          <Text style={styles.moreText}>Voir plus</Text>
          <Ionicons name="chevron-down" size={14} color={colors.gold} />
        </Pressable>
        <Actions onPass={onPass} onHello={onHello} />
      </View>
    </View>
  );
});

const PASS_ICON = require('../../assets/world/pass.png');
const HELLO_ICON = require('../../assets/world/hello.png');

function Actions({ onPass, onHello }: { onPass: () => void; onHello: () => void }) {
  return (
    <View style={styles.actions}>
      <Action label="Passer" hint="Au prochain profil" onPress={onPass}>
        <Image source={PASS_ICON} style={styles.coin} contentFit="contain" />
      </Action>
      <Action label="Dire Hello" hint="Si c’est mutuel : 60 s en vidéo" onPress={onHello} gold>
        <View style={styles.coinGlow}>
          <Image source={HELLO_ICON} style={styles.coin} contentFit="contain" />
        </View>
      </Action>
    </View>
  );
}

function Action({ label, hint, onPress, gold, children }: { label: string; hint: string; onPress: () => void; gold?: boolean; children: React.ReactNode }) {
  const s = useRef(new Animated.Value(1)).current;
  const bounce = (to: number) => Animated.spring(s, { toValue: to, useNativeDriver: true, speed: 40, bounciness: 10 }).start();
  return (
    <Pressable
      onPressIn={() => bounce(0.88)}
      onPressOut={() => bounce(1)}
      onPress={() => {
        tap();
        onPress();
      }}
      style={styles.actionWrap}
    >
      <Animated.View style={{ transform: [{ scale: s }] }}>{children}</Animated.View>
      <Text style={[styles.actionLabel, gold && { color: colors.gold }]}>{label}</Text>
      <Text style={styles.actionHint}>{hint}</Text>
    </Pressable>
  );
}

function RoundIcon({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={{ alignItems: 'center', width: 64 }}
    >
      <View style={styles.round}>
        <Ionicons name={icon} size={18} color={colors.gold} />
      </View>
      <Text style={styles.roundLabel}>{label}</Text>
    </Pressable>
  );
}

function AnswerCard({ icon, label, value }: { icon: string; label: string; value: string }) {
  if (!value.trim()) return null;
  return (
    <View style={styles.answer}>
      <Text style={styles.answerLabel}>
        {icon} {label}
      </Text>
      <Text style={styles.answerValue}>{value}</Text>
    </View>
  );
}

export function Answers({ p }: { p: WorldPerson }) {
  return (
    <View style={{ gap: 8 }}>
      <AnswerCard icon="✈️" label="Mon dimanche parfait ?" value={p.sunday} />
      <AnswerCard icon="🧡" label="Mon plus gros red flag ?" value={p.redFlag} />
      <AnswerCard icon="🌐" label="Si je pouvais partir demain ?" value={p.travel} />
    </View>
  );
}

// Panneau « World Card » qui monte depuis le bas
function DetailsPanel({ p, onClose }: { p: WorldPerson | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!p} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1 }} onPress={onClose} />
      {p && (
        <View style={[styles.panel, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.grabber} />
          <View style={styles.panelHead}>
            <Text style={styles.panelTitle}>@{p.name} · sa World Card</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
              <Ionicons name="close" size={16} color={colors.text} />
            </Pressable>
          </View>
          {!!p.quote && <Text style={styles.quote}>« {p.quote} »</Text>}
          {p.interests.length > 0 && (
            <View style={styles.chips}>
              {p.interests.map((it) => (
                <Chip key={it} label={it} />
              ))}
            </View>
          )}
          <View style={{ height: 8 }} />
          <Answers p={p} />
        </View>
      )}
    </Modal>
  );
}

// Profil complet (galerie + réponses + actions)
export function FullProfile({
  p,
  onClose,
  onMenu,
  onPass,
  onHello,
}: {
  p: WorldPerson | null;
  onClose: () => void;
  onMenu: (p: WorldPerson) => void;
  onPass?: (p: WorldPerson) => void;
  onHello?: (p: WorldPerson) => void;
}) {
  return (
    <Modal visible={!!p} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>{p && <FullProfileBody p={p} onClose={onClose} onMenu={onMenu} onPass={onPass} onHello={onHello} />}</SafeAreaProvider>
    </Modal>
  );
}

function FullProfileBody({
  p,
  onClose,
  onMenu,
  onPass,
  onHello,
}: {
  p: WorldPerson;
  onClose: () => void;
  onMenu: (p: WorldPerson) => void;
  onPass?: (p: WorldPerson) => void;
  onHello?: (p: WorldPerson) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const photos = [p.photo, ...p.moments].filter(Boolean);
  const status = presence(p);
  return (
    <View style={{ flex: 1, backgroundColor: worldBg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
        <View>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
          >
            {photos.map((src, i) => (
              <Image key={i} source={src} style={{ width, height: width * 1.25 }} contentFit="cover" />
            ))}
          </ScrollView>
          <View style={[styles.pager, { top: insets.top + 10 }]}>
            {photos.map((_, i) => (
              <View key={i} style={[styles.pagerBar, i === page && { backgroundColor: colors.gold }]} />
            ))}
          </View>
          <LinearGradient colors={['transparent', worldBg]} style={[styles.shade, { bottom: 0, height: 120 }]} />
        </View>
        <View style={{ paddingHorizontal: 18, marginTop: -30 }}>
          <Text style={styles.name}>
            @{p.name}
            {p.age !== null ? `, ${p.age}` : ''}
          </Text>
          <Text style={styles.place}>
            📍 {p.flag} {[p.city, p.country].filter(Boolean).join(', ')}
          </Text>
          <View style={styles.tags}>
            {!!p.intent && (
              <View style={styles.intent}>
                <Text style={styles.intentText}>{p.intent}</Text>
              </View>
            )}
            {!!status && (
              <View style={styles.online}>
                {p.online && <View style={styles.onlineDot} />}
                <Text style={styles.onlineText}>{status}</Text>
              </View>
            )}
          </View>
          {!!p.quote && <Text style={[styles.quote, { marginTop: 18 }]}>« {p.quote} »</Text>}
          {p.interests.length > 0 && (
            <>
              <Text style={styles.section}>LANGUES</Text>
              <View style={styles.chips}>
                {p.interests.map((it) => (
                  <Chip key={it} label={it} />
                ))}
              </View>
            </>
          )}
          <Text style={styles.section}>SES RÉPONSES WORLD CARD</Text>
          <View style={{ height: 10 }} />
          <Answers p={p} />
        </View>
      </ScrollView>
      {onPass && onHello && (
        <View style={[styles.fullActions, { paddingBottom: insets.bottom + 6 }]}>
          <Actions onPass={() => onPass(p)} onHello={() => onHello(p)} />
        </View>
      )}
      <Pressable onPress={onClose} hitSlop={10} style={[styles.fullBack, { top: insets.top + 24 }]}>
        <Ionicons name="chevron-back" size={22} color={colors.white} />
      </Pressable>
      <Pressable onPress={() => onMenu(p)} hitSlop={10} style={[styles.fullBack, { top: insets.top + 24, left: undefined, right: 12 }]}>
        <Ionicons name="ellipsis-horizontal" size={20} color={colors.white} />
      </Pressable>
    </View>
  );
}

const GENDERS: [Filters['gender'], string][] = [
  ['tous', 'Tout le monde'],
  ['femme', 'Femmes'],
  ['homme', 'Hommes'],
  ['autre', 'Autres'],
];
const AGES: [Filters['age'], string][] = [
  ['tous', 'Tous âges'],
  ['18-24', '18–24'],
  ['25-35', '25–35'],
  ['36-45', '36–45'],
  ['46+', '46+'],
];

function FiltersSheet({
  visible,
  value,
  myCountry,
  onClose,
  onApply,
}: {
  visible: boolean;
  value: Filters;
  myCountry: string;
  onClose: () => void;
  onApply: (f: Filters) => void;
}) {
  const insets = useSafeAreaInsets();
  const [f, setF] = useState<Filters>(value);
  useEffect(() => {
    if (visible) setF(value);
  }, [visible, value]);
  const set = (patch: Partial<Filters>) => setF((x) => ({ ...x, ...patch }));
  const zones: [Filters['zone'], string][] = [
    ['monde', 'Monde entier'],
    ...(myCountry ? [['pays', `Mon pays (${myCountry})`] as [Filters['zone'], string]] : []),
    ...REGIONS.map((r) => [r, r] as [Filters['zone'], string]),
  ];
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} />
      <View style={[styles.panel, { paddingBottom: insets.bottom + 16, maxHeight: '85%' }]}>
        <View style={styles.grabber} />
        <Text style={[styles.panelTitle, { marginBottom: 4 }]}>Filtres du voyage</Text>
        <ScrollView showsVerticalScrollIndicator={false}>
          <Text style={styles.section}>JE VEUX VOIR</Text>
          <View style={styles.chips}>
            {GENDERS.map(([k, l]) => (
              <Chip key={k} label={l} on={f.gender === k} onPress={() => set({ gender: k })} />
            ))}
          </View>
          <Text style={styles.section}>ÂGE</Text>
          <View style={styles.chips}>
            {AGES.map(([k, l]) => (
              <Chip key={k} label={l} on={f.age === k} onPress={() => set({ age: k })} />
            ))}
          </View>
          <Text style={styles.section}>ZONE</Text>
          <View style={styles.chips}>
            {zones.map(([k, l]) => (
              <Chip key={k} label={l} on={f.zone === k} onPress={() => set({ zone: k })} />
            ))}
          </View>
          <Text style={styles.section}>LANGUE</Text>
          <View style={styles.chips}>
            {['toutes', ...LANGUAGES].map((k) => (
              <Chip key={k} label={k === 'toutes' ? 'Toutes' : k} on={f.language === k} onPress={() => set({ language: k })} />
            ))}
          </View>
          <Text style={styles.section}>INTENTION</Text>
          <View style={styles.chips}>
            {INTENTIONS.map((i) => (
              <Chip key={i.key} label={`${i.icon} ${i.label}`} on={f.intention === i.key} onPress={() => set({ intention: i.key })} />
            ))}
          </View>
        </ScrollView>
        <GoldButton label="Voir les profils" onPress={() => onApply(f)} style={{ marginTop: 14 }} />
        <Pressable onPress={() => setF(DEFAULT_FILTERS)} style={{ alignSelf: 'center', marginTop: 12 }} hitSlop={8}>
          <Text style={{ color: colors.textDim, fontSize: 13, fontWeight: '700' }}>Tout réinitialiser</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: worldBg },
  empty: { flex: 1, alignItems: 'center', paddingHorizontal: 26 },
  emptyTitle: { color: colors.text, fontSize: 22, fontWeight: '900', textAlign: 'center', marginTop: 20 },
  emptyText: { color: colors.textDim, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 8 },
  menuBtn: {
    position: 'absolute',
    right: 30,
    width: 38,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shade: { position: 'absolute', left: 0, right: 0 },
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  round: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.4)',
  },
  roundLabel: { color: colors.text, fontSize: 10.5, fontWeight: '700', marginTop: 3, textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 3 },
  thumbWrap: { position: 'absolute', right: 14, alignItems: 'center' },
  thumbRing: { padding: 2, borderRadius: 16, backgroundColor: colors.gold },
  thumb: { width: 62, height: 80, borderRadius: 14 },
  thumbEye: {
    position: 'absolute',
    alignSelf: 'center',
    top: 30,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbText: {
    color: colors.text,
    fontSize: 10.5,
    fontWeight: '800',
    marginTop: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  dots: { position: 'absolute', right: 10, gap: 6, alignItems: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)' },
  dotOn: { width: 6, height: 16, borderRadius: 3 },
  distance: {
    position: 'absolute',
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.3)',
  },
  distanceText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  info: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 18, paddingBottom: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: colors.white, fontSize: 30, fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 6 },
  place: { color: 'rgba(247,241,225,0.9)', fontSize: 13.5, fontWeight: '600', marginTop: 3 },
  tags: { flexDirection: 'row', gap: 8, marginTop: 10 },
  intent: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(212,175,55,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.5)',
  },
  intentText: { color: colors.goldLight, fontSize: 12.5, fontWeight: '800' },
  online: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  onlineDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#3CCB6C' },
  onlineText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  more: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 10, alignSelf: 'flex-start' },
  moreText: { color: colors.gold, fontSize: 13, fontWeight: '800' },
  actions: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-start', marginTop: 14 },
  actionWrap: { alignItems: 'center', width: 150 },
  action: { width: 56, height: 56, margin: 1, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  coin: { width: 58, height: 58 },
  coinGlow: { borderRadius: 29, shadowColor: colors.gold, shadowOpacity: 0.55, shadowRadius: 14, shadowOffset: { width: 0, height: 0 } },
  actionGold: { backgroundColor: 'rgba(0,0,0,0.5)', borderWidth: 1.5, borderColor: colors.gold },
  actionLabel: { color: colors.text, fontSize: 12.5, fontWeight: '800', marginTop: 6 },
  actionHint: { color: colors.textFaint, fontSize: 10.5, marginTop: 1 },
  panel: {
    backgroundColor: '#14100A',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
    paddingHorizontal: 18,
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginTop: 8, marginBottom: 10 },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  panelTitle: { color: colors.gold, fontSize: 16, fontWeight: '900' },
  close: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  quote: { color: colors.text, fontSize: 15, fontStyle: 'italic', lineHeight: 21, marginTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginVertical: 12 },
  answer: { padding: 13, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: 'rgba(212,175,55,0.18)' },
  answerLabel: { color: colors.gold, fontSize: 12, fontWeight: '800' },
  answerValue: { color: colors.text, fontSize: 14, marginTop: 4 },
  section: { color: colors.textDim, fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8, marginTop: 18 },
  pager: { position: 'absolute', left: 50, right: 14, flexDirection: 'row', gap: 4 },
  pagerBar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.4)' },
  fullActions: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(212,175,55,0.25)', backgroundColor: worldBg, paddingBottom: 6 },
  fullBack: {
    position: 'absolute',
    left: 12,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
