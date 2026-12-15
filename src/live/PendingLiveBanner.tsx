import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';

// Mon live est encore à l'antenne alors que je n'y suis plus (batterie, réseau, app quittée) :
// en haut de l'accueil, « Ton live est en cours » avec « Reprendre ». Mes spectateurs voient « Ton hôte revient bientôt ».

export function PendingLiveBanner({ onResume, onEnd }: { onResume: () => void; onEnd: () => void }) {
  const insets = useSafeAreaInsets();
  const [beat] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(beat, { toValue: 0.3, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(beat, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [beat]);
  return (
    <View style={[styles.wrap, { top: insets.top + 54 }]} pointerEvents="box-none">
      <Pressable onPress={onResume} style={styles.card} accessibilityRole="button" accessibilityLabel="Reprendre mon live">
        <Animated.View style={[styles.dot, { opacity: beat }]} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Ton live est en cours</Text>
          <Text style={styles.sub}>Tes spectateurs t’attendent</Text>
        </View>
        <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.btn}>
          <Text style={styles.btnText}>Reprendre</Text>
        </LinearGradient>
        <Pressable onPress={onEnd} hitSlop={10} accessibilityRole="button" accessibilityLabel="Terminer mon live">
          <Ionicons name="close" size={20} color="rgba(255,255,255,0.75)" />
        </Pressable>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 50 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingLeft: 14, paddingRight: 10, borderRadius: 18, backgroundColor: 'rgba(20,15,8,0.92)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.45)' },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.gold },
  title: { color: '#fff', fontSize: 15, fontWeight: '900' },
  sub: { color: colors.textDim, fontSize: 12.5, fontWeight: '600', marginTop: 1 },
  btn: { height: 34, borderRadius: 17, paddingHorizontal: 14, justifyContent: 'center' },
  btnText: { color: '#1D1405', fontSize: 14, fontWeight: '900' },
});
