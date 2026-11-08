import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, RadialGradient, Rect, RoundedRect, Skia, vec } from '@shopify/react-native-skia';

// Micro Zembo (noir et or, un Z sur le corps) devant la personne au mic dans Mic d'Or Thérapie.
// Étape A : dessiné par l'app par-dessus la vidéo, à la même place chez tout le monde (personne au mic,
// hôte et spectateurs). Il ne suit pas encore le visage : ce sera l'étape suivante (dans la vidéo elle-même).

// Micro de radio vintage (comme la maquette Zembo) : grille bombée à fentes horizontales dans un cadre doré,
// bague dorée, corps noir avec un grand badge Z, suspension dorée (montants, élastiques, anneau, fourche).
// Dessin dans une boîte de 100 de large sur 200 de haut (le pied continue jusqu'en bas), mis à l'échelle.
const BOX_W = 100;
const BOX_H = 200;

const GOLD = ['#6E4A10', '#E9C766', '#FFF0B3', '#C8952C', '#F2D27A', '#6E4A10'];
const GOLD_POS = [0, 0.22, 0.45, 0.62, 0.85, 1];
const BLACK = ['#000000', '#2E2E2E', '#0A0A0A', '#1C1C1C', '#000000'];
const BLACK_POS = [0, 0.3, 0.55, 0.8, 1];

const svg = (d: string) => Skia.Path.MakeFromSVGString(d)!;

function useMicPaths() {
  return useMemo(
    () => ({
      domeOut: svg('M20 30 A30 30 0 0 1 80 30 L80 88 L20 88 Z'),
      domeIn: svg('M24.5 30 A25.5 25.5 0 0 1 75.5 30 L75.5 86 L24.5 86 Z'),
      body: svg('M25 99 L75 99 L75 150 Q75 162 63 162 L37 162 Q25 162 25 150 Z'),
      z: svg('M43.5 120.5 L56.5 120.5 L43.5 133.5 L56.5 133.5'),
      ringBack: svg('M4 150 A46 9 0 0 1 96 150'),
      ringFront: svg('M4 150 A46 9 0 0 0 96 150'),
      elastics: svg('M8 116 L25 136 M8 136 L25 116 M92 116 L75 136 M92 136 L75 116'),
      yoke: svg('M6 176 Q50 196 94 176'),
      struts: svg('M30 166 L44 188 M70 166 L56 188'),
    }),
    [],
  );
}

/** Où poser le micro : x = centre (fraction de la largeur de l'écran), y = haut de la grille (fraction de la hauteur), scale = 1 pour la taille normale */
export type MicSpot = { x: number; y: number; scale: number };
/** Place par défaut : au centre, la grille juste sous la bouche d'un cadrage selfie habituel */
export const DEFAULT_SPOT: MicSpot = { x: 0.5, y: 0.53, scale: 1 };

export function StageMic({ visible, spot }: { visible: boolean; spot?: MicSpot | null }) {
  const { width, height } = useWindowDimensions();
  const p = useMicPaths();
  // taille : un tiers de la largeur de l'écran (assez grand pour être beau, sans cacher le visage)
  const w = Math.round(width * 0.32);
  const s = w / BOX_W;
  const h = height; // le pied descend toujours jusqu'en bas, où que soit le micro

  // déplacement en douceur vers la place demandée (comme un pied de micro qu'on fait glisser)
  const target = spot ?? DEFAULT_SPOT;
  const pos = useRef(new Animated.ValueXY({ x: target.x * width - w / 2, y: target.y * height })).current;
  const size = useRef(new Animated.Value(target.scale)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.timing(pos, {
        toValue: { x: target.x * width - w / 2, y: target.y * height },
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(size, { toValue: target.scale, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [target.x, target.y, target.scale, width, height, w, pos, size]);

  // apparition / disparition en douceur
  const v = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const [shown, setShown] = useState(visible);
  useEffect(() => {
    if (visible) setShown(true);
    Animated.timing(v, {
      toValue: visible ? 1 : 0,
      duration: visible ? 520 : 320,
      easing: visible ? Easing.out(Easing.back(1.3)) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => finished && !visible && setShown(false));
  }, [visible, v]);

  if (!shown) return null;
  const gold = (x0: number, x1: number) => <LinearGradient start={vec(x0, 0)} end={vec(x1, 0)} colors={GOLD} positions={GOLD_POS} />;
  const slats = Array.from({ length: 14 }, (_, i) => 8 + 5.6 * i);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.wrap,
        {
          width: w,
          height: h,
          opacity: v,
          transformOrigin: 'top',
          transform: [
            { translateX: pos.x },
            { translateY: Animated.add(pos.y, v.interpolate({ inputRange: [0, 1], outputRange: [height * 0.25, 0] })) },
            { scale: size },
          ],
        },
      ]}
    >
      <Canvas style={{ width: w, height: h }}>
        <Group transform={[{ scale: s }]}>
          {/* pied : descend jusqu'en bas de l'écran */}
          <Rect x={48.3} y={194} width={3.4} height={h / s}>
            <LinearGradient start={vec(48.3, 0)} end={vec(51.7, 0)} colors={BLACK} positions={BLACK_POS} />
          </Rect>
          {/* halo doré derrière la grille */}
          <Path path={p.domeOut} color="rgba(243,194,74,0.35)">
            <BlurMask blur={10} style="normal" />
          </Path>
          {/* arrière de l'anneau de suspension */}
          <Path path={p.ringBack} style="stroke" strokeWidth={1.8} color="#8A6418" />

          {/* grille : cadre doré, fentes horizontales, montant central, reflet */}
          <Path path={p.domeOut}>{gold(20, 80)}</Path>
          <Path path={p.domeIn} color="#0D0B08" />
          <Group clip={p.domeIn}>
            {slats.map((y) => (
              <Rect key={y} x={20} y={y} width={60} height={3.1}>
                {gold(20, 80)}
              </Rect>
            ))}
            <Rect x={48.6} y={0} width={2.8} height={90}>
              {gold(48.6, 51.4)}
            </Rect>
            <RoundedRect x={30} y={4} width={5} height={80} r={2.5} color="rgba(255,255,255,0.28)">
              <BlurMask blur={2.4} style="normal" />
            </RoundedRect>
          </Group>
          <Path path={p.domeOut} style="stroke" strokeWidth={0.9} color="rgba(70,45,5,0.9)" />

          {/* bague dorée avec sa vis */}
          <RoundedRect x={17.5} y={87} width={65} height={12} r={2.5}>
            {gold(17.5, 82.5)}
          </RoundedRect>
          <RoundedRect x={17.5} y={87} width={65} height={12} r={2.5} style="stroke" strokeWidth={0.7} color="rgba(70,45,5,0.8)" />
          <Rect x={17.5} y={92.3} width={65} height={1} color="rgba(70,45,5,0.55)" />
          <Circle cx={50} cy={93} r={1.8} color="#3B2A08" />

          {/* corps noir */}
          <Path path={p.body}>
            <LinearGradient start={vec(25, 0)} end={vec(75, 0)} colors={BLACK} positions={BLACK_POS} />
          </Path>

          {/* grand badge Z */}
          <Circle cx={50} cy={127} r={16}>
            {gold(34, 66)}
          </Circle>
          <Circle cx={50} cy={127} r={13}>
            <RadialGradient c={vec(46, 122)} r={18} colors={['#2A2A2A', '#050505']} />
          </Circle>
          <Path path={p.z} style="stroke" strokeWidth={3.4} strokeCap="square" strokeJoin="miter">
            {gold(43, 57)}
          </Path>

          {/* suspension dorée : montants, élastiques en croix, anneau avant, fourche et moyeu */}
          <RoundedRect x={4.8} y={112} width={2.4} height={64} r={1.2}>
            {gold(4.8, 7.2)}
          </RoundedRect>
          <RoundedRect x={92.8} y={112} width={2.4} height={64} r={1.2}>
            {gold(92.8, 95.2)}
          </RoundedRect>
          <Circle cx={6} cy={112} r={2.2}>
            {gold(4, 8)}
          </Circle>
          <Circle cx={94} cy={112} r={2.2}>
            {gold(92, 96)}
          </Circle>
          <Path path={p.elastics} style="stroke" strokeWidth={1}>
            {gold(8, 92)}
          </Path>
          <Path path={p.ringFront} style="stroke" strokeWidth={2.2}>
            {gold(4, 96)}
          </Path>
          <Path path={p.yoke} style="stroke" strokeWidth={2} strokeCap="round">
            {gold(6, 94)}
          </Path>
          <Path path={p.struts} style="stroke" strokeWidth={1.4} strokeCap="round">
            {gold(30, 70)}
          </Path>
          <RoundedRect x={44} y={185} width={12} height={9} r={2.5}>
            {gold(44, 56)}
          </RoundedRect>
          <RoundedRect x={44} y={185} width={12} height={9} r={2.5} style="stroke" strokeWidth={0.5} color="rgba(70,45,5,0.8)" />
        </Group>
      </Canvas>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, top: 0, shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 14, shadowOffset: { width: 0, height: 8 } },
});
