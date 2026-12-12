// Manche 3 — Le Face-à-face (d'après la maquette) :
// - les 4 cases 4-3-2-1 entre les deux caméras, en zigzag, collées aux bords intérieurs : chacune est une jauge dorée
//   qui se vide pendant sa zone, glisse vers le candidat qui a la main, et vole vers son score quand il trouve ;
// - la définition sous les caméras (le thème et le choix de la main avant, la réponse après) ;
// - « Main à … » et le bouton BUZZ (actif seulement pour le candidat qui a la main).

import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { goldGradient } from '../../../theme';
import { GOLD } from '../../Studio';
import { CATEGORY_LABEL } from '../content';
import { wordsOf } from '../common';
import { duelWords, duelZoneLeft, handFor, zoneMs, zoneOwner, type DuelRules, type DuelState } from '../duel';
import type { Rect } from './layouts';

const NAVY = '#0B0F3A';
export const CASE = { w: 64, h: 56 };

type CaseStatus = 'wait' | 'active' | 'used' | 'won';

/** De quel côté se tourne la case de la zone `i` : vers celui qui a (ou aura) la main sur cette zone */
function caseSide(d: DuelState, i: number): 0 | 1 {
  const side = (uid: string | null) => (uid && d.players.indexOf(uid) === 1 ? 1 : 0);
  if (d.phase === 'ready' || d.phase === 'choose') return side(zoneOwner({ players: d.players, starter: d.chooser }, i));
  if (d.phase === 'reveal' && d.move?.kind === 'win' && d.move.zone === i) return side(d.move.to);
  if (i === d.zone && d.phase !== 'top') return side(d.hand);
  if (i > d.zone) return side(handFor(d, i) ?? zoneOwner(d, i));
  return side(zoneOwner(d, i));
}

function caseStatus(d: DuelState, i: number): CaseStatus {
  switch (d.phase) {
    case 'ready':
    case 'choose':
      return 'wait';
    case 'top':
      return i === 0 ? 'active' : 'wait';
    case 'clue':
    case 'answer':
    case 'handover':
      return i < d.zone ? 'used' : i === d.zone ? 'active' : 'wait';
    default:
      return d.result?.ok && d.move?.kind === 'win' && d.move.zone === i ? 'won' : 'used';
  }
}

/** Les 4 cases, entre les deux caméras */
export function ZoneCases({
  d,
  rules,
  tiles,
  area,
  now,
}: {
  d: DuelState;
  rules: Pick<DuelRules, 'points' | 'zones'>;
  tiles: [Rect, Rect];
  /** zone verticale des cases (le long du bord intérieur des caméras) */
  area: { cx: number; top: number; height: number };
  now: number;
}) {
  const step = (area.height - CASE.h) / 3;
  return (
    <>
      {rules.points.map((value, i) => {
        const status = caseStatus(d, i);
        const side = caseSide(d, i);
        const total = zoneMs(rules, i);
        const left = status === 'active' ? (d.phase === 'top' ? total : duelZoneLeft(d, now)) : 0;
        const winner = status === 'won' ? tiles[side] : null;
        return (
          <ZoneCase
            key={i}
            value={value}
            cx={area.cx}
            y={area.top + i * step}
            side={side}
            status={status}
            left={left}
            total={total}
            running={status === 'active' && d.phase === 'clue'}
            runKey={`${d.defNo}-${d.zone}-${d.phase}-${d.zoneEndsAt}-${d.zoneLeft}`}
            target={winner ? { x: winner.left + winner.width / 2, y: winner.top + winner.height - 26 } : null}
            winKey={d.move?.kind === 'win' ? d.move.at : 0}
          />
        );
      })}
    </>
  );
}

/** Une case : sa valeur, sa jauge dorée qui se vide, son côté (vers la main), son envol vers le score du gagnant */
function ZoneCase(p: {
  value: number;
  cx: number;
  y: number;
  side: 0 | 1;
  status: CaseStatus;
  left: number;
  total: number;
  running: boolean;
  runKey: string;
  target: { x: number; y: number } | null;
  winKey: number;
}) {
  const offset = (s: 0 | 1) => (s === 0 ? -15 : 15);
  const x = useRef(new Animated.Value(offset(p.side))).current;
  const fill = useRef(new Animated.Value(p.status === 'active' ? p.left / Math.max(1, p.total) : 0)).current;
  const fly = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;

  // la case glisse vers le candidat qui a la main
  useEffect(() => {
    Animated.spring(x, { toValue: offset(p.side), friction: 7, tension: 60, useNativeDriver: true }).start();
  }, [p.side, x]);

  // la jauge : pleine au début de sa zone, elle se vide pendant la zone ; figée quand le chronomètre est arrêté
  useEffect(() => {
    if (p.status !== 'active') {
      fill.stopAnimation();
      fill.setValue(0);
      return;
    }
    fill.setValue(Math.max(0, Math.min(1, p.left / Math.max(1, p.total))));
    if (!p.running) return;
    const a = Animated.timing(fill, { toValue: 0, duration: Math.max(0, p.left), easing: Easing.linear, useNativeDriver: false });
    a.start();
    return () => a.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.runKey, p.status]);

  // bonne réponse : la case s'illumine, se détache, vole vers le score du gagnant et disparaît
  useEffect(() => {
    if (p.status !== 'won') {
      fly.setValue(0);
      glow.setValue(0);
      return;
    }
    fill.setValue(1);
    const a = Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.timing(fly, { toValue: 1, duration: 750, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
    ]);
    a.start();
    return () => a.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.status, p.winKey]);

  const left0 = p.cx - CASE.w / 2;
  const dx = p.target ? p.target.x - (p.cx + offset(p.side)) : 0;
  const dy = p.target ? p.target.y - (p.y + CASE.h / 2) : 0;
  const active = p.status === 'active' || p.status === 'won';
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.case,
        {
          left: left0,
          top: p.y,
          opacity: p.status === 'used' ? 0.35 : p.status === 'won' ? fly.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }) : 1,
          shadowOpacity: active ? 0.9 : 0.3,
          transform: [
            { translateX: Animated.add(x, fly.interpolate({ inputRange: [0, 1], outputRange: [0, dx] })) },
            { translateY: fly.interpolate({ inputRange: [0, 1], outputRange: [0, dy] }) },
            { scale: Animated.add(glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.22] }), fly.interpolate({ inputRange: [0, 1], outputRange: [0, -0.6] })) },
          ],
        },
      ]}
    >
      <View style={[StyleSheet.absoluteFill, styles.caseBg]} />
      {/* la jauge dorée, à l'intérieur de la case */}
      <Animated.View style={[styles.caseFill, { height: fill.interpolate({ inputRange: [0, 1], outputRange: [0, CASE.h] }) }]}>
        <LinearGradient colors={['#FFE9A8', GOLD, '#C99A2E']} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, styles.caseBorder, active && { borderColor: '#FFF3C4', borderWidth: 2.5 }]} />
      <Text style={[styles.caseNum, active ? styles.caseNumOn : p.status === 'used' && { color: 'rgba(255,255,255,0.5)' }]}>{p.value}</Text>
    </Animated.View>
  );
}

/** « +4 » qui jaillit au-dessus du score du gagnant */
export function ScorePop({ x, y, points, at }: { x: number; y: number; points: number; at: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    v.setValue(0);
    const a = Animated.sequence([
      Animated.delay(900),
      Animated.spring(v, { toValue: 1, friction: 5, useNativeDriver: true }),
      Animated.delay(900),
      Animated.timing(v, { toValue: 2, duration: 400, useNativeDriver: true }),
    ]);
    a.start();
    return () => a.stop();
  }, [at, v]);
  return (
    <Animated.Text
      pointerEvents="none"
      style={[
        styles.pop,
        {
          left: x - 50,
          top: y - 112,
          opacity: v.interpolate({ inputRange: [0, 0.2, 1, 2], outputRange: [0, 1, 1, 0] }),
          transform: [
            { scale: v.interpolate({ inputRange: [0, 1, 2], outputRange: [0.4, 1.15, 1] }) },
            { translateY: v.interpolate({ inputRange: [0, 1, 2], outputRange: [10, 0, -24] }) },
          ],
        },
      ]}
    >
      +{points}
    </Animated.Text>
  );
}

/** Le panneau sous les caméras : thème et choix de la main, « TOP ! », la définition progressive, la réponse */
export function DefinitionBox({
  d,
  rules,
  rect,
  now,
  me,
  nameOf,
  onChoose,
}: {
  d: DuelState;
  rules: Pick<DuelRules, 'zones' | 'chooseSec'>;
  rect: Rect;
  now: number;
  me: string;
  nameOf: (id: string | null | undefined) => string;
  onChoose: (take: boolean) => void;
}) {
  const def = d.def;
  const theme = def ? CATEGORY_LABEL[def.category] : '';
  const reading = d.phase === 'clue' || d.phase === 'answer' || d.phase === 'handover';
  const shownSegs = reading ? d.zone + 1 : d.phase === 'reveal' || d.phase === 'done' ? 4 : 0;
  let body: React.ReactNode = null;

  if (d.phase === 'choose') {
    const secs = now < d.chooseAt ? rules.chooseSec : Math.max(0, Math.ceil((d.chooseEndsAt - now) / 1000));
    const mine = d.chooser === me;
    body = (
      <View style={styles.center}>
        <Text style={styles.theme}>Thème : {theme}</Text>
        {mine ? (
          <>
            <Text style={styles.ask}>Tu prends la main ? {secs}s</Text>
            <View style={styles.choiceRow}>
              <Pressable onPress={() => onChoose(false)} style={styles.leave} accessibilityLabel="Laisser la main">
                <Text style={styles.leaveText}>Laisser la main</Text>
              </Pressable>
              <Pressable onPress={() => onChoose(true)} style={{ flex: 1 }} accessibilityLabel="Prendre la main">
                <LinearGradient colors={goldGradient} style={styles.take}>
                  <Text style={styles.takeText}>Prendre la main</Text>
                </LinearGradient>
              </Pressable>
            </View>
          </>
        ) : (
          <Text style={styles.ask}>
            {nameOf(d.chooser)} prend ou laisse la main… {secs}s
          </Text>
        )}
      </View>
    );
  } else if (d.phase === 'top') {
    body = (
      <View style={styles.center}>
        <Text style={styles.theme}>Thème : {theme}</Text>
        <Text style={styles.top}>Attention… TOP !</Text>
      </View>
    );
  } else if (reading && def) {
    // les segments déjà lus, puis le segment en cours au rythme de la voix (jamais la suite avant l'heure)
    const done = def.clues.slice(0, d.zone).join(' ');
    const cur = def.clues[d.zone] ?? '';
    const n = duelWords(d, rules, now);
    const shown = [done, wordsOf(cur).slice(0, n).join(' ')].filter(Boolean).join(' ');
    const hidden = wordsOf(cur).slice(n).join(' ');
    const size = shown.length + hidden.length > 150 ? 15 : shown.length + hidden.length > 90 ? 17 : 20;
    body = (
      <Text style={[styles.def, { fontSize: size, lineHeight: Math.round(size * 1.25) }]} numberOfLines={5} adjustsFontSizeToFit minimumFontScale={0.7}>
        {shown}
        {!!hidden && <Text style={{ color: 'transparent' }}> {hidden}</Text>}
        {d.phase === 'clue' && !!hidden && <Text style={{ color: GOLD }}>…</Text>}
      </Text>
    );
  } else if ((d.phase === 'reveal' || d.phase === 'done') && d.result) {
    const r = d.result;
    body = (
      <View style={styles.center}>
        <Text style={[styles.answer, { color: r.ok ? '#6EE7A8' : GOLD }]} numberOfLines={2} adjustsFontSizeToFit>
          {r.ok ? `${r.answer} ! +${r.points} pour ${nameOf(r.uid)}` : r.answer === '—' ? 'Définition annulée' : `Il fallait trouver : ${r.answer}`}
        </Text>
        {!!r.fact && (
          <Text style={styles.fact} numberOfLines={2}>
            {r.fact}
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.abs, styles.panel, rect]}>
      <View style={styles.headRow}>
        <View style={styles.head}>
          <Ionicons name="book-outline" size={17} color="#8FB2FF" />
          <Text style={styles.headText}>Définition</Text>
        </View>
        <View style={styles.dots}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={[styles.dot, i < shownSegs && styles.dotOn, reading && i === d.zone && styles.dotCur]} />
          ))}
        </View>
      </View>
      <View style={styles.body}>{body}</View>
    </View>
  );
}

/** « ▶ Main à Moussa », « À toi de jouer ! », « Main à l'adversaire » */
export function HandBar({ rect, text, lit }: { rect: Rect; text: string; lit: boolean }) {
  return (
    <View style={[styles.abs, styles.hand, lit && styles.handLit, rect]} pointerEvents="none">
      <Ionicons name="play" size={22} color={GOLD} />
      <Text style={styles.handText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>
        {text}
      </Text>
    </View>
  );
}

/** Le bouton BUZZ du candidat : rouge et lumineux quand il a la main, gris et inactif sinon */
export function DuelBuzz({ rect, active, onPress }: { rect: Rect; active: boolean; onPress: () => void }) {
  const beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) return void beat.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(beat, { toValue: 1, duration: 480, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(beat, { toValue: 0, duration: 480, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, beat]);
  return (
    <Animated.View style={[styles.abs, rect, styles.center, { transform: [{ scale: beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] }) }] }]}>
      <Pressable
        disabled={!active}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
          onPress();
        }}
        style={[styles.base, { width: rect.width, height: rect.height }, !active && styles.baseOff]}
        accessibilityLabel="Buzzer"
        accessibilityState={{ disabled: !active }}
      >
        <LinearGradient
          colors={active ? ['#FF8A8A', '#E5162F', '#A00C20'] : ['#7A7A88', '#4A4A58']}
          style={[styles.dome, { width: rect.width - 16, height: rect.height - 18, borderRadius: (rect.height - 18) / 2 }]}
        >
          <Text style={[styles.buzzText, !active && { color: 'rgba(255,255,255,0.65)' }]}>BUZZ</Text>
        </LinearGradient>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  center: { alignItems: 'center', justifyContent: 'center', gap: 6 },
  case: {
    position: 'absolute',
    width: CASE.w,
    height: CASE.h,
    borderRadius: 14,
    overflow: 'hidden',
    zIndex: 25,
    shadowColor: GOLD,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
  },
  caseBg: { backgroundColor: NAVY },
  caseFill: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  caseBorder: { borderRadius: 14, borderWidth: 2, borderColor: GOLD },
  caseNum: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 4,
    textAlign: 'center',
    color: GOLD,
    fontSize: 36,
    fontWeight: '900',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 4,
  },
  caseNumOn: { color: '#fff', textShadowColor: 'rgba(60,30,0,0.9)', textShadowRadius: 5 },
  pop: {
    position: 'absolute',
    width: 100,
    textAlign: 'center',
    color: GOLD,
    fontSize: 38,
    fontWeight: '900',
    zIndex: 40,
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowRadius: 8,
  },
  panel: {
    borderRadius: 22,
    borderWidth: 2,
    borderColor: GOLD,
    backgroundColor: 'rgba(8,12,48,0.94)',
    paddingHorizontal: 14,
    paddingBottom: 10,
    shadowColor: GOLD,
    shadowOpacity: 0.6,
    shadowRadius: 14,
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: -17 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: GOLD,
    backgroundColor: '#0B0E33',
  },
  headText: { color: '#fff', fontSize: 16, fontWeight: '900', fontStyle: 'italic' },
  dots: { flexDirection: 'row', gap: 6, paddingHorizontal: 10, height: 24, alignItems: 'center', borderRadius: 12, backgroundColor: '#0B0E33' },
  dot: { width: 11, height: 11, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.3)' },
  dotOn: { backgroundColor: 'rgba(243,210,122,0.6)' },
  dotCur: { backgroundColor: GOLD, transform: [{ scale: 1.2 }] },
  body: { flex: 1, justifyContent: 'center', paddingTop: 4 },
  def: { color: '#fff', fontWeight: '900', textAlign: 'center' },
  theme: { color: GOLD, fontSize: 15, fontWeight: '900', fontStyle: 'italic' },
  ask: { color: '#fff', fontSize: 15, fontWeight: '800', textAlign: 'center' },
  choiceRow: { flexDirection: 'row', gap: 8, alignSelf: 'stretch', marginTop: 2 },
  leave: { flex: 1, height: 40, borderRadius: 20, borderWidth: 1.5, borderColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  leaveText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  take: { height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  takeText: { color: '#1D1405', fontSize: 14, fontWeight: '900' },
  top: { color: GOLD, fontSize: 26, fontWeight: '900', fontStyle: 'italic', textShadowColor: 'rgba(243,210,122,0.7)', textShadowRadius: 12 },
  answer: { fontSize: 18, fontWeight: '900', textAlign: 'center' },
  fact: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, textAlign: 'center', lineHeight: 17 },
  hand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'rgba(243,210,122,0.7)',
    backgroundColor: 'rgba(8,10,40,0.92)',
  },
  handLit: { borderColor: GOLD, shadowColor: GOLD, shadowOpacity: 0.9, shadowRadius: 12 },
  handText: { flex: 1, color: GOLD, fontSize: 18, fontWeight: '900', fontStyle: 'italic' },
  base: {
    borderRadius: 999,
    backgroundColor: '#3A1A08',
    borderWidth: 3,
    borderColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FF2D55',
    shadowOpacity: 0.9,
    shadowRadius: 16,
  },
  baseOff: { borderColor: 'rgba(200,200,210,0.5)', shadowOpacity: 0, backgroundColor: '#22222C' },
  dome: { alignItems: 'center', justifyContent: 'center' },
  buzzText: { color: '#fff', fontSize: 30, fontWeight: '900', fontStyle: 'italic', letterSpacing: 1, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 },
});
