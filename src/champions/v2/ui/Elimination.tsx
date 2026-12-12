// Fin de la Série d'Or : les trois candidats côte à côte (leurs vidéos), puis les deux finalistes s'illuminent
// et la vidéo de l'éliminé tremble, tombe et disparaît. Ensuite il redescend parmi les spectateurs.

import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { goldGradient } from '../../../theme';
import { GOLD } from '../../Studio';
import type { Rect } from './layouts';

/** Le déroulé de l'animation (ms après le début du bilan) */
export const ELIMINATION = { reveal: 1600, shake: 2300, fall: 2900, fallMs: 1300, removeAfter: 4600 } as const;

type TileRender = (id: string, w: number, h: number, extra: { highlight?: 'active' | null; badge?: string | null; dim?: boolean }) => React.ReactNode;

export function EliminationScene({
  ids,
  out,
  area,
  scoreOf,
  nameOf,
  renderTile,
}: {
  /** les candidats de la manche, dans l'ordre de passage */
  ids: string[];
  /** l'éliminé (ou les éliminés) */
  out: string[];
  area: Rect;
  scoreOf: (id: string) => number;
  nameOf: (id: string) => string;
  renderTile: TileRender;
}) {
  const n = Math.max(1, ids.length);
  const gap = 10;
  const w = Math.min(124, (area.width - gap * (n - 1)) / n);
  const h = Math.min(w * 1.3, area.height - 120);
  const rowLeft = area.left + (area.width - (w * n + gap * (n - 1))) / 2;
  const rowTop = area.top + 64;

  const reveal = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const fall = useRef(new Animated.Value(0)).current;
  const intro = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(intro, { toValue: 1, duration: 500, easing: Easing.out(Easing.back(1.3)), useNativeDriver: true }).start();
    const a = Animated.sequence([
      Animated.delay(ELIMINATION.reveal),
      Animated.timing(reveal, { toValue: 1, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.delay(ELIMINATION.shake - ELIMINATION.reveal - 450),
      Animated.sequence(
        [1, -1, 1, -1, 0.5, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 90, useNativeDriver: true })),
      ),
      Animated.timing(fall, { toValue: 1, duration: ELIMINATION.fallMs, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    a.start();
    return () => a.stop();
  }, [intro, reveal, shake, fall]);

  const isOut = (id: string) => out.includes(id);
  const outNames = out.map(nameOf).join(', ');
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 40 }]} pointerEvents="none">
      <Animated.View style={[styles.head, { top: area.top, opacity: intro }]}>
        <Text style={styles.kicker}>FIN DE LA SÉRIE D’OR</Text>
        <Text style={styles.title}>Qui va au Face-à-face ?</Text>
      </Animated.View>
      {ids.map((id, i) => {
        const left = rowLeft + i * (w + gap);
        const o = isOut(id);
        const style = o
          ? {
              opacity: fall.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0.8, 0] }),
              transform: [
                { translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-8, 8] }) },
                { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [0, area.height + 260] }) },
                { rotate: fall.interpolate({ inputRange: [0, 1], outputRange: ['0deg', i < n / 2 ? '-28deg' : '28deg'] }) },
                { scale: intro.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) },
              ],
            }
          : {
              opacity: intro,
              transform: [
                { scale: Animated.multiply(intro.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }), reveal.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] })) },
              ],
            };
        return (
          <Animated.View key={id} style={[styles.abs, { left, top: rowTop, width: w, height: h + 34 }, style]}>
            <View style={{ width: w, height: h }}>
              {renderTile(id, w, h, { highlight: null, badge: null, dim: false })}
              {/* les finalistes s'illuminent, l'éliminé s'assombrit */}
              <Animated.View style={[StyleSheet.absoluteFill, styles.glow, { opacity: o ? 0 : reveal }]} />
              <Animated.View style={[StyleSheet.absoluteFill, styles.shade, { opacity: o ? reveal : 0 }]} />
            </View>
            <Animated.View style={[styles.tag, { opacity: reveal }]}>
              {o ? (
                <View style={[styles.pill, styles.outPill]}>
                  <Ionicons name="close-circle" size={13} color="#fff" />
                  <Text style={styles.outText}>Éliminé</Text>
                </View>
              ) : (
                <LinearGradient colors={goldGradient} style={styles.pill}>
                  <Ionicons name="trophy" size={12} color="#1D1405" />
                  <Text style={styles.inText}>Finaliste</Text>
                </LinearGradient>
              )}
            </Animated.View>
            <Text style={styles.score}>
              {scoreOf(id)} {scoreOf(id) > 1 ? 'bonnes réponses' : 'bonne réponse'}
            </Text>
          </Animated.View>
        );
      })}
      {!!outNames && (
        <Animated.Text style={[styles.bye, { top: rowTop + h + 58, opacity: fall }]}>
          {outNames} rejoint les spectateurs. Merci !
        </Animated.Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute', alignItems: 'center' },
  head: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 2 },
  kicker: { color: GOLD, fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
  title: { color: '#fff', fontSize: 22, fontWeight: '900', fontStyle: 'italic', textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 6 },
  glow: { borderRadius: 16, borderWidth: 3, borderColor: '#FFF3C4', shadowColor: GOLD, shadowOpacity: 1, shadowRadius: 16 },
  shade: { borderRadius: 16, backgroundColor: 'rgba(10,0,0,0.55)', borderWidth: 2, borderColor: '#E5484D' },
  tag: { marginTop: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10 },
  outPill: { backgroundColor: '#E5484D' },
  inText: { color: '#1D1405', fontSize: 12, fontWeight: '900' },
  outText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  score: { color: 'rgba(255,255,255,0.85)', fontSize: 11.5, fontWeight: '800', marginTop: 4, textAlign: 'center' },
  bye: { position: 'absolute', left: 16, right: 16, textAlign: 'center', color: '#fff', fontSize: 15, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 4 },
});
