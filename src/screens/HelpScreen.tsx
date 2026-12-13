import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  LayoutAnimation,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { colors, goldGradient } from '../theme';
import { db } from '../lib/firebase';
import { useSession } from '../lib/session';

// Aide & contact : questions fréquentes, règles de la communauté, liens légaux,
// et un formulaire pour écrire à l'équipe Zembo (support/{id}, lu dans Administration → Aide).
// La réponse arrive dans l'app (message de Zembo) et en notification.

const TERMS = 'https://zembo-claude.web.app/terms';
const PRIVACY = 'https://zembo-claude.web.app/privacy';

const FAQ: { q: string; a: string }[] = [
  {
    q: 'Comment signaler quelqu’un ou un contenu ?',
    a: 'Sur une publication : touche « Partager » puis « Signaler ». Sur un commentaire ou un message de live : appuie longtemps dessus. Sur un profil : touche ⋯ en haut. Dans un live : touche la personne ou le drapeau. L’équipe examine chaque signalement sous 24 h, et la personne signalée ne sait pas que c’est toi.',
  },
  {
    q: 'Comment bloquer quelqu’un ?',
    a: 'Même endroits que pour signaler, puis « Bloquer ». Vous ne vous voyez plus : ni publications, ni commentaires, ni lives. Tu retrouves la liste dans Profil → ☰ → Comptes bloqués, pour débloquer si tu changes d’avis.',
  },
  {
    q: 'Pourquoi certains mots sont remplacés par •••• ?',
    a: 'Zembo masque automatiquement les insultes dans les commentaires, les chats et les légendes. Dans les lives, les liens et les messages répétés sont aussi retirés. Après plusieurs messages masqués, un avertissement est envoyé, puis le compte peut être suspendu.',
  },
  {
    q: 'Je pense qu’une sanction est une erreur',
    a: 'Profil → ☰ → Statut de mon compte : tu y vois chaque décision et son motif, et tu peux la contester une fois. Si ton compte est suspendu, utilise le formulaire sur zembo-claude.web.app/support.',
  },
  {
    q: 'Comment monter sur scène ou m’asseoir à une Table ?',
    a: 'Dans un live, touche « Demander à monter » ou une place libre à la Table. L’hôte reçoit ta demande et décide. Tu peux aussi lever la main pour demander la parole.',
  },
  {
    q: 'J’ai oublié mon mot de passe',
    a: 'Sur l’écran de connexion, écris ton email puis touche « Mot de passe oublié ? ». Tu reçois un lien pour en choisir un nouveau. Si tu t’es inscrit avec Apple ou Google, utilise le même bouton pour te connecter.',
  },
  {
    q: 'Comment supprimer mon compte ?',
    a: 'Profil → ☰ → Supprimer mon compte. Ton compte et toutes tes données (publications, vidéos, commentaires, abonnements, profil Zembo Meet) sont supprimés définitivement.',
  },
  {
    q: 'Qui peut utiliser Zembo ?',
    a: 'Zembo est réservé aux personnes de 18 ans et plus. Ta date de naissance n’est jamais affichée sur ton profil.',
  },
];

const RULES = [
  'Respecte les autres : pas d’insultes, de harcèlement ni de menaces.',
  'Pas de propos racistes, haineux ou discriminatoires.',
  'Pas de nudité ni de contenu sexuel.',
  'Pas de violence, d’armes ou de drogue mises en avant.',
  'Pas d’arnaque, de spam ni de faux comptes.',
  'Ne publie que ce qui t’appartient (musique, vidéos, photos).',
  'Protège ta vie privée : ne partage pas ton adresse ni tes codes.',
];

const TOPICS = [
  { id: 'bug', label: '🐞 Problème technique' },
  { id: 'account', label: '👤 Mon compte' },
  { id: 'safety', label: '🛡 Sécurité' },
  { id: 'idea', label: '💡 Suggestion' },
  { id: 'other', label: '💬 Autre' },
] as const;

export function HelpScreen({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>{open && <Body onClose={onClose} />}</SafeAreaProvider>
    </Modal>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { user, profile } = useSession();
  const [openQ, setOpenQ] = useState<number | null>(null);
  const [topic, setTopic] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (i: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpenQ((x) => (x === i ? null : i));
  };

  const send = async () => {
    if (!user || !topic || text.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      await addDoc(collection(db, 'support'), {
        uid: user.uid,
        pseudo: profile?.pseudo ?? '',
        email: user.email ?? '',
        topic,
        text: text.trim().slice(0, 1500),
        platform: `${Platform.OS} ${String(Platform.Version)}`,
        status: 'open',
        createdAt: serverTimestamp(),
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setSent(true);
      setText('');
      setTopic(null);
    } catch {
      setError('L’envoi n’a pas marché. Vérifie ta connexion et réessaie.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.head}>
        <Pressable onPress={onClose} style={styles.close} hitSlop={10}>
          <Ionicons name="chevron-down" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>Aide et contact</Text>
        <View style={styles.close} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
          <Text style={styles.section}>QUESTIONS FRÉQUENTES</Text>
          <View style={styles.box}>
            {FAQ.map((f, i) => (
              <Pressable key={f.q} onPress={() => toggle(i)} style={[styles.faq, i > 0 && styles.sep]}>
                <View style={styles.faqHead}>
                  <Text style={styles.faqQ}>{f.q}</Text>
                  <Ionicons name={openQ === i ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textDim} />
                </View>
                {openQ === i && <Text style={styles.faqA}>{f.a}</Text>}
              </Pressable>
            ))}
          </View>

          <Text style={styles.section}>ÉCRIRE À L’ÉQUIPE ZEMBO</Text>
          <View style={[styles.box, { padding: 14 }]}>
            {sent ? (
              <View style={{ alignItems: 'center', paddingVertical: 8 }}>
                <View style={styles.ok}>
                  <Ionicons name="checkmark" size={28} color={colors.bg} />
                </View>
                <Text style={styles.okTitle}>Message envoyé</Text>
                <Text style={styles.okText}>L’équipe Zembo te répond ici, dans l’app, en général sous 48 h. Tu recevras une notification.</Text>
                <Pressable onPress={() => setSent(false)} hitSlop={8} style={{ marginTop: 12 }}>
                  <Text style={styles.linkText}>Écrire un autre message</Text>
                </Pressable>
              </View>
            ) : !user ? (
              <Text style={styles.okText}>Connecte-toi pour écrire à l’équipe Zembo.</Text>
            ) : (
              <>
                <Text style={styles.small}>C’est à propos de…</Text>
                <View style={styles.chips}>
                  {TOPICS.map((t) => (
                    <Pressable key={t.id} onPress={() => setTopic(t.id)} style={[styles.chip, topic === t.id && styles.chipOn]}>
                      <Text style={[styles.chipText, topic === t.id && { color: '#1D1405' }]}>{t.label}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  value={text}
                  onChangeText={setText}
                  placeholder="Explique-nous ce qui se passe…"
                  placeholderTextColor={colors.textFaint}
                  multiline
                  maxLength={1500}
                  style={styles.input}
                  selectionColor={colors.gold}
                />
                {error && <Text style={styles.error}>{error}</Text>}
                <Pressable
                  onPress={() => void send()}
                  disabled={busy || !topic || text.trim().length < 5}
                  style={{ marginTop: 14, opacity: topic && text.trim().length >= 5 ? 1 : 0.5 }}
                >
                  <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
                    {busy ? <ActivityIndicator color="#1D1405" /> : <Text style={styles.ctaText}>Envoyer</Text>}
                  </LinearGradient>
                </Pressable>
              </>
            )}
          </View>

          <Text style={styles.section}>RÈGLES DE LA COMMUNAUTÉ</Text>
          <View style={[styles.box, { padding: 14, gap: 10 }]}>
            {RULES.map((r) => (
              <View key={r} style={{ flexDirection: 'row', gap: 10 }}>
                <Text style={{ color: colors.gold }}>•</Text>
                <Text style={styles.rule}>{r}</Text>
              </View>
            ))}
            <Text style={[styles.small, { marginTop: 4 }]}>
              Un manquement peut entraîner un avertissement, la suppression du contenu ou la suspension du compte.
            </Text>
          </View>

          <Text style={styles.section}>INFORMATIONS</Text>
          <View style={styles.box}>
            <Pressable onPress={() => void Linking.openURL(TERMS)} style={styles.row}>
              <Ionicons name="document-text-outline" size={20} color={colors.text} />
              <Text style={styles.rowText}>Conditions d’utilisation</Text>
              <Ionicons name="open-outline" size={16} color={colors.textDim} />
            </Pressable>
            <Pressable onPress={() => void Linking.openURL(PRIVACY)} style={[styles.row, styles.sep]}>
              <Ionicons name="shield-checkmark-outline" size={20} color={colors.text} />
              <Text style={styles.rowText}>Politique de confidentialité</Text>
              <Ionicons name="open-outline" size={16} color={colors.textDim} />
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B0805' },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: colors.gold, fontSize: 18, fontWeight: '900', textAlign: 'center' },
  section: { color: colors.textDim, fontSize: 11, fontWeight: '900', letterSpacing: 1.2, marginTop: 22, marginBottom: 8 },
  box: { borderRadius: 16, borderWidth: 1, borderColor: 'rgba(212,175,55,0.2)', backgroundColor: 'rgba(255,255,255,0.03)' },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  faq: { paddingHorizontal: 14, paddingVertical: 13 },
  faqHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  faqQ: { flex: 1, color: colors.text, fontSize: 14.5, fontWeight: '700' },
  faqA: { color: colors.textDim, fontSize: 13.5, lineHeight: 20, marginTop: 8 },
  small: { color: colors.textDim, fontSize: 12.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: { paddingHorizontal: 12, height: 34, borderRadius: 17, borderWidth: 1, borderColor: 'rgba(212,175,55,0.3)', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  input: {
    minHeight: 110,
    marginTop: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.25)',
    padding: 12,
    color: colors.text,
    fontSize: 14.5,
    textAlignVertical: 'top',
  },
  error: { color: '#F7A49B', fontSize: 13, textAlign: 'center', marginTop: 10 },
  cta: { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1D1405', fontSize: 15, fontWeight: '900' },
  ok: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#58D68D', alignItems: 'center', justifyContent: 'center' },
  okTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginTop: 10 },
  okText: { color: colors.textDim, fontSize: 13.5, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  linkText: { color: colors.goldLight, fontSize: 13.5, fontWeight: '800' },
  rule: { flex: 1, color: colors.text, fontSize: 13.5, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 14 },
  rowText: { flex: 1, color: colors.text, fontSize: 14.5, fontWeight: '600' },
});
