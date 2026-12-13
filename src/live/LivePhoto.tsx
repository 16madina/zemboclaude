import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Avatar } from '../lib/profiles';

// La photo d'une personne en direct : anneau rouge qui bat, et l'étiquette « LIVE » rouge avec ses petits traits
// qui montent et descendent.

const RED = '#FF2D55';
const BARS = [520, 380, 460];

/** Les petits traits animés du direct */
export function LiveBars({ color = '#fff', height = 9 }: { color?: string; height?: number }) {
  const [v] = useState(() => BARS.map(() => new Animated.Value(0)));
  useEffect(() => {
    const loops = v.map((a, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(a, { toValue: 1, duration: BARS[i], easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(a, { toValue: 0, duration: BARS[i], easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [v]);
  return (
    <View style={[styles.bars, { height }]}>
      {v.map((a, i) => (
        <Animated.View
          key={i}
          style={{
            width: 2,
            height,
            borderRadius: 1,
            backgroundColor: color,
            transformOrigin: 'bottom',
            transform: [{ scaleY: a.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }],
          }}
        />
      ))}
    </View>
  );
}

export function LivePhoto({
  uid,
  name,
  size = 64,
  photo,
  face = '50%',
}: {
  uid: string;
  name: string;
  size?: number;
  /** photo fictive (exemples) */ photo?: number;
  /** hauteur du visage dans la photo fictive (0 % : tout en haut) */ face?: `${number}%`;
}) {
  const [beat] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(beat, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [beat]);
  const box = size + 8;
  return (
    <View style={{ width: box, height: box + 7 }} accessibilityLabel={`${name} est en direct`}>
      <Animated.View
        style={[
          styles.ring,
          {
            width: box,
            height: box,
            borderRadius: box / 2,
            opacity: beat.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
            transform: [{ scale: beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.16] }) }],
          },
        ]}
      />
      <View style={[styles.ring, styles.center, { width: box, height: box, borderRadius: box / 2 }]}>
        {photo ? (
          <Image source={photo} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" contentPosition={{ left: '50%', top: face }} />
        ) : (
          <Avatar uid={uid} name={name} size={size} />
        )}
      </View>
      <View style={styles.tag}>
        <LiveBars />
        <Text style={styles.text}>LIVE</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 1.5 },
  ring: { position: 'absolute', left: 0, top: 0, borderWidth: 2, borderColor: RED },
  center: { alignItems: 'center', justifyContent: 'center' },
  tag: {
    position: 'absolute',
    bottom: 0,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    height: 18,
    paddingHorizontal: 6,
    borderRadius: 6,
    backgroundColor: RED,
    borderWidth: 1.5,
    borderColor: '#15100A',
  },
  text: { color: '#fff', fontSize: 10, fontWeight: '900', letterSpacing: 0.4 },
});
