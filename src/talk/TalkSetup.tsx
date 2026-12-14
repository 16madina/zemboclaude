import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { DEFAULT_RULES, type CommentsMode, type TalkConfig } from '../live/onair';
import { filterText } from '../lib/moderation';
import { EMPTY_PASSAGE, PassageFields, musicOf, passageReady, tap, type Passage } from './SlamSheets';
import { kindOf, moodOf } from './slamData';
import type { TalkFormat } from './TalkShowPicker';
import { useEssai } from '../live/essai/mode';

// Avant de lancer un Talk Show (repris de zembolounge : TalkShowConfig + TalkShowPreview)
// 1/2 « Configurer ton live » : titre, description, qui peut commenter, règles
// 2/2 « Tout est prêt ! » : récapitulatif, rappel des règles de la communauté, puis lancement.

const GOLD = '#F3C24A';

const META: Record<TalkFormat, { name: string; subtitle: string; accent: string; icon: keyof typeof Ionicons.glyphMap; placeholder: string }> = {
  slam: {
    name: 'Mic d’Or Thérapie',
    subtitle: 'Tes mots. Ta voix. Ta scène.',
    accent: '#E0457B',
    icon: 'mic',
    placeholder: 'Des mots pour guérir',
  },
  'open-mic': {
    name: 'Micro Ouvert',
    subtitle: 'Anime, partage, échange avec ta communauté.',
    accent: '#22C7B0',
    icon: 'mic-circle',
    placeholder: 'Masterclass : parler en public sans stress',
  },
};

const COMMENTS: { id: CommentsMode; icon: keyof typeof Ionicons.glyphMap; label: string }[] = [
  { id: 'all', icon: 'chatbubble-outline', label: 'Tout le monde' },
  { id: 'followers', icon: 'people-outline', label: 'Abonnés uniquement' },
  { id: 'none', icon: 'ban-outline', label: 'Personne (mode écoute)' },
];
export const COMMENTS_LABEL: Record<CommentsMode, string> = { all: 'Tout le monde', followers: 'Abonnés uniquement', none: 'Personne (mode écoute)' };

const EMPTY: TalkConfig = { title: '', description: '', comments: 'all', rules: DEFAULT_RULES };
const KEY = (f: TalkFormat) => `zembo.talkSetup.${f}`;

export function TalkSetup({ format, onClose, onStart }: { format: TalkFormat | null; onClose: () => void; onStart: (f: TalkFormat, c: TalkConfig) => void }) {
  return (
    <Modal visible={!!format} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>{format && <Body format={format} onClose={onClose} onStart={onStart} />}</SafeAreaProvider>
    </Modal>
  );
}

function Body({ format, onClose, onStart }: { format: TalkFormat; onClose: () => void; onStart: (f: TalkFormat, c: TalkConfig) => void }) {
  const essai = useEssai();
  const insets = useSafeAreaInsets();
  const meta = META[format];
  const [step, setStep] = useState<1 | 2>(1);
  const [c, setC] = useState<TalkConfig>(EMPTY);
  const [rulesOpen, setRulesOpen] = useState(false);
  // Mic d'Or : l'hôte passe en premier (genre, durée, musique, texte du karaoké)
  const slam = format === 'slam';
  const [passage, setPassage] = useState<Passage>(EMPTY_PASSAGE);
  const set = (patch: Partial<TalkConfig>) => setC((x) => ({ ...x, ...patch }));

  // on reprend ce que l'hôte avait rempli la dernière fois pour ce format
  useEffect(() => {
    AsyncStorage.getItem(KEY(format))
      .then((v) => v && setC({ ...EMPTY, ...(JSON.parse(v) as Partial<TalkConfig>) }))
      .catch(() => {});
  }, [format]);

  const ready = c.title.trim().length >= 3 && (!slam || passageReady(passage));
  const launch = () => {
    tap();
    const clean: TalkConfig = {
      title: filterText(c.title.trim()).slice(0, 80),
      description: filterText(c.description.trim()).slice(0, 300),
      comments: c.comments,
      rules: filterText(c.rules.trim() || DEFAULT_RULES).slice(0, 200),
    };
    AsyncStorage.setItem(KEY(format), JSON.stringify(clean)).catch(() => {});
    const m = musicOf(passage);
    onStart(
      format,
      slam
        ? {
            ...clean,
            passage: {
              kind: passage.kind ?? 'slam',
              duration: passage.duration ?? 3,
              mood: m.mood,
              sound: m.melody,
              soundUrl: m.soundUrl,
              lyrics: filterText(passage.lyrics.trim()).slice(0, 1500) || null,
            },
          }
        : clean,
    );
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <LinearGradient colors={[`${meta.accent}40`, 'rgba(60,34,8,0.2)', 'transparent']} style={styles.glow} />
      {/* en-tête */}
      <View style={[styles.head, { paddingTop: insets.top + 6 }]}>
        <Pressable onPress={() => (step === 2 ? setStep(1) : onClose())} hitSlop={10} style={styles.back}>
          <Ionicons name="chevron-back" size={24} color={GOLD} />
        </Pressable>
        <Text style={styles.brand}>
          ZEMBO <Text style={{ color: GOLD }}>TALK SHOW</Text>
        </Text>
        <Text style={styles.stepCount}>{step}/2</Text>
      </View>
      <View style={styles.progress}>
        <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.bar} />
        {step === 2 ? (
          <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.bar} />
        ) : (
          <View style={[styles.bar, styles.barOff]} />
        )}
      </View>

      {step === 1 ? (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.formatRow}>
            <View style={[styles.formatIcon, { borderColor: `${meta.accent}AA`, backgroundColor: `${meta.accent}26` }]}>
              <Ionicons name={meta.icon} size={24} color={GOLD} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.formatName}>{meta.name}</Text>
              <Text style={styles.formatSub}>{meta.subtitle}</Text>
            </View>
          </View>

          <Section n={1} title="Titre de ton live *">
            <TextInput
              value={c.title}
              onChangeText={(v) => set({ title: v })}
              placeholder={meta.placeholder}
              placeholderTextColor={colors.textFaint}
              maxLength={80}
              style={styles.input}
              selectionColor={GOLD}
            />
            <Text style={styles.counter}>{c.title.length}/80 · affiché sur l’accueil et en haut du live</Text>
          </Section>

          {slam && (
            <Section n={2} title="Ton passage : tu ouvres la scène *">
              <Text style={styles.passageHint}>Choisis ce que tu vas faire, ta musique et ton texte. Ton passage commence dès le lancement du live.</Text>
              <PassageFields value={passage} onChange={setPassage} allowOwn />
            </Section>
          )}

          <Section n={slam ? 3 : 2} title="Description (facultatif)">
            <TextInput
              value={c.description}
              onChangeText={(v) => set({ description: v })}
              placeholder="De quoi vas-tu parler ? Donne envie de te rejoindre…"
              placeholderTextColor={colors.textFaint}
              maxLength={300}
              multiline
              style={[styles.input, { minHeight: 84, textAlignVertical: 'top' }]}
              selectionColor={GOLD}
            />
            <Text style={styles.counter}>{c.description.length}/300</Text>
          </Section>

          <Section n={slam ? 4 : 3} title="Qui peut commenter ?">
            <View style={styles.pills}>
              {COMMENTS.map((o) => {
                const on = c.comments === o.id;
                return (
                  <Pressable
                    key={o.id}
                    onPress={() => {
                      tap();
                      set({ comments: o.id });
                    }}
                    style={[styles.pill, on && styles.pillOn]}
                  >
                    {on && <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
                    <Ionicons name={o.icon} size={13} color={on ? '#1D1405' : colors.textDim} />
                    <Text style={[styles.pillText, on && { color: '#1D1405' }]}>{o.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>

          <Section n={slam ? 5 : 4} title="Règles du live (facultatif)">
            {rulesOpen ? (
              <TextInput
                value={c.rules}
                onChangeText={(v) => set({ rules: v })}
                placeholder={DEFAULT_RULES}
                placeholderTextColor={colors.textFaint}
                maxLength={200}
                multiline
                autoFocus
                onBlur={() => setRulesOpen(false)}
                style={[styles.input, { minHeight: 64, textAlignVertical: 'top' }]}
                selectionColor={GOLD}
              />
            ) : (
              <Pressable
                onPress={() => {
                  tap();
                  setRulesOpen(true);
                }}
                style={[styles.input, styles.rulesRow]}
              >
                <Text style={styles.rulesText} numberOfLines={2}>
                  {c.rules || DEFAULT_RULES}
                </Text>
                <Ionicons name="pencil" size={15} color={colors.textDim} />
              </Pressable>
            )}
          </Section>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
          <Text style={styles.readyTitle}>Tout est prêt !</Text>
          <Text style={styles.readySub}>Vérifie les informations avant de lancer ton {meta.name}.</Text>
          <View style={[styles.card, { borderColor: `${meta.accent}88` }]}>
            <LinearGradient colors={[`${meta.accent}33`, 'transparent']} style={StyleSheet.absoluteFill} />
            <View style={styles.cardTag}>
              <View style={styles.liveDot} />
              <Text style={styles.cardTagText}>{meta.name.toUpperCase()}</Text>
            </View>
            <Text style={styles.cardTitle}>{c.title.trim()}</Text>
            <Text style={styles.cardDesc}>{c.description.trim() || 'Aucune description ajoutée.'}</Text>
          </View>
          <Recap icon="chatbubbles-outline" label="Commentaires" value={COMMENTS_LABEL[c.comments]} onPress={() => setStep(1)} />
          <Recap icon="document-text-outline" label="Règles" value={c.rules.trim() || DEFAULT_RULES} onPress={() => setStep(1)} />
          {slam && (
            <>
              <Recap
                icon="mic-outline"
                label="Ton passage"
                value={`${kindOf(passage.kind)?.label ?? ''} · ${passage.duration ?? 3} min`}
                onPress={() => setStep(1)}
              />
              <Recap
                icon="musical-notes-outline"
                label="Musique"
                value={
                  passage.mood === 'aucune'
                    ? 'A cappella'
                    : `${moodOf(passage.mood ?? 'piano').emoji} ${musicOf(passage).melody ?? moodOf(passage.mood ?? 'piano').label}`
                }
                onPress={() => setStep(1)}
              />
              <Recap icon="text-outline" label="Karaoké" value={passage.lyrics.trim() ? 'Texte prêt' : 'Pas de texte'} onPress={() => setStep(1)} />
            </>
          )}
          <Recap icon="globe-outline" label="Visibilité" value="Public · gratuit" />
          <View style={styles.notice}>
            <Ionicons name="shield-checkmark" size={18} color={GOLD} />
            <View style={{ flex: 1 }}>
              <Text style={styles.noticeTitle}>Rappel important</Text>
              <Text style={styles.noticeText}>
                Respecte les règles de la communauté Zembo. Tout comportement inapproprié peut entraîner l’arrêt du live et la suspension de ton compte.
              </Text>
            </View>
          </View>
        </ScrollView>
      )}

      {/* boutons du bas */}
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        {step === 1 ? (
          <Pressable
            disabled={!ready}
            onPress={() => {
              tap();
              setStep(2);
            }}
            style={{ opacity: ready ? 1 : 0.4 }}
          >
            <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
              <Text style={styles.ctaText}>Suivant ›</Text>
            </LinearGradient>
          </Pressable>
        ) : (
          <>
            <Pressable onPress={launch}>
              <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
                <Ionicons name="radio" size={18} color="#1D1405" />
                <Text style={styles.ctaText}>{essai ? 'Commencer la répétition' : `Lancer mon ${meta.name}`}</Text>
              </LinearGradient>
            </Pressable>
            <Pressable
              onPress={() => {
                tap();
                setStep(1);
              }}
              style={styles.edit}
            >
              <Ionicons name="pencil" size={15} color={colors.text} />
              <Text style={styles.editText}>Modifier les informations</Text>
            </Pressable>
          </>
        )}
        {step === 1 && !ready && (
          <Text style={styles.hint}>
            {c.title.trim().length < 3 ? 'Donne un titre à ton live (3 caractères minimum).' : 'Choisis ton passage, ta durée et ta musique.'}
          </Text>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>
        <Text style={{ color: GOLD }}>{n}. </Text>
        {title}
      </Text>
      <View style={{ marginTop: 10 }}>{children}</View>
    </View>
  );
}

function Recap({ icon, label, value, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={styles.recap}>
      <View style={styles.recapIcon}>
        <Ionicons name={icon} size={15} color={GOLD} />
      </View>
      <Text style={styles.recapLabel}>{label}</Text>
      <Text style={styles.recapValue} numberOfLines={1}>
        {value}
      </Text>
      {onPress && <Ionicons name="chevron-forward" size={15} color={colors.textFaint} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07060C' },
  glow: { position: 'absolute', top: 0, left: 0, right: 0, height: 300 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingBottom: 8 },
  back: { position: 'absolute', left: 12, bottom: 6 },
  brand: { color: colors.text, fontSize: 15, fontWeight: '900', letterSpacing: 1.5 },
  stepCount: { position: 'absolute', right: 16, bottom: 10, color: GOLD, fontSize: 12.5, fontWeight: '900' },
  progress: { flexDirection: 'row', gap: 6, paddingHorizontal: 16 },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  barOff: { backgroundColor: 'rgba(255,255,255,0.12)' },
  formatRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  formatIcon: { width: 50, height: 50, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  formatName: { color: colors.text, fontSize: 24, fontWeight: '900' },
  formatSub: { color: GOLD, fontSize: 12.5, fontWeight: '600', marginTop: 3 },
  section: { marginTop: 14, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)', backgroundColor: 'rgba(255,255,255,0.03)' },
  sectionTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(243,194,74,0.25)',
    backgroundColor: 'rgba(0,0,0,0.35)',
    paddingHorizontal: 13,
    paddingVertical: 11,
    color: colors.text,
    fontSize: 14.5,
  },
  counter: { color: colors.textFaint, fontSize: 11, textAlign: 'right', marginTop: 5 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  pillOn: { borderColor: 'transparent' },
  pillText: { color: colors.textDim, fontSize: 12.5, fontWeight: '700' },
  rulesRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rulesText: { flex: 1, color: colors.text, fontSize: 13.5 },
  readyTitle: { color: colors.text, fontSize: 27, fontWeight: '900', textAlign: 'center', marginTop: 6 },
  readySub: { color: colors.textDim, fontSize: 13, textAlign: 'center', marginTop: 6 },
  card: { marginTop: 18, padding: 16, borderRadius: 22, borderWidth: 1, overflow: 'hidden', backgroundColor: '#0E0B16' },
  cardTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FF4D4D' },
  cardTagText: { color: colors.text, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
  cardTitle: { color: colors.white, fontSize: 19, fontWeight: '900', marginTop: 12 },
  cardDesc: { color: colors.textDim, fontSize: 13.5, lineHeight: 19, marginTop: 6 },
  recap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  recapIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: 'rgba(243,194,74,0.12)', alignItems: 'center', justifyContent: 'center' },
  recapLabel: { color: colors.textDim, fontSize: 12.5, fontWeight: '700' },
  recapValue: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '800', textAlign: 'right' },
  notice: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(243,194,74,0.35)',
    backgroundColor: 'rgba(243,194,74,0.06)',
  },
  noticeTitle: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  noticeText: { color: colors.textDim, fontSize: 12, lineHeight: 17, marginTop: 3 },
  footer: { paddingHorizontal: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)', gap: 10 },
  cta: { height: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ctaText: { color: '#1D1405', fontSize: 15, fontWeight: '900' },
  edit: {
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  editText: { color: colors.text, fontSize: 14, fontWeight: '800' },
  hint: { color: colors.textFaint, fontSize: 12, textAlign: 'center' },
  passageHint: { color: colors.textDim, fontSize: 12.5, lineHeight: 18, marginTop: -2 },
});
