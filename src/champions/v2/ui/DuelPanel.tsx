// Manche 3 — Le Face-à-face : « VS » et la main, les socles lumineux, la définition et l'échelle 4-3-2-1,
// le grand bouton BUZZ (actif seulement pour le candidat qui a la main).

import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { GOLD } from '../../Studio';
import { duelWords, type DuelState } from '../duel';
import { wordsOf } from '../common';
import type { Rect } from './layouts';

const BLUE = '#4F8BFF';
const RED = '#FF4D5E';

/** « VS » au milieu, et une flèche dorée qui pivote vers le candidat qui a la main */
export function VersusMark({ rect, handSide }: { rect: Rect; handSide: 0 | 1 | null }) {
  const turn = useRef(new Animated.Value(handSide === 1 ? 1 : 0)).current;
  useEffect(() => {
    if (handSide === null) return;
    Animated.spring(turn, { toValue: handSide, friction: 6, useNativeDriver: true }).start();
  }, [handSide, turn]);
  return (
    <View style={[styles.abs, rect, styles.center]} pointerEvents="none">
      <Text style={styles.vs}>VS</Text>
      {handSide !== null && (
        <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '0deg'] }) }] }}>
          <Ionicons name="caret-forward" size={26} color={GOLD} />
        </Animated.View>
      )}
    </View>
  );
}

/** Le socle lumineux sous une vignette (bleu à gauche, rouge à droite) */
export function Podium({ rect, side, lit }: { rect: Rect; side: 0 | 1; lit: boolean }) {
  const color = side === 0 ? BLUE : RED;
  return (
    <View style={[styles.abs, { left: rect.left - 6, top: rect.top + rect.height + 2, width: rect.width + 12, height: 18 }]} pointerEvents="none">
      <LinearGradient colors={[color, 'rgba(10,12,40,0.9)']} style={[styles.podium, { opacity: lit ? 1 : 0.55, shadowColor: color }]} />
    </View>
  );
}

/** Le panneau de la définition : les indices lus, l'échelle des points à droite */
export function DefinitionPanel({ d, rect, now, points, handSide }: { d: DuelState; rect: Rect; now: number; points: number[]; handSide: 0 | 1 | null }) {
  const def = d.def;
  const reveal = d.phase === 'reveal' || d.phase === 'done';
  const clues = def?.clues ?? [];
  const words = duelWords(d, now);
  const color = handSide === 1 ? RED : BLUE;
  // tous les indices lus (et la réponse) doivent tenir dans le panneau : le texte rapetisse si besoin
  const shown = clues.slice(0, reveal ? 4 : d.clue + 1);
  const colW = rect.width - 28 - 92 - 10;
  const colH = rect.height - 36 - 28;
  let fs = clueFont(shown, colW, colH);
  // petit écran : les indices déjà lus passent sur une ligne, seul le dernier reste entier
  const compact = fs < 11;
  if (compact) fs = clueFont(shown, colW, colH, shown.length - 1);
  return (
    <View style={[styles.abs, styles.panel, rect]}>
      <View style={styles.head}>
        <MaterialCommunityIcons name="book-open-page-variant-outline" size={20} color="#fff" />
        <Text style={styles.headText}>Définition</Text>
        <View style={styles.headDots}>
          {[0, 1, 2, 3].map((i) => (
            <View
              key={i}
              style={[styles.hDot, i < d.clue && { backgroundColor: 'rgba(243,210,122,0.6)' }, i === d.clue && !reveal && { backgroundColor: GOLD }]}
            />
          ))}
        </View>
      </View>
      <View style={styles.row}>
        <View style={styles.clues}>
          {clues.map((c, i) => {
            const current = i === d.clue && !reveal;
            const text = current && d.phase === 'clue' && !d.lastChance ? wordsOf(c).slice(0, words).join(' ') : c;
            return (
              <Text
                key={i}
                style={[styles.clue, { fontSize: fs, lineHeight: Math.round(fs * 1.33) }, !current && !reveal && { color: 'rgba(255,255,255,0.72)' }]}
                numberOfLines={compact && i < shown.length - 1 ? 1 : 4}
              >
                {text}
              </Text>
            );
          })}
          {reveal && d.result ? (
            <Text style={[styles.answer, { color: d.result.ok ? '#6EE7A8' : GOLD }]} numberOfLines={2}>
              {d.result.answer === '—' ? 'Définition annulée' : `Réponse : ${d.result.answer}`}
            </Text>
          ) : (
            <Text style={styles.who}>{d.lastChance ? 'Dernière chance…' : 'Qui suis-je ?'}</Text>
          )}
        </View>
        <View style={styles.ladder}>
          <View style={styles.ladderLine} />
          {points.map((pt, i) => {
            const on = i === d.clue && !reveal;
            return (
              <View key={i} style={styles.step}>
                <View
                  style={[
                    styles.stepDot,
                    i < d.clue && { backgroundColor: 'rgba(243,210,122,0.35)' },
                    on && { backgroundColor: GOLD, borderColor: color, transform: [{ scale: 1.35 }] },
                  ]}
                />
                <View>
                  <Text style={[styles.stepPts, on && { color: GOLD }]}>
                    {pt} {pt > 1 ? 'pts' : 'pt'}
                  </Text>
                  <Text style={styles.stepSub}>{i === 0 ? '1er indice' : i === 3 ? 'dernier indice' : `${i + 1}e indice`}</Text>
                </View>
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

/** La plus grande taille de texte (13,5 au plus) pour que ces indices tiennent dans la colonne
 *  (les `oneLineBefore` premiers ne prennent qu'une ligne) */
export function clueFont(texts: string[], width: number, height: number, oneLineBefore = 0) {
  for (let fs = 13.5; fs > 10; fs -= 0.5) {
    const perLine = Math.max(8, Math.floor(width / (fs * 0.53)));
    const lines = texts.reduce((n, t, i) => n + (i < oneLineBefore ? 1 : Math.max(1, Math.ceil(t.length / perLine))), 0);
    if (lines * Math.round(fs * 1.33) + (texts.length - 1) * 3 <= height) return fs;
  }
  return 10;
}

/** Le grand bouton BUZZ rouge du Face-à-face */
export function DuelBuzz({ rect, active, onPress, label }: { rect: Rect; active: boolean; onPress: () => void; label: string }) {
  const beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) return void beat.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(beat, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(beat, { toValue: 0, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, beat]);
  return (
    <Animated.View style={[styles.abs, rect, { transform: [{ scale: beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }] }]}>
      <Pressable
        disabled={!active}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
          onPress();
        }}
        style={styles.center}
        accessibilityLabel="Buzzer"
      >
        <View style={[styles.base, !active && { opacity: 0.55 }]}>
          <LinearGradient colors={active ? ['#FF7A7A', '#E01E37', '#9B0F22'] : ['#6B6B7B', '#3A3A48']} style={styles.dome}>
            <Text style={styles.buzzText}>BUZZ</Text>
          </LinearGradient>
        </View>
        <Text style={styles.buzzLabel} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  center: { alignItems: 'center', justifyContent: 'center' },
  vs: {
    color: GOLD,
    fontSize: 40,
    fontWeight: '900',
    fontStyle: 'italic',
    textShadowColor: 'rgba(243,210,122,0.8)',
    textShadowRadius: 14,
    textShadowOffset: { width: 0, height: 0 },
  },
  podium: { flex: 1, borderRadius: 9, shadowOpacity: 1, shadowRadius: 12 },
  panel: {
    borderRadius: 22,
    borderWidth: 2,
    borderColor: GOLD,
    backgroundColor: 'rgba(8,12,48,0.94)',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    shadowColor: GOLD,
    shadowOpacity: 0.6,
    shadowRadius: 14,
  },
  head: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: GOLD,
    backgroundColor: '#0B0E33',
    marginTop: -24,
  },
  headText: { color: '#fff', fontSize: 15, fontWeight: '900', fontStyle: 'italic' },
  headDots: { flexDirection: 'row', gap: 6, marginLeft: 6 },
  hDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.35)' },
  row: { flex: 1, flexDirection: 'row', gap: 10, marginTop: 8 },
  clues: { flex: 1, gap: 3 },
  clue: { color: '#fff', fontSize: 13.5, fontWeight: '700', lineHeight: 18 },
  who: { color: GOLD, fontSize: 18, fontWeight: '900', fontStyle: 'italic', marginTop: 4 },
  answer: { fontSize: 16, fontWeight: '900', marginTop: 4 },
  ladder: { width: 92, justifyContent: 'space-between', paddingVertical: 2 },
  ladderLine: { position: 'absolute', left: 6, top: 10, bottom: 10, width: 2, backgroundColor: 'rgba(243,210,122,0.5)' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.25)', borderWidth: 2, borderColor: 'rgba(243,210,122,0.6)' },
  stepPts: { color: '#fff', fontSize: 13, fontWeight: '900' },
  stepSub: { color: 'rgba(255,255,255,0.6)', fontSize: 9.5, fontWeight: '700' },
  base: {
    width: 140,
    height: 70,
    borderRadius: 35,
    backgroundColor: '#2A1408',
    borderWidth: 3,
    borderColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FF2D55',
    shadowOpacity: 0.9,
    shadowRadius: 16,
  },
  dome: { width: 124, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  buzzText: { color: '#fff', fontSize: 28, fontWeight: '900', fontStyle: 'italic', letterSpacing: 1, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 },
  buzzLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '800', marginTop: 4 },
});
