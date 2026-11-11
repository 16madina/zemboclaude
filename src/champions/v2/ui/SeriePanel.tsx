// Manche 2 — La Série d'Or : le grand chronomètre rond, la série en cours (✓ / ✗), le thème et la question.

import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurMask, Canvas, Circle, Path, RadialGradient, Skia, SweepGradient, vec } from '@shopify/react-native-skia';
import { GOLD } from '../../Studio';
import { serieCurrent, serieLeft, type SerieState } from '../serie';
import type { Rect } from './layouts';

/** Le chronomètre : un anneau bleu, l'arc doré du temps restant, les secondes au centre */
export function TimerRing({ rect, left, total }: { rect: Rect; left: number; total: number }) {
  const D = rect.width;
  const c = D / 2;
  const r = D / 2 - 10;
  const frac = Math.max(0, Math.min(1, left / total));
  const arc = Skia.Path.MakeFromSVGString(
    frac >= 0.999
      ? `M ${c} ${c - r} A ${r} ${r} 0 1 1 ${c - 0.01} ${c - r}`
      : `M ${c} ${c - r} A ${r} ${r} 0 ${frac > 0.5 ? 1 : 0} 1 ${c + r * Math.sin(frac * 2 * Math.PI)} ${c - r * Math.cos(frac * 2 * Math.PI)}`,
  )!;
  const secs = Math.ceil(left / 1000);
  const urgent = secs <= 5 && left > 0;
  return (
    <View style={[styles.abs, rect]} pointerEvents="none">
      <Canvas style={StyleSheet.absoluteFill}>
        <Circle cx={c} cy={c} r={c - 2} color="rgba(60,110,255,0.55)">
          <BlurMask blur={8} style="normal" />
        </Circle>
        <Circle cx={c} cy={c} r={r + 6}>
          <RadialGradient c={vec(c, c)} r={r + 6} colors={['#0B1A6E', '#050A33']} />
        </Circle>
        <Circle cx={c} cy={c} r={r} style="stroke" strokeWidth={8} color="rgba(90,140,255,0.35)" />
        {frac > 0 && (
          <Path path={arc} style="stroke" strokeWidth={8} strokeCap="round">
            <SweepGradient c={vec(c, c)} colors={urgent ? ['#FF6B6B', '#FF2D55'] : ['#5B8CFF', GOLD, '#F7C948']} />
          </Path>
        )}
      </Canvas>
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Text style={[styles.secs, { fontSize: D * 0.32 }, urgent && { color: '#FF8A8A' }]}>{secs}s</Text>
      </View>
    </View>
  );
}

/** La série du candidat en jeu : ses 4 dernières réponses et son score */
export function SeriesRow({ s, rect }: { s: SerieState; rect: Rect }) {
  const who = serieCurrent(s) ?? s.order[Math.max(0, s.turn - (s.phase === 'done' ? 1 : 0))];
  const hist = (who && s.history[who]) || [];
  const last = hist.slice(-4);
  const slots = [...last, ...Array.from({ length: 4 - last.length }, () => null)];
  const good = hist.filter((v) => v === 'ok').length;
  return (
    <View style={[styles.abs, styles.series, rect]} pointerEvents="none">
      <View style={styles.dots}>
        {slots.map((v, i) => (
          <View key={i} style={[styles.dot, v === 'ok' && styles.dotOk, v === 'no' && styles.dotNo, v === 'pass' && styles.dotPass]}>
            {v === 'ok' && <Ionicons name="checkmark" size={20} color="#fff" />}
            {v === 'no' && <Ionicons name="close" size={20} color="#fff" />}
            {v === 'pass' && <Ionicons name="play-skip-forward" size={14} color="#fff" />}
          </View>
        ))}
      </View>
      <Text style={styles.seriesText}>
        Série en cours : {good} / {hist.length}
      </Text>
    </View>
  );
}

/** Le thème et la question en cours (ou l'appel du candidat suivant) */
export function SerieQuestion({
  s,
  theme,
  top,
  rect,
  nameOf,
}: {
  s: SerieState;
  theme: string;
  top: number;
  rect: Pick<Rect, 'left' | 'top' | 'width'>;
  nameOf: (id: string | null) => string;
}) {
  const who = serieCurrent(s);
  const text =
    s.phase === 'running' && s.q
      ? s.q.text
      : s.phase === 'ready' && who
        ? `${nameOf(who)}, prépare-toi…`
        : s.phase === 'turnEnd' && s.last
          ? `Série terminée !`
          : '';
  return (
    <>
      <View style={[styles.themeWrap, { top }]} pointerEvents="none">
        <View style={styles.theme}>
          <Ionicons name="globe-outline" size={17} color={GOLD} />
          <Text style={styles.themeText}>Thème : {theme}</Text>
        </View>
      </View>
      <View style={[styles.abs, styles.qBox, rect]} pointerEvents="none">
        <Text style={[styles.q, text.length > 70 && { fontSize: 16 }]} numberOfLines={3} adjustsFontSizeToFit>
          {text}
        </Text>
      </View>
    </>
  );
}

export const serieLeftMs = serieLeft;

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  center: { alignItems: 'center', justifyContent: 'center' },
  secs: { color: '#fff', fontWeight: '900', textShadowColor: 'rgba(90,140,255,0.9)', textShadowRadius: 12 },
  series: {
    borderRadius: 24,
    borderWidth: 2,
    borderColor: 'rgba(243,210,122,0.85)',
    backgroundColor: 'rgba(8,12,48,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  dots: { flexDirection: 'row', gap: 12 },
  dot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center' },
  dotOk: { backgroundColor: '#22C55E', borderColor: '#BBF7D0' },
  dotNo: { backgroundColor: '#E5484D', borderColor: '#FECACA' },
  dotPass: { backgroundColor: '#64748B', borderColor: '#CBD5E1' },
  seriesText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  themeWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 2 },
  theme: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#0B0E33',
    borderWidth: 1.5,
    borderColor: GOLD,
  },
  themeText: { color: '#fff', fontSize: 14, fontWeight: '900', fontStyle: 'italic' },
  qBox: {
    minHeight: 70,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: GOLD,
    backgroundColor: 'rgba(8,12,48,0.94)',
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: GOLD,
    shadowOpacity: 0.6,
    shadowRadius: 14,
  },
  q: { color: '#fff', fontSize: 19, fontWeight: '900', textAlign: 'center' },
});
