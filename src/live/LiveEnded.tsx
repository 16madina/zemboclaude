import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, goldGradient } from '../theme';

// Fin d'un live de jeu (Lettres d'Or, Mot d'Or), comme sur TikTok :
// - l'hôte confirme « Terminer le live » : la partie s'arrête pour tout le monde ;
// - les spectateurs voient « Le live est terminé » et quittent la salle vidéo (plus de crédit LiveKit consommé).

/** L'hôte veut quitter : on confirme avant de terminer le live pour tout le monde */
export function confirmEndLive(onEnd: () => void) {
  Alert.alert('Terminer le live ?', 'La partie s’arrête pour tout le monde et les spectateurs voient que le live est terminé.', [
    { text: 'Continuer', style: 'cancel' },
    { text: 'Terminer', style: 'destructive', onPress: onEnd },
  ]);
}

/** Écran affiché aux spectateurs quand l'hôte a terminé son live */
export function LiveEndedScreen({ host, onClose }: { host?: string; onClose: () => void }) {
  return (
    <View style={styles.wrap}>
      <View style={styles.icon}>
        <Ionicons name="radio-outline" size={30} color={colors.gold} />
      </View>
      <Text style={styles.title}>Le live est terminé</Text>
      <Text style={styles.sub}>{host ? `@${host} a terminé son live.` : 'L’hôte a terminé son live.'} Merci d’avoir regardé !</Text>
      <Pressable onPress={onClose} style={{ alignSelf: 'stretch', marginTop: 24 }}>
        <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.btn}>
          <Text style={styles.btnText}>Retour</Text>
        </LinearGradient>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, backgroundColor: 'rgba(6,5,12,0.94)', alignItems: 'center', justifyContent: 'center', padding: 30 },
  icon: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(243,210,122,0.12)', alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.white, fontSize: 22, fontWeight: '900', marginTop: 16 },
  sub: { color: colors.textDim, fontSize: 14, textAlign: 'center', marginTop: 8, lineHeight: 20 },
  btn: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#1D1405', fontSize: 15.5, fontWeight: '900' },
});
