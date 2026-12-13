import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient, textShadow } from '../theme';

export type FeedTab = 'foryou' | 'following' | 'games' | 'explore';

const TABS: { key: FeedTab; label: string; dot?: boolean }[] = [
  { key: 'foryou', label: 'Pour toi' },
  { key: 'following', label: 'Suivis', dot: true },
  { key: 'games', label: 'Zembo Game' },
  { key: 'explore', label: 'Explorer' },
];

// Barre du haut posée sur la vidéo : LIVE · onglets · recherche
export function TopTabs({ value, onChange, onLive, onSearch }: { value: FeedTab; onChange: (t: FeedTab) => void; onLive: () => void; onSearch?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 4 }]} pointerEvents="box-none">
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
  side: { width: 36, alignItems: 'flex-start', justifyContent: 'center' },
  liveTag: {
    position: 'absolute',
    bottom: -4,
    left: 3,
    paddingHorizontal: 3,
    borderRadius: 3,
  },
  liveTagText: { color: colors.bg, fontSize: 8, fontWeight: '900', letterSpacing: 0.4 },
  tabs: { flexGrow: 1, flexDirection: 'row', justifyContent: 'center', gap: 13, paddingHorizontal: 6 },
  tab: { alignItems: 'center', paddingTop: 4 },
  tabText: { color: 'rgba(255,255,255,0.65)', fontSize: 15, fontWeight: '600', ...textShadow },
  tabTextActive: { color: colors.white, fontWeight: '800' },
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
