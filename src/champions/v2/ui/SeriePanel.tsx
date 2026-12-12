// Manche 2 — La Série d'Or : le choix des thèmes, le grand chronomètre rond, la série en cours (✓ / ✗), le thème et la question.

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurMask, Canvas, Circle, Path, RadialGradient, Skia, SweepGradient, vec } from '@shopify/react-native-skia';
import { GOLD } from '../../Studio';
import { serieCurrent, serieLeft, seriePicker, type SerieState } from '../serie';
import { CATEGORY_LABEL } from '../content';
import type { Category } from '../../questionBank';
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
          <View key={i} style={[styles.dot, v === 'ok' && styles.dotOk, v === 'no' && styles.dotNo]}>
            {v === 'ok' && <Ionicons name="checkmark" size={20} color="#fff" />}
            {v === 'no' && <Ionicons name="close" size={20} color="#fff" />}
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

/** L'icône de chaque thème */
export const THEME_ICON: Record<Category, keyof typeof Ionicons.glyphMap> = {
  culture: 'bulb',
  afrique: 'earth',
  geo: 'map',
  histoire: 'hourglass',
  sciences: 'flask',
  sport: 'football',
  musique: 'musical-notes',
  cinema: 'film',
  langue: 'book',
};

/**
 * Le choix des thèmes : les trois thèmes tirés. Le meilleur de la manche 1 choisit d'abord, puis le deuxième ;
 * le dernier prend celui qui reste. Le candidat dont c'est le tour touche un thème libre.
 */
export function ThemePick({
  s,
  rect,
  now,
  me,
  nameOf,
  onPick,
}: {
  s: SerieState;
  rect: Pick<Rect, 'left' | 'top' | 'width'>;
  now: number;
  me: string;
  nameOf: (id: string | null) => string;
  onPick: (theme: Category) => void;
}) {
  const picker = seriePicker(s);
  const mine = !!picker && picker === me;
  const owner = (c: Category) => s.pickOrder.find((p) => s.picks[p] === c) ?? null;
  const secs = picker && s.pickEndsAt ? Math.max(0, Math.ceil((s.pickEndsAt - now) / 1000)) : 0;
  const rank = (uid: string) => s.pickOrder.indexOf(uid) + 1;
  return (
    <View style={[styles.abs, styles.pick, rect]}>
      <Text style={styles.pickKicker}>CHOIX DES THÈMES</Text>
      <Text style={styles.pickTitle} numberOfLines={2}>
        {!s.offer.length
          ? 'Tirage des thèmes…'
          : mine
            ? `À toi de choisir ton thème ! ${secs}s`
            : picker
              ? `${nameOf(picker)} choisit son thème… ${secs}s`
              : 'Les thèmes sont choisis !'}
      </Text>
      <View style={styles.cards}>
        {s.offer.map((c) => {
          const who = owner(c);
          const free = !who;
          return (
            <Pressable
              key={c}
              disabled={!mine || !free}
              onPress={() => onPick(c)}
              style={[styles.card, who && styles.cardTaken, mine && free && styles.cardLive]}
              accessibilityLabel={`Thème ${CATEGORY_LABEL[c]}`}
            >
              <Ionicons name={THEME_ICON[c]} size={26} color={who ? '#1D1405' : GOLD} />
              <Text style={[styles.cardText, who && { color: '#1D1405' }]} numberOfLines={2} adjustsFontSizeToFit>
                {CATEGORY_LABEL[c]}
              </Text>
              <Text style={[styles.cardWho, who && { color: '#3A2A08' }]} numberOfLines={1}>
                {who ? `${rank(who)}. ${nameOf(who)}` : mine ? 'Choisir' : 'Libre'}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.pickNote}>
        {s.pickOrder.map((p, i) => `${i + 1}. ${nameOf(p)}`).join('   ')}
      </Text>
    </View>
  );
}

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
  pick: {
    borderRadius: 22,
    borderWidth: 2,
    borderColor: GOLD,
    backgroundColor: 'rgba(8,12,48,0.95)',
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 12,
    alignItems: 'center',
    gap: 8,
    shadowColor: GOLD,
    shadowOpacity: 0.5,
    shadowRadius: 14,
  },
  pickKicker: { color: GOLD, fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
  pickTitle: { color: '#fff', fontSize: 17, fontWeight: '900', textAlign: 'center' },
  cards: { flexDirection: 'row', gap: 8, alignSelf: 'stretch' },
  card: {
    flex: 1,
    minHeight: 104,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(243,210,122,0.55)',
    backgroundColor: 'rgba(20,28,90,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 8,
    gap: 4,
  },
  cardLive: { borderWidth: 2.5, borderColor: '#FFFFFF', backgroundColor: 'rgba(60,90,230,0.55)' },
  cardTaken: { backgroundColor: GOLD, borderColor: '#FFF3C4' },
  cardText: { color: '#fff', fontSize: 14, fontWeight: '900', textAlign: 'center' },
  cardWho: { color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '800' },
  pickNote: { color: 'rgba(255,255,255,0.6)', fontSize: 11.5, fontWeight: '700' },
});
