// Sous le mur du Grand Buzz (maquette) : la pastille « Narrateur » avec son onde sonore qui s'anime quand la voix parle,
// et le chrono rond.

import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { GOLD } from '../../Studio';

const BARS = [0.35, 0.7, 0.5, 1, 0.6, 0.85, 0.4, 0.95, 0.55, 0.75, 0.45];

export function NarratorPill({ speaking, label = 'Narrateur', width, height = 46 }: { speaking: boolean; label?: string; width: number; height?: number }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!speaking) {
      Animated.timing(t, { toValue: 0, duration: 250, useNativeDriver: true }).start();
      return;
    }
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [speaking, t]);
  const barH = height * 0.5;
  return (
    <View style={[styles.pill, { width, height, borderRadius: height / 2 }]}>
      <LinearGradient colors={['rgba(20,24,80,0.92)', 'rgba(8,10,40,0.92)']} style={[StyleSheet.absoluteFill, { borderRadius: height / 2 }]} />
      <View style={[styles.mic, { width: height * 0.72, height: height * 0.72, borderRadius: height * 0.36 }]}>
        <Ionicons name="mic" size={height * 0.38} color={GOLD} />
      </View>
      <Text style={[styles.label, { fontSize: height * 0.36 }]} numberOfLines={1}>
        {label}
      </Text>
      <View style={[styles.wave, { height: barH }]}>
        {BARS.map((h, i) => (
          <Animated.View
            key={i}
            style={[
              styles.bar,
              {
                height: barH,
                opacity: speaking ? 1 : 0.35,
                transform: [
                  {
                    scaleY: t.interpolate({
                      inputRange: [0, 0.25, 0.5, 0.75, 1],
                      outputRange: speaking
                        ? [h * 0.4, h, h * 0.55, BARS[(i + 3) % BARS.length], h * 0.4]
                        : [0.18, 0.18, 0.18, 0.18, 0.18],
                    }),
                  },
                ],
              },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

export function TimerBubble({ secs, size, urgent }: { secs: number | string; size: number; urgent?: boolean }) {
  return (
    <View style={[styles.timer, { width: size, height: size, borderRadius: size / 2 }]}>
      <LinearGradient colors={['#FFF0B8', '#E2B347', '#8A5E10']} style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]} />
      <View style={[styles.timerIn, { width: size - 8, height: size - 8, borderRadius: (size - 8) / 2 }]}>
        <Text style={[styles.timerText, { fontSize: size * 0.34 }, urgent && { color: '#FF7A7A' }]}>{secs}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', paddingLeft: 5, paddingRight: 14, gap: 8, borderWidth: 1.5, borderColor: GOLD, overflow: 'hidden' },
  mic: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: GOLD, backgroundColor: 'rgba(0,0,0,0.25)' },
  label: { color: GOLD, fontWeight: '900', fontStyle: 'italic' },
  wave: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  bar: { width: 3, borderRadius: 2, backgroundColor: GOLD },
  timer: { alignItems: 'center', justifyContent: 'center', shadowColor: GOLD, shadowOpacity: 0.8, shadowRadius: 10 },
  timerIn: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#05061C' },
  timerText: { color: '#fff', fontWeight: '900' },
  heard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(8,10,40,0.94)',
    borderWidth: 1.5,
    borderColor: GOLD,
  },
  heardName: { color: GOLD, fontWeight: '900', fontSize: 14 },
  heardText: { flexShrink: 1, color: '#fff', fontWeight: '800', fontSize: 15, fontStyle: 'italic' },
});

/** Ce que le joueur vient de dire à voix haute (reconnu par l'agent), pour tout le live */
export function HeardBubble({ name, text }: { name: string; text: string }) {
  return (
    <View style={styles.heard}>
      <Ionicons name="mic" size={15} color={GOLD} />
      <Text style={styles.heardName} numberOfLines={1}>
        {name} :
      </Text>
      <Text style={styles.heardText} numberOfLines={2}>
        « {text} »
      </Text>
    </View>
  );
}
