// L'échelle des gains du Million d'Or : 15 plaques en relief, chacune animée séparément.
// C'est un vrai composant (pas une image de fond) : niveau en cours illuminé, niveaux réussis dorés,
// paliers de sécurité avec leur bouclier, et la plaque du million couronnée tout en haut.

import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { LADDER, fmt, isSafe } from '../rules';

export const GOLD = '#F3D27A';
export const GOLD2 = '#E9B949';
export const INK = '#1D1405';
export const BLUE = '#4C7DFF';

type PlateState = 'todo' | 'current' | 'passed';

export function Ladder({
  width,
  height,
  total,
  level,
  passed,
  party,
}: {
  width: number;
  height: number;
  /** questions de cette partie (les plaques au-dessus sont éteintes) */
  total: number;
  /** question en cours (0 : aucune) */
  level: number;
  /** niveaux réussis */
  passed: number;
  /** victoire : toutes les plaques s'illuminent */
  party?: boolean;
}) {
  const n = LADDER.length;
  const crown = Math.min(22, height * 0.07);
  const gap = Math.max(2, Math.round(height * 0.008));
  const plateH = (height - crown - gap * (n - 1)) / n;
  const arrow = Math.min(14, width * 0.09);
  return (
    <View style={{ width, height }}>
      <View style={{ height: crown, alignItems: 'center', justifyContent: 'flex-end', paddingLeft: arrow }}>
        <MaterialCommunityIcons name="crown" size={crown * 1.05} color={GOLD} style={{ marginBottom: -3 }} />
      </View>
      {Array.from({ length: n }, (_, k) => n - k).map((lvl) => (
        <View key={lvl} style={{ height: plateH, marginTop: lvl === n ? 0 : gap, flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ width: arrow, alignItems: 'center' }}>{lvl === level && <Ionicons name="caret-forward" size={arrow} color={GOLD} />}</View>
          <Plate
            lvl={lvl}
            height={plateH}
            state={lvl <= passed ? 'passed' : lvl === level ? 'current' : 'todo'}
            off={lvl > total}
            party={!!party && lvl <= total}
          />
        </View>
      ))}
    </View>
  );
}

function Plate({ lvl, height, state, off, party }: { lvl: number; height: number; state: PlateState; off: boolean; party: boolean }) {
  const top = lvl === LADDER.length;
  const safe = isSafe(lvl);
  // la plaque en cours respire ; une plaque qui vient d'être réussie fait un petit bond
  const glow = useRef(new Animated.Value(0)).current;
  const bump = useRef(new Animated.Value(0)).current;
  const was = useRef(state);
  useEffect(() => {
    if (state !== 'current' && !party) {
      glow.stopAnimation();
      glow.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(party ? lvl * 70 : 0),
        Animated.timing(glow, { toValue: 1, duration: party ? 320 : 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: party ? 320 : 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [state, party, glow, lvl]);
  useEffect(() => {
    if (state === 'passed' && was.current !== 'passed') {
      bump.setValue(0);
      Animated.sequence([
        Animated.timing(bump, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(bump, { toValue: 0, duration: 260, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]).start();
    }
    was.current = state;
  }, [state, bump]);

  const golden = !off && (top || (state === 'passed' && safe));
  // une plaque hors de la partie (essai court) est éteinte, mais reste opaque : elle passe devant la caméra
  const colors: [string, string, string] = off
    ? ['#141a4a', '#0B0F30', '#06081F']
    : state === 'current'
      ? ['#7B4DFF', '#4A22C9', '#2A1180']
      : golden
        ? ['#FFF0B8', '#E9B949', '#9A6A12']
        : state === 'passed'
          ? ['#2B3F9E', '#18246B', '#0C1244']
          : ['#18226E', '#0B113F', '#05082A'];
  const border = off
    ? top || safe
      ? '#6E5A2A'
      : '#232C66'
    : state === 'current' || safe || top
      ? GOLD
      : state === 'passed'
        ? '#B79A52'
        : '#4A66D8';
  const ink = off ? '#6F78A8' : golden ? INK : state === 'current' ? '#FFE9A6' : state === 'passed' ? GOLD : '#FFFFFF';
  const font = Math.min(16, height * 0.74);
  const r = height / 2;
  return (
    <Animated.View
      style={[
        styles.plate,
        { height, borderRadius: r, borderColor: border },
        { transform: [{ scale: bump.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }] },
      ]}
    >
      <LinearGradient colors={colors} style={[StyleSheet.absoluteFill, { borderRadius: r }]} />
      {/* le relief : un reflet clair en haut de la plaque */}
      <View style={[styles.shine, { borderRadius: r, height: height * 0.42 }]} />
      {(state === 'current' || party) && (
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: r, backgroundColor: party ? 'rgba(255,224,130,0.55)' : 'rgba(255,215,120,0.28)', opacity: glow }]} />
      )}
      <View style={[styles.num, { width: Math.min(height * 1.5, 34), borderTopLeftRadius: r, borderBottomLeftRadius: r, backgroundColor: golden ? 'rgba(29,20,5,0.16)' : 'rgba(0,0,0,0.28)' }]}>
        <Text style={[styles.numText, { fontSize: font, color: ink }]}>{lvl}</Text>
      </View>
      {safe && <Ionicons name="shield-checkmark" size={font * 0.8} color={off ? '#6E5A2A' : golden ? INK : GOLD} style={{ marginLeft: 3 }} />}
      <Text style={[styles.amount, { fontSize: font, color: ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {fmt(LADDER[lvl - 1])}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  plate: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.2,
    overflow: 'hidden',
  },
  shine: { position: 'absolute', left: 1, right: 1, top: 1, backgroundColor: 'rgba(255,255,255,0.13)' },
  num: { height: '100%', alignItems: 'center', justifyContent: 'center' },
  numText: { fontWeight: '900' },
  amount: { flex: 1, textAlign: 'right', paddingRight: 9, paddingLeft: 3, fontWeight: '900', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(0,0,0,0.55)', textShadowRadius: 2 },
});
