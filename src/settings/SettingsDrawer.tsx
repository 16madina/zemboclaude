import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { Animated, Easing, Linking, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { colors } from '../theme';
import { useVoiceChoice } from '../champions/voiceConsent';
import { db } from '../lib/firebase';
import { useSession } from '../lib/session';
import { ageOf, MIN_AGE } from '../lib/age';

// Paramètres du compte : un tiroir qui glisse depuis la droite (comme TikTok).
// Toucher le fond, la croix ou glisser vers la droite le referme.

type DmPref = 'everyone' | 'friends' | 'nobody';
const DM_CHOICES: { key: DmPref; label: string }[] = [
  { key: 'everyone', label: 'Tout le monde' },
  { key: 'friends', label: 'Les personnes que je suis' },
  { key: 'nobody', label: 'Personne' },
];
const DM_HELP: Record<DmPref, string> = {
  everyone: 'Tous les membres de Zembo peuvent t’écrire en privé (sauf ceux que tu as bloqués).',
  friends: 'Seules les personnes que tu suis peuvent t’écrire en privé.',
  nobody: 'Personne ne peut t’écrire en privé. Tes conversations déjà ouvertes restent visibles.',
};

type Icon = ComponentProps<typeof Ionicons>['name'];

export function SettingsDrawer({
  open,
  onClose,
  admin,
  blockedCount,
  onEditProfile,
  onBlocked,
  onStatus,
  onMods,
  onHelp,
  onAdmin,
  onSignOut,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  admin: boolean;
  blockedCount: number;
  onEditProfile: () => void;
  onBlocked: () => void;
  /** statut du compte : décisions de la modération, contestation */
  onStatus: () => void;
  /** mes modérateurs : équipe, permissions, historique */
  onMods: () => void;
  onHelp: () => void;
  onAdmin: () => void;
  onSignOut: () => void;
  onDelete: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panelW = Math.min(420, Math.round(width * 0.86));
  const x = useRef(new Animated.Value(panelW)).current;
  const [shown, setShown] = useState(open);

  // ouverture / fermeture animées
  useEffect(() => {
    if (open) {
      setShown(true);
      x.setValue(panelW);
      Animated.timing(x, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else if (shown) {
      Animated.timing(x, { toValue: panelW, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => setShown(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /** Ferme le tiroir, puis ouvre l'écran demandé (une fenêtre à la fois) */
  const go = (fn: () => void) => () => {
    onClose();
    setTimeout(fn, 380);
  };

  // glisser vers la droite pour refermer
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dx > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderMove: (_e, g) => x.setValue(Math.max(0, g.dx)),
        onPanResponderRelease: (_e, g) => {
          if (g.dx > panelW * 0.3 || g.vx > 0.6) onClose();
          else Animated.spring(x, { toValue: 0, useNativeDriver: true, friction: 8 }).start();
        },
        onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [x, panelW, onClose],
  );
  const shade = x.interpolate({ inputRange: [0, panelW], outputRange: [0.55, 0], extrapolate: 'clamp' });

  return (
    <Modal visible={shown} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: shade }]} />
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fermer les paramètres" />
      <Animated.View
        {...pan.panHandlers}
        style={[styles.panel, { width: panelW, paddingTop: insets.top + 8, transform: [{ translateX: x }] }]}
      >
        <View style={styles.head}>
          <Text style={styles.title}>Paramètres</Text>
          <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityLabel="Fermer">
            <Ionicons name="close" size={20} color={colors.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
          <Section title="Compte">
            <Row icon="person-circle-outline" label="Modifier mon profil" onPress={go(onEditProfile)} />
            <Row icon="ban-outline" label={`Comptes bloqués${blockedCount ? ` (${blockedCount})` : ''}`} onPress={go(onBlocked)} />
            <Row icon="people-outline" label="Mes modérateurs" sub="Les personnes qui t’aident dans tes lives" onPress={go(onMods)} />
            <Row icon="shield-outline" label="Statut de mon compte" sub="Décisions de la modération et contestation" onPress={go(onStatus)} />
            {admin && <Row icon="shield-checkmark" label="Administration" gold onPress={go(onAdmin)} />}
          </Section>

          <Section title="Confidentialité et sécurité">
            <DmSetting />
            <VoiceSetting />
            <AgeInfo />
          </Section>

          <Section title="Notifications">
            <Row
              icon="notifications-outline"
              label="Notifications du téléphone"
              sub="Ouvre les réglages de Zembo pour les activer ou les couper"
              onPress={() => void Linking.openSettings().catch(() => {})}
            />
          </Section>

          <Section title="Aide et informations">
            <Row icon="help-buoy-outline" label="Aide et contact" onPress={go(onHelp)} />
            <Row icon="lock-closed-outline" label="Politique de confidentialité" onPress={() => void Linking.openURL('https://zembo-claude.web.app/privacy').catch(() => {})} />
            <Row icon="document-text-outline" label="Conditions d’utilisation" onPress={() => void Linking.openURL('https://zembo-claude.web.app/terms').catch(() => {})} />
            <Row icon="shield-checkmark-outline" label="Protection des enfants" onPress={() => void Linking.openURL('https://zembo-claude.web.app/child-safety').catch(() => {})} />
          </Section>

          <View style={styles.sep} />
          <Row icon="log-out-outline" label="Se déconnecter" onPress={go(onSignOut)} />
          {/* suppression du compte depuis l'app : exigée par l'App Store et Google Play */}
          <Row icon="trash-outline" label="Supprimer mon compte" danger onPress={go(onDelete)} />
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title.toUpperCase()}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

function Row({ icon, label, sub, onPress, gold, danger }: { icon: Icon; label: string; sub?: string; onPress: () => void; gold?: boolean; danger?: boolean }) {
  const tint = danger ? '#F07167' : gold ? colors.gold : colors.text;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={21} color={tint} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowText, { color: tint }]}>{label}</Text>
        {!!sub && <Text style={styles.rowSub}>{sub}</Text>}
      </View>
      {!danger && <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />}
    </Pressable>
  );
}

/** « Qui peut m'envoyer des messages » : users/{moi}.prefs.dm (appliqué par le serveur pour les messages privés) */
function DmSetting() {
  const { user } = useSession();
  const uid = user?.uid ?? null;
  const [pref, setPref] = useState<DmPref>('friends');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(db, 'users', uid),
      (s) => {
        const v = (s.data()?.prefs as { dm?: unknown } | undefined)?.dm;
        setPref(v === 'everyone' || v === 'nobody' ? v : 'friends');
      },
      () => {},
    );
  }, [uid]);
  const choose = (v: DmPref) => {
    if (!uid || v === pref) return;
    const before = pref;
    setPref(v);
    setSaving(true);
    updateDoc(doc(db, 'users', uid), { 'prefs.dm': v })
      .catch(() => setPref(before))
      .finally(() => setSaving(false));
  };
  return (
    <View style={styles.block}>
      <View style={styles.blockHead}>
        <Ionicons name="chatbubbles-outline" size={21} color={colors.text} />
        <Text style={styles.rowText}>Qui peut m’envoyer des messages</Text>
      </View>
      <View style={styles.choices}>
        {DM_CHOICES.map((c) => {
          const on = c.key === pref;
          return (
            <Pressable key={c.key} onPress={() => choose(c.key)} disabled={saving} style={[styles.choice, on && styles.choiceOn]}>
              <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={18} color={on ? colors.gold : colors.textDim} />
              <Text style={[styles.choiceText, on && { color: colors.gold }]}>{c.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.help}>{DM_HELP[pref]}</Text>
    </View>
  );
}

/** Voix et pseudo envoyés au service d'intelligence artificielle du Défi des Champions (voir champions/voiceConsent.tsx) */
function VoiceSetting() {
  const { user } = useSession();
  const { value, choose } = useVoiceChoice(user?.uid);
  return (
    <View style={styles.block}>
      <View style={[styles.blockHead, { justifyContent: 'space-between' }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
          <Ionicons name="mic-outline" size={21} color={colors.text} />
          <Text style={[styles.rowText, { flex: 1 }]}>Réponses à voix haute</Text>
        </View>
        <Switch value={value === 'yes'} onValueChange={(on) => choose(on ? 'yes' : 'no')} trackColor={{ true: colors.gold, false: '#4A4854' }} accessibilityLabel="Réponses à voix haute dans le Défi des Champions" />
      </View>
      <Text style={styles.help}>
        Dans le Défi des Champions, quelques secondes de ta voix et ton pseudo sont envoyés à l’intelligence artificielle de Microsoft (Azure). Éteint : rien n’est envoyé, tu tapes tes réponses.
      </Text>
    </View>
  );
}

/** Âge et restrictions : la règle des 18 ans (vérifiée à l'entrée de l'app, voir AgeGate) */
function AgeInfo() {
  const { profile } = useSession();
  const age = ageOf(profile?.naissance);
  return (
    <View style={styles.block}>
      <View style={styles.blockHead}>
        <Ionicons name="calendar-outline" size={21} color={colors.text} />
        <Text style={styles.rowText}>Âge et restrictions</Text>
      </View>
      <Text style={styles.help}>
        Zembo est réservé aux {MIN_AGE} ans et plus. Ta date de naissance n’est jamais affichée sur ton profil et ne peut être donnée qu’une fois.
      </Text>
      <View style={styles.ageRow}>
        <Ionicons name={age !== null ? 'checkmark-circle' : 'alert-circle'} size={18} color={age !== null ? '#58D68D' : colors.gold} />
        <Text style={styles.ageText}>{age !== null ? `Date de naissance confirmée · ${age} ans` : 'Date de naissance à confirmer'}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    backgroundColor: colors.bg,
    borderLeftWidth: 1,
    borderLeftColor: colors.border,
    paddingHorizontal: 16,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 },
  title: { color: colors.text, fontSize: 20, fontWeight: '900' },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  section: { marginTop: 14 },
  sectionTitle: { color: colors.gold, fontSize: 11.5, fontWeight: '900', letterSpacing: 1.2, marginBottom: 6, marginLeft: 4 },
  card: { borderRadius: 14, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  rowText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  rowSub: { color: colors.textDim, fontSize: 12, marginTop: 2 },
  sep: { height: 18 },
  block: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  choices: { marginTop: 10, gap: 6 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.04)' },
  choiceOn: { backgroundColor: 'rgba(243,210,122,0.1)' },
  choiceText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  help: { color: colors.textDim, fontSize: 12.5, lineHeight: 18, marginTop: 8 },
  ageRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  ageText: { color: colors.text, fontSize: 13.5, fontWeight: '700' },
});
