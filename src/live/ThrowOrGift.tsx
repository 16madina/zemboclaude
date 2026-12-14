import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ThrowGrid } from '../games/GameThrows';
import { STORE } from '../lib/edition';
import { tap } from '../talk/LiveKit';
import { colors } from '../theme';
import { Balance, GiftPanel } from './GiftDrawer';

// Toucher la photo de quelqu'un dans un live (maquette de Madina) : à côté du solde, deux onglets.
// « Lancer » d'abord (tomate, œuf, âne… : gratuit, ça part tout de suite), puis « Cadeaux ».
// Le même bloc dans la fiche d'un joueur, à la Table, au Micro Ouvert et au Mic d'Or.

type Tab = 'throw' | 'gift';

export function ThrowOrGift({ name, onThrow, gifts: open = true }: { name: string; onThrow?: (kind: string) => void; /** l'hôte a coupé les cadeaux */ gifts?: boolean }) {
  const gifts = open && !STORE;
  const [tab, setTab] = useState<Tab>(onThrow ? 'throw' : 'gift');
  const tabs: { id: Tab; label: string }[] = [...(onThrow ? [{ id: 'throw' as const, label: '🍅 Lancer' }] : []), ...(gifts ? [{ id: 'gift' as const, label: '🎁 Cadeaux' }] : [])];
  if (!tabs.length) return null;
  return (
    <>
      {/* un seul choix : pas d'onglets */}
      {tabs.length > 1 && (
      <View style={styles.top}>
        {gifts && <Balance />}
        <View style={styles.tabs} accessibilityRole="tablist">
          {tabs.map((t) => {
            const on = t.id === tab;
            return (
              <Pressable key={t.id} onPress={() => (tap(), setTab(t.id))} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      )}
      {tab === 'throw' && onThrow ? <ThrowGrid name={name} onThrow={onThrow} bare={tabs.length > 1} /> : <GiftPanel />}
    </>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  tabs: { flex: 1, flexDirection: 'row', height: 36, padding: 3, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.07)' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 15 },
  tabOn: { backgroundColor: colors.gold },
  label: { color: 'rgba(255,255,255,0.75)', fontSize: 13.5, fontWeight: '800' },
  labelOn: { color: '#1D1405' },
});
