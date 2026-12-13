import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { tap } from '../talk/LiveKit';

// « Passer en DIRECT » : 3, 2, 1, puis « Tu es en direct ! ». Pendant le décompte, la caméra est déjà prête mais le
// live n'existe pas encore pour les autres : il apparaît sur l'accueil, et les abonnés sont prévenus, à `onLive`.

const BEAT = 1000;
const STAY = 1500;

export function LiveCountdown({ rehearsal, onLive, onCancel }: { rehearsal: boolean; onLive: () => void; onCancel: () => void }) {
  const [n, setN] = useState(3);
  const [gone, setGone] = useState(false);
  const [pop] = useState(() => new Animated.Value(0));
  const live = useRef(onLive);
  useEffect(() => {
    live.current = onLive;
  });
  useEffect(() => {
    tap();
    if (n === 0) live.current();
    pop.setValue(0);
    Animated.timing(pop, { toValue: 1, duration: 320, easing: Easing.out(Easing.back(1.8)), useNativeDriver: true }).start();
    const t = setTimeout(() => (n > 0 ? setN(n - 1) : setGone(true)), n > 0 ? BEAT : STAY);
    return () => clearTimeout(t);
  }, [n, pop]);
  if (gone) return null;
  const show = { opacity: pop.interpolate({ inputRange: [0, 0.5], outputRange: [0, 1], extrapolate: 'clamp' }), transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [1.7, 1] }) }] };
  return (
    <View style={[styles.root, n === 0 && styles.clear]} pointerEvents={n === 0 ? 'none' : 'auto'} accessibilityLiveRegion="assertive">
      {n > 0 ? (
        <>
          <Text style={styles.lead}>{rehearsal ? 'Ta répétition commence dans' : 'Ton live commence dans'}</Text>
          <Animated.View style={[styles.ring, show]}>
            <Text style={styles.number}>{n}</Text>
          </Animated.View>
          <Pressable onPress={() => (tap(), onCancel())} style={styles.cancel} accessibilityRole="button">
            <Text style={styles.cancelText}>Annuler</Text>
          </Pressable>
        </>
      ) : (
        <Animated.View style={[styles.live, show]}>
          <Text style={styles.liveText}>{rehearsal ? 'Répétition' : 'Tu es en direct !'}</Text>
          <Text style={styles.liveSub}>{rehearsal ? 'Personne ne te voit' : 'Ton live est maintenant visible'}</Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, zIndex: 95, alignItems: 'center', justifyContent: 'center', gap: 26, backgroundColor: 'rgba(8,6,4,0.62)' },
  clear: { backgroundColor: 'transparent' },
  lead: { color: '#fff', fontSize: 18, fontWeight: '800' },
  ring: { width: 168, height: 168, borderRadius: 84, borderWidth: 4, borderColor: colors.gold, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  number: { color: colors.goldLight, fontSize: 96, lineHeight: 112, fontWeight: '900', fontVariant: ['tabular-nums'] },
  cancel: { height: 44, paddingHorizontal: 26, borderRadius: 22, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)', backgroundColor: 'rgba(0,0,0,0.4)' },
  cancelText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  live: { alignItems: 'center', gap: 4, paddingHorizontal: 28, paddingVertical: 18, borderRadius: 24, backgroundColor: colors.gold },
  liveText: { color: '#1D1405', fontSize: 25, fontWeight: '900' },
  liveSub: { color: '#1D1405', fontSize: 14, fontWeight: '700' },
});
