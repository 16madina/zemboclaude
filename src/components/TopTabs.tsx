import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient, textShadow } from '../theme';

export type FeedTab = 'foryou' | 'following' | 'games' | 'table';

/**
 * De gauche à droite à l'écran. « Pour toi » est tout à droite, c'est là qu'on commence ; on glisse ensuite vers la gauche :
 * Suivis, Z Game, Table (décision de Madina).
 */
export const TABS: { key: FeedTab; label: string; dot?: boolean }[] = [
  { key: 'table', label: 'Table' },
  { key: 'games', label: 'Z Game' },
  { key: 'following', label: 'Suivis', dot: true },
  { key: 'foryou', label: 'Pour toi' },
];
export const placeOf = (t: FeedTab) => TABS.findIndex((x) => x.key === t);

// Barre du haut posée sur la vidéo : LIVE · onglets · recherche
export function TopTabs({ value, onChange, onLive, onSearch }: { value: FeedTab; onChange: (t: FeedTab) => void; onLive: () => void; onSearch?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 4 }]} pointerEvents="box-none">
      {/* un voile sombre derrière : les onglets se lisent aussi sur une vidéo claire */}
      <LinearGradient colors={['rgba(0,0,0,0.6)', 'rgba(0,0,0,0.38)', 'transparent']} style={[styles.shade, { height: insets.top + 84 }]} pointerEvents="none" />
      <Pressable onPress={onLive} style={styles.side} hitSlop={10}>
        <Ionicons name="tv-outline" size={26} color={colors.white} style={textShadow} />
        <LinearGradient colors={goldGradient} style={styles.liveTag}>
          <Text style={styles.liveTagText}>LIVE</Text>
        </LinearGradient>
      </Pressable>

      {/* petit téléphone ou grands caractères : les onglets glissent */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={styles.tabs}>
        {TABS.map((t) => {
          const active = t.key === value;
          return (
            <Pressable key={t.key} onPress={() => onChange(t.key)} style={styles.tab} hitSlop={6}>
              <View>
                <Text numberOfLines={1} style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
                {t.dot && !active && <View style={styles.dot} />}
              </View>
              <View style={[styles.underline, !active && { opacity: 0 }]} />
            </Pressable>
          );
        })}
      </ScrollView>

      <Pressable onPress={onSearch} style={[styles.side, { alignItems: 'flex-end' }]} hitSlop={10} accessibilityLabel="Rechercher">
        <Ionicons name="search" size={26} color={colors.white} style={textShadow} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  shade: { position: 'absolute', top: 0, left: 0, right: 0 },
  side: { width: 36, alignItems: 'flex-start', justifyContent: 'center' },
  liveTag: {
    position: 'absolute',
    bottom: -4,
    left: 3,
    paddingHorizontal: 3,
    borderRadius: 3,
  },
  liveTagText: { color: colors.bg, fontSize: 8, fontWeight: '900', letterSpacing: 0.4 },
  tabs: { flexGrow: 1, flexDirection: 'row', justifyContent: 'center', gap: 18, paddingHorizontal: 6 },
  tab: { alignItems: 'center', paddingTop: 4 },
  tabText: { color: 'rgba(255,255,255,0.95)', fontSize: 15.5, fontWeight: '700', ...textShadow },
  // l'onglet en cours est doré : on voit tout de suite où on est, et qu'il y en a d'autres à côté
  tabTextActive: { color: colors.goldLight, fontWeight: '900' },
  dot: {
    position: 'absolute',
    top: 2,
    right: -8,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.gold,
  },
  underline: { marginTop: 6, width: 28, height: 3, borderRadius: 2, backgroundColor: colors.gold },
});
