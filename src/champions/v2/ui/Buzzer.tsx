// Le buzzer d'un candidat, sous sa vignette (maquette du Grand Buzz) : un gros bouton bombé et brillant,
// bleu, posé sur un socle rond doré, avec une lueur dessous. Il devient rouge quand le candidat a buzzé,
// pour que les spectateurs voient tout de suite qui a la parole. Celui du joueur lui-même se touche pour buzzer.

import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurMask, Canvas, Group, LinearGradient, Oval, Path, RoundedRect, Skia, vec } from '@shopify/react-native-skia';

export type BuzzerState = 'open' | 'buzzed' | 'locked' | 'qualified';

/** dôme : haut clair, couleur, bas sombre ; lueur sous le socle */
const LOOK = {
  open: { dome: ['#9CC2FF', '#3C74FF', '#1F4FE0', '#0F2C93'], glow: 'rgba(70,130,255,0.85)', text: '#FFFFFF' },
  buzzed: { dome: ['#FFB0A8', '#FF3B3B', '#E01622', '#8E0610'], glow: 'rgba(255,50,50,0.95)', text: '#FFFFFF' },
  locked: { dome: ['#B9BDC9', '#7A7F90', '#5A5F70', '#33374A'], glow: 'rgba(120,125,145,0.4)', text: '#E8EAF0' },
  qualified: { dome: ['#FFF4C2', '#F6CF5E', '#DDA834', '#8C5F0E'], glow: 'rgba(255,200,80,0.9)', text: '#3A2604' },
} as const;

const GOLD_SIDE = ['#5E3F08', '#B98A2A', '#FFE7A0', '#D8A73F', '#8A6214', '#4E3405'];
const GOLD_TOP = ['#FFF3C4', '#F2CC6A', '#B8842A'];

export function Buzzer({ state, width, height, onPress }: { state: BuzzerState; width: number; height: number; onPress?: () => void }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (state !== 'buzzed') return void pulse.setValue(0);
    // il vient de buzzer : le bouton s'enfonce et rebondit, puis la lueur rouge pulse
    press.setValue(1);
    Animated.spring(press, { toValue: 0, useNativeDriver: true, friction: 4, tension: 140 }).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 360, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.3, duration: 360, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [state, pulse, press]);

  const W = width;
  const H = height;
  const look = LOOK[state];
  const cx = W / 2;
  // socle : un cylindre doré (dessus en ellipse, flanc, bord du bas arrondi)
  const baseRx = W * 0.47;
  const baseRy = H * 0.1;
  const baseTop = H * 0.62;
  const baseBot = H * 0.84;
  // dôme du bouton, posé dans la bague du socle
  const domeRx = W * 0.38;
  const domeTop = H * 0.0;
  const domeBot = baseTop + baseRy * 0.15;
  const side = Skia.PathBuilder.Make()
    .addRect({ x: cx - baseRx, y: baseTop, width: baseRx * 2, height: baseBot - baseTop })
    .addOval({ x: cx - baseRx, y: baseBot - baseRy, width: baseRx * 2, height: baseRy * 2 })
    .detach();
  const dome = Skia.PathBuilder.Make()
    .addRRect(Skia.RRectXY({ x: cx - domeRx, y: domeTop, width: domeRx * 2, height: domeBot - domeTop }, domeRx * 0.92, H * 0.34))
    .addOval({ x: cx - domeRx, y: domeBot - baseRy * 0.85, width: domeRx * 2, height: baseRy * 1.7 })
    .detach();
  const label = state === 'qualified' ? 'QUALIFIÉ' : 'BUZZ';

  const body = (
    <View style={{ width: W, height: H }}>
      {/* lueur au sol, qui pulse quand il a buzzé */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: state === 'buzzed' ? pulse : 0.75 }]} pointerEvents="none">
        <Canvas style={{ width: W, height: H }}>
          <Oval x={cx - W * 0.4} y={baseBot - H * 0.05} width={W * 0.8} height={H * 0.12} color={look.glow}>
            <BlurMask blur={H * 0.045} style="normal" />
          </Oval>
        </Canvas>
      </Animated.View>
      {/* socle doré */}
      <Canvas style={[StyleSheet.absoluteFill, { width: W, height: H }]} pointerEvents="none">
        <Path path={side}>
          <LinearGradient start={vec(cx - baseRx, 0)} end={vec(cx + baseRx, 0)} colors={[...GOLD_SIDE]} />
        </Path>
        <Oval x={cx - baseRx} y={baseTop - baseRy} width={baseRx * 2} height={baseRy * 2}>
          <LinearGradient start={vec(0, baseTop - baseRy)} end={vec(0, baseTop + baseRy)} colors={[...GOLD_TOP]} />
        </Oval>
        {/* la bague sombre où s'enfonce le bouton */}
        <Oval x={cx - domeRx * 1.06} y={baseTop - baseRy * 0.78} width={domeRx * 2.12} height={baseRy * 1.56} color="#3A2706" />
      </Canvas>
      {/* le bouton (il s'enfonce un instant quand on buzze) */}
      <Animated.View
        style={[StyleSheet.absoluteFill, { transform: [{ translateY: press.interpolate({ inputRange: [0, 1], outputRange: [0, H * 0.08] }) }] }]}
        pointerEvents="none"
      >
        <Canvas style={{ width: W, height: H }}>
          <Group>
            <Path path={dome}>
              <LinearGradient start={vec(0, domeTop)} end={vec(0, domeBot + baseRy)} colors={[...look.dome]} positions={[0, 0.3, 0.68, 1]} />
            </Path>
            {/* reflets : une bande claire en haut, un liseré en bas */}
            <RoundedRect x={cx - domeRx * 0.72} y={domeTop + H * 0.035} width={domeRx * 1.44} height={H * 0.13} r={H * 0.065} opacity={0.55}>
              <LinearGradient start={vec(0, domeTop)} end={vec(0, domeTop + H * 0.17)} colors={['rgba(255,255,255,0.95)', 'rgba(255,255,255,0)']} />
            </RoundedRect>
            <Oval x={cx - domeRx * 0.8} y={domeBot - baseRy * 0.5} width={domeRx * 1.6} height={baseRy * 0.9} color="rgba(255,255,255,0.16)" />
          </Group>
        </Canvas>
        <View style={[styles.label, { top: domeTop, height: domeBot - domeTop, left: cx - domeRx, width: domeRx * 2 }]}>
          <Text
            style={[styles.text, { color: look.text, fontSize: Math.min(H * 0.27, (domeRx * 1.8) / (label.length * 0.72)) }, state === 'qualified' && styles.textDark]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
          >
            {label}
          </Text>
        </View>
      </Animated.View>
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel="Buzzer">
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  label: { position: 'absolute', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  text: {
    fontWeight: '900',
    fontStyle: 'italic',
    letterSpacing: 0.5,
    textShadowColor: 'rgba(0,0,30,0.85)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 2,
  },
  textDark: { textShadowColor: 'rgba(255,255,255,0.5)', textShadowOffset: { width: 0, height: 1 } },
});
