import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { hx } from '../live/quiet';
import type { Seat, ThrowEvent } from './data';

// Lancers de Zembo Table, poker-style : objets en 3D (créés avec Grok), qui volent jusqu'à la bulle visée
// puis font leur effet (bonk + étoiles, éclaboussure de tomate ou d'œuf, âne sur la tête, couronne…).

const IMG = {
  hammer: require('../../assets/throws/hammer.png'),
  donkey: require('../../assets/throws/donkey.png'),
  tomato: require('../../assets/throws/tomato.png'),
  egg: require('../../assets/throws/egg.png'),
  rose: require('../../assets/throws/rose.png'),
  clap: require('../../assets/throws/clap.png'),
  heart: require('../../assets/throws/heart.png'),
  crown: require('../../assets/throws/crown.png'),
  star: require('../../assets/throws/star.png'),
  splat_tomato: require('../../assets/throws/splat_tomato.png'),
  splat_egg: require('../../assets/throws/splat_egg.png'),
};
type Kind = 'hammer' | 'donkey' | 'tomato' | 'egg' | 'rose' | 'clap' | 'heart' | 'crown';

/** L'image 3D d'un objet à lancer (pour le menu et l'animation) */
export const throwImage = (kind: string) => IMG[(kind in IMG ? kind : 'hammer') as Kind];

/** Durée du vol : la bulle tremble et le téléphone vibre à l'arrivée */
export const FLIGHT = 640;
const IMPACT = 2100;

type P = { x: number; y: number };

export function ThrowFx({ kind, from, to, size }: { kind: string; from: P; to: P; size: number }) {
  const [fly] = useState(() => new Animated.Value(0));
  const [hit] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.sequence([
      Animated.timing(fly, { toValue: 1, duration: FLIGHT, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(hit, { toValue: 1, duration: IMPACT, easing: Easing.linear, useNativeDriver: true }),
    ]).start();
  }, [fly, hit]);

  const tease = kind === 'hammer' || kind === 'donkey' || kind === 'tomato' || kind === 'egg';
  const O = 58; // taille de l'objet en vol
  const peak = Math.min(from.y, to.y) - 120;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* le vol : une courbe, l'objet grossit puis se pose ; les objets « méchants » tournent sur eux-mêmes */}
      <Animated.Image
        source={throwImage(kind)}
        resizeMode="contain"
        style={{
          position: 'absolute',
          width: O,
          height: O,
          opacity: fly.interpolate({ inputRange: [0, 0.97, 1], outputRange: [1, 1, 0] }),
          transform: [
            { translateX: fly.interpolate({ inputRange: [0, 1], outputRange: [from.x - O / 2, to.x - O / 2] }) },
            { translateY: fly.interpolate({ inputRange: [0, 0.5, 1], outputRange: [from.y - O / 2, peak, to.y - O / 2] }) },
            { rotate: fly.interpolate({ inputRange: [0, 1], outputRange: ['0deg', tease ? '-680deg' : '-20deg'] }) },
            { scale: fly.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.6, 1.35, 1] }) },
          ],
        }}
      />
      <Impact kind={kind} hit={hit} to={to} size={size} />
    </View>
  );
}

function Impact({ kind, hit, to, size }: { kind: string; hit: Animated.Value; to: P; size: number }) {
  const fade = (end = 0.78) => hit.interpolate({ inputRange: [0, 0.03, end, 1], outputRange: [0, 1, 1, 0] });

  // marteau : il s'abat sur la tête (bonk), puis des étoiles tournent autour
  if (kind === 'hammer') {
    const H = size * 0.85;
    return (
      <>
        <Animated.Image
          source={IMG.hammer}
          resizeMode="contain"
          style={[
            img(to.x + size * 0.18, to.y - size * 0.62, H),
            {
              opacity: hit.interpolate({ inputRange: [0, 0.03, 0.3, 0.42], outputRange: [0, 1, 1, 0] }),
              transform: [{ rotate: hit.interpolate({ inputRange: [0, 0.07, 0.12, 0.22], outputRange: ['-55deg', '25deg', '5deg', '-25deg'] }) }],
            },
          ]}
        />
        <Orbit hit={hit} to={to} size={size} />
      </>
    );
  }

  // tomate, œuf : ça s'écrase sur la photo, puis ça coule
  if (kind === 'tomato' || kind === 'egg') {
    const S = size * 1.35;
    return (
      <Animated.Image
        source={kind === 'tomato' ? IMG.splat_tomato : IMG.splat_egg}
        resizeMode="contain"
        style={[
          img(to.x, to.y, S),
          {
            opacity: fade(0.8),
            transform: [
              { scale: hit.interpolate({ inputRange: [0, 0.06, 0.12, 1], outputRange: [0.25, 1.18, 1, 1] }) },
              { translateY: hit.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0, size * 0.16] }) },
            ],
          },
        ]}
      />
    );
  }

  // âne : la tête d'âne se pose sur la personne et se dandine
  if (kind === 'donkey') {
    const D = size * 1.1;
    return (
      <Animated.Image
        source={IMG.donkey}
        resizeMode="contain"
        style={[
          img(to.x, to.y - size * 0.12, D),
          {
            opacity: fade(0.8),
            transform: [
              { scale: hit.interpolate({ inputRange: [0, 0.08, 0.16], outputRange: [0.3, 1.25, 1], extrapolate: 'clamp' }) },
              {
                rotate: hit.interpolate({
                  inputRange: [0, 0.15, 0.27, 0.39, 0.51, 0.63],
                  outputRange: ['0deg', '-12deg', '10deg', '-8deg', '6deg', '0deg'],
                  extrapolate: 'clamp',
                }),
              },
            ],
          },
        ]}
      />
    );
  }

  // couronne : elle tombe sur la tête et rebondit
  if (kind === 'crown') {
    const C = size * 0.75;
    return (
      <>
        <Animated.Image
          source={IMG.crown}
          resizeMode="contain"
          style={[
            img(to.x, to.y - size * 0.62, C),
            {
              opacity: fade(0.82),
              transform: [{ translateY: hit.interpolate({ inputRange: [0, 0.1, 0.16, 0.22], outputRange: [-36, 0, -9, 0], extrapolate: 'clamp' }) }],
            },
          ]}
        />
        <Sparkles hit={hit} to={{ x: to.x, y: to.y - size * 0.62 }} size={size * 0.8} />
      </>
    );
  }

  // rose, cœur, bravo : l'objet éclot sur la bulle puis se disperse en petites copies
  const B = size * 0.8;
  return (
    <>
      <Animated.Image
        source={throwImage(kind)}
        resizeMode="contain"
        style={[
          img(to.x, to.y, B),
          {
            opacity: hit.interpolate({ inputRange: [0, 0.03, 0.35, 0.5], outputRange: [0, 1, 1, 0] }),
            transform: [{ scale: hit.interpolate({ inputRange: [0, 0.08, 0.16], outputRange: [0.4, 1.3, 1], extrapolate: 'clamp' }) }],
          },
        ]}
      />
      {Array.from({ length: 7 }, (_, k) => {
        const a = (k / 7) * Math.PI * 2 - Math.PI / 2;
        const r = size * (0.85 + (k % 2) * 0.25);
        const m = 22 + (k % 3) * 4;
        return (
          <Animated.Image
            key={k}
            source={throwImage(kind)}
            resizeMode="contain"
            style={[
              img(to.x, to.y, m),
              {
                opacity: hit.interpolate({ inputRange: [0, 0.3, 0.36, 0.85, 1], outputRange: [0, 0, 1, 1, 0] }),
                transform: [
                  { translateX: hit.interpolate({ inputRange: [0.3, 1], outputRange: [0, Math.cos(a) * r], extrapolate: 'clamp' }) },
                  // un peu de gravité : ça retombe
                  { translateY: hit.interpolate({ inputRange: [0.3, 0.65, 1], outputRange: [0, Math.sin(a) * r, Math.sin(a) * r + size * 0.5], extrapolate: 'clamp' }) },
                  { rotate: hit.interpolate({ inputRange: [0.3, 1], outputRange: ['0deg', `${k % 2 ? 160 : -160}deg`], extrapolate: 'clamp' }) },
                ],
              },
            ]}
          />
        );
      })}
    </>
  );
}

/** Étoiles qui tournent autour de la tête (après le marteau) */
function Orbit({ hit, to, size }: { hit: Animated.Value; to: P; size: number }) {
  const cy = to.y - size * 0.5;
  return (
    <>
      {Array.from({ length: 5 }, (_, k) => {
        const s = 20 + (k % 2) * 6;
        // un tour et demi autour de la tête, sur une ellipse (effet de profondeur)
        const steps = 12;
        const inputRange = Array.from({ length: steps + 1 }, (_, i) => 0.1 + (0.8 * i) / steps);
        const ang = (i: number) => (k / 5) * Math.PI * 2 + (i / steps) * Math.PI * 3;
        return (
          <Animated.Image
            key={k}
            source={IMG.star}
            resizeMode="contain"
            style={[
              img(to.x, cy, s),
              {
                opacity: hit.interpolate({ inputRange: [0, 0.1, 0.16, 0.8, 0.95], outputRange: [0, 0, 1, 1, 0] }),
                transform: [
                  { translateX: hit.interpolate({ inputRange, outputRange: inputRange.map((_, i) => Math.cos(ang(i)) * size * 0.62), extrapolate: 'clamp' }) },
                  { translateY: hit.interpolate({ inputRange, outputRange: inputRange.map((_, i) => Math.sin(ang(i)) * size * 0.2), extrapolate: 'clamp' }) },
                  { scale: hit.interpolate({ inputRange, outputRange: inputRange.map((_, i) => 0.8 + 0.35 * Math.sin(ang(i))), extrapolate: 'clamp' }) },
                ],
              },
            ]}
          />
        );
      })}
    </>
  );
}

/** Petites étoiles qui scintillent (couronne) */
function Sparkles({ hit, to, size }: { hit: Animated.Value; to: P; size: number }) {
  return (
    <>
      {Array.from({ length: 4 }, (_, k) => {
        const a = (k / 4) * Math.PI * 2 + 0.6;
        return (
          <Animated.Image
            key={k}
            source={IMG.star}
            resizeMode="contain"
            style={[
              img(to.x + Math.cos(a) * size * 0.6, to.y + Math.sin(a) * size * 0.35, 16),
              {
                opacity: hit.interpolate({ inputRange: [0, 0.12 + k * 0.05, 0.2 + k * 0.05, 0.4 + k * 0.05], outputRange: [0, 0, 1, 0], extrapolate: 'clamp' }),
                transform: [{ scale: hit.interpolate({ inputRange: [0.12 + k * 0.05, 0.2 + k * 0.05, 0.4 + k * 0.05], outputRange: [0.2, 1.3, 0.4], extrapolate: 'clamp' }) }],
              },
            ]}
          />
        );
      })}
    </>
  );
}

/** Une image carrée centrée sur (x, y) */
const img = (x: number, y: number, s: number) => ({ position: 'absolute' as const, left: x - s / 2, top: y - s / 2, width: s, height: s });

/**
 * La personne visée sent le coup : le téléphone vibre à l'arrivée de l'objet
 * (seulement le sien, pas celui de toute la salle).
 */
export function useThrowHaptics(throws: ThrowEvent[], seats: Seat[]) {
  const done = useRef(new Set<string>());
  useEffect(() => {
    for (const e of throws) {
      if (done.current.has(e.id)) continue;
      done.current.add(e.id);
      if (!seats.find((s) => s.n === e.n)?.you) continue;
      setTimeout(() => buzz(e.kind), FLIGHT);
    }
  }, [throws, seats]);
}

/** La vibration de la personne touchée (un coup, un « splotch », une caresse…) */
export function buzz(kind: string) {
  const at = (ms: number, f: () => void) => setTimeout(f, ms);
  const { Heavy, Medium, Light } = Haptics.ImpactFeedbackStyle;
  if (kind === 'hammer' || kind === 'donkey') {
    // le coup : fort, deux fois
    void hx.impactAsync(Heavy).catch(() => {});
    at(130, () => void hx.impactAsync(Heavy).catch(() => {}));
  } else if (kind === 'tomato' || kind === 'egg') {
    // « splotch » : un choc puis deux petits rebonds
    void hx.impactAsync(Heavy).catch(() => {});
    at(90, () => void hx.impactAsync(Medium).catch(() => {}));
    at(190, () => void hx.impactAsync(Light).catch(() => {}));
  } else if (kind === 'crown') {
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  } else {
    // rose, cœur, bravo : une caresse
    void hx.impactAsync(Light).catch(() => {});
  }
}
