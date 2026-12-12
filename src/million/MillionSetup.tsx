// Le Million d'Or : l'écran de création (titre, animateur, caméra, micro, visibilité, langue), puis la partie.
// Pour l'instant le jeu se lance en essai, sans live : la diffusion en direct est l'étape suivante.

import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { useSession } from '../lib/session';
import { HOSTS } from '../champions/hosts';
import { MillionStage, type MillionStart } from './MillionShow';
import { LADDER, MILLION_RULES as R, SAFE_LEVELS, fmt, pointsOf } from './rules';
import { GOLD, INK } from './ui/Ladder';

export function MillionSetup({ open, onClose }: { open: boolean; onClose: () => void }) {
  // un seul écran : le formulaire, puis la partie s'ouvre à sa place
  const [started, setStarted] = useState<MillionStart | null>(null);
  const close = () => {
    setStarted(null);
    onClose();
  };
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <SafeAreaProvider>{open && (started ? <MillionStage start={started} onClose={close} /> : <Body onClose={close} onStart={setStarted} />)}</SafeAreaProvider>
    </Modal>
  );
}

const LENGTHS = [
  { total: R.trial, label: `Essai : ${R.trial} questions`, sub: `Jusqu’au premier palier (${fmt(pointsOf(R.trial))} points)` },
  { total: R.full, label: `Partie complète : ${R.full} questions`, sub: 'Jusqu’au million' },
];

function Body({ onClose, onStart }: { onClose: () => void; onStart: (s: MillionStart) => void }) {
  const insets = useSafeAreaInsets();
  const { profile } = useSession();
  const [title, setTitle] = useState(`Le Million d’Or${profile?.pseudo ? ` de ${profile.pseudo}` : ''}`);
  const [host, setHost] = useState<'deena' | 'yves'>('deena');
  const [camera, setCamera] = useState(true);
  const [mic, setMic] = useState(true);
  const [visibility, setVisibility] = useState<'public' | 'amis'>('public');
  const [total, setTotal] = useState<number>(R.trial);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <LinearGradient colors={['#05061A', '#0B1036', '#070814']} style={StyleSheet.absoluteFill} />
      <View style={styles.top}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.topBtn} accessibilityRole="button" accessibilityLabel="Fermer">
          <Ionicons name="close" size={24} color="#fff" />
        </Pressable>
        <View style={{ alignItems: 'center' }}>
          <MaterialCommunityIcons name="crown" size={16} color={GOLD} style={{ marginBottom: -4 }} />
          <Text style={styles.brand}>Le Million d’Or</Text>
        </View>
        <View style={styles.topBtn} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 30 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.lead}>
          {LADDER.length} questions, 3 jokers, un objectif : atteindre le million ! Un candidat à la fois, deux paliers de sécurité ({SAFE_LEVELS.map((l) => fmt(pointsOf(l))).join(' et ')} points).
        </Text>

        <Text style={styles.label}>Titre du live</Text>
        <TextInput value={title} onChangeText={(t) => setTitle(t.slice(0, 60))} style={styles.input} placeholder="Titre du live" placeholderTextColor={colors.textFaint} selectionColor={GOLD} returnKeyType="done" />

        <Text style={styles.label}>Animateur (voix)</Text>
        <View style={styles.row}>
          {(['deena', 'yves'] as const).map((h) => (
            <Choice key={h} on={host === h} icon="mic" label={HOSTS[h].name} onPress={() => setHost(h)} />
          ))}
        </View>

        <Text style={styles.label}>Partie</Text>
        <View style={{ gap: 8 }}>
          {LENGTHS.map((l) => (
            <Pressable key={l.total} onPress={() => setTotal(l.total)} style={[styles.option, total === l.total && styles.optionOn]} accessibilityRole="radio" accessibilityState={{ selected: total === l.total }}>
              <Ionicons name={total === l.total ? 'radio-button-on' : 'radio-button-off'} size={20} color={GOLD} />
              <View style={{ flex: 1 }}>
                <Text style={styles.optionLabel}>{l.label}</Text>
                <Text style={styles.optionSub}>{l.sub}</Text>
              </View>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Caméra et micro</Text>
        <View style={styles.card}>
          <Toggle icon="videocam" label="Caméra" value={camera} onChange={setCamera} />
          <View style={styles.sep} />
          <Toggle icon="mic" label="Microphone" value={mic} onChange={setMic} />
        </View>

        <Text style={styles.label}>Visibilité du live</Text>
        <View style={styles.row}>
          <Choice on={visibility === 'public'} icon="globe" label="Public" onPress={() => setVisibility('public')} />
          <Choice on={visibility === 'amis'} icon="people" label="Amis" onPress={() => setVisibility('amis')} />
        </View>

        <Text style={styles.label}>Langue des questions</Text>
        <View style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
          <Ionicons name="language" size={18} color={GOLD} />
          <Text style={styles.optionLabel}>Français</Text>
        </View>

        <Pressable
          onPress={() => onStart({ title: title.trim() || 'Le Million d’Or', host, camera, mic, visibility, total })}
          style={({ pressed }) => [{ marginTop: 24 }, pressed && { transform: [{ scale: 0.98 }] }]}
          accessibilityRole="button"
        >
          <LinearGradient colors={['#FFF0B8', '#E9B949', '#B8862B']} style={styles.go}>
            <Ionicons name="play" size={18} color={INK} />
            <Text style={styles.goText}>Lancer l’essai</Text>
          </LinearGradient>
        </Pressable>
        <Text style={styles.note}>Prototype : la partie se joue sur ton téléphone, sans diffusion. Le vrai live (spectateurs, invités sur scène) arrive à l’étape suivante.</Text>
      </ScrollView>
    </View>
  );
}

function Choice({ on, icon, label, onPress }: { on: boolean; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.choice, on && styles.choiceOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
      <Ionicons name={icon} size={18} color={on ? INK : GOLD} />
      <Text style={[styles.choiceText, on && { color: INK }]}>{label}</Text>
    </Pressable>
  );
}

function Toggle({ icon, label, value, onChange }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Ionicons name={icon} size={18} color={GOLD} />
      <Text style={[styles.optionLabel, { flex: 1 }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: '#B8862B', false: '#2A2E46' }} thumbColor={value ? GOLD : '#9AA0B8'} accessibilityLabel={label} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#05061A' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, height: 50 },
  topBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  brand: { color: GOLD, fontSize: 20, fontWeight: '900', fontStyle: 'italic' },
  lead: { color: colors.text, fontSize: 15, lineHeight: 22 },
  label: { color: GOLD, fontSize: 12.5, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 20, marginBottom: 8 },
  input: { height: 48, borderRadius: 14, paddingHorizontal: 14, color: '#fff', fontSize: 15, fontWeight: '700', backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.3)' },
  row: { flexDirection: 'row', gap: 10 },
  choice: { flex: 1, height: 48, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.2, borderColor: 'rgba(243,210,122,0.45)', backgroundColor: 'rgba(255,255,255,0.05)' },
  choiceOn: { backgroundColor: GOLD, borderColor: GOLD },
  choiceText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, borderWidth: 1.2, borderColor: 'rgba(243,210,122,0.25)', backgroundColor: 'rgba(255,255,255,0.05)' },
  optionOn: { borderColor: GOLD, backgroundColor: 'rgba(243,210,122,0.12)' },
  optionLabel: { color: '#fff', fontSize: 15, fontWeight: '800' },
  optionSub: { color: colors.textDim, fontSize: 12.5, marginTop: 2 },
  card: { padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.25)' },
  sep: { height: 1, backgroundColor: 'rgba(255,255,255,0.08)', marginVertical: 8 },
  go: { height: 54, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  goText: { color: INK, fontSize: 17, fontWeight: '900' },
  note: { color: colors.textDim, fontSize: 12.5, lineHeight: 18, textAlign: 'center', marginTop: 12 },
});
