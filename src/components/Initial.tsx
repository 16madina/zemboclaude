import { Text } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, goldGradient } from '../theme';

/** Rond doré avec l'initiale d'une personne (quand elle n'a pas de photo de profil) */
export function Initial({ name, size }: { name: string; size: number }) {
  return (
    <LinearGradient colors={goldGradient} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: colors.bg, fontWeight: '900', fontSize: size * 0.45 }}>{(name || '?').charAt(0).toUpperCase()}</Text>
    </LinearGradient>
  );
}
