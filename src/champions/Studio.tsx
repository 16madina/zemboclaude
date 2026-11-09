import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import type { HostId, Mood } from './engine';
import { HOSTS } from './hosts';

// Le plateau télé du Défi des Champions : décor bleu nuit et or, projecteurs qui balaient la scène,
// et l'animateur au milieu. PHASE 1 : avatar de démonstration (Yves : son entrée filmée puis une image ;
// Deena : une image), animé par de petits mouvements selon ce qui se passe. L'avatar 3D ou vidéo en temps
// réel (gestes, synchronisation des lèvres) arrive en phase 3/4.

export const GOLD = '#F3D27A';
export const GOLD_DEEP = '#B8862B';
export const NAVY = '#0B1036';

/** Le décor, sur tout l'écran */
export function StudioBackdrop({ flash }: { flash?: 'good' | 'wrong' | 'buzz' | null }) {
  const { width, height } = useWindowDimensions();
  const sweep = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const hit = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, { toValue: 1, duration: 5200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(sweep, { toValue: 0, duration: 5200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const b = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1400, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1400, useNativeDriver: true }),
      ]),
    );
    a.start();
    b.start();
    return () => {
      a.stop();
      b.stop();
    };
  }, [sweep, pulse]);
  // bonne réponse, buzz : un éclair de lumière sur tout le plateau
  useEffect(() => {
    if (!flash) return;
    hit.setValue(1);
    Animated.timing(hit, { toValue: 0, duration: 900, useNativeDriver: true }).start();
  }, [flash, hit]);

  const beam = (left: number, from: string, to: string, flip = 1) => (
    <Animated.View
      key={`${left}-${flip}`}
      style={[
        styles.beam,
        {
          left,
          height: height * 0.75,
          transform: [{ rotate: sweep.interpolate({ inputRange: [0, 1], outputRange: [`${-14 * flip}deg`, `${14 * flip}deg`] }) }],
        },
      ]}
    >
      <LinearGradient colors={[from, to, 'transparent']} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient colors={['#05061A', NAVY, '#141A5C', '#070814']} locations={[0, 0.35, 0.62, 1]} style={StyleSheet.absoluteFill} />
      {/* arche dorée au fond */}
      <View style={[styles.arch, { width: width * 1.5, height: width * 1.5, borderRadius: width, left: -width * 0.25, top: height * 0.06 }]} />
      <View style={[styles.arch2, { width: width * 1.2, height: width * 1.2, borderRadius: width, left: -width * 0.1, top: height * 0.12 }]} />
      {/* panneaux de LED de chaque côté */}
      {[0.04, 0.84].map((x) => (
        <Animated.View
          key={x}
          style={[
            styles.led,
            { left: width * x, top: height * 0.2, height: height * 0.42, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.7] }) },
          ]}
        >
          <LinearGradient
            colors={['rgba(80,120,255,0.0)', 'rgba(80,120,255,0.55)', 'rgba(243,210,122,0.35)', 'rgba(80,120,255,0.0)']}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ))}
      {/* projecteurs */}
      {beam(width * 0.12, 'rgba(120,150,255,0.35)', 'rgba(120,150,255,0.08)')}
      {beam(width * 0.42, 'rgba(243,210,122,0.30)', 'rgba(243,210,122,0.06)', -1)}
      {beam(width * 0.72, 'rgba(120,150,255,0.30)', 'rgba(120,150,255,0.06)')}
      {/* rampe de lumières en haut */}
      <View style={[styles.lights, { top: height * 0.16, width }]}>
        {Array.from({ length: 9 }).map((_, i) => (
          <Animated.View
            key={i}
            style={[
              styles.bulb,
              { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: i % 2 ? [0.4, 1] : [1, 0.45] }) },
              i % 3 === 1 && { backgroundColor: '#8FB0FF' },
            ]}
          />
        ))}
      </View>
      {/* sol brillant */}
      <LinearGradient
        colors={['transparent', 'rgba(60,90,255,0.25)', 'rgba(243,210,122,0.18)', 'rgba(0,0,0,0.9)']}
        locations={[0, 0.3, 0.55, 1]}
        style={[styles.floor, { top: height * 0.55, height: height * 0.45 }]}
      />
      <View style={[styles.floorLine, { top: height * 0.62 }]} />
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
  onEntered,
}: {
  host: HostId;
  mood: Mood;
  talking: boolean;
  top: number;
  /** largeur de la scène (sans la colonne des candidats) */
  width?: number;
  onEntered?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const h = HOSTS[host];
  // en pied : le cadre suit le format vertical des vidéos (9:16)
  const w = boxW ?? width * 0.74;
  const hh = Math.min(w * (16 / 9), height * 0.74);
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
      <LinearGradient colors={['rgba(11,16,54,1)', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 0.3, y: 0 }} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={['transparent', 'rgba(11,16,54,1)']} start={{ x: 0.7, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <LinearGradient
        colors={['rgba(11,16,54,1)', 'rgba(11,16,54,0.6)', 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 0.28 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient colors={['transparent', 'rgba(7,8,20,0.96)']} start={{ x: 0, y: 0.7 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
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
    const t = setInterval(() => {
      n += 2;
      setShown(n);
      if (n >= text.length) clearInterval(t);
    }, 28);
    return () => clearInterval(t);
  }, [text, at, fade]);
  if (!text || muted) return null;
  return (
    <Animated.View
      style={[styles.caption, { opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}
      pointerEvents="none"
    >
      <Text style={styles.captionWho}>
        {HOSTS[host].name.toUpperCase()} <Ionicons name="mic" size={11} color={GOLD} />
      </Text>
      <Text style={styles.captionText}>{text.slice(0, shown)}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  beam: { position: 'absolute', top: -40, width: 70, borderBottomLeftRadius: 60, borderBottomRightRadius: 60, opacity: 0.9 },
  arch: { position: 'absolute', borderWidth: 3, borderColor: 'rgba(243,210,122,0.45)', shadowColor: GOLD, shadowOpacity: 0.9, shadowRadius: 18 },
  arch2: { position: 'absolute', borderWidth: 1.5, borderColor: 'rgba(120,150,255,0.35)' },
  led: { position: 'absolute', width: 34, borderRadius: 6, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(243,210,122,0.25)' },
  lights: { position: 'absolute', flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 18 },
  bulb: { width: 9, height: 9, borderRadius: 5, backgroundColor: GOLD, shadowColor: GOLD, shadowOpacity: 1, shadowRadius: 8 },
  floor: { position: 'absolute', left: 0, right: 0 },
  floorLine: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: 'rgba(243,210,122,0.35)' },
  host: { position: 'absolute', overflow: 'hidden', borderRadius: 4 },
  halo: { borderWidth: 3, borderColor: GOLD, borderRadius: 8 },
  demo: { position: 'absolute', right: 8, top: 44, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.45)' },
  demoText: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '700' },
  caption: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(5,6,26,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(243,210,122,0.45)',
  },
  captionWho: { color: GOLD, fontSize: 10.5, fontWeight: '900', letterSpacing: 1.2 },
  captionText: { color: '#fff', fontSize: 15, fontWeight: '800', marginTop: 2, lineHeight: 20 },
});
