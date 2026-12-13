import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tap } from '../talk/LiveKit';
import { colors } from '../theme';

/** Un tiroir qui glisse depuis la droite, sur toute la hauteur ; toucher le live à gauche le referme */
export function SideDrawer({ open, onClose, title, subtitle, children }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const w = Math.min(380, Math.round(width * 0.84));
  const [v] = useState(() => new Animated.Value(0));
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useEffect(() => {
    Animated.timing(v, { toValue: open ? 1 : 0, duration: open ? 280 : 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(({ finished }) => finished && !open && setShown(false));
  }, [open, v]);
  if (!shown) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 40 }]} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.5)', opacity: v }]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Fermer" />
      </Animated.View>
      <Animated.View
        style={[styles.drawer, { width: w, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 8, transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [w, 0] }) }] }]}
      >
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{title}</Text>
            {!!subtitle && <Text style={styles.sub}>{subtitle}</Text>}
          </View>
          <Pressable onPress={() => (tap(), onClose())} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Fermer">
            <Ionicons name="close" size={18} color={colors.text} />
          </Pressable>
        </View>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  drawer: { position: 'absolute', right: 0, top: 0, bottom: 0, paddingHorizontal: 14, backgroundColor: '#15100A', borderLeftWidth: 1, borderLeftColor: 'rgba(212,175,55,0.5)', borderTopLeftRadius: 24, borderBottomLeftRadius: 24 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  title: { color: colors.text, fontSize: 20, fontWeight: '900' },
  sub: { color: colors.textDim, fontSize: 13, marginTop: 2 },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
});
