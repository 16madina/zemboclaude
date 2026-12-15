import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, goldGradient } from '../theme';

// « Le live est terminé », pour les spectateurs de tous les formats : ils quittent la salle vidéo (plus de crédit LiveKit consommé).

/** Écran affiché aux spectateurs quand l'hôte a terminé son live ; `lost` : sa connexion a été coupée trop longtemps */
export function LiveEndedScreen({ host, onClose, lost }: { host?: string; onClose: () => void; lost?: boolean }) {
  return (
    <View style={styles.wrap}>
      <View style={styles.icon}>
        <Ionicons name="radio-outline" size={30} color={colors.gold} />
      </View>
      <Text style={styles.title}>{lost ? 'Le live s’est arrêté' : 'Le live est terminé'}</Text>
      <Text style={styles.sub}>
        {lost
          ? `${host ? `@${host}` : 'L’hôte'} a perdu la connexion et n’a pas pu revenir. Merci d’avoir attendu !`
          : `${host ? `@${host} a terminé son live.` : 'L’hôte a terminé son live.'} Merci d’avoir regardé !`}
      </Text>
      <Pressable onPress={onClose} style={{ alignSelf: 'stretch', marginTop: 24 }}>
        <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.btn}>
          <Text style={styles.btnText}>Retour</Text>
        </LinearGradient>
      </Pressable>
    </View>
  );
}

/**
 * L'hôte a disparu (batterie, réseau, app fermée) : ses spectateurs l'attendent devant le Z de Zembo qui bat.
 * Posé sur la vidéo seulement : le chat et les boutons restent par-dessus. Il revient : sa vidéo reprend toute seule.
 */
export function HostAway({ host }: { host?: string }) {
  const [beat] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(beat, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(beat, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [beat]);
  const scale = beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  const halo = beat.interpolate({ inputRange: [0, 1], outputRange: [0.15, 0.45] });
  return (
    <View style={styles.away} pointerEvents="none">
      <LinearGradient colors={['#2A2418', '#120D06', '#0A0806']} style={StyleSheet.absoluteFill} />
      <View style={styles.zWrap}>
        <Animated.View style={[styles.zHalo, { opacity: halo, transform: [{ scale }] }]} />
        <Animated.View style={{ transform: [{ scale }] }}>
          <Image source={require('../../assets/brand/zembo-icon-original.png')} style={styles.z} contentFit="cover" />
        </Animated.View>
      </View>
      <Text style={styles.title}>Ton hôte revient bientôt</Text>
      <Text style={styles.sub}>{host ? `@${host}` : 'L’hôte'} a perdu la connexion. Reste là : le live reprend dès son retour.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  away: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36, paddingBottom: 140 },
  zWrap: { width: 150, height: 150, alignItems: 'center', justifyContent: 'center' },
  zHalo: { position: 'absolute', width: 140, height: 140, borderRadius: 70, backgroundColor: colors.gold },
  z: { width: 104, height: 104, borderRadius: 26 },
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, backgroundColor: 'rgba(6,5,12,0.94)', alignItems: 'center', justifyContent: 'center', padding: 30 },
  icon: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(243,210,122,0.12)', alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.white, fontSize: 22, fontWeight: '900', marginTop: 16 },
  sub: { color: colors.textDim, fontSize: 14, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  btn: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#1D1405', fontSize: 15.5, fontWeight: '900' },
});
