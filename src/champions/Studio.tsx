import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { BlurMask, Canvas, Circle, LinearGradient as SkLinear, Path, RadialGradient, Skia, vec } from '@shopify/react-native-skia';
import type { HostId, Mood } from './engine';
import { HOSTS } from './hosts';

// Le plateau télé du Défi des Champions : décor bleu nuit et or, projecteurs qui balaient la scène,
// et l'animateur au milieu. PHASE 1 : avatar de démonstration (Yves : son entrée filmée puis une image ;
// Deena : une image), animé par de petits mouvements selon ce qui se passe. L'avatar 3D ou vidéo en temps
// réel (gestes, synchronisation des lèvres) arrive en phase 3/4.

export const GOLD = '#F3D27A';
export const GOLD_DEEP = '#B8862B';
export const NAVY = '#0B1036';

// Le plateau : l'image du décor (assets/champions/plateau.jpg, 941 × 1672) et, par-dessus, les jeux de lumière animés.
// Les positions ci-dessous sont en pixels de l'image ; elles sont converties en points d'écran selon le cadrage.
const PLATEAU = require('../../assets/champions/plateau.jpg');
const IMG = { w: 941, h: 1672 };
/** la rangée de petits projecteurs au pied du mur : elle vient se poser juste au-dessus de la carte de la question */
const STAGE_Y = 912;
const BULBS = {
  // en haut (gold / bleu), sur la grande arche, au-dessus du mur
  top: [
    [62, 15, 'g'],
    [330, 25, 'b'],
    [603, 22, 'b'],
    [870, 15, 'g'],
  ],
  arch: [
    [48, 258, 'b'],
    [160, 272, 'g'],
    [267, 295, 'b'],
    [396, 318, 'g'],
    [543, 318, 'g'],
    [672, 295, 'b'],
    [782, 272, 'g'],
    [900, 256, 'b'],
  ],
  wall: [
    [178, 507, 'g'],
    [348, 515, 'b'],
    [595, 515, 'b'],
    [762, 507, 'g'],
  ],
  stage: [
    [262, 912, 'g'],
    [374, 912, 'b'],
    [469, 910, 'g'],
    [566, 912, 'b'],
    [678, 912, 'g'],
  ],
} as const;
const WALL = { x: 165, y: 560, w: 610, h: 330 };
const PANELS = [
  { x: 0, y: 490, w: 95, h: 380 },
  { x: 846, y: 490, w: 95, h: 380 },
];

/**
 * Cadrage du décor : l'image couvre tout l'écran.
 * - `wallTop` : le grand mur LED du fond commence à cette hauteur (Grand Buzz : la question s'affiche sur le mur) ;
 * - sinon `floorY` : la rangée de projecteurs de la scène tombe juste au-dessus de la carte de la question.
 */
export function studioFraming(W: number, H: number, opts: { floorY?: number; wallTop?: number }) {
  let s: number;
  let oy: number;
  if (opts.wallTop !== undefined) {
    s = Math.max(H / IMG.h, W / IMG.w, opts.wallTop / WALL.y);
    oy = Math.max(H - IMG.h * s, Math.min(0, opts.wallTop - WALL.y * s));
  } else {
    const floor = opts.floorY ?? H * 0.5;
    s = Math.max(H / IMG.h, W / IMG.w, (H - floor) / (IMG.h - STAGE_Y));
    oy = Math.max(H - IMG.h * s, Math.min(0, floor - 6 - STAGE_Y * s));
  }
  const ox = (W - IMG.w * s) / 2;
  return {
    s,
    ox,
    oy,
    /** le mur LED du fond, en points d'écran */
    wall: { left: ox + WALL.x * s, top: oy + WALL.y * s, width: WALL.w * s, height: WALL.h * s },
    /** le pied du mur (la rangée de petits projecteurs) */
    stageY: oy + STAGE_Y * s,
  };
}

/** Le décor, sur tout l'écran. `floorY` : le haut de la carte de la question (le sol de la scène commence là). */
export function StudioBackdrop({
  flash,
  floorY,
  wallTop,
  tone = 'buzz',
}: {
  flash?: 'good' | 'wrong' | 'buzz' | null;
  floorY?: number;
  /** Grand Buzz : le mur LED commence à cette hauteur (la question s'y affiche) */
  wallTop?: number;
  stageRight?: number;
  /** ambiance lumineuse de la manche : bleu et or (Grand Buzz), or (Série d'Or), bleu contre rouge (Face-à-face) */
  tone?: 'buzz' | 'serie' | 'duel';
}) {
  const { width: W, height: H } = useWindowDimensions();
  const { s, ox, oy } = studioFraming(W, H, { floorY, wallTop });
  const X = (px: number) => ox + px * s;
  const Y = (py: number) => oy + py * s;

  const sweep = useRef(new Animated.Value(0)).current;
  const twinkle = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const shine = useRef(new Animated.Value(0)).current;
  const hit = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loops = [
      Animated.loop(
        Animated.sequence([
          Animated.timing(sweep, { toValue: 1, duration: 4200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(sweep, { toValue: 0, duration: 4200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      ),
      ...twinkle.map((v, i) =>
        Animated.loop(
          Animated.sequence([
            Animated.delay(i * 380),
            Animated.timing(v, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
            Animated.timing(v, { toValue: 0, duration: 700 + i * 200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          ]),
        ),
      ),
      Animated.loop(
        Animated.sequence([
          Animated.timing(shine, { toValue: 1, duration: 3200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.delay(1400),
          Animated.timing(shine, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      ),
    ];
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [sweep, twinkle, shine]);
  // bonne réponse, buzz : un éclair de lumière sur tout le plateau
  useEffect(() => {
    if (!flash) return;
    hit.setValue(1);
    Animated.timing(hit, { toValue: 0, duration: 900, useNativeDriver: true }).start();
  }, [flash, hit]);

  const glow = (pts: readonly (readonly [number, number, string])[], r: number) =>
    pts.map(([px, py, c], i) => (
      <Circle key={i} cx={X(px)} cy={Y(py)} r={r}>
        <RadialGradient
          c={vec(X(px), Y(py))}
          r={r}
          colors={c === 'g' ? ['rgba(255,236,170,1)', 'rgba(255,190,80,0.55)', 'transparent'] : ['rgba(220,235,255,1)', 'rgba(90,150,255,0.55)', 'transparent']}
        />
      </Circle>
    ));
  // les ampoules en trois groupes qui scintillent à tour de rôle
  const groups = [
    [...BULBS.top.filter((_, i) => i % 2 === 0), ...BULBS.arch.filter((_, i) => i % 3 === 0), ...BULBS.stage.filter((_, i) => i % 2 === 0)],
    [...BULBS.top.filter((_, i) => i % 2 === 1), ...BULBS.arch.filter((_, i) => i % 3 === 1), ...BULBS.wall.filter((_, i) => i % 2 === 0)],
    [...BULBS.arch.filter((_, i) => i % 3 === 2), ...BULBS.wall.filter((_, i) => i % 2 === 1), ...BULBS.stage.filter((_, i) => i % 2 === 1)],
  ];

  // un faisceau de projecteur : un cône de lumière qui pivote depuis son ampoule
  const beam = (px: number, py: number, color: string, len: number, from: number, to: number, key: string) => {
    const w = len * 0.42;
    const cone = Skia.Path.MakeFromSVGString(`M ${w / 2 - 3} 0 L ${w / 2 + 3} 0 L ${w} ${len} L 0 ${len} Z`)!;
    return (
      <Animated.View
        key={key}
        style={{
          position: 'absolute',
          left: X(px) - w / 2,
          top: Y(py),
          width: w,
          height: len,
          transformOrigin: 'top',
          transform: [{ rotate: sweep.interpolate({ inputRange: [0, 1], outputRange: [`${from}deg`, `${to}deg`] }) }],
        }}
      >
        <Canvas style={StyleSheet.absoluteFill}>
          <Path path={cone}>
            <SkLinear start={vec(0, 0)} end={vec(0, len)} colors={[color, 'transparent']} />
            <BlurMask blur={10} style="normal" />
          </Path>
        </Canvas>
      </Animated.View>
    );
  };
  const wall = { left: X(WALL.x), top: Y(WALL.y), width: WALL.w * s, height: WALL.h * s };

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: '#04061C' }]} pointerEvents="none">
      <Image source={PLATEAU} style={{ position: 'absolute', left: ox, top: oy, width: IMG.w * s, height: IMG.h * s }} contentFit="fill" />

      {/* reflet de lumière qui traverse le mur LED */}
      <View style={[styles.wallShine, wall]}>
        <Animated.View
          style={{
            position: 'absolute',
            top: -wall.height * 0.3,
            width: wall.width * 0.35,
            height: wall.height * 1.6,
            transform: [{ translateX: shine.interpolate({ inputRange: [0, 1], outputRange: [-wall.width * 0.4, wall.width * 1.05] }) }, { rotate: '18deg' }],
          }}
        >
          <LinearGradient
            colors={['transparent', 'rgba(140,185,255,0.32)', 'rgba(200,220,255,0.45)', 'rgba(140,185,255,0.32)', 'transparent']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </View>

      {/* panneaux LED dorés : ils respirent */}
      {PANELS.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: X(p.x),
            top: Y(p.y),
            width: p.w * s,
            height: p.h * s,
            backgroundColor: 'rgba(255,200,90,0.28)',
            opacity: twinkle[i + 1].interpolate({ inputRange: [0, 1], outputRange: [0, 1] }),
          }}
        />
      ))}

      {/* projecteurs qui balaient la scène */}
      {beam(330, 25, 'rgba(110,160,255,0.42)', H * 0.55, -14, 10, 'b1')}
      {beam(603, 22, 'rgba(110,160,255,0.42)', H * 0.55, 12, -10, 'b2')}
      {beam(62, 15, 'rgba(255,205,110,0.36)', H * 0.5, -22, -6, 'g1')}
      {beam(870, 15, 'rgba(255,205,110,0.36)', H * 0.5, 22, 6, 'g2')}
      {beam(396, 318, 'rgba(255,205,110,0.30)', H * 0.3, 8, -8, 'g3')}
      {beam(543, 318, 'rgba(255,205,110,0.30)', H * 0.3, -8, 8, 'g4')}

      {/* ambiance de la manche */}
      {tone === 'serie' && (
        <LinearGradient
          colors={['transparent', 'rgba(255,190,80,0.22)', 'transparent']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          locations={[0.15, 0.45, 0.8]}
          style={StyleSheet.absoluteFill}
        />
      )}
      {tone === 'duel' && (
        <LinearGradient
          colors={['rgba(60,110,255,0.28)', 'transparent', 'rgba(255,50,80,0.26)']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      {/* haut et bas un peu plus sombres : le titre et les commentaires restent lisibles sur l'image lumineuse */}
      <LinearGradient
        colors={['rgba(3,4,22,0.85)', 'rgba(3,4,22,0.35)', 'transparent']}
        locations={[0, 0.55, 1]}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, height: H * 0.2 }}
      />
      <LinearGradient
        colors={['transparent', 'rgba(3,4,22,0.55)', 'rgba(3,4,22,0.9)']}
        locations={[0, 0.45, 1]}
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: H * 0.3 }}
      />

      {/* les ampoules scintillent */}
      {groups.map((pts, i) => (
        <Animated.View key={i} style={[StyleSheet.absoluteFill, { opacity: twinkle[i] }]}>
          <Canvas style={StyleSheet.absoluteFill}>{glow(pts, 14)}</Canvas>
        </Animated.View>
      ))}

      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: flash === 'wrong' ? 'rgba(255,60,60,0.22)' : flash === 'buzz' ? 'rgba(243,210,122,0.25)' : 'rgba(243,210,122,0.35)',
            opacity: hit,
          },
        ]}
      />
    </View>
  );
}

/** L'animateur sur scène (avatar de démonstration) */
export function HostAvatar({
  host,
  mood,
  talking,
  top,
  width: boxW,
  height: boxH,
  onEntered,
}: {
  host: HostId;
  mood: Mood;
  talking: boolean;
  top: number;
  /** largeur de la scène (sans la colonne des candidats) */
  width?: number;
  /** hauteur maximale (le bas passe derrière la carte de la question) */
  height?: number;
  onEntered?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const h = HOSTS[host];
  // en pied : le cadre suit le format vertical des vidéos (9:16)
  const w = boxW ?? width * 0.74;
  const hh = Math.min(w * (16 / 9), height * 0.74, boxH ?? Infinity);
  const enter = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;
  const react = useRef(new Animated.Value(0)).current;
  const talk = useRef(new Animated.Value(0)).current;
  // Yves : son entrée filmée (il marche vers nous), puis l'image fixe ; Deena : elle glisse sur scène
  const [entryDone, setEntryDone] = useState(!h.entry);
  const player = useVideoPlayer(h.entry ?? null, (p) => {
    p.muted = true;
    p.loop = false;
    p.play();
  });
  useEffect(() => {
    if (!h.entry) return;
    const sub = player.addListener('playToEnd', () => setEntryDone(true));
    // si la vidéo ne démarre pas, on n'attend pas indéfiniment
    const t = setTimeout(() => setEntryDone(true), 8000);
    return () => {
      sub.remove();
      clearTimeout(t);
    };
  }, [player, h.entry]);
  useEffect(() => {
    if (entryDone) onEntered?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryDone]);

  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: h.entry ? 500 : 1300, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [enter, breathe, h.entry]);

  // réaction selon l'humeur : saut de joie, petit recul, geste vers la question
  useEffect(() => {
    react.setValue(0);
    Animated.sequence([
      Animated.spring(react, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
      Animated.timing(react, { toValue: 0, duration: 700, delay: 600, useNativeDriver: true }),
    ]).start();
  }, [mood, react]);
  useEffect(() => {
    if (!talking) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(talk, { toValue: 1, duration: 170, useNativeDriver: true }),
        Animated.timing(talk, { toValue: 0, duration: 190, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
      talk.setValue(0);
    };
  }, [talking, talk]);

  const jump = mood === 'happy' || mood === 'clap' || mood === 'excited' ? -14 : mood === 'sad' ? 6 : 0;
  const turn = mood === 'point' ? '-3deg' : mood === 'sad' ? '1.5deg' : '0deg';
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.host,
        {
          width: w,
          height: hh,
          top,
          left: 0,
          opacity: enter,
          transform: [
            { translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [h.entry ? 0 : -width * 0.5, 0] }) },
            {
              translateY: Animated.add(
                breathe.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }),
                Animated.add(
                  react.interpolate({ inputRange: [0, 1], outputRange: [0, jump] }),
                  talk.interpolate({ inputRange: [0, 1], outputRange: [0, -1.5] }),
                ),
              ),
            },
            { scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.012] }) },
            { rotate: react.interpolate({ inputRange: [0, 1], outputRange: ['0deg', turn] }) },
          ],
        },
      ]}
    >
      {!entryDone && h.entry ? (
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
      ) : (
        <Image source={h.poster} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" transition={350} />
      )}
      {/* les bords se fondent dans le décor */}
      <LinearGradient
        colors={['rgba(14,20,72,1)', 'rgba(14,20,72,0.6)', 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.38, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['transparent', 'rgba(14,20,72,0.6)', 'rgba(14,20,72,1)']}
        start={{ x: 0.62, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(11,16,54,1)', 'rgba(11,16,54,0.6)', 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 0.28 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['transparent', 'rgba(14,20,72,0.85)', 'rgba(14,20,72,1)']}
        start={{ x: 0, y: 0.6 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* halo doré de réaction */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.halo,
          { opacity: react.interpolate({ inputRange: [0, 1], outputRange: [0, mood === 'happy' || mood === 'clap' ? 0.6 : 0] }) },
        ]}
      />
      <View style={styles.demo}>
        <Text style={styles.demoText}>Avatar de démonstration</Text>
      </View>
    </Animated.View>
  );
}

/** Ce que dit l'animateur (sous-titres ; la voix arrive en phase 3) */
export function HostCaption({ host, text, at, muted }: { host: HostId; text: string | null; at: number; muted: boolean }) {
  const [shown, setShown] = useState(0);
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!text) return;
    setShown(0);
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    let n = 0;
    let hide: ReturnType<typeof setTimeout> | undefined;
    const t = setInterval(() => {
      n += 2;
      setShown(n);
      if (n >= text.length) {
        clearInterval(t);
        // comme un sous-titre : la bulle s'efface un moment après la fin de la phrase
        hide = setTimeout(
          () => Animated.timing(fade, { toValue: 0, duration: 400, useNativeDriver: true }).start(),
          Math.max(3000, text.length * 55),
        );
      }
    }, 28);
    return () => {
      clearInterval(t);
      if (hide) clearTimeout(hide);
    };
  }, [text, at, fade]);
  if (!text || muted) return null;
  return (
    <Animated.View
      style={[styles.caption, { opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}
      pointerEvents="none"
    >
      {/* la phrase entière prend sa place tout de suite (le reste est transparent) : la bulle ne grandit pas sous les yeux */}
      <Text style={styles.captionText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
        <Text style={styles.captionWho}>{HOSTS[host].name.toUpperCase()}  </Text>
        {text.slice(0, shown)}
        <Text style={{ color: 'transparent' }}>{text.slice(shown)}</Text>
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wallShine: { position: 'absolute', overflow: 'hidden' },
  host: { position: 'absolute', overflow: 'hidden', borderRadius: 4 },
  halo: { borderWidth: 3, borderColor: GOLD, borderRadius: 8 },
  demo: { position: 'absolute', right: 8, top: 44, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.45)' },
  demoText: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '700' },
  caption: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(8,10,38,0.97)',
    borderWidth: 1,
    borderColor: 'rgba(243,210,122,0.45)',
  },
  captionWho: { color: GOLD, fontSize: 10.5, fontWeight: '900', letterSpacing: 1.2 },
  captionText: { color: '#fff', fontSize: 14, fontWeight: '800', lineHeight: 18 },
});
