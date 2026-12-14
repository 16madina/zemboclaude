import { useEffect, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Sheet, tap } from '../talk/LiveKit';
import { colors, goldGradient } from '../theme';

// Le Défi des Champions envoie à Microsoft Azure (intelligence artificielle) quelques secondes de la voix des joueurs, pour
// comprendre leur réponse, et leur pseudo, que le narrateur prononce. Apple (règle 5.1.2(i)) demande de le dire dans l'app et
// d'avoir l'accord AVANT. Tant que la personne n'a pas accepté : ni sa voix ni son pseudo ne partent ; elle tape ses réponses.
// Le choix est gardé sur ce téléphone, par compte, et se change dans Paramètres → Confidentialité et sécurité.

export type VoiceChoice = 'yes' | 'no';
/** undefined : pas encore lu ; null : jamais demandé */
type Value = VoiceChoice | null | undefined;

const keyOf = (uid: string) => `zembo.voiceAI.${uid}`;
const values = new Map<string, Value>();
const subs = new Set<() => void>();
const put = (uid: string, v: Value) => {
  values.set(uid, v);
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};

export function useVoiceChoice(uid: string | null | undefined) {
  const value = useSyncExternalStore(subscribe, () => (uid ? values.get(uid) : null));
  useEffect(() => {
    if (!uid || values.has(uid)) return;
    AsyncStorage.getItem(keyOf(uid))
      .then((v) => put(uid, v === 'yes' || v === 'no' ? v : null))
      .catch(() => put(uid, null));
  }, [uid]);
  const choose = (v: VoiceChoice) => {
    if (!uid) return;
    put(uid, v);
    AsyncStorage.setItem(keyOf(uid), v).catch(() => {});
  };
  return { value, choose };
}

/** La demande, la première fois qu'on monte jouer. On ne la ferme pas sans répondre. */
export function VoiceConsent({ open, onChoose }: { open: boolean; onChoose: (v: VoiceChoice) => void }) {
  return (
    <Sheet open={open} onClose={() => {}} dark>
      <View style={styles.body}>
        <View style={styles.icon}>
          <MaterialCommunityIcons name="microphone-message" size={30} color={colors.goldLight} />
        </View>
        <Text style={styles.title}>Répondre à voix haute ?</Text>
        <Text style={styles.text}>Pour comprendre ta réponse, Zembo utilise l’intelligence artificielle de Microsoft (Azure).</Text>
        <View style={styles.box}>
          <Line icon="waveform" text="Envoyé : quelques secondes de ta voix, seulement quand c’est à toi de répondre, et ton pseudo, que le narrateur prononce." />
          <Line icon="shield-check-outline" text="Zembo ne garde pas cet enregistrement." />
          <Line icon="keyboard-outline" text="Si tu refuses, rien n’est envoyé : tu tapes tes réponses et tu joues pareil." />
        </View>
        <Pressable onPress={() => (tap(), onChoose('yes'))} style={({ pressed }) => [{ alignSelf: 'stretch' }, pressed && { transform: [{ scale: 0.98 }] }]} accessibilityRole="button">
          <LinearGradient colors={goldGradient} style={styles.yes}>
            <Text style={styles.yesText}>J’accepte</Text>
          </LinearGradient>
        </Pressable>
        <Pressable onPress={() => (tap(), onChoose('no'))} style={({ pressed }) => [styles.no, pressed && { opacity: 0.6 }]} accessibilityRole="button">
          <Text style={styles.noText}>Non, je tape mes réponses</Text>
        </Pressable>
        <Text style={styles.small}>Tu peux changer d’avis dans Paramètres → Confidentialité et sécurité.</Text>
      </View>
    </Sheet>
  );
}

function Line({ icon, text }: { icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; text: string }) {
  return (
    <View style={styles.line}>
      <MaterialCommunityIcons name={icon} size={20} color={colors.goldLight} />
      <Text style={styles.lineText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: 'center', gap: 12, paddingTop: 4 },
  icon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(212,175,55,0.14)', borderWidth: 1, borderColor: 'rgba(212,175,55,0.5)' },
  title: { color: colors.text, fontSize: 21, fontWeight: '900', textAlign: 'center' },
  text: { color: 'rgba(255,255,255,0.8)', fontSize: 15, lineHeight: 21, textAlign: 'center', paddingHorizontal: 8 },
  box: { alignSelf: 'stretch', gap: 12, padding: 14, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)' },
  line: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  lineText: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  yes: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  yesText: { color: '#1D1405', fontSize: 16.5, fontWeight: '900' },
  // les deux choix ont la même taille : refuser doit être aussi facile qu'accepter
  no: { alignSelf: 'stretch', height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  noText: { color: colors.text, fontSize: 16, fontWeight: '800' },
  small: { color: 'rgba(255,255,255,0.55)', fontSize: 12.5, textAlign: 'center' },
});
