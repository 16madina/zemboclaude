// Les boutons du Million d'Or : les quatre réponses (A, B, C, D), les trois jokers et la barre du chronomètre.

import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { GOLD, INK } from './Ladder';
import type { JokerId } from '../engine';

/** 'closed' : l'animateur n'a pas encore dit cette proposition ; 'hidden' : retirée par un joker */
export type AnswerState = 'closed' | 'idle' | 'selected' | 'locked' | 'right' | 'wrong' | 'dim' | 'hidden';

const ANSWER_LOOK: Record<AnswerState, { bg: [string, string]; border: string; ink: string; chip: [string, string]; chipInk: string }> = {
  idle: { bg: ['#142070', '#060A2E'], border: GOLD, ink: '#FFFFFF', chip: ['#FFE9A6', '#E2A92B'], chipInk: INK },
  dim: { bg: ['#101650', '#060A2E'], border: 'rgba(243,210,122,0.4)', ink: 'rgba(255,255,255,0.55)', chip: ['#C9B77F', '#8E7430'], chipInk: INK },
  selected: { bg: ['#FFC65A', '#EF8A12'], border: '#FFF1C4', ink: INK, chip: ['#2A1A04', '#1D1405'], chipInk: '#FFD98A' },
  locked: { bg: ['#FFC65A', '#EF8A12'], border: '#FFFFFF', ink: INK, chip: ['#2A1A04', '#1D1405'], chipInk: '#FFD98A' },
  right: { bg: ['#4BE083', '#0E9440'], border: '#C9FFDD', ink: '#04250F', chip: ['#063D1A', '#042A12'], chipInk: '#B9FFD2' },
  wrong: { bg: ['#FF7A7A', '#C4202F'], border: '#FFD0D0', ink: '#FFFFFF', chip: ['#5A0A12', '#3D060C'], chipInk: '#FFD0D0' },
  closed: { bg: ['#0E1445', '#070920'], border: 'rgba(243,210,122,0.35)', ink: 'transparent', chip: ['#8E7A45', '#5E4E22'], chipInk: 'rgba(29,20,5,0.8)' },
  hidden: { bg: ['#0C1036', '#070920'], border: 'rgba(120,130,170,0.3)', ink: 'transparent', chip: ['#3A3F5C', '#2A2E46'], chipInk: 'rgba(255,255,255,0.35)' },
};

export function AnswerButton({
  letter,
  text,
  state,
  width,
  height,
  onPress,
}: {
  letter: string;
  text: string;
  state: AnswerState;
  width: number;
  height: number;
  onPress?: () => void;
}) {
  const look = ANSWER_LOOK[state];
  // réponse confirmée : elle bat pendant le suspense ; bonne réponse : elle clignote
  const beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (state !== 'locked' && state !== 'right' && state !== 'selected') {
      beat.stopAnimation();
      beat.setValue(0);
      return;
    }
    const d = state === 'selected' ? 900 : state === 'locked' ? 380 : 220;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(beat, { toValue: 1, duration: d, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(beat, { toValue: 0, duration: d, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
      state === 'right' ? { iterations: 4 } : undefined,
    );
    loop.start();
    return () => loop.stop();
  }, [state, beat]);
  // la proposition s'ouvre (l'animateur vient de la dire) : un petit rebond
  const pop = useRef(new Animated.Value(1)).current;
  const was = useRef(state);
  useEffect(() => {
    if (was.current === 'closed' && state !== 'closed') {
      pop.setValue(0);
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 5, tension: 160 }).start();
    }
    was.current = state;
  }, [state, pop]);
  const off = state === 'hidden' || state === 'closed';
  const r = height / 2;
  const chip = height - 10;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress || off}
      accessibilityRole="button"
      accessibilityLabel={
        state === 'hidden' ? `Réponse ${letter} retirée` : state === 'closed' ? `Réponse ${letter}, pas encore annoncée` : `Réponse ${letter} : ${text}`
      }
      accessibilityState={{ selected: state === 'selected' || state === 'locked', disabled: !onPress || off }}
      style={({ pressed }) => [{ width, height }, pressed && { transform: [{ scale: 0.97 }] }]}
    >
      <Animated.View
        style={[
          styles.answer,
          { borderRadius: r, borderColor: look.border, opacity: state === 'hidden' ? 0.45 : 1 },
          {
            transform: [
              { scale: beat.interpolate({ inputRange: [0, 1], outputRange: [1, state === 'selected' ? 1.015 : 1.035] }) },
              { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
            ],
          },
        ]}
      >
        <LinearGradient colors={look.bg} style={[StyleSheet.absoluteFill, { borderRadius: r }]} />
        <View style={[styles.shine, { borderRadius: r, height: height * 0.4 }]} />
        <LinearGradient colors={look.chip} style={[styles.chip, { width: chip, height: chip, borderRadius: chip / 2 }]}>
          <Text style={[styles.chipText, { fontSize: chip * 0.52, color: look.chipInk }]}>{letter}</Text>
        </LinearGradient>
        <Text style={[styles.answerText, { color: look.ink, fontSize: Math.min(17, height * 0.36) }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.62}>
          {off ? '' : text}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

// ── Jokers ──
// Les trois aides du Million d'Or, avec nos noms à nous.
export const JOKER_INFO: Record<JokerId, { label: string; icon: keyof typeof Ionicons.glyphMap; hint: string }> = {
  half: { label: 'Deux en\nmoins', icon: 'cut', hint: 'Retire deux mauvaises réponses' },
  crowd: { label: 'L’aide du\npublic', icon: 'people', hint: 'Un spectateur monte sur scène pour t’aider' },
  friend: { label: 'Un ami en\nrenfort', icon: 'call', hint: 'Un ami Zembo rejoint le live pour t’aider' },
};

export function JokerButton({
  id,
  used,
  active,
  width,
  height,
  onPress,
}: {
  id: JokerId;
  used: boolean;
  /** ce joker est en cours */
  active?: boolean;
  width: number;
  height: number;
  onPress?: () => void;
}) {
  const info = JOKER_INFO[id];
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 500, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 500, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, pulse]);
  const off = used && !active;
  const r = height / 2;
  const tint = off ? 'rgba(255,255,255,0.4)' : GOLD;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress || off}
      accessibilityRole="button"
      accessibilityLabel={`Joker : ${info.label.replace('\n', ' ')}${off ? ', déjà utilisé' : ''}`}
      accessibilityHint={info.hint}
      style={({ pressed }) => [{ width, height }, pressed && { transform: [{ scale: 0.96 }] }]}
    >
      <View style={[styles.joker, { borderRadius: r, borderColor: off ? 'rgba(160,165,190,0.35)' : GOLD, opacity: off ? 0.55 : !onPress && !active ? 0.75 : 1 }]}>
        <LinearGradient colors={off ? ['#1A1D33', '#0D0F20'] : ['#151F6A', '#070B30']} style={[StyleSheet.absoluteFill, { borderRadius: r }]} />
        {active && <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: r, backgroundColor: 'rgba(243,210,122,0.35)', opacity: pulse }]} />}
        <Ionicons name={info.icon} size={height * 0.42} color={tint} />
        <Text
          style={[styles.jokerText, { color: off ? 'rgba(255,255,255,0.5)' : '#FFFFFF', fontSize: Math.min(12.5, height * 0.27) }, off && styles.strike]}
          numberOfLines={2}
        >
          {info.label}
        </Text>
      </View>
    </Pressable>
  );
}

// ── Chronomètre ──
export function TimerBar({ leftMs, totalMs, running, warn, height = 34 }: { leftMs: number; totalMs: number; running: boolean; warn: boolean; height?: number }) {
  const secs = Math.ceil(leftMs / 1000);
  const ratio = Math.max(0, Math.min(1, leftMs / totalMs));
  // les cinq dernières secondes : la barre clignote en rouge
  const blink = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!warn) {
      blink.stopAnimation();
      blink.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.35, duration: 250, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 250, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [warn, blink]);
  return (
    <View
      style={[styles.timer, { height, borderRadius: height / 2, borderColor: warn ? '#FF7A7A' : GOLD }]}
      accessibilityRole="timer"
      accessibilityLabel={`${secs} secondes${running ? '' : ', chronomètre arrêté'}`}
    >
      <Ionicons name={running ? 'stopwatch-outline' : 'pause'} size={height * 0.56} color={warn ? '#FF7A7A' : GOLD} />
      <Text style={[styles.timerText, { fontSize: height * 0.46, color: warn ? '#FF9A9A' : '#FFFFFF' }]}>{secs} s</Text>
      <View style={[styles.track, { height: height * 0.36, borderRadius: height * 0.18 }]}>
        <Animated.View style={{ width: `${ratio * 100}%`, height: '100%', borderRadius: height * 0.18, overflow: 'hidden', opacity: running ? blink : 0.55 }}>
          <LinearGradient colors={warn ? ['#FF9A9A', '#E0303F'] : ['#FFF0B8', '#E9B949']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  answer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 5,
    paddingRight: 12,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  shine: { position: 'absolute', left: 1, right: 1, top: 1, backgroundColor: 'rgba(255,255,255,0.1)' },
  chip: { alignItems: 'center', justifyContent: 'center' },
  chipText: { fontWeight: '900' },
  answerText: { flex: 1, fontWeight: '800' },
  joker: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 8, borderWidth: 1.5, overflow: 'hidden' },
  jokerText: { fontWeight: '800', lineHeight: 14 },
  strike: { textDecorationLine: 'line-through' },
  timer: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, borderWidth: 1.5, backgroundColor: 'rgba(6,9,40,0.9)' },
  timerText: { fontWeight: '900', minWidth: 38, fontVariant: ['tabular-nums'] },
  track: { flex: 1, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
});
