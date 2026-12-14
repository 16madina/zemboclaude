import { useEffect, useRef } from 'react';
import { Animated, Dimensions, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, goldGradient } from '../theme';
import { photoUrl, type Seat } from './data';
import type { Projected } from './layout';
import { CameraFeed, type TrackRef } from '../live/media';
import { Initial } from '../live/LiveViewer';
import { Avatar } from '../lib/profiles';
import { AwayBadge } from '../games/presence';

type Props = {
  /** ce qu'on lit sous une place vide (« Demander » pour un spectateur) */
  empty?: string;
  seat: Seat;
  p: Projected;
  base: number; // taille de base de la bulle (plus petite sur les grandes tables)
  speaking: boolean;
  muted: boolean;
  onPress: () => void;
  onMic: () => void;
  /** caméra en direct de la personne (live réel) */
  camera?: TrackRef | null;
  /** toucher la main levée (l'hôte donne la parole) */
  /** change à chaque lancer reçu : la bulle tremble à l'impact */
  hit?: string;
  /** la personne s'est absentée : heure (sur mon téléphone) où sa place sera perdue */
  away?: number;
};

// Bulle vidéo d'une personne, posée sur sa tête en 3D : sa caméra en direct (live réel) ou sa photo
/** Taille d'une bulle à l'écran */
export const seatSize = (base: number) => Math.max(40, Math.min(78, base));

export function SeatBubble({ seat, p, base, speaking, muted, onPress, onMic, camera, hit, away, empty = 'Place libre' }: Props) {
  const size = seatSize(base * p.scale);
  const pulse = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;

  // un lancer arrive : la bulle tremble au moment de l'impact
  useEffect(() => {
    if (!hit) return;
    const t = setTimeout(() => {
      Animated.sequence([12, -10, 8, -6, 3, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 55, useNativeDriver: true }))).start();
    }, 640);
    return () => clearTimeout(t);
  }, [hit, shake]);

  useEffect(() => {
    if (!speaking) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [speaking, pulse]);

  const label = seat.name ? (seat.you ? `${seat.name} (Toi)` : seat.name) : empty;

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { left: p.x - size / 2 - 24, top: p.y - size / 2, width: size + 48 }]}>
      <Animated.View style={{ transform: [{ translateX: shake }] }}>
      <Pressable onPress={onPress} style={{ width: size, height: size }}>
        {speaking && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.ring,
              {
                width: size + 10,
                height: size + 10,
                borderRadius: (size + 10) / 2,
                opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }),
                transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }],
              },
            ]}
          />
        )}
        {seat.name ? (
          <LinearGradient colors={goldGradient} style={[styles.border, { width: size, height: size, borderRadius: size / 2 }]}>
            {camera ? (
              <View style={{ width: size - 5, height: size - 5, borderRadius: (size - 5) / 2, overflow: 'hidden', backgroundColor: '#000' }}>
                <CameraFeed trackRef={camera} mirror={seat.you} style={{ width: size - 5, height: size - 5 }} />
              </View>
            ) : seat.real ? (
              <Avatar uid={seat.uid} name={seat.name} size={size - 5} />
            ) : (
              <Image source={seat.photo ?? photoUrl(seat.name)} style={{ width: size - 5, height: size - 5, borderRadius: (size - 5) / 2 }} />
            )}
            {speaking && <TalkBars />}
            {!!away && !seat.you && (
              <View style={{ position: 'absolute', left: 2.5, top: 2.5, width: size - 5, height: size - 5, borderRadius: (size - 5) / 2, overflow: 'hidden' }} pointerEvents="none">
                <AwayBadge endsAt={away} compact />
              </View>
            )}
          </LinearGradient>
        ) : (
          <View style={[styles.empty, { width: size, height: size, borderRadius: size / 2 }]}>
            <Ionicons name="add" size={size * 0.34} color={colors.gold} />
          </View>
        )}

        {seat.name && (
          <Pressable onPress={onMic} hitSlop={6} style={[styles.mic, !muted && speaking && styles.micOn]}>
            <Ionicons name={muted ? 'mic-off' : 'mic'} size={10} color={!muted && speaking ? colors.bg : colors.goldLight} />
          </Pressable>
        )}
      </Pressable>

      </Animated.View>


      <View style={[styles.namePill, !seat.name && styles.namePillFree]}>
        {seat.host && <Ionicons name="star" size={9} color={colors.gold} style={{ marginRight: 3 }} />}
        <Text style={[styles.name, seat.you && { color: colors.goldLight }, !seat.name && styles.nameFree]} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </View>
  );
}

/**
 * Main levée à côté d'une bulle : « je demande la parole ». L'hôte la touche pour donner la parole.
 * Posée dans sa propre couche, au-dessus des bulles, pour qu'on puisse toujours la toucher.
 * Placée du côté du centre de la table, pour rester dans l'écran.
 */
export function SeatHand({ p, size, onPress }: { p: { x: number; y: number }; size: number; onPress?: () => void }) {
  const right = p.x > Dimensions.get('window').width / 2;
  const left = p.x - size / 2 - 24 + (right ? -10 : size + 22);
  return <WavingHand left={left} top={p.y - size / 2 - 6} onPress={onPress} />;
}

function WavingHand({ left, top, onPress }: { left: number; top: number; onPress?: () => void }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 260, useNativeDriver: true }),
        Animated.timing(v, { toValue: -1, duration: 520, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 260, useNativeDriver: true }),
        Animated.delay(380),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <Pressable onPress={onPress} disabled={!onPress} hitSlop={8} style={[styles.hand, { left, top }]}>
      <Animated.Text style={{ fontSize: 22, transform: [{ rotate: v.interpolate({ inputRange: [-1, 1], outputRange: ['-22deg', '22deg'] }) }] }}>✋</Animated.Text>
    </Pressable>
  );
}

// Petites barres dorées qui bougent quand la personne parle
function TalkBars() {
  const a = useRef(new Animated.Value(0.3)).current;
  const b = useRef(new Animated.Value(0.6)).current;
  const c = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    const loops = [a, b, c].map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: 1, duration: 220 + i * 90, useNativeDriver: true }),
          Animated.timing(v, { toValue: 0.25, duration: 240 + i * 70, useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [a, b, c]);
  return (
    <View style={styles.bars} pointerEvents="none">
      {[a, b, c].map((v, i) => (
        <Animated.View key={i} style={[styles.bar, { transform: [{ scaleY: v }] }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', alignItems: 'center' },
  hand: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(8,6,3,0.85)',
    borderWidth: 1.5,
    borderColor: '#F3D27A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    left: -5,
    top: -5,
    borderWidth: 2.5,
    borderColor: colors.goldLight,
    shadowColor: colors.gold,
    shadowOpacity: 0.9,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
  },
  border: { alignItems: 'center', justifyContent: 'center' },
  empty: {
    backgroundColor: 'rgba(8,6,3,0.9)',
    borderWidth: 1.2,
    borderStyle: 'dashed',
    borderColor: 'rgba(212,175,55,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mic: {
    position: 'absolute',
    right: -3,
    bottom: -1,
    width: 19,
    height: 19,
    borderRadius: 10,
    backgroundColor: '#1a120a',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micOn: { backgroundColor: colors.gold, borderColor: colors.goldLight },
  namePill: {
    marginTop: -7,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(8,6,3,0.85)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(212,175,55,0.5)',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    maxWidth: 104,
  },
  namePillFree: { borderStyle: 'dashed' },
  name: { color: colors.white, fontSize: 10.5, fontWeight: '700' },
  nameFree: { color: colors.gold, fontWeight: '600' },
  bars: { position: 'absolute', bottom: 5, flexDirection: 'row', gap: 2, alignItems: 'flex-end', height: 11 },
  bar: { width: 3, height: 11, borderRadius: 2, backgroundColor: colors.goldLight },
});
