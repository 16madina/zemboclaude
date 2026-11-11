// Manche 1 (et départages) : la boîte de question (image fournie) avec, dans ses emplacements,
// le numéro de la question, l'objectif / qui a la parole / le résultat, le chrono, la question et A, B, C, D.

import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { GOLD } from '../../Studio';
import { buzzWords, type BuzzState } from '../buzzRound';
import { readEnd, wordsOf } from '../common';

const BOITE = require('../../../../assets/champions/boite.png');
/** Emplacements dans la boîte d'origine (1199 × 636 pixels) */
export const BOX = { w: 1199, h: 636 };
const SLOT = {
  pill: [172, 28, 430, 96],
  bar: [452, 44, 812, 98],
  timer: [935, -5, 1063, 123],
  question: [92, 118, 1108, 302],
  answers: [
    [70, 319, 588, 422],
    [612, 319, 1130, 422],
    [63, 449, 588, 552],
    [612, 449, 1138, 552],
  ],
  pills: [56, 306, 1146, 564],
} as const;
export const boxHeight = (cardWidth: number) => (cardWidth * BOX.h) / BOX.w;

export function BuzzBox({
  b,
  width,
  now,
  me,
  target,
  nameOf,
  onChoice,
}: {
  b: BuzzState;
  width: number;
  now: number;
  me: string;
  target: number;
  nameOf: (id: string | null | undefined) => string;
  onChoice: (choice: string) => void;
}) {
  const k = width / BOX.w;
  const at = ([x0, y0, x1, y1]: readonly number[]) => ({
    position: 'absolute' as const,
    left: x0 * k,
    top: y0 * k,
    width: (x1 - x0) * k,
    height: (y1 - y0) * k,
  });
  const q = b.q;
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: 450, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }).start();
  }, [q?.id, enter]);
  if (!q) return null;
  const words = wordsOf(q.text);
  const n = buzzWords(b, now);
  const read = words.slice(0, n).join(' ');
  const rest = words.slice(n).join(' ');
  const allRead = n >= words.length;
  const size = q.text.length < 45 ? 19 : q.text.length < 80 ? 16.5 : q.text.length < 120 ? 14.5 : 13;
  const mine = b.floor === me;
  const showChoices = q.kind === 'qcm' && (allRead || b.phase !== 'reading');
  // chrono : réponse en cours, ou dernières secondes pour buzzer
  const left =
    b.phase === 'answer'
      ? b.floorEndsAt - now
      : b.phase === 'reading' && b.openEndsAt
        ? b.openEndsAt - now
        : b.phase === 'reading'
          ? readEnd(q.text, b.readFrom, b.readAt) - now
          : 0;
  const secs = Math.max(0, Math.ceil(left / 1000));
  const r = b.result;
  const ansH = (SLOT.answers[0][3] - SLOT.answers[0][1]) * k;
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
  return (
    <Animated.View
      style={{ width, height: boxHeight(width), opacity: enter, transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }}
    >
      <Image source={BOITE} style={StyleSheet.absoluteFill} contentFit="fill" />
      <View style={[at(SLOT.pill), styles.center]} pointerEvents="none">
        <Text style={[styles.round, { fontSize: 45 * k }]} numberOfLines={1} adjustsFontSizeToFit>
          {b.purpose === 'tiebreak' ? 'Départage' : `Question ${b.qNo}`}
        </Text>
      </View>
      <View style={[at(SLOT.bar), styles.center]} pointerEvents="none">
        <Text style={[styles.bar, { fontSize: 37 * k }]} numberOfLines={1} adjustsFontSizeToFit>
          {barText}
        </Text>
      </View>
      <View style={[at(SLOT.timer), styles.center]} pointerEvents="none">
        <Text style={[styles.timer, { fontSize: 57 * k }, b.phase === 'answer' && secs <= 3 && { color: '#FF7A7A' }]}>
          {b.phase === 'reveal' ? '✓' : `${secs}s`}
        </Text>
      </View>
      <View style={[at(SLOT.question), styles.center]} pointerEvents="none">
        <Text style={[styles.q, { fontSize: size, lineHeight: Math.round(size * 1.25) }]} numberOfLines={4} adjustsFontSizeToFit>
          {read}
          {!!rest && <Text style={{ color: 'transparent' }}> {rest}</Text>}
          {b.phase === 'reading' && !allRead && <Text style={{ color: GOLD }}> …</Text>}
        </Text>
      </View>
      {q.kind === 'qcm' &&
        SLOT.answers.map((slot, i) => {
          const c = q.choices?.[i];
          if (!c) return null;
          const good = b.phase === 'reveal' && r?.answer === c;
          const bad = r?.given === c && !r.ok;
          const live = mine && b.phase === 'answer';
          const fs = Math.min(13.5, ansH * 0.38);
          return (
            <Pressable
              key={i}
              disabled={!live}
              onPress={() => onChoice(c)}
              style={[at(slot), styles.answer, { borderRadius: ansH / 2, paddingLeft: ansH * 0.14, opacity: showChoices ? 1 : 0 }]}
            >
              {(good || bad || live) && (
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    { borderRadius: ansH / 2 },
                    good && { backgroundColor: 'rgba(243,210,122,0.92)' },
                    bad && { backgroundColor: 'rgba(220,60,60,0.75)' },
                    live && !good && !bad && { borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: 'rgba(90,120,255,0.18)' },
                  ]}
                />
              )}
              <View style={[styles.letter, { width: ansH * 0.72, height: ansH * 0.72, borderRadius: ansH * 0.36 }]}>
                <Text style={[styles.letterText, { fontSize: ansH * 0.42 }]}>{'ABCD'[i]}</Text>
              </View>
              <Text
                style={[styles.choice, { fontSize: fs, lineHeight: fs * 1.1 }, good && { color: '#1D1405' }]}
                numberOfLines={2}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
              >
                {c}
              </Text>
            </Pressable>
          );
        })}
      {q.kind === 'oral' && (
        <View style={[at(SLOT.pills), styles.center, styles.oral, { borderRadius: 66 * k }]} pointerEvents="none">
          {b.phase === 'reveal' && r ? (
            <>
              <Text style={[styles.revealTitle, { color: r.ok ? '#6EE7A8' : GOLD }]} numberOfLines={1}>
                {r.ok ? `Bonne réponse : ${r.answer}` : r.answer === '—' ? 'Question annulée' : `Réponse : ${r.answer}`}
              </Text>
              {!!r.fact && (
                <Text style={styles.fact} numberOfLines={2}>
                  {r.fact}
                </Text>
              )}
            </>
          ) : (
            <Text style={styles.hint}>Buzzez, puis répondez à voix haute</Text>
          )}
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  round: { color: '#fff', fontWeight: '900', fontStyle: 'italic' },
  bar: { color: GOLD, fontWeight: '900', paddingHorizontal: 6 },
  timer: { color: '#fff', fontWeight: '900' },
  q: { color: '#fff', fontWeight: '900', textAlign: 'center', paddingHorizontal: 6 },
  answer: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 10, overflow: 'hidden' },
  letter: { alignItems: 'center', justifyContent: 'center', backgroundColor: GOLD },
  letterText: { color: '#1D1405', fontWeight: '900' },
  choice: { flex: 1, color: '#fff', fontWeight: '800' },
  oral: { backgroundColor: 'rgba(6,10,48,0.9)', paddingHorizontal: 12, gap: 4 },
  revealTitle: { fontSize: 15, fontWeight: '900', textAlign: 'center' },
  fact: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, textAlign: 'center', lineHeight: 17 },
  hint: { color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '700', textAlign: 'center' },
});
