import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SANCTION, appeal, dateHour, useLiveBlock, useSanctions, type Sanction } from '../lib/sanctions';
import { useSession } from '../lib/session';
import { colors, goldGradient } from '../theme';

// Paramètres → Statut de mon compte : mon compte est-il en règle, les décisions de la modération et leur motif,
// et « Contester » (une fois par décision ; la réponse arrive ici et en notification).

export function AccountStatus({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>{open && <Body onClose={onClose} />}</SafeAreaProvider>
    </Modal>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const uid = user?.uid ?? null;
  const list = useSanctions(uid);
  const until = useLiveBlock(uid);
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.head}>
        <View style={styles.side} />
        <Text style={styles.title}>Statut de mon compte</Text>
        <Pressable onPress={onClose} hitSlop={10} style={styles.side} accessibilityRole="button" accessibilityLabel="Fermer">
          <Ionicons name="close" size={26} color={colors.text} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
        <View style={[styles.state, !!until && styles.stateBad]}>
          <Ionicons name={until ? 'alert-circle' : 'shield-checkmark'} size={30} color={until ? '#F7A49B' : '#58D68D'} />
          <View style={{ flex: 1 }}>
            <Text style={styles.stateTitle}>{until ? 'Tes lives sont suspendus' : 'Tu peux utiliser tout Zembo'}</Text>
            <Text style={styles.stateText}>{until ? `Tu pourras de nouveau lancer un live le ${dateHour(until)}.` : 'Aucune suspension en cours sur ton compte.'}</Text>
          </View>
        </View>

        <Text style={styles.section}>DÉCISIONS DE LA MODÉRATION</Text>
        {!list ? (
          <ActivityIndicator color={colors.gold} style={{ marginTop: 30 }} />
        ) : !list.length ? (
          <Text style={styles.empty}>Aucune décision. Merci de respecter la communauté.</Text>
        ) : (
          list.map((s) => <Decision key={s.id} s={s} open={asking === s.id} onOpen={() => setAsking((x) => (x === s.id ? null : s.id))} onSent={() => setAsking(null)} />)
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const ANSWER = { open: '⏳ Contestation envoyée : l’équipe Zembo l’examine', accepted: '✅ Contestation acceptée', refused: 'Décision maintenue' };

function Decision({ s, open, onOpen, onSent }: { s: Sanction; open: boolean; onOpen: () => void; onSent: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const short = text.trim().length < 10;
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await appeal(s.id, text.trim());
      onSent();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'L’envoi n’a pas marché. Réessaie.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.kind}>
          {SANCTION[s.kind].emoji} {SANCTION[s.kind].label}
        </Text>
        <Text style={styles.date}>{dateHour(s.at)}</Text>
      </View>
      {!!s.reason && <Text style={styles.reason}>{s.reason}</Text>}
      {!!s.until && <Text style={styles.date}>Jusqu’au {dateHour(s.until)}</Text>}
      {s.auto && <Text style={styles.date}>Décision automatique</Text>}
      {s.appeal ? (
        <View style={styles.appeal}>
          <Text style={styles.appealTitle}>{ANSWER[s.appeal.status]}</Text>
          {!!s.appeal.answer && <Text style={styles.reason}>{s.appeal.answer}</Text>}
        </View>
      ) : s.kind === 'lift' ? null : open ? (
        <View style={{ gap: 10, marginTop: 10 }}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Explique pourquoi cette décision n’est pas juste"
            placeholderTextColor={colors.textFaint}
            multiline
            maxLength={1000}
            autoFocus
            style={styles.input}
            selectionColor={colors.gold}
          />
          {!!error && <Text style={styles.error}>{error}</Text>}
          <Pressable onPress={() => void send()} disabled={short || busy} style={{ opacity: short ? 0.45 : 1 }} accessibilityRole="button">
            <LinearGradient colors={goldGradient} style={styles.cta}>
              {busy ? <ActivityIndicator color="#1D1405" /> : <Text style={styles.ctaText}>Envoyer ma contestation</Text>}
            </LinearGradient>
          </Pressable>
          <Text style={styles.date}>Une seule contestation par décision. La réponse arrive ici et en notification.</Text>
        </View>
      ) : (
        <Pressable onPress={onOpen} style={styles.ask} accessibilityRole="button">
          <Text style={styles.askText}>Contester</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 50 },
  side: { width: 36, alignItems: 'center' },
  title: { flex: 1, color: colors.text, fontSize: 18, fontWeight: '900', textAlign: 'center' },
  state: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 16, backgroundColor: 'rgba(88,214,141,0.08)', borderWidth: 1, borderColor: 'rgba(88,214,141,0.35)' },
  stateBad: { backgroundColor: 'rgba(240,113,103,0.1)', borderColor: 'rgba(240,113,103,0.5)' },
  stateTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  stateText: { color: colors.textDim, fontSize: 13.5, lineHeight: 19, marginTop: 2 },
  section: { color: colors.gold, fontSize: 11.5, fontWeight: '900', letterSpacing: 1.2, marginTop: 24, marginBottom: 10 },
  empty: { color: colors.textDim, fontSize: 14 },
  card: { padding: 14, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: 10, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  kind: { flexShrink: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  date: { color: colors.textDim, fontSize: 12.5 },
  reason: { color: colors.text, fontSize: 14, lineHeight: 20 },
  appeal: { marginTop: 8, padding: 11, borderRadius: 11, backgroundColor: 'rgba(212,175,55,0.1)', gap: 4 },
  appealTitle: { color: colors.goldLight, fontSize: 13.5, fontWeight: '800' },
  ask: { alignSelf: 'flex-start', marginTop: 8, height: 38, paddingHorizontal: 18, borderRadius: 19, borderWidth: 1, borderColor: colors.gold, justifyContent: 'center' },
  askText: { color: colors.goldLight, fontSize: 14, fontWeight: '800' },
  input: { minHeight: 96, maxHeight: 180, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(212,175,55,0.35)', padding: 12, color: colors.text, fontSize: 14.5, textAlignVertical: 'top' },
  error: { color: '#F7A49B', fontSize: 13 },
  cta: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1D1405', fontSize: 15, fontWeight: '900' },
});
