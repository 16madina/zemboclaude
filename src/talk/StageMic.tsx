import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, RoundedRect, Skia, vec } from '@shopify/react-native-skia';

// Micro de studio Zembo (noir et or, un Z sur le corps) devant la personne au mic dans Mic d'Or Thérapie.
// Étape A : dessiné par l'app par-dessus la vidéo, à la même place chez tout le monde (personne au mic,
// hôte et spectateurs). Il ne suit pas encore le visage : ce sera l'étape suivante (dans la vidéo elle-même).

// Dessin dans une boîte de 100 de large sur 280 de haut, mis à l'échelle de l'écran.
const BOX_W = 100;
const BOX_H = 280;

const GOLD = ['#7A5212', '#F7DE8A', '#C9962E', '#FFF1B8', '#8C6118'];
const GOLD_POS = [0, 0.3, 0.55, 0.72, 1];

const svg = (d: string) => Skia.Path.MakeFromSVGString(d)!;

function useMicPaths() {
  return useMemo(() => {
    // grille : traits fins dans la capsule
    let mesh = '';
    for (let y = 3; y < 110; y += 4.6) mesh += `M18 ${y.toFixed(1)} L82 ${y.toFixed(1)} `;
    for (let x = 21; x < 82; x += 4.6) mesh += `M${x.toFixed(1)} 0 L${x.toFixed(1)} 110 `;
    return {
      mesh: svg(mesh),
      // capsule : rectangle de 64 x 110 aux bouts arrondis (rayon 32)
      capsule: svg('M50 0 A32 32 0 0 1 82 32 L82 78 A32 32 0 0 1 18 78 L18 32 A32 32 0 0 1 50 0 Z'),
      // le Z
      z: svg('M44.5 127.5 L55.5 127.5 L44.5 139 L55.5 139'),
      // suspension : fourche en U autour du corps, et ses deux bras
      fork: svg('M5 112 C5 166 95 166 95 112'),
      arms: svg('M5 112 L26 120 M95 112 L74 120'),
    };
  }, []);
}

export function StageMic({ visible }: { visible: boolean }) {
  const { width, height } = useWindowDimensions();
  const p = useMicPaths();
  // taille et place : en bas au centre, le haut de la grille à hauteur du menton
  const w = Math.round(width * 0.34);
  const s = w / BOX_W;
  const top = Math.round(height * 0.56);
  const h = Math.max(height - top, BOX_H * s);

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
  const goldH = (x0: number, x1: number) => <LinearGradient start={vec(x0, 0)} end={vec(x1, 0)} colors={GOLD} positions={GOLD_POS} />;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.wrap,
        {
          left: (width - w) / 2,
          top,
          width: w,
          height: h,
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0, 0.97] }),
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [h * 0.35, 0] }) }],
        },
      ]}
    >
      <Canvas style={{ width: w, height: h }}>
        <Group transform={[{ scale: s }]}>
          {/* pied : descend jusqu'en bas de l'écran */}
          <RoundedRect x={45.5} y={150} width={9} height={h / s} r={3}>
            <LinearGradient start={vec(45.5, 0)} end={vec(54.5, 0)} colors={['#050505', '#3A3A3A', '#0A0A0A']} />
          </RoundedRect>
          <RoundedRect x={44} y={150} width={12} height={5} r={2}>
            {goldH(44, 56)}
          </RoundedRect>

          {/* halo doré derrière la grille */}
          <RoundedRect x={14} y={-4} width={72} height={118} r={36} color="rgba(243,194,74,0.35)">
            <BlurMask blur={12} style="normal" />
          </RoundedRect>

          {/* grille dorée */}
          <Path path={p.capsule}>{goldH(18, 82)}</Path>
          <Group clip={p.capsule}>
            <Path path={p.mesh} style="stroke" strokeWidth={0.7} color="rgba(40,24,2,0.55)" />
            {/* reflet de lumière */}
            <RoundedRect x={29} y={8} width={7} height={88} r={4} color="rgba(255,255,255,0.32)">
              <BlurMask blur={2.5} style="normal" />
            </RoundedRect>
            {/* ombre sur le côté */}
            <RoundedRect x={70} y={0} width={14} height={110} r={0} color="rgba(0,0,0,0.22)">
              <BlurMask blur={4} style="normal" />
            </RoundedRect>
          </Group>
          <Path path={p.capsule} style="stroke" strokeWidth={1.2} color="rgba(60,36,4,0.8)" />
          {/* bague noire au milieu de la grille */}
          <RoundedRect x={17} y={50} width={66} height={9} r={2} color="#0B0B0B" />
          <RoundedRect x={17} y={50} width={66} height={1.4} r={0.7}>
            {goldH(17, 83)}
          </RoundedRect>
          <RoundedRect x={17} y={57.6} width={66} height={1.4} r={0.7}>
            {goldH(17, 83)}
          </RoundedRect>

          {/* corps noir */}
          <RoundedRect x={26} y={104} width={48} height={56} r={10}>
            <LinearGradient start={vec(26, 0)} end={vec(74, 0)} colors={['#000000', '#2B2B2B', '#0D0D0D', '#1E1E1E', '#000000']} />
          </RoundedRect>
          <RoundedRect x={26} y={104} width={48} height={56} r={10} style="stroke" strokeWidth={1.6}>
            {goldH(26, 74)}
          </RoundedRect>
          <RoundedRect x={26} y={104} width={48} height={4} r={2}>
            {goldH(26, 74)}
          </RoundedRect>

          {/* fourche de suspension */}
          <Path path={p.fork} style="stroke" strokeWidth={3.4} strokeCap="round">
            {goldH(5, 95)}
          </Path>
          <Path path={p.arms} style="stroke" strokeWidth={2.6} strokeCap="round">
            {goldH(5, 95)}
          </Path>

          {/* badge Z */}
          <Circle cx={50} cy={133} r={12.5}>
            <LinearGradient start={vec(37, 120)} end={vec(63, 146)} colors={GOLD} positions={GOLD_POS} />
          </Circle>
          <Circle cx={50} cy={133} r={12.5} style="stroke" strokeWidth={1} color="rgba(40,24,2,0.8)" />
          <Path path={p.z} style="stroke" strokeWidth={3} strokeJoin="miter" strokeCap="square" color="#0B0B0B" />
        </Group>
      </Canvas>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 14, shadowOffset: { width: 0, height: 8 } },
});
