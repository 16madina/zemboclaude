import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { CameraPreview, mediaAvailable } from '../live/media';
import { goldGradient } from '../theme';
import { Sheet, tap } from '../talk/LiveKit';

type Access = 'ask' | 'ok' | 'denied';

/** Chargé seulement au moment de jouer */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- le module caméra n'est pas dans tous les builds
const camera = () => (require('expo-camera') as typeof import('expo-camera')).Camera;

/**
 * Demander à jouer, le même volet dans tous les jeux : le spectateur se voit avant de monter,
 * personne d'autre ne le voit encore, puis il envoie sa demande (ou prend une place libre).
 */
export function JoinSheet({ open, seat, onClose, onJoin }: { open: boolean; /** une place est libre tout de suite */ seat: boolean; onClose: () => void; onJoin: () => void }) {
  const [access, setAccess] = useState<Access>('ask');
  // caméra et micro déjà autorisés : l'aperçu s'affiche directement
  useEffect(() => {
    if (!open) return;
    let on = true;
    void (async () => {
      try {
        const [c, m] = await Promise.all([camera().getCameraPermissionsAsync(), camera().getMicrophonePermissionsAsync()]);
        if (on) setAccess(c.granted && m.granted ? 'ok' : c.canAskAgain && m.canAskAgain ? 'ask' : 'denied');
      } catch {
        // pas de module caméra : on garde le bouton « Activer ma caméra »
      }
    })();
    return () => {
      on = false;
    };
  }, [open]);
  const allow = async () => {
    tap();
    try {
      const c = await camera().requestCameraPermissionsAsync();
      const m = await camera().requestMicrophonePermissionsAsync();
      setAccess(c.granted && m.granted ? 'ok' : 'denied');
    } catch {
      setAccess('denied');
    }
  };
  const [label, action] =
    access === 'ok'
      ? [seat ? '🎮 Je prends la place' : '🙋 Envoyer ma demande', onJoin]
      : access === 'denied'
        ? ['Ouvrir les réglages', () => void Linking.openSettings()]
        : ['📷 Activer ma caméra', () => void allow()];
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={seat ? 'Rejoindre la partie' : 'Demander à jouer'}
      subtitle={seat ? 'Tu joues en direct : ta caméra est visible par tout le live pendant la partie.' : 'Personne ne te voit encore. Ta caméra s’allume dans le live quand tu montes sur scène.'}
    >
      <View style={styles.frame}>
        {access === 'ok' && mediaAvailable ? (
          <CameraPreview active={open} style={StyleSheet.absoluteFill} />
        ) : (
          <View style={styles.off}>
            <Ionicons name={access === 'denied' ? 'videocam-off' : 'videocam'} size={34} color="#F3D27A" />
            <Text style={styles.offText}>
              {access === 'denied'
                ? 'Zembo n’a pas accès à ta caméra ou à ton micro. Autorise-les dans les réglages du téléphone pour jouer.'
                : !mediaAvailable
                  ? 'La caméra marche dans l’app installée depuis l’App Store ou Google Play.'
                  : 'Active ta caméra pour te voir avant de monter.'}
            </Text>
          </View>
        )}
      </View>
      <Pressable onPress={action} style={{ marginTop: 14 }} accessibilityRole="button">
        <LinearGradient colors={goldGradient} style={styles.go}>
          <Text style={styles.goText}>{label}</Text>
        </LinearGradient>
      </Pressable>
      <Pressable onPress={onClose} style={styles.cancel} accessibilityRole="button">
        <Text style={styles.cancelText}>Annuler</Text>
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  frame: { height: 230, borderRadius: 18, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.35)' },
  off: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 10 },
  offText: { color: 'rgba(255,255,255,0.85)', fontSize: 13, textAlign: 'center', lineHeight: 18 },
  go: { minHeight: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  goText: { color: '#2A1B00', fontSize: 16, fontWeight: '900' },
  cancel: { alignSelf: 'center', marginTop: 10, padding: 8 },
  cancelText: { color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '800' },
});
