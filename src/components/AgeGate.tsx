import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, goldGradient } from '../theme';
import { useSession } from '../lib/session';
import { ageOf, birthHint, formatBirth, MIN_AGE, parseBirth } from '../lib/age';
import { useDeleteAccount } from './DeleteAccount';

// Zembo est réservé aux 18 ans et plus.
// - Membre inscrit avant qu'on demande la date de naissance : on la demande une fois.
// - Moins de 18 ans : l'app reste fermée (se déconnecter ou supprimer son compte).

export function AgeGate() {
  const { profile, user, setBirthdate, signOut } = useSession();
  const removal = useDeleteAccount();
  const [birth, setBirth] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user || !profile) return null;
  const age = ageOf(profile.naissance);
  const missing = age === null;
  const minor = age !== null && age < MIN_AGE;
  if (!missing && !minor) return null;

  const save = async () => {
    const iso = parseBirth(birth);
    if (!iso) return setError('Indique ta date de naissance (JJ/MM/AAAA).');
    setBusy(true);
    setError(null);
    try {
      await setBirthdate(iso);
    } catch {
      setError('L’enregistrement n’a pas marché. Vérifie ta connexion et réessaie.');
    } finally {
      setBusy(false);
    }
  };
  const hint = birthHint(birth);

  return (
    <Modal visible transparent animationType="fade">
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.card}>
          <View style={styles.icon}>
            <Ionicons name={minor ? 'lock-closed' : 'calendar'} size={26} color={colors.gold} />
          </View>
          {minor ? (
            <>
              <Text style={styles.title}>Zembo est réservé aux adultes</Text>
              <Text style={styles.text}>
                Il faut avoir {MIN_AGE} ans ou plus pour utiliser Zembo. Tu pourras revenir à ta majorité. Tu peux aussi supprimer ton compte et tes données.
              </Text>
              <Pressable onPress={() => void signOut()} style={{ alignSelf: 'stretch', marginTop: 18 }}>
                <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
                  <Text style={styles.ctaText}>Se déconnecter</Text>
                </LinearGradient>
              </Pressable>
              <Pressable onPress={removal.start} style={styles.link} hitSlop={8}>
                <Text style={styles.linkText}>Supprimer mon compte</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.title}>Une dernière info</Text>
              <Text style={styles.text}>
                Zembo est réservé aux {MIN_AGE} ans et plus. Indique ta date de naissance : elle n’est pas affichée sur ton profil.
              </Text>
              <TextInput
                value={birth}
                onChangeText={(v) => setBirth(formatBirth(v))}
                placeholder="JJ/MM/AAAA"
                placeholderTextColor={colors.textFaint}
                keyboardType="number-pad"
                style={styles.input}
                selectionColor={colors.gold}
                onSubmitEditing={() => void save()}
              />
              {hint && <Text style={[styles.hint, hint.ok && { color: '#58D68D' }]}>{hint.text}</Text>}
              {error && <Text style={styles.error}>{error}</Text>}
              <Pressable
                onPress={() => void save()}
                disabled={busy || !parseBirth(birth)}
                style={{ alignSelf: 'stretch', marginTop: 18, opacity: parseBirth(birth) ? 1 : 0.5 }}
              >
                <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
                  {busy ? <ActivityIndicator color="#1D1405" /> : <Text style={styles.ctaText}>Valider</Text>}
                </LinearGradient>
              </Pressable>
              <Pressable onPress={() => void signOut()} style={styles.link} hitSlop={8}>
                <Text style={styles.linkText}>Se déconnecter</Text>
              </Pressable>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
      {removal.modal}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    alignSelf: 'stretch',
    alignItems: 'center',
    padding: 22,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
  },
  icon: { width: 54, height: 54, borderRadius: 27, backgroundColor: 'rgba(212,175,55,0.12)', alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 19, fontWeight: '900', textAlign: 'center', marginTop: 12 },
  text: { color: colors.textDim, fontSize: 14.5, lineHeight: 21, textAlign: 'center', marginTop: 8 },
  input: {
    alignSelf: 'stretch',
    marginTop: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: 2,
  },
  hint: { color: colors.textDim, fontSize: 12.5, marginTop: 8 },
  error: { color: '#F7A49B', fontSize: 13, textAlign: 'center', marginTop: 10 },
  cta: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1D1405', fontSize: 15.5, fontWeight: '900' },
  link: { marginTop: 14 },
  linkText: { color: colors.textDim, fontSize: 13.5, fontWeight: '700', textDecorationLine: 'underline' },
});
