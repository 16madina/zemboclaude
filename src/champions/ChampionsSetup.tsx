import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView } from 'expo-video';
import { colors, goldGradient } from '../theme';
import { DEFAULT_CONFIG, type ChampConfig, type HostId, type Mode } from './engine';
import { HOSTS } from './hosts';
import type { Category } from './questionBank';
import { GOLD } from './Studio';
import { ROUND_NAMES } from './v2/match';
import { MATCH_RULES } from './v2/rules';

// Avant le live : 1. choisir son animateur IA (Yves ou Deena) ; 2. régler l'émission ; 3. « LANCER LE LIVE ».
// L'utilisateur reste l'hôte officiel du live : l'animateur IA présente, il ne possède rien.

export type ChampStart = ChampConfig & { demo: boolean };

const CATEGORIES: { id: Category | 'all'; label: string }[] = [
  { id: 'all', label: 'Culture générale' },
  { id: 'afrique', label: 'Afrique' },
  { id: 'geo', label: 'Géographie' },
  { id: 'histoire', label: 'Histoire' },
  { id: 'sciences', label: 'Sciences' },
  { id: 'sport', label: 'Sport' },
  { id: 'musique', label: 'Musique' },
  { id: 'cinema', label: 'Cinéma' },
  { id: 'langue', label: 'Langue française' },
];
// Manche 1 seulement : la Série d'Or et le Face-à-face se jouent toujours à voix haute
const MODES: { id: Mode; label: string; sub: string }[] = [
  { id: 'qcm', label: 'Propositions A, B, C, D', sub: 'Le candidat touche la bonne réponse (ou la dit)' },
  { id: 'oral', label: 'À voix haute', sub: 'Sans propositions : on buzze et on répond' },
];

/** Les 3 manches, avec les chiffres des règles (rules.ts) */
const R = MATCH_RULES;
const DEROULE: { icon: keyof typeof Ionicons.glyphMap; name: string; text: string }[] = [
  { icon: 'flash', name: ROUND_NAMES[1], text: `4 candidats buzzent. Les ${R.buzz.qualify} premiers à ${R.buzz.target} points passent.` },
  { icon: 'list', name: ROUND_NAMES[2], text: `${R.serie.seconds} secondes chacun pour enchaîner les bonnes réponses. Les ${R.serie.qualify} meilleurs vont en finale.` },
  { icon: 'search', name: ROUND_NAMES[3], text: `Des définitions en 4 indices (${R.duel.points.join('-')} points). Le premier à ${R.duel.target} points est champion.` },
];

export function ChampionsSetup({ open, onClose, onStart }: { open: boolean; onClose: () => void; onStart: (c: ChampStart) => void }) {
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>{open && <Body onClose={onClose} onStart={onStart} />}</SafeAreaProvider>
    </Modal>
  );
}

function Body({ onClose, onStart }: { onClose: () => void; onStart: (c: ChampStart) => void }) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<'host' | 'config'>('host');
  const [cfg, setCfg] = useState<ChampConfig>(DEFAULT_CONFIG);
  const set = <K extends keyof ChampConfig>(k: K, v: ChampConfig[K]) => setCfg((c) => ({ ...c, [k]: v }));
  // l'ancien choix « mixte » se joue en propositions A-D
  const mode = cfg.mode === 'oral' ? 'oral' : 'qcm';

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <LinearGradient colors={['#05061A', '#0B1036', '#070814']} style={StyleSheet.absoluteFill} />
      <View style={styles.top}>
        <Pressable onPress={step === 'config' ? () => setStep('host') : onClose} hitSlop={10} style={styles.topBtn} accessibilityLabel="Retour">
          <Ionicons name={step === 'config' ? 'chevron-back' : 'close'} size={24} color="#fff" />
        </Pressable>
        <Text style={styles.brand}>Le Défi des Champions</Text>
        <View style={styles.topBtn} />
      </View>

      {step === 'host' ? (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 30 }}>
          <Text style={styles.h1}>Choisis ton animateur IA</Text>
          <Text style={styles.lead}>
            Il présente l’émission, lit les questions et réagit aux candidats. Toi, tu restes l’hôte du live : c’est toi qui décides.
          </Text>
          {(['yves', 'deena'] as HostId[]).map((id) => (
            <HostCard key={id} id={id} picked={cfg.host === id} onPick={() => set('host', id)} />
          ))}
          <Pressable onPress={() => setStep('config')} style={{ marginTop: 18 }}>
            <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
              <Text style={styles.ctaText}>Continuer avec {HOSTS[cfg.host].name}</Text>
            </LinearGradient>
          </Pressable>
        </ScrollView>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 30 }} keyboardShouldPersistTaps="handled">
            <View style={styles.hostRow}>
              <Image source={HOSTS[cfg.host].poster} style={styles.hostThumb} contentFit="cover" contentPosition="top" />
              <View style={{ flex: 1 }}>
                <Text style={styles.hostName}>{HOSTS[cfg.host].name}</Text>
                <Text style={styles.hostRole}>{HOSTS[cfg.host].role} · présente ton émission</Text>
              </View>
            </View>

            <Label>Titre du live</Label>
            <TextInput
              value={cfg.title}
              onChangeText={(t) => set('title', t.slice(0, 80))}
              style={styles.input}
              placeholder="Le Défi des Champions"
              placeholderTextColor={colors.textFaint}
              selectionColor={GOLD}
            />
            <Label>Description (facultatif)</Label>
            <TextInput
              value={cfg.description}
              onChangeText={(t) => set('description', t.slice(0, 300))}
              style={[styles.input, { height: 74, textAlignVertical: 'top', paddingTop: 12 }]}
              multiline
              placeholder="Ce soir : spéciale Afrique !"
              placeholderTextColor={colors.textFaint}
              selectionColor={GOLD}
            />

            <Label>Qui peut participer</Label>
            <Chips
              value={cfg.visibility}
              options={[
                ['public', 'Tout le monde'],
                ['amis', 'Mes amis seulement'],
              ]}
              onChange={(v) => set('visibility', v)}
            />

            <Label>Le déroulé</Label>
            <View style={styles.deroule}>
              {DEROULE.map((d, i) => (
                <View key={d.name} style={styles.step}>
                  <View style={styles.stepNo}>
                    <Text style={styles.stepNoText}>{i + 1}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.stepName}>
                      <Ionicons name={d.icon} size={14} color={GOLD} /> {d.name}
                    </Text>
                    <Text style={styles.stepText}>{d.text}</Text>
                  </View>
                </View>
              ))}
              <Text style={styles.stepNote}>Le champion garde sa place pour la partie suivante.</Text>
            </View>

            <Label>Manche 1 : les réponses</Label>
            {MODES.map((m) => (
              <Pressable key={m.id} onPress={() => set('mode', m.id)} style={[styles.option, mode === m.id && styles.optionOn]}>
                <Ionicons name={mode === m.id ? 'radio-button-on' : 'radio-button-off'} size={20} color={mode === m.id ? GOLD : colors.textDim} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.optionTitle}>{m.label}</Text>
                  <Text style={styles.optionSub}>{m.sub}</Text>
                </View>
              </Pressable>
            ))}

            <Label>Catégorie</Label>
            <View style={styles.wrapRow}>
              {CATEGORIES.map((c) => (
                <Pressable key={c.id} onPress={() => set('category', c.id)} style={[styles.chip, cfg.category === c.id && styles.chipOn]}>
                  <Text style={[styles.chipText, cfg.category === c.id && styles.chipTextOn]}>{c.label}</Text>
                </Pressable>
              ))}
            </View>

            <Label>Commentaires</Label>
            <Chips
              value={cfg.comments}
              options={[
                ['all', 'Tout le monde'],
                ['followers', 'Mes abonnés'],
                ['none', 'Aucun'],
              ]}
              onChange={(v) => set('comments', v)}
            />

            <Toggle
              label="Cadeaux et réactions"
              sub="Les spectateurs envoient roses, cœurs, couronnes aux candidats"
              value={cfg.gifts}
              onChange={(v) => set('gifts', v)}
            />
            <Toggle label="File d’attente" sub="Les spectateurs peuvent demander à participer" value={cfg.queue} onChange={(v) => set('queue', v)} />

            <View style={styles.free}>
              <Ionicons name="gift-outline" size={18} color={GOLD} />
              <Text style={styles.freeText}>Le jeu est gratuit. Aucun ticket n’est nécessaire, et les points ne s’échangent pas contre de l’argent.</Text>
            </View>

            <Pressable onPress={() => onStart({ ...cfg, title: cfg.title.trim() || DEFAULT_CONFIG.title, demo: false })} style={{ marginTop: 16 }}>
              <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
                <Ionicons name="radio" size={20} color="#1D1405" />
                <Text style={styles.ctaText}>LANCER LE LIVE</Text>
              </LinearGradient>
            </Pressable>
            <Pressable onPress={() => onStart({ ...cfg, title: cfg.title.trim() || DEFAULT_CONFIG.title, demo: true })} style={styles.demoBtn}>
              <Text style={styles.demoBtnText}>Essayer en démo (sans live, avec 3 candidats virtuels)</Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

function HostCard({ id, picked, onPick }: { id: HostId; picked: boolean; onPick: () => void }) {
  const h = HOSTS[id];
  const { width } = useWindowDimensions();
  const [listen, setListen] = useState(false);
  const player = useVideoPlayer(h.entry ?? null, (p) => {
    p.muted = true;
    p.loop = true;
    p.play();
  });
  useEffect(() => {
    if (!listen) return;
    const t = setTimeout(() => setListen(false), 5000);
    return () => clearTimeout(t);
  }, [listen]);
  return (
    <Pressable onPress={onPick} style={[styles.card, picked && styles.cardOn]}>
      <View style={{ height: width * 0.78, overflow: 'hidden' }}>
        {h.entry ? (
          // vidéo en hauteur : on la cale en haut pour garder le visage dans le cadre
          <VideoView
            player={player}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, height: (width - 36) * (16 / 9) }}
            contentFit="cover"
            nativeControls={false}
          />
        ) : (
          <Image source={h.poster} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" />
        )}
        <LinearGradient colors={['transparent', 'rgba(5,6,26,0.96)']} locations={[0.5, 1]} style={StyleSheet.absoluteFill} />
        {picked && (
          <View style={styles.pickedBadge}>
            <Ionicons name="checkmark" size={16} color="#1D1405" />
          </View>
        )}
        <View style={styles.cardText}>
          <Text style={styles.cardName}>
            {h.name.toUpperCase()} <Text style={styles.cardRole}>— {h.role}</Text>
          </Text>
          <Text style={styles.cardTag}>{h.tagline}</Text>
        </View>
      </View>
      <View style={{ padding: 14, gap: 10 }}>
        <Text style={styles.cardAbout}>{h.personality}</Text>
        {/* extrait : la vraie voix IA arrive en phase 3 ; en attendant, la réplique s'affiche */}
        <Pressable onPress={() => setListen(true)} style={styles.listen}>
          <Ionicons name="volume-high" size={18} color={GOLD} />
          <Text style={styles.listenText}>Écouter un extrait</Text>
        </Pressable>
        {listen && (
          <View style={styles.sample}>
            <Text style={styles.sampleText}>« {h.sample} »</Text>
            <Text style={styles.sampleNote}>Voix IA pas encore branchée (phase 3) : voici ce qu’il dira.</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

function Label({ children }: { children: string }) {
  return <Text style={styles.label}>{children}</Text>;
}

function Chips<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <View style={styles.wrapRow}>
      {options.map(([v, l]) => (
        <Pressable key={v} onPress={() => onChange(v)} style={[styles.chip, value === v && styles.chipOn]}>
          <Text style={[styles.chipText, value === v && styles.chipTextOn]}>{l}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Toggle({ label, sub, value, onChange }: { label: string; sub: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.toggle}>
      <View style={{ flex: 1 }}>
        <Text style={styles.optionTitle}>{label}</Text>
        <Text style={styles.optionSub}>{sub}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.gold, false: 'rgba(255,255,255,0.2)' }} thumbColor="#fff" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#05061A' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, height: 50 },
  topBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  brand: { color: GOLD, fontSize: 18, fontWeight: '900', fontStyle: 'italic' },
  h1: { color: '#fff', fontSize: 26, fontWeight: '900' },
  lead: { color: colors.textDim, fontSize: 14.5, lineHeight: 20, marginTop: 6, marginBottom: 6 },
  card: {
    marginTop: 14,
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(243,210,122,0.25)',
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  cardOn: { borderColor: GOLD, borderWidth: 2.5, shadowColor: GOLD, shadowOpacity: 0.6, shadowRadius: 14 },
  pickedBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardText: { position: 'absolute', left: 14, right: 14, bottom: 12 },
  cardName: { color: GOLD, fontSize: 24, fontWeight: '900', letterSpacing: 1 },
  cardRole: { color: '#fff', fontSize: 15, fontWeight: '700', letterSpacing: 0 },
  cardTag: { color: '#fff', fontSize: 14, fontWeight: '700', marginTop: 2 },
  cardAbout: { color: colors.textDim, fontSize: 13.5, lineHeight: 19 },
  listen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: 'rgba(243,210,122,0.5)',
  },
  listenText: { color: GOLD, fontSize: 14, fontWeight: '800' },
  sample: { padding: 12, borderRadius: 14, backgroundColor: 'rgba(243,210,122,0.08)' },
  sampleText: { color: '#fff', fontSize: 14.5, fontStyle: 'italic', lineHeight: 20 },
  sampleNote: { color: colors.textFaint, fontSize: 11.5, marginTop: 6 },
  cta: { height: 54, borderRadius: 27, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1D1405', fontSize: 16.5, fontWeight: '900', letterSpacing: 0.5 },
  hostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(243,210,122,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(243,210,122,0.3)',
  },
  hostThumb: { width: 54, height: 54, borderRadius: 27, borderWidth: 2, borderColor: GOLD },
  hostName: { color: '#fff', fontSize: 17, fontWeight: '900' },
  hostRole: { color: colors.textDim, fontSize: 13 },
  label: { color: GOLD, fontSize: 12.5, fontWeight: '900', letterSpacing: 0.8, marginTop: 18, marginBottom: 8, textTransform: 'uppercase' },
  input: {
    minHeight: 48,
    borderRadius: 14,
    paddingHorizontal: 14,
    color: '#fff',
    fontSize: 15.5,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(243,210,122,0.2)',
  },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  chipOn: { backgroundColor: GOLD, borderColor: GOLD },
  chipText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  chipTextOn: { color: '#1D1405', fontWeight: '900' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    marginBottom: 8,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  optionOn: { borderColor: GOLD, backgroundColor: 'rgba(243,210,122,0.08)' },
  optionTitle: { color: '#fff', fontSize: 15, fontWeight: '800' },
  optionSub: { color: colors.textDim, fontSize: 12.5, marginTop: 2 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  free: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginTop: 20, padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)' },
  freeText: { flex: 1, color: colors.textDim, fontSize: 12.5, lineHeight: 18 },
  deroule: { gap: 10, padding: 12, borderRadius: 14, backgroundColor: 'rgba(243,210,122,0.06)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.25)' },
  step: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepNo: { width: 24, height: 24, borderRadius: 12, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  stepNoText: { color: '#1D1405', fontSize: 13, fontWeight: '900' },
  stepName: { color: '#fff', fontSize: 15, fontWeight: '900' },
  stepText: { color: colors.textDim, fontSize: 13, lineHeight: 18, marginTop: 1 },
  stepNote: { color: GOLD, fontSize: 12.5, fontWeight: '700', fontStyle: 'italic' },
  demoBtn: { alignItems: 'center', paddingVertical: 14 },
  demoBtnText: { color: colors.textDim, fontSize: 13.5, fontWeight: '700', textDecorationLine: 'underline' },
});
