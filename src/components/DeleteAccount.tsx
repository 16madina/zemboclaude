import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from '../theme';
import { useSession } from '../lib/session';

// Suppression du compte depuis l'app (exigée par l'App Store et Google Play).
// L'identité est confirmée sur place : Apple (Face ID), Google, ou le mot de passe pour un compte email.
// Ensuite le serveur efface toutes les données du compte.

export function useDeleteAccount() {
  const { deleteAccount, provider } = useSession();
  const [askPassword, setAskPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (pw?: string) => {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(pw);
      setAskPassword(false);
      Alert.alert('Compte supprimé', 'Ton compte Zembo et tes données ont été supprimés. Merci d’avoir fait partie de la communauté.');
    } catch (e) {
      const code = (e as { code?: string })?.code ?? '';
      if (code === 'cancel' || code === 'ERR_REQUEST_CANCELED') return;
      if (code === 'auth/requires-recent-login') {
        setPassword('');
        setAskPassword(true);
      } else if (code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials') {
        setError('Mot de passe incorrect.');
      } else if (code === 'auth/too-many-requests') {
        setError('Trop de tentatives. Réessaie dans quelques minutes.');
      } else if (code === 'auth/user-mismatch') {
        Alert.alert('Mauvais compte', 'Confirme avec le compte Apple ou Google utilisé pour ce compte Zembo.');
      } else {
        Alert.alert('Suppression impossible', 'Une erreur est survenue. Vérifie ta connexion et réessaie.');
      }
    } finally {
      setBusy(false);
    }
  };

  const how =
    provider === 'apple.com'
      ? 'Apple va te demander de confirmer que c’est bien toi.'
      : provider === 'google.com'
        ? 'Google peut te demander de confirmer que c’est bien toi.'
        : 'Tu devras peut-être confirmer avec ton mot de passe.';

  const start = () =>
    Alert.alert(
      'Supprimer mon compte',
      `Ton compte Zembo, tes publications, tes commentaires, tes abonnements et ton profil Zembo Meet seront supprimés définitivement. Ce n’est pas réversible.\n\n${how}`,
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Supprimer', style: 'destructive', onPress: () => void run() },
      ],
    );

  const modal = (
    <Modal visible={askPassword} transparent animationType="fade" onRequestClose={() => setAskPassword(false)}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.card}>
          <Text style={styles.title}>Confirme ton mot de passe</Text>
          <Text style={styles.sub}>Pour ta sécurité, entre ton mot de passe Zembo pour supprimer ton compte.</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Mot de passe"
            placeholderTextColor={colors.textFaint}
            secureTextEntry
            autoFocus
            autoCapitalize="none"
            textContentType="password"
            style={styles.input}
            selectionColor={colors.gold}
            onSubmitEditing={() => password && void run(password)}
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <View style={styles.row}>
            <Pressable onPress={() => setAskPassword(false)} style={[styles.btn, styles.btnGhost]} disabled={busy}>
              <Text style={styles.btnGhostText}>Annuler</Text>
            </Pressable>
            <Pressable
              onPress={() => password && void run(password)}
              style={[styles.btn, styles.btnDanger, !password && { opacity: 0.5 }]}
              disabled={busy || !password}
            >
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnDangerText}>Supprimer</Text>}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );

  return { start, modal, busy };
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { alignSelf: 'stretch', padding: 22, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: 'rgba(240,113,103,0.45)' },
  title: { color: colors.text, fontSize: 18, fontWeight: '900', textAlign: 'center' },
  sub: { color: colors.textDim, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 8 },
  input: {
    marginTop: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.3)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    fontSize: 15,
  },
  error: { color: '#F7A49B', fontSize: 13, textAlign: 'center', marginTop: 10 },
  row: { flexDirection: 'row', gap: 10, marginTop: 18 },
  btn: { flex: 1, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  btnGhost: { borderWidth: 1, borderColor: colors.border },
  btnGhostText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  btnDanger: { backgroundColor: '#D9534F' },
  btnDangerText: { color: '#fff', fontSize: 15, fontWeight: '900' },
});
