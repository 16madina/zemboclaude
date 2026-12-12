// Manche 1 (maquette du Grand Buzz) : la question s'affiche sur le grand mur LED du fond du plateau.
// En haut du mur : le numéro de la question et qui a la parole / l'objectif / le résultat.
// Au centre : la question, mot à mot pendant la lecture. En bas : A, B, C, D (questions à choix) ou la réponse.

import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { GOLD } from '../../Studio';
import { buzzWords, type BuzzState } from '../buzzRound';
import { readEnd, wordsOf } from '../common';
import type { Rect } from './layouts';

/** Secondes affichées au chrono : réponse en cours, ou temps pour buzzer */
export function buzzSecs(b: BuzzState, now: number) {
  const q = b.q;
  if (!q) return 0;
  const left =
    b.phase === 'answer'
      ? b.floorEndsAt - now
      : b.phase === 'reading' && b.openEndsAt
        ? b.openEndsAt - now
        : b.phase === 'reading'
          ? readEnd(q.text, b.readFrom, b.readAt) - now
          : 0;
  return Math.max(0, Math.ceil(left / 1000));
}

export function WallQuestion({
  b,
  wall,
  now,
  me,
  target,
  nameOf,
  onChoice,
}: {
  b: BuzzState;
  wall: Rect;
  now: number;
  me: string;
  target: number;
  nameOf: (id: string | null | undefined) => string;
  onChoice: (choice: string) => void;
}) {
  const q = b.q;
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [q?.id, enter]);
  if (!q) return null;
  const words = wordsOf(q.text);
  const n = buzzWords(b, now);
  const read = words.slice(0, n).join(' ');
  const rest = words.slice(n).join(' ');
  const allRead = n >= words.length;
  const mine = b.floor === me;
  const r = b.result;
  const showChoices = q.kind === 'qcm' && (allRead || b.phase !== 'reading');
  const pad = wall.width * 0.05;
  const inner = wall.width - pad * 2;
  const headH = Math.max(22, wall.height * 0.15);
  const choicesH = showChoices ? wall.height * 0.42 : 0;
  const oralH = q.kind === 'oral' ? wall.height * 0.22 : 0;
  const qH = wall.height - headH - choicesH - oralH - pad * 0.8;
  const big = showChoices ? 0.8 : 1;
  const size = (q.text.length < 45 ? 26 : q.text.length < 80 ? 21 : q.text.length < 120 ? 18 : 16) * big * Math.min(1.15, wall.width / 360);
  const barText =
    b.phase === 'answer'
      ? mine
        ? '⚡ À toi !'
        : `⚡ ${nameOf(b.floor)} a la parole`
      : b.phase === 'reveal' && r
        ? r.ok
          ? `✓ ${nameOf(r.uid)} : +1 point`
          : r.answer === '—'
            ? 'Question annulée'
            : 'Personne n’a trouvé'
        : b.purpose === 'tiebreak'
          ? 'Départage : 1re bonne réponse'
          : `Objectif ${target} ${target > 1 ? 'points' : 'point'} · ${b.qualified.length}/${b.slots} qualifiés`;
  const chH = (choicesH - 8) / 2;
  return (
    <Animated.View
      style={[
        styles.wall,
        { left: wall.left, top: wall.top, width: wall.width, height: wall.height, borderRadius: wall.width * 0.02 },
        { opacity: enter, transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] },
      ]}
    >
      {/* le mur s'assombrit un peu derrière le texte, pour qu'il se lise bien */}
      <LinearGradient colors={['rgba(4,8,48,0.55)', 'rgba(4,8,48,0.35)', 'rgba(4,8,48,0.6)']} style={StyleSheet.absoluteFill} />
      <View style={[styles.head, { height: headH, paddingHorizontal: pad }]} pointerEvents="none">
        <LinearGradient colors={['#FFE9A6', '#E2B347']} style={[styles.pill, { height: headH * 0.78, borderRadius: headH * 0.39 }]}>
          <Text style={[styles.pillText, { fontSize: headH * 0.46 }]} numberOfLines={1}>
            {b.purpose === 'tiebreak' ? 'Départage' : `Question ${b.qNo}`}
          </Text>
        </LinearGradient>
        <Text style={[styles.bar, { fontSize: headH * 0.46 }, b.phase === 'answer' && { color: '#FF8A8A' }]} numberOfLines={1} adjustsFontSizeToFit>
          {barText}
        </Text>
      </View>
      <View style={[styles.center, { height: qH, paddingHorizontal: pad }]} pointerEvents="none">
        <Text style={[styles.q, { fontSize: size, lineHeight: Math.round(size * 1.22) }]} numberOfLines={showChoices ? 3 : 4} adjustsFontSizeToFit minimumFontScale={0.6}>
          {read}
          {!!rest && <Text style={{ color: 'transparent' }}> {rest}</Text>}
          {b.phase === 'reading' && !allRead && <Text style={{ color: GOLD }}> …</Text>}
        </Text>
      </View>
      {showChoices && (
        <View style={[styles.choices, { left: pad, width: inner, height: choicesH, bottom: pad * 0.6 }]}>
          {(q.choices ?? []).slice(0, 4).map((c, i) => {
            const good = b.phase === 'reveal' && r?.answer === c;
            const bad = r?.given === c && !r.ok;
            const live = mine && b.phase === 'answer';
            return (
              <Pressable
                key={i}
                disabled={!live}
                onPress={() => onChoice(c)}
                style={[
                  styles.choice,
                  { width: (inner - 8) / 2, height: chH, borderRadius: chH / 2 },
                  good && { backgroundColor: 'rgba(243,210,122,0.95)', borderColor: GOLD },
                  bad && { backgroundColor: 'rgba(220,60,60,0.85)' },
                  live && !good && !bad && { borderColor: '#fff', borderWidth: 2 },
                ]}
              >
                <View style={[styles.letter, { width: chH * 0.7, height: chH * 0.7, borderRadius: chH * 0.35 }]}>
                  <Text style={[styles.letterText, { fontSize: chH * 0.4 }]}>{'ABCD'[i]}</Text>
                </View>
                <Text style={[styles.choiceText, { fontSize: Math.min(14, chH * 0.4) }, good && { color: '#1D1405' }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6}>
                  {c}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {q.kind === 'oral' && (
        <View style={[styles.center, { height: oralH, paddingHorizontal: pad }]} pointerEvents="none">
          {b.phase === 'reveal' && r ? (
            <Text style={[styles.reveal, { color: r.ok ? '#6EE7A8' : GOLD }]} numberOfLines={2} adjustsFontSizeToFit>
              {r.ok ? `Bonne réponse : ${r.answer}` : r.answer === '—' ? 'Question annulée' : `Réponse : ${r.answer}`}
            </Text>
          ) : (
            <Text style={styles.hint} numberOfLines={1} adjustsFontSizeToFit>
              Buzzez, puis répondez à voix haute
            </Text>
          )}
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wall: { position: 'absolute', overflow: 'hidden', zIndex: 20 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 6 },
  pill: { paddingHorizontal: 12, justifyContent: 'center' },
  pillText: { color: '#1D1405', fontWeight: '900', fontStyle: 'italic' },
  bar: { flex: 1, color: GOLD, fontWeight: '900', textAlign: 'right' },
  center: { alignItems: 'center', justifyContent: 'center' },
  q: { color: '#fff', fontWeight: '900', textAlign: 'center', textShadowColor: 'rgba(0,0,30,0.85)', textShadowRadius: 8 },
  choices: { position: 'absolute', flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignContent: 'space-between' },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 4,
    paddingRight: 10,
    backgroundColor: 'rgba(10,18,80,0.88)',
    borderWidth: 1.5,
    borderColor: 'rgba(243,210,122,0.75)',
  },
  letter: { alignItems: 'center', justifyContent: 'center', backgroundColor: GOLD },
  letterText: { color: '#1D1405', fontWeight: '900' },
  choiceText: { flex: 1, color: '#fff', fontWeight: '800' },
  reveal: { fontSize: 17, fontWeight: '900', textAlign: 'center' },
  hint: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, fontWeight: '700', textAlign: 'center' },
});
