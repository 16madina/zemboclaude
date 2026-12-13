import { useEffect, useState } from 'react';
import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, doc, limit, onSnapshot, orderBy, query, Timestamp, updateDoc, where } from 'firebase/firestore';
import { colors, goldGradient } from '../theme';
import { db } from './firebase';
import { useSession } from './session';
import { watchExtraWords } from './moderation';
import { APPEAL_SITE } from './sanctions';

// Ce que l'administration Zembo envoie aux membres :
// - users/{moi}/notices : avertissements et messages personnels (affichés jusqu'à « J'ai compris ») ;
// - announcements : message à tout le monde (affiché une fois par téléphone).
// Et un compte suspendu est déconnecté tout de suite.

type Notice = { id: string; kind: 'warning' | 'message' | 'announcement'; title: string; text: string };
const SEEN = 'zembo.announcement.seen';

export function NoticeGate() {
  const { user, profile, signOut } = useSession();
  const me = user?.uid ?? null;
  const [personal, setPersonal] = useState<Notice[]>([]);
  const [announcement, setAnnouncement] = useState<Notice | null>(null);

  // compte suspendu : on déconnecte
  const banned = !!profile?.banned;
  useEffect(() => {
    if (!banned) return;
    void signOut();
    Alert.alert('Compte suspendu', 'Ton compte Zembo a été suspendu par la modération, car il ne respecte pas les règles de la communauté. Si tu penses que c’est une erreur, tu peux contester.', [
      { text: 'Fermer', style: 'cancel' },
      { text: 'Contester', onPress: () => void Linking.openURL(APPEAL_SITE).catch(() => {}) },
    ]);
  }, [banned, signOut]);

  // mots ajoutés au filtre d'insultes par l'administration
  useEffect(() => (me ? watchExtraWords() : undefined), [me]);

  useEffect(() => {
    if (!me) return;
    return onSnapshot(
      query(collection(db, 'users', me, 'notices'), where('read', '==', false), limit(10)),
      (s) =>
        setPersonal(
          s.docs.map((d) => {
            const x = d.data();
            return { id: d.id, kind: x.kind === 'warning' ? 'warning' : 'message', title: String(x.title ?? ''), text: String(x.text ?? '') };
          }),
        ),
      () => {},
    );
  }, [me]);

  useEffect(() => {
    if (!me) return;
    return onSnapshot(
      query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(1)),
      async (s) => {
        const d = s.docs[0];
        if (!d) return;
        const x = d.data();
        const at = x.createdAt instanceof Timestamp ? x.createdAt.toMillis() : Date.now();
        if (Date.now() - at > 30 * 86400_000) return; // trop ancien
        const seen = await AsyncStorage.getItem(SEEN).catch(() => null);
        if (seen === d.id) return;
        setAnnouncement({ id: d.id, kind: 'announcement', title: String(x.title ?? 'Zembo'), text: String(x.text ?? '') });
      },
      () => {},
    );
  }, [me]);

  // déconnecté : plus rien à afficher
  const current = me ? (personal[0] ?? announcement) : null;
  const ok = () => {
    if (!current || !me) return;
    if (current.kind === 'announcement') {
      void AsyncStorage.setItem(SEEN, current.id).catch(() => {});
      setAnnouncement(null);
    } else {
      setPersonal((l) => l.filter((n) => n.id !== current.id));
      void updateDoc(doc(db, 'users', me, 'notices', current.id), { read: true }).catch(() => {});
    }
  };

  const warning = current?.kind === 'warning';
  return (
    <Modal visible={!!current} transparent animationType="fade" onRequestClose={ok}>
      <View style={styles.backdrop}>
        <View style={[styles.card, warning && styles.cardWarn]}>
          <View style={[styles.icon, warning && { backgroundColor: 'rgba(240,113,103,0.15)' }]}>
            <Ionicons name={warning ? 'warning' : current?.kind === 'announcement' ? 'megaphone' : 'mail'} size={26} color={warning ? '#F07167' : colors.gold} />
          </View>
          <Text style={styles.from}>{warning ? 'MODÉRATION ZEMBO' : 'ZEMBO'}</Text>
          <Text style={styles.title}>{current?.title}</Text>
          <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ paddingVertical: 4 }}>
            <Text style={styles.text}>{current?.text}</Text>
          </ScrollView>
          {warning && <Text style={styles.small}>En cas de nouvel écart, ton compte pourra être suspendu.</Text>}
          <Pressable onPress={ok} style={{ alignSelf: 'stretch', marginTop: 16 }}>
            <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
              <Text style={styles.ctaText}>J’ai compris</Text>
            </LinearGradient>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    alignSelf: 'stretch',
    alignItems: 'center',
    padding: 22,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
  },
  cardWarn: { borderColor: 'rgba(240,113,103,0.5)' },
  icon: { width: 54, height: 54, borderRadius: 27, backgroundColor: 'rgba(212,175,55,0.12)', alignItems: 'center', justifyContent: 'center' },
  from: { color: colors.textDim, fontSize: 11, fontWeight: '900', letterSpacing: 1.5, marginTop: 12 },
  title: { color: colors.text, fontSize: 19, fontWeight: '900', textAlign: 'center', marginTop: 6, marginBottom: 8 },
  text: { color: colors.text, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  small: { color: '#F7A49B', fontSize: 12.5, textAlign: 'center', marginTop: 12 },
  cta: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1D1405', fontSize: 15.5, fontWeight: '900' },
});
