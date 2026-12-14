import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, View, type ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Avatar, usePublicProfile } from '../../lib/profiles';
import { tap } from '../../talk/LiveKit';
import type { MciName } from './api';

// Les briques de la modération (maquette de Madina) : fond noir profond, or champagne, panneaux de verre, icônes au trait.
// Le rouge est réservé aux actions qui punissent ou effacent, le vert à la présence.

export const M = {
  bg: '#0D0D0F',
  gold: '#D9B85D',
  goldLight: '#F0D58A',
  ink: '#1A1406',
  text: '#F5F3EE',
  dim: 'rgba(245,243,238,0.66)',
  faint: 'rgba(245,243,238,0.4)',
  glass: 'rgba(255,255,255,0.06)',
  line: 'rgba(255,255,255,0.1)',
  goldLine: 'rgba(217,184,93,0.45)',
  red: '#FF6B61',
  green: '#4ED07F',
};
const GRADIENT = ['#F0D58A', '#D9B85D', '#B8913A'] as const;

export function Glass({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.glass, style]}>{children}</View>;
}

export function Row({ icon, label, sub, right, red, on, badge, onPress }: { icon?: MciName; label: string; sub?: string; right?: ReactNode; red?: boolean; on?: boolean; /** nombre en attente */ badge?: number; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress && (() => (tap(), onPress()))} disabled={!onPress} style={({ pressed }) => [styles.row, on && styles.rowOn, pressed && { opacity: 0.6 }]} accessibilityRole={onPress ? 'button' : undefined}>
      {icon && <MaterialCommunityIcons name={icon} size={23} color={red ? M.red : M.gold} />}
      <View style={{ flex: 1 }}>
        <Text style={[styles.label, red && { color: M.red }]}>{label}</Text>
        {!!sub && <Text style={styles.sub}>{sub}</Text>}
      </View>
      {!!badge && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      )}
      {right}
    </Pressable>
  );
}
export const Chevron = () => <MaterialCommunityIcons name="chevron-right" size={22} color={M.dim} />;

/** Un interrupteur doré */
export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Switch
      value={value}
      onValueChange={(v) => (tap(), onChange(v))}
      trackColor={{ true: M.gold, false: 'rgba(255,255,255,0.22)' }}
      thumbColor="#fff"
      ios_backgroundColor="rgba(255,255,255,0.22)"
      style={{ alignSelf: 'center', transform: [{ scale: 0.85 }] }}
      accessibilityLabel={label}
    />
  );
}
export function Choice({ icon, label, on, right, onPress }: { icon?: MciName; label: string; on: boolean; right?: ReactNode; onPress: () => void }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} style={[styles.choice, on && styles.choiceOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
      <MaterialCommunityIcons name={on ? 'radiobox-marked' : 'radiobox-blank'} size={22} color={on ? M.gold : M.dim} />
      {icon && <MaterialCommunityIcons name={icon} size={20} color={M.gold} />}
      <Text style={[styles.label, { flex: 1 }]}>{label}</Text>
      {right}
    </Pressable>
  );
}

export function Gold({ icon, label, busy, red, outline, onPress }: { icon?: MciName; label: string; busy?: boolean; red?: boolean; outline?: boolean; onPress: () => void }) {
  const ink = outline ? M.goldLight : red ? '#fff' : M.ink;
  const inside = busy ? (
    <ActivityIndicator color={ink} />
  ) : (
    <>
      {icon && <MaterialCommunityIcons name={icon} size={20} color={ink} />}
      <Text style={[styles.goldText, { color: ink }]}>{label}</Text>
    </>
  );
  return (
    <Pressable onPress={() => (tap(), onPress())} disabled={busy} accessibilityRole="button" style={({ pressed }) => pressed && { transform: [{ scale: 0.985 }] }}>
      {outline ? (
        <View style={[styles.gold, styles.outline]}>{inside}</View>
      ) : red ? (
        <View style={[styles.gold, { backgroundColor: '#C93A31' }]}>{inside}</View>
      ) : (
        <LinearGradient colors={GRADIENT} style={styles.gold}>
          {inside}
        </LinearGradient>
      )}
    </Pressable>
  );
}
export function Quiet({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} style={styles.quiet} accessibilityRole="button">
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; n?: number }[]; value: T; onChange: (t: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.tabs}>
      {tabs.map((t) => {
        const on = t.id === value;
        return (
          <Pressable key={t.id} onPress={() => (tap(), onChange(t.id))} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
            <Text style={[styles.tabText, on && { color: M.ink }]}>
              {t.label}
              {t.n ? ` (${t.n})` : ''}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Photo, nom et @pseudo d'une personne ; `note` : une ligne à la place du pseudo */
export function Person({ uid, name, size = 46, note, right, onPress }: { uid: string; name: string; size?: number; note?: ReactNode; right?: ReactNode; onPress?: () => void }) {
  const p = usePublicProfile(uid);
  const pseudo = p?.pseudo || name;
  return (
    <Pressable onPress={onPress && (() => (tap(), onPress()))} disabled={!onPress} style={styles.person} accessibilityRole={onPress ? 'button' : undefined}>
      <View style={[styles.ring, { borderRadius: size }]}>
        <Avatar uid={uid} name={pseudo || '?'} size={size} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.name, size > 60 && { fontSize: 20 }]} numberOfLines={1}>
          {p?.name || pseudo}
        </Text>
        {typeof note === 'string' || note === undefined ? (
          <Text style={styles.sub} numberOfLines={2}>
            {note ?? `@${pseudo}`}
          </Text>
        ) : (
          note
        )}
      </View>
      {right}
    </Pressable>
  );
}

export const Head = ({ children }: { children: string }) => <Text style={styles.head}>{children}</Text>;
export const Empty = ({ children }: { children: string }) => <Text style={styles.empty}>{children}</Text>;

/** Pastilles à choix unique (motif) */
export function Chips({ list, value, onChange }: { list: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={styles.chips}>
      {list.map((c) => {
        const on = c === value;
        return (
          <Pressable key={c} onPress={() => (tap(), onChange(on ? '' : c))} style={[styles.chip, on && styles.tabOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
            <Text style={[styles.tabText, on && { color: M.ink }]}>{c}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
/** Une action qui attend le serveur : le bouton tourne, et l'écran reste en place si c'est refusé */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await f();
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

const styles = StyleSheet.create({
  glass: { borderRadius: 16, backgroundColor: M.glass, borderWidth: 1, borderColor: M.line, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 50, paddingHorizontal: 14, paddingVertical: 8 },
  rowOn: { backgroundColor: 'rgba(217,184,93,0.12)' },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: M.gold, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: M.ink, fontSize: 12, fontWeight: '900' },
  label: { color: M.text, fontSize: 14.5, fontWeight: '700' },
  sub: { color: M.dim, fontSize: 12.5, lineHeight: 17 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: M.line, backgroundColor: M.glass },
  choiceOn: { borderColor: M.gold, backgroundColor: 'rgba(217,184,93,0.12)' },
  gold: { height: 48, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 12 },
  outline: { borderWidth: 1.5, borderColor: M.gold },
  goldText: { fontSize: 15.5, fontWeight: '800' },
  quiet: { height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: M.glass, borderWidth: 1, borderColor: M.line },
  tabs: { gap: 6, paddingVertical: 4 },
  tab: { height: 36, paddingHorizontal: 10, borderRadius: 12, justifyContent: 'center', backgroundColor: M.glass, borderWidth: 1, borderColor: M.line },
  tabOn: { backgroundColor: M.gold, borderColor: M.gold },
  tabText: { color: M.text, fontSize: 12.5, fontWeight: '700' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 12 },
  ring: { padding: 2, borderWidth: 1.5, borderColor: M.gold },
  name: { color: M.text, fontSize: 15.5, fontWeight: '800' },
  head: { color: M.text, fontSize: 14, fontWeight: '800', marginTop: 4 },
  empty: { color: M.dim, fontSize: 13.5, textAlign: 'center', lineHeight: 19, paddingVertical: 22, paddingHorizontal: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { height: 34, paddingHorizontal: 13, borderRadius: 11, justifyContent: 'center', backgroundColor: M.glass, borderWidth: 1, borderColor: M.line },
});
