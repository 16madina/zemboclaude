import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView } from 'expo-video';
import { colors, goldGradient } from '../theme';
import { DEFAULT_CONFIG, type ChampConfig, type HostId, type Mode } from './engine';
import { HOSTS } from './hosts';
import { GOLD } from './Studio';
import { ROUND_NAMES } from './v2/match';
import { SeatPlanner, type PlayMode, type SeatPick } from '../games/GameSetup';
import { ChampionsStage } from './ChampionsShow';
import { MATCH_RULES } from './v2/rules';
import { useEssai } from '../live/essai/mode';

// Avant la partie : le Grand Défi se joue en live, soit entre amis, soit ouvert à tous (pas de Solo ni de Duo).
// Le choix de l'animateur (Yves ou Deena) est caché pour l'instant (pas d'avatar) : HostCard reste prêt pour plus tard.
// L'utilisateur reste l'hôte officiel du live.

export type ChampStart = ChampConfig & {
  demo: boolean;
  /** façon de jouer choisie au départ */
  play?: PlayMode;
  /** amis invités à monter (Duo, Entre amis) */
  seatPlan?: SeatPick[];
  /** l'hôte prend une place sur scène dès l'ouverture du live */
  hostPlays?: boolean;
  /** candidats virtuels installés d'office (Duo) */
  autoBots?: number;
};

// Manche 1 seulement : la Série d'Or et le Face-à-face se jouent toujours à voix haute
const MODES: { id: Mode; label: string; sub: string }[] = [
  { id: 'qcm', label: 'Propositions A, B, C, D', sub: 'Le candidat touche la bonne réponse (ou la dit)' },
  { id: 'oral', label: 'À voix haute', sub: 'Sans propositions : on buzze et on répond' },
];

/** Les 3 manches, avec les chiffres des règles (rules.ts) */
const R = MATCH_RULES;
const DEROULE: { icon: keyof typeof Ionicons.glyphMap; name: string; text: string }[] = [
  { icon: 'flash', name: ROUND_NAMES[1], text: `4 candidats buzzent. Les ${R.buzz.qualify} premiers à ${R.buzz.target} points passent.` },
  { icon: 'list', name: ROUND_NAMES[2], text: `Le 1er choisit son thème parmi ${R.serie.themes}, le 2e parmi ceux qui restent, le 3e prend le dernier. Puis ${R.serie.seconds} secondes chacun pour répondre au maximum. Les ${R.serie.qualify} meilleurs vont en finale.` },
  { icon: 'search', name: ROUND_NAMES[3], text: `Une définition en ${R.duel.zones.reduce((a, b) => a + b, 0)} secondes : ${R.duel.points.join(', ')} points selon le moment où l’on trouve. La main alterne, une erreur bloque pour la définition. Le premier à ${R.duel.target} points est champion.` },
];

export function ChampionsSetup({ open, onClose }: { open: boolean; onClose: () => void }) {
  // un seul écran : le formulaire, puis la partie s'ouvre à sa place (sans repasser par l'accueil)
  const [started, setStarted] = useState<ChampStart | null>(null);
  const close = () => {
    setStarted(null);
    onClose();
  };
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <SafeAreaProvider>
        {open && (started ? <ChampionsStage start={started} onClose={close} /> : <Body onClose={close} onStart={setStarted} />)}
      </SafeAreaProvider>
    </Modal>
  );
}

/** Les deux façons de jouer au Grand Défi */
type ChampPlay = Extract<PlayMode, 'amis' | 'tournoi'>;
const PLAYS: { id: ChampPlay; label: string; icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { id: 'amis', label: 'Entre amis', icon: 'people', text: 'Toi et jusqu’à 3 amis invités. Il manque du monde ? Ajoute des candidats virtuels dans la régie.' },
  { id: 'tournoi', label: 'Ouvert à tous', icon: 'globe', text: 'Tout le live peut participer : les spectateurs touchent une place libre pour monter. La partie commence quand les 4 places sont prises.' },
];

function Body({ onClose, onStart }: { onClose: () => void; onStart: (c: ChampStart) => void }) {
  const essai = useEssai();
  const insets = useSafeAreaInsets();
  const [cfg, setCfg] = useState<ChampConfig>(DEFAULT_CONFIG);
  const set = <K extends keyof ChampConfig>(k: K, v: ChampConfig[K]) => setCfg((c) => ({ ...c, [k]: v }));
  // l'ancien choix « mixte » se joue en propositions A-D
  const mode = cfg.mode === 'oral' ? 'oral' : 'qcm';
  const [play, setPlayMode] = useState<ChampPlay>('amis');
  // Entre amis : trois places à côté de toi
  const [seatPlan, setSeatPlan] = useState<SeatPick[]>([null, null, null]);
  const [hostPlays, setHostPlays] = useState(true);
  const [showSteps, setShowSteps] = useState(false);
  const setPlay = (m: ChampPlay) => {
    setPlayMode(m);
    setSeatPlan(m === 'amis' ? [null, null, null] : []);
  };

  const base = { ...cfg, title: DEFAULT_CONFIG.title, description: '', category: 'all' as const };
  const go = () =>
    onStart({
      ...base,
      demo: false,
      play,
      // Entre amis : seuls les amis peuvent monter ; Ouvert à tous : tout le live
      visibility: play === 'amis' ? 'amis' : 'public',
      queue: true,
      seatPlan: seatPlan.filter(Boolean),
      hostPlays: play === 'tournoi' ? hostPlays : true,
      autoBots: 0,
    });
  // aperçu sans live (pour voir le plateau) : toi contre 3 candidats virtuels
  const demo = () => onStart({ ...base, demo: true, play: 'solo' });

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <LinearGradient colors={['#05061A', '#0B1036', '#070814']} style={StyleSheet.absoluteFill} />
      <View style={styles.top}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.topBtn} accessibilityLabel="Fermer">
          <Ionicons name="close" size={24} color="#fff" />
        </Pressable>
        <Text style={styles.brand}>Le Défi des Champions</Text>
        <View style={styles.topBtn} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 30 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.lead}>Quiz télé en 3 manches : Le Grand Buzz, La Série d’Or, Le Face-à-face. Le dernier debout est champion.</Text>

        <View style={styles.plays}>
          {PLAYS.map((p) => {
            const on = p.id === play;
            return (
              <Pressable key={p.id} onPress={() => setPlay(p.id)} style={[styles.play, on && styles.playOn]} accessibilityRole="button">
                <Ionicons name={p.icon} size={22} color={on ? '#1D1405' : GOLD} />
                <Text style={[styles.playLabel, on && styles.playLabelOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.playText}>{PLAYS.find((p) => p.id === play)!.text}</Text>

        {play === 'amis' && (
          <>
            <Label>Tes amis</Label>
            <SeatPlanner seats={seatPlan} onChange={setSeatPlan} gold={GOLD} friendsOnly />
            <Text style={styles.later}>Tes amis reçoivent une invitation et prennent leur place en arrivant dans le live.</Text>
          </>
        )}

        {play === 'tournoi' && (
          <>
            <Label>Ton rôle</Label>
            <Chips
              value={hostPlays ? 'joue' : 'presente'}
              options={[
                ['joue', 'Je joue'],
                ['presente', 'Je présente sans jouer'],
              ]}
              onChange={(v) => setHostPlays(v === 'joue')}
            />
          </>
        )}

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

        {/* le déroulé : replié par défaut (ceux qui connaissent le jeu ont une page courte) */}
        <Pressable onPress={() => setShowSteps((v) => !v)} style={styles.fold} accessibilityRole="button" accessibilityState={{ expanded: showSteps }}>
          <Ionicons name="list" size={18} color={GOLD} />
          <Text style={styles.foldText}>Le déroulé du jeu</Text>
          <Ionicons name={showSteps ? 'chevron-up' : 'chevron-down'} size={20} color={GOLD} />
        </Pressable>
        {showSteps && (
        <View style={[styles.deroule, { marginTop: 8 }]}>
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
        )}

        <View style={styles.free}>
          <Ionicons name="gift-outline" size={18} color={GOLD} />
          <Text style={styles.freeText}>Le jeu est gratuit. Aucun ticket n’est nécessaire, et les points ne s’échangent pas contre de l’argent.</Text>
        </View>

        <Pressable onPress={go} style={{ marginTop: 16 }}>
          <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
            <Ionicons name="radio" size={20} color="#1D1405" />
            <Text style={styles.ctaText}>{essai ? 'COMMENCER LA RÉPÉTITION' : 'LANCER LE LIVE'}</Text>
          </LinearGradient>
        </Pressable>
        <Pressable onPress={demo} style={styles.demoBtn} hitSlop={6}>
          <Text style={styles.demoBtnText}>Voir le plateau sans live</Text>
        </Pressable>
      </ScrollView>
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
  plays: { flexDirection: 'row', gap: 10, marginTop: 10, marginBottom: 10 },
  play: {
    flex: 1,
    height: 64,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
  },
  playOn: { backgroundColor: GOLD },
  playLabel: { color: GOLD, fontSize: 16, fontWeight: '900' },
  playLabelOn: { color: '#1D1405' },
  fold: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
    paddingHorizontal: 14,
    height: 50,
    borderRadius: 14,
    backgroundColor: 'rgba(243,210,122,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(243,210,122,0.35)',
  },
  foldText: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
  playText: { color: colors.textDim, fontSize: 14, lineHeight: 20, marginTop: -4, marginBottom: 6 },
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
  later: { color: colors.textFaint, fontSize: 12.5, lineHeight: 18, marginTop: 10 },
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
