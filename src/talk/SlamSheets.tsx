import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type ImageStyle, type StyleProp } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { Initial } from '../live/LiveViewer';
import { MELODIES } from './melodies';
import { KINDS, MOODS, OWN_MOOD, SLAM_GIFTS, ZEM_AMOUNTS, avatarOf, fmtDur, moodOf, soundsFor, type SlamDuration, type Slot, type Sound } from './slamData';
import { requireOptionalNativeModule } from 'expo';
import { auth } from '../lib/firebase';
import { upload } from '../post/posts';

const mmss = (s: number) => `${String(Math.floor((s || 0) / 60)).padStart(2, '0')}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;

export const tap = () => void Haptics.selectionAsync().catch(() => {});
const MAGENTA = '#E0457B';

// Feuille qui monte du bas, propre à Mic d'Or Thérapie
function BottomSheet({ visible, onClose, children, tall }: { visible: boolean; onClose: () => void; children: React.ReactNode; tall?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }, tall && { maxHeight: '88%' }]}>
          <View style={styles.grabber} />
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── Le passage sur scène : genre, durée, musique (Zembo Sounds, ma musique ou a cappella), texte ──
// Partagé par : la demande de mic (spectateur), le formulaire avant le live (hôte), « Prendre le mic »
// et « Changer la musique » (hôte, pendant le live).

export type OwnMusic = { url: string; name: string };
export type Passage = {
  kind: string | null;
  duration: SlamDuration | null;
  mood: string | null;
  sound: Sound | null;
  own: OwnMusic | null;
  lyrics: string;
};
const MELODY_MOODS_READY = new Set(MELODIES.filter((m) => m.file).map((m) => m.mood));
export const EMPTY_PASSAGE: Passage = { kind: null, duration: null, mood: null, sound: null, own: null, lyrics: '' };
export const passageReady = (p: Passage, needKind = true) =>
  (!needKind || !!p.kind) &&
  p.duration !== null &&
  p.mood !== null &&
  (p.mood === 'aucune' || (p.mood === OWN_MOOD.id ? !!p.own : !!p.sound?.file));
/** Une ambiance qui a au moins un morceau prêt à jouer */
const playable = (mood: string) => MELODY_MOODS_READY.has(mood);
/** Ce qui part dans Firestore pour la musique du passage */
export const musicOf = (p: Passage) => ({
  mood: p.mood ?? 'aucune',
  melody: p.mood === OWN_MOOD.id ? (p.own?.name ?? null) : (p.sound?.name ?? null),
  soundUrl: p.mood === OWN_MOOD.id ? (p.own?.url ?? null) : null,
});

// « Ma musique » : choisir un fichier audio sur le téléphone (module natif présent seulement dans les
// versions de l'app construites après son ajout ; sinon l'option l'annonce pour la prochaine version)
type Picker = typeof import('expo-document-picker');
const docPicker: Picker | null = requireOptionalNativeModule('ExpoDocumentPicker') ? (require('expo-document-picker') as Picker) : null;
export const ownMusicAvailable = !!docPicker;

async function pickOwnMusic(onProgress: (r: number) => void): Promise<OwnMusic | null> {
  const me = auth.currentUser?.uid;
  if (!docPicker || !me) return null;
  const res = await docPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  if (a.size && a.size > 20 * 1024 * 1024) throw new Error('trop-gros');
  const ext = (a.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp3';
  const type = a.mimeType && a.mimeType.startsWith('audio/') ? a.mimeType : 'audio/mpeg';
  const url = await upload(`talk/${me}/${Date.now()}.${ext}`, a.uri, type, onProgress);
  return { url, name: a.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Ma musique' };
}

export function PassageFields({
  value,
  onChange,
  showKind = true,
  showDuration = true,
  showLyrics = true,
  allowOwn = false,
  active = true,
  showMusic = true,
}: {
  value: Passage;
  onChange: (p: Passage) => void;
  showKind?: boolean;
  showDuration?: boolean;
  showLyrics?: boolean;
  allowOwn?: boolean;
  /** faux : on coupe l'aperçu (feuille fermée) */
  active?: boolean;
  showMusic?: boolean;
}) {
  const p = value;
  const set = (patch: Partial<Passage>) => onChange({ ...p, ...patch });
  // vraie écoute des mélodies (Zembo Sounds)
  // garder la session audio active à la fin de l'écoute : sinon l'iPhone coupe aussi les micros du live
  const player = useAudioPlayer(null, { keepAudioSessionActive: true });
  const status = useAudioPlayerStatus(player);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [soon, setSoon] = useState<string | null>(null);
  const [sending, setSending] = useState<number | null>(null);
  const [ownError, setOwnError] = useState<string | null>(null);
  const stopPreview = () => {
    try {
      player.pause();
    } catch {}
    setPreviewId(null);
  };
  const togglePreview = (s: Sound) => {
    if (!s.file) {
      setSoon(s.id);
      setTimeout(() => setSoon((x) => (x === s.id ? null : x)), 1600);
      return;
    }
    if (previewId === s.id) {
      if (status.playing) player.pause();
      else player.play();
      return;
    }
    player.replace(s.file);
    player.seekTo(0);
    player.play();
    setPreviewId(s.id);
  };
  // iPhone seulement : sur Android, expo-audio repasse le téléphone en mode « normal », ce qui coupe le micro du live
  useEffect(() => {
    if (Platform.OS === 'ios') setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!active) stopPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const chooseOwn = async () => {
    tap();
    stopPreview();
    setOwnError(null);
    if (!ownMusicAvailable) {
      setOwnError('« Ma musique » arrive avec la prochaine version de l’app. En attendant, choisis une mélodie Zembo.');
      return;
    }
    try {
      setSending(0);
      const own = await pickOwnMusic((r) => setSending(r));
      if (own) set({ mood: OWN_MOOD.id, sound: null, own });
    } catch (e) {
      setOwnError((e as Error)?.message === 'trop-gros' ? 'Fichier trop lourd (20 Mo maximum).' : 'L’envoi de ta musique n’a pas marché. Vérifie ta connexion et réessaie.');
    } finally {
      setSending(null);
    }
  };

  const tracks = soundsFor(p.mood, p.duration);
  const noMusic = p.mood === 'aucune';
  const isOwn = p.mood === OWN_MOOD.id;

  return (
    <View>
      {showKind && (
        <>
          <Text style={styles.label}>TON PASSAGE</Text>
          <View style={styles.wrap}>
            {KINDS.map((k) => {
              const on = p.kind === k.id;
              return (
                <Pressable
                  key={k.id}
                  onPress={() => {
                    tap();
                    set({ kind: k.id });
                  }}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && { color: '#1D1405' }]}>
                    {k.emoji} {k.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {showDuration && (
        <>
          <Text style={styles.label}>DURÉE</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {([1, 3] as SlamDuration[]).map((d) => {
              const on = p.duration === d;
              return (
                <Pressable
                  key={d}
                  onPress={() => {
                    tap();
                    set({ duration: d, sound: p.mood ? (soundsFor(p.mood, d).find((x) => x.file) ?? null) : null });
                    stopPreview();
                  }}
                  style={[styles.durBtn, on && styles.durOn]}
                >
                  <Text style={[styles.durText, on && { color: '#1D1405' }]}>{d} MIN</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.hint}>Uniquement 1 ou 3 minutes — c'est la règle de la scène.</Text>
        </>
      )}

      {showMusic && (
        <>
      <Text style={styles.label}>MUSIQUE</Text>
      <View style={styles.wrap}>
        {MOODS.map((m) => {
          const on = p.mood === m.id;
          const soon = m.id !== 'aucune' && !playable(m.id);
          return (
            <Pressable
              key={m.id}
              onPress={() => {
                tap();
                stopPreview();
                if (soon) return setOwnError(`Les morceaux ${m.label} arrivent bientôt. Choisis Piano, Lo-fi ou Afro douce${allowOwn ? ', ou ta musique' : ''}.`);
                setOwnError(null);
                const first = soundsFor(m.id, p.duration).find((x) => x.file) ?? null;
                set({ mood: m.id, sound: first });
              }}
              style={[styles.chip, on && styles.chipOn, soon && { opacity: 0.45 }]}
            >
              <Text style={[styles.chipText, on && { color: '#1D1405' }]}>
                {m.emoji} {m.label}
                {soon ? ' · bientôt' : ''}
              </Text>
            </Pressable>
          );
        })}
        {allowOwn && (
          <Pressable onPress={() => void chooseOwn()} style={[styles.chip, isOwn && styles.chipOn]} disabled={sending !== null}>
            <Text style={[styles.chipText, isOwn && { color: '#1D1405' }]}>
              {OWN_MOOD.emoji} {sending !== null ? `Envoi… ${Math.round(sending * 100)} %` : OWN_MOOD.label}
            </Text>
          </Pressable>
        )}
      </View>
      {allowOwn && (
        <Text style={styles.hint}>
          {isOwn && p.own ? `🎵 ${p.own.name} · prête, tout le live l’entendra.` : '📁 Ma musique : un fichier audio de ton téléphone, dont tu as les droits.'}
        </Text>
      )}
      {!!ownError && <Text style={[styles.hint, { color: '#F7A49B' }]}>{ownError}</Text>}

      {!noMusic && !isOwn && !p.duration && p.mood && <Text style={styles.hint}>Choisis d’abord la durée pour voir les morceaux.</Text>}
      {!noMusic && !isOwn && tracks.length > 0 && (
        <>
          <Text style={styles.label}>
            INSTRUMENTALES {moodOf(p.mood!).label.toUpperCase()} · {p.duration} MIN
          </Text>
          <Text style={[styles.hint, { marginTop: -2, marginBottom: 8 }]}>
            {p.sound ? `✓ ${p.sound.name} choisi — touche un autre morceau pour changer.` : 'Touche un morceau pour le choisir. Ceux marqués « Bientôt » ne sont pas encore prêts.'}
          </Text>
          <View style={{ gap: 8 }}>
            {tracks.map((s) => {
              const on = p.sound?.id === s.id;
              const cur = previewId === s.id;
              const playing = cur && status.playing;
              const len = status.duration || 1;
              return (
                <View key={s.id} style={[styles.track, on && styles.trackOn]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Pressable
                      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                      onPress={() => {
                        tap();
                        if (!s.file) return togglePreview(s);
                        set({ sound: s });
                      }}
                    >
                      <View style={[styles.check, on && { backgroundColor: colors.gold, borderColor: colors.gold }]}>
                        {on && <Ionicons name="checkmark" size={12} color="#1D1405" />}
                      </View>
                      <View>
                        <Text style={styles.trackName}>{s.name}</Text>
                        <Text style={styles.trackSub}>
                          {moodOf(s.mood).emoji} {moodOf(s.mood).label} · {s.duration === 1 ? '1:00' : '3:00'}
                        </Text>
                      </View>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        tap();
                        togglePreview(s);
                      }}
                      style={[styles.previewBtn, cur && { backgroundColor: colors.gold }, !s.file && { opacity: 0.55 }]}
                    >
                      <Ionicons name={!s.file ? 'time-outline' : playing ? 'pause' : 'play'} size={12} color={cur ? '#1D1405' : colors.text} />
                      <Text style={[styles.previewText, cur && { color: '#1D1405' }]}>
                        {soon === s.id ? 'Bientôt' : !s.file ? 'Bientôt' : playing ? 'lecture…' : cur ? 'reprendre' : 'Aperçu'}
                      </Text>
                    </Pressable>
                  </View>
                  {cur && (
                    <View style={{ marginTop: 8 }}>
                      <View style={styles.bar}>
                        <View style={[styles.barFill, { width: `${Math.min(1, status.currentTime / len) * 100}%` }]} />
                      </View>
                      <Text style={styles.trackSub}>
                        🎧 {mmss(status.currentTime)} / {mmss(status.duration)} · aperçu
                      </Text>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        </>
      )}
      {noMusic && <Text style={[styles.hint, { marginTop: 10 }]}>A cappella — aucune musique ne sera lancée.</Text>}
        </>
      )}

      {showLyrics && (
        <>
          <Text style={styles.label}>TON TEXTE POUR LE KARAOKÉ (FACULTATIF)</Text>
          <TextInput
            value={p.lyrics}
            onChangeText={(v) => set({ lyrics: v.slice(0, 1500) })}
            placeholder={'Colle ou écris ton texte ici, une ligne par vers…'}
            placeholderTextColor={colors.textFaint}
            multiline
            style={[styles.input, styles.lyricsInput]}
            selectionColor={colors.gold}
          />
          <Text style={styles.hint}>
            {p.lyrics.trim()
              ? `📝 ${p.lyrics.trim().split('\n').filter((l) => l.trim()).length} lignes · affichées en grand pour tout le live, les mots s’allument dès que la musique commence.`
              : '📝 Sans texte, pas de karaoké : écris ou colle ton texte ici pour qu’il s’affiche à l’écran pendant ton passage.'}
          </Text>
        </>
      )}
    </View>
  );
}

// ── Demander le mic (spectateur), Prendre le mic (hôte), Changer la musique (hôte, pendant un passage) ──
export type SlamRequest = Passage & { title: string };
type SheetMode = 'request' | 'host' | 'music' | 'lyrics';
const SHEET: Record<SheetMode, { title: string; cta: string; icon: keyof typeof Ionicons.glyphMap }> = {
  request: { title: 'Demander le mic', cta: 'Envoyer ma demande', icon: 'mic' },
  host: { title: 'Prendre le mic', cta: 'Je prends le mic', icon: 'mic' },
  music: { title: 'Changer la musique', cta: 'Lancer cette musique', icon: 'musical-notes' },
  lyrics: { title: 'Texte du karaoké', cta: 'Afficher ce texte', icon: 'text' },
};

export function RequestSheet({
  visible,
  onClose,
  onSubmit,
  mode = 'request',
  duration,
}: {
  visible: boolean;
  onClose: () => void;
  onSubmit: (r: SlamRequest) => void;
  mode?: SheetMode;
  /** « Changer la musique » : la durée du passage en cours */
  duration?: SlamDuration;
}) {
  const [title, setTitle] = useState('');
  const [p, setP] = useState<Passage>(EMPTY_PASSAGE);
  const music = mode === 'music';
  const lyricsOnly = mode === 'lyrics';
  useEffect(() => {
    if (!visible) return;
    setTitle('');
    setP({ ...EMPTY_PASSAGE, duration: music ? (duration ?? 3) : null });
  }, [visible, music, duration]);

  const ready = lyricsOnly ? p.lyrics.trim().length > 1 : (music || title.trim().length > 1) && passageReady(p, !music);
  const cfg = SHEET[mode];

  return (
    <BottomSheet visible={visible} onClose={onClose} tall>
      <View style={styles.headRow}>
        <Text style={styles.sheetTitle}>{cfg.title}</Text>
        <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
          <Ionicons name="close" size={16} color={colors.text} />
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {!music && !lyricsOnly && (
          <>
            <Text style={styles.label}>TITRE DE TON PASSAGE</Text>
            <TextInput
              value={title}
              onChangeText={(v) => setTitle(v.slice(0, 48))}
              placeholder="Ex. : J'ai appris à me choisir"
              placeholderTextColor={colors.textFaint}
              style={styles.input}
              selectionColor={colors.gold}
            />
            <Text style={styles.counter}>{title.length}/48</Text>
          </>
        )}
        {music && <Text style={styles.hint}>La nouvelle musique part tout de suite chez tout le monde ; le chrono continue.</Text>}
        {lyricsOnly && <Text style={styles.hint}>Le texte s’affiche tout de suite chez tout le monde, et les mots s’allument au fil du passage.</Text>}
        <PassageFields
          value={p}
          onChange={setP}
          showKind={!music && !lyricsOnly}
          showDuration={!music && !lyricsOnly}
          showMusic={!lyricsOnly}
          showLyrics={!music}
          allowOwn={mode !== 'request'}
          active={visible}
        />

        <Pressable
          disabled={!ready}
          onPress={() => {
            tap();
            onSubmit({ ...p, title: title.trim(), lyrics: p.lyrics.trim() });
          }}
          style={{ marginTop: 18 }}
        >
          {ready ? (
            <LinearGradient colors={goldGradient} style={styles.cta}>
              <Ionicons name={cfg.icon} size={16} color="#1D1405" />
              <Text style={styles.ctaText}>{cfg.cta}</Text>
            </LinearGradient>
          ) : (
            <View style={[styles.cta, { backgroundColor: 'rgba(255,255,255,0.06)' }]}>
              <Ionicons name={cfg.icon} size={16} color={colors.textFaint} />
              <Text style={[styles.ctaText, { color: colors.textFaint }]}>{cfg.cta}</Text>
            </View>
          )}
        </Pressable>
      </ScrollView>
    </BottomSheet>
  );
}

// ── Tiroir « Scène ouverte » : demandes, sur scène, file d'attente ──
export function QueueDrawer({
  visible,
  onClose,
  hostMode,
  onToggleHost,
  perf,
  queue,
  requests,
  mine,
  myPos,
  etaMin,
  onAccept,
  onRefuse,
  onMove,
  onRemove,
  onStartNow,
  onRequest,
  onPrepare,
  onSeeAll,
}: {
  visible: boolean;
  onClose: () => void;
  hostMode: boolean;
  /** absent : la vue est fixe (live réel) */
  onToggleHost?: () => void;
  perf: Slot;
  queue: Slot[];
  requests: Slot[];
  mine: Slot | null;
  myPos: number;
  etaMin: number;
  onAccept: (s: Slot) => void;
  onRefuse: (s: Slot) => void;
  onMove: (i: number, dir: -1 | 1) => void;
  onRemove: (s: Slot) => void;
  onStartNow: (s: Slot) => void;
  onRequest: () => void;
  onPrepare: () => void;
  onSeeAll: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panelW = Math.min(360, width * 0.88);
  const x = useRef(new Animated.Value(panelW)).current;
  const [shown, setShown] = useState(visible);
  // calque dans le live (pas une fenêtre séparée) pour pouvoir ouvrir une feuille juste après

  useEffect(() => {
    if (visible) setShown(true);
    Animated.timing(x, { toValue: visible ? 0 : panelW, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(
      ({ finished }) => finished && !visible && setShown(false),
    );
  }, [visible, panelW, x]);

  if (!shown) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.5)', opacity: x.interpolate({ inputRange: [0, panelW], outputRange: [1, 0] }) }]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
      </Animated.View>
      <Animated.View style={[styles.drawer, { width: panelW, paddingTop: insets.top + 8, transform: [{ translateX: x }] }]}>
        <View style={styles.headRow}>
          <Ionicons name="mic" size={16} color={colors.gold} />
          <Text style={[styles.sheetTitle, { flex: 1, fontSize: 15 }]}>Mic d'Or Thérapie — Scène ouverte</Text>
          <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
            <Ionicons name="close" size={16} color={colors.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 20 }} showsVerticalScrollIndicator={false}>
          <Pressable
            disabled={!onToggleHost}
            onPress={() => {
              tap();
              onToggleHost?.();
            }}
            style={styles.hostToggle}
          >
            <Ionicons name="ribbon" size={13} color={colors.gold} />
            <Text style={styles.hostText}>{hostMode ? 'Vue Hôte (modération active)' : 'Vue Spectateur'}</Text>
            {!!onToggleHost && <Text style={styles.change}>changer</Text>}
          </Pressable>

          {hostMode && requests.length > 0 && (
            <>
              <Text style={styles.section}>DEMANDES DE PASSAGE ({requests.length})</Text>
              {requests.map((r) => (
                <View key={r.id} style={styles.reqCard}>
                  <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                    <Face s={r} style={styles.av32} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name}>{r.name}</Text>
                      <Text style={styles.sub} numberOfLines={1}>
                        {r.title}
                      </Text>
                      <Text style={styles.meta}>
                        ⏱ {r.duration} min • {moodOf(r.mood).emoji} {moodOf(r.mood).label}
                      </Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                    <Pressable onPress={() => onRefuse(r)} style={[styles.smallBtn, { backgroundColor: 'rgba(255,255,255,0.07)' }]}>
                      <Text style={styles.smallDim}>Refuser</Text>
                    </Pressable>
                    <Pressable onPress={() => onAccept(r)} style={{ flex: 1 }}>
                      <LinearGradient colors={goldGradient} style={styles.smallBtn}>
                        <Text style={styles.smallGold}>Accepter</Text>
                      </LinearGradient>
                    </Pressable>
                  </View>
                </View>
              ))}
              <Text style={styles.metaNote}>On n'entre dans la file officielle qu'après acceptation.</Text>
            </>
          )}

          <Text style={styles.section}>SUR SCÈNE</Text>
          <View style={[styles.reqCard, { borderColor: 'rgba(212,175,55,0.5)', flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
            <Face s={perf} style={[styles.av38, { borderColor: colors.gold, borderWidth: 2 }]} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{perf.name}</Text>
              <Text style={styles.sub} numberOfLines={1}>
                {perf.title}
              </Text>
              <Text style={styles.meta}>
                {moodOf(perf.mood).emoji} {moodOf(perf.mood).label}
              </Text>
            </View>
            <Text style={styles.dur}>{fmtDur(perf.duration)}</Text>
          </View>

          <Text style={styles.section}>À SUIVRE ({queue.length})</Text>
          {queue.map((q, i) => (
            <View key={q.id} style={[styles.reqCard, q.me && { borderColor: 'rgba(212,175,55,0.55)', backgroundColor: 'rgba(212,175,55,0.1)' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {hostMode && <Ionicons name="reorder-three" size={16} color={colors.textFaint} />}
                <Text style={styles.pos}>{i + 1}</Text>
                <Face s={q} style={styles.av30} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>
                    {q.name}
                    {q.me ? ' (toi)' : ''}
                  </Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {q.title}
                  </Text>
                  <Text style={styles.meta}>
                    {moodOf(q.mood).emoji} {moodOf(q.mood).label}
                  </Text>
                </View>
                <Text style={styles.dur}>{fmtDur(q.duration)}</Text>
              </View>
              {hostMode && (
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                  <IconBtn icon="chevron-up" onPress={() => onMove(i, -1)} />
                  <IconBtn icon="chevron-down" onPress={() => onMove(i, 1)} />
                  <IconBtn icon="trash-outline" onPress={() => onRemove(q)} danger />
                  <Pressable
                    onPress={() => {
                      tap();
                      onStartNow(q);
                    }}
                    style={{ flex: 1 }}
                  >
                    <LinearGradient colors={goldGradient} style={[styles.smallBtn, { flexDirection: 'row', gap: 4 }]}>
                      <Ionicons name="play-skip-forward" size={12} color="#1D1405" />
                      <Text style={styles.smallGold}>Passer maintenant</Text>
                    </LinearGradient>
                  </Pressable>
                </View>
              )}
            </View>
          ))}
          {queue.length === 0 && <Text style={styles.metaNote}>La file est vide — la scène est à toi.</Text>}
          <Pressable onPress={onSeeAll} style={styles.seeAll}>
            <Text style={styles.seeAllText}>Voir toute la file ({queue.length + requests.length})</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.gold} />
          </Pressable>

          <View style={styles.cta2}>
            <Text style={styles.cta2Title}>Envie de prendre le mic ?</Text>
            <Text style={styles.sub}>Partage ton texte avec la communauté.</Text>
            {mine ? (
              <>
                <Text style={[styles.meta, { color: colors.gold, marginTop: 8 }]}>
                  Tu es déjà dans la file (#{myPos || 1}) — ~{etaMin} min
                </Text>
                <Pressable onPress={onPrepare} style={{ marginTop: 10 }}>
                  <LinearGradient colors={goldGradient} style={styles.cta}>
                    <Ionicons name="mic" size={15} color="#1D1405" />
                    <Text style={styles.ctaText}>Préparer ma performance</Text>
                  </LinearGradient>
                </Pressable>
              </>
            ) : (
              <Pressable onPress={onRequest} style={{ marginTop: 10 }}>
                <LinearGradient colors={goldGradient} style={styles.cta}>
                  <Ionicons name="mic" size={15} color="#1D1405" />
                  <Text style={styles.ctaText}>Demander le mic</Text>
                </LinearGradient>
              </Pressable>
            )}
          </View>

          <View style={styles.rules}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="shield-checkmark" size={14} color={colors.gold} />
              <Text style={styles.name}>Règles de la scène</Text>
            </View>
            {['Respect', 'Zéro jugement', '1 ou 3 minutes uniquement', 'Des mots pour guérir ✨'].map((r) => (
              <Text key={r} style={[styles.sub, { marginTop: 4 }]}>
                ✓ {r}
              </Text>
            ))}
          </View>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

function IconBtn({ icon, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={styles.iconBtn}
    >
      <Ionicons name={icon} size={14} color={danger ? '#F07167' : colors.text} />
    </Pressable>
  );
}

// ── Feuilles : partager, cadeaux, Zems, menu ──
/** Photo d'une personne de la file (initiale dorée pour les vrais membres) */
function Face({ s, style }: { s: Slot; style: StyleProp<ImageStyle> }) {
  if (!s.real) return <Image source={avatarOf(s.name)} style={style} />;
  const size = (StyleSheet.flatten(style)?.width as number) ?? 32;
  return <Initial name={s.name} size={size} />;
}

export type SlamSheetKind = 'share' | 'gift' | 'zems' | 'menu' | null;

export function SlamActionSheet({
  kind,
  onClose,
  performer,
  onToast,
  onGift,
  onZems,
  onQuit,
  onReport,
}: {
  kind: SlamSheetKind;
  onQuit: () => void;
  /** « Signaler le live » : ouvre la fenêtre de signalement */
  onReport?: () => void;
  onClose: () => void;
  performer: string;
  onToast: (t: string) => void;
  onGift: (g: (typeof SLAM_GIFTS)[number]) => void;
  onZems: (n: number) => void;
}) {
  const [last, setLast] = useState<SlamSheetKind>(kind);
  useEffect(() => {
    if (kind) setLast(kind);
  }, [kind]);
  const k = kind ?? last;
  const row = (icon: string, label: string, t: string) => (
    <Pressable
      key={label}
      onPress={() => {
        tap();
        onClose();
        onToast(t);
      }}
      style={styles.menuRow}
    >
      <Text style={{ fontSize: 18 }}>{icon}</Text>
      <Text style={styles.menuText}>{label}</Text>
    </Pressable>
  );
  return (
    <BottomSheet visible={!!kind} onClose={onClose}>
      {k === 'share' && (
        <>
          <Text style={styles.sheetTitle}>Partager le live</Text>
          {row('🔗', 'Copier le lien', 'Lien du live copié')}
          {row('💬', 'Envoyer en message', 'Partagé en message')}
          {row('📲', 'Partager sur WhatsApp', 'Partagé sur WhatsApp')}
          {row('📸', 'Ajouter à ma story', 'Ajouté à ta story')}
        </>
      )}
      {k === 'gift' && (
        <>
          <View style={styles.headRow}>
            <Text style={[styles.sheetTitle, { flex: 1 }]}>Offrir un cadeau</Text>
            <Text style={styles.balance}>Solde : 3 250 Z</Text>
          </View>
          <View style={styles.giftGrid}>
            {SLAM_GIFTS.map((g) => (
              <Pressable key={g.name} onPress={() => onGift(g)} style={styles.gift}>
                <Text style={{ fontSize: 30 }}>{g.emoji}</Text>
                <Text style={styles.giftName} numberOfLines={1}>
                  {g.name}
                </Text>
                <Text style={styles.giftCost}>{g.cost} Z</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {k === 'zems' && (
        <>
          <Text style={styles.sheetTitle}>Envoyer des Zems à {performer}</Text>
          <Text style={[styles.sub, { marginBottom: 12 }]}>Soutiens sa performance — Solde : 3 250 Z</Text>
          <View style={styles.giftGrid}>
            {ZEM_AMOUNTS.map((a) => (
              <Pressable key={a} onPress={() => onZems(a)} style={[styles.gift, { paddingVertical: 16 }]}>
                <Text style={styles.zemAmount}>{a} Z</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {k === 'menu' && (
        <>
          {row('🛡️', 'Règles de la scène', 'Règles : respect, zéro jugement, 1 ou 3 minutes')}
          {onReport ? (
            <Pressable
              onPress={() => {
                tap();
                onClose();
                setTimeout(onReport, 350);
              }}
              style={styles.menuRow}
            >
              <Text style={{ fontSize: 18 }}>🚩</Text>
              <Text style={styles.menuText}>Signaler le live</Text>
            </Pressable>
          ) : (
            row('🚩', 'Signaler', 'Signalement envoyé à la modération')
          )}
          <Pressable
            onPress={() => {
              tap();
              onClose();
              onToast('À bientôt sur Zembo 🤍');
              setTimeout(onQuit, 500);
            }}
            style={styles.menuRow}
          >
            <Text style={{ fontSize: 18 }}>🚪</Text>
            <Text style={[styles.menuText, { color: '#F07167' }]}>Quitter le live</Text>
          </Pressable>
        </>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: '#15100B',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: 'rgba(212,175,55,0.3)',
    paddingHorizontal: 18,
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginTop: 8, marginBottom: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  sheetTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginBottom: 6 },
  closeBtn: { marginLeft: 'auto', width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.gold, fontSize: 11, fontWeight: '900', letterSpacing: 1, marginTop: 16, marginBottom: 8 },
  input: {
    height: 48,
    borderRadius: 14,
    paddingHorizontal: 14,
    color: colors.text,
    fontSize: 15,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.25)',
  },
  lyricsInput: { height: 120, paddingTop: 12, textAlignVertical: 'top', fontSize: 14.5, lineHeight: 20 },
  counter: { color: colors.textFaint, fontSize: 11, textAlign: 'right', marginTop: 4 },
  durBtn: { flex: 1, paddingVertical: 15, borderRadius: 16, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  durOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  durText: { color: colors.text, fontSize: 16, fontWeight: '900' },
  hint: { color: colors.textFaint, fontSize: 11.5, marginTop: 6 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  chipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  track: { padding: 10, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.035)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  trackOn: { backgroundColor: 'rgba(212,175,55,0.15)', borderColor: 'rgba(212,175,55,0.6)' },
  check: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.3)', alignItems: 'center', justifyContent: 'center' },
  trackName: { color: colors.text, fontSize: 14, fontWeight: '800' },
  trackSub: { color: colors.textDim, fontSize: 11, marginTop: 2 },
  previewBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.1)' },
  previewText: { color: colors.text, fontSize: 11, fontWeight: '800' },
  bar: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  barFill: { height: 3, backgroundColor: colors.gold },
  cta: { height: 50, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ctaText: { color: '#1D1405', fontSize: 14.5, fontWeight: '900' },
  drawer: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: '#120E09',
    borderLeftWidth: 1,
    borderColor: 'rgba(212,175,55,0.3)',
    paddingHorizontal: 14,
  },
  hostToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(212,175,55,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.3)',
    marginTop: 6,
  },
  hostText: { flex: 1, color: colors.goldLight, fontSize: 12.5, fontWeight: '800' },
  change: { color: colors.textDim, fontSize: 11, textDecorationLine: 'underline' },
  section: { color: colors.gold, fontSize: 11, fontWeight: '900', letterSpacing: 1, marginTop: 16, marginBottom: 8 },
  reqCard: { padding: 10, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', marginBottom: 8 },
  av30: { width: 30, height: 30, borderRadius: 15 },
  av32: { width: 34, height: 34, borderRadius: 17 },
  av38: { width: 40, height: 40, borderRadius: 20 },
  name: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  sub: { color: colors.textDim, fontSize: 12 },
  meta: { color: colors.textFaint, fontSize: 11, marginTop: 2 },
  metaNote: { color: colors.textFaint, fontSize: 11, textAlign: 'center', marginTop: 2 },
  dur: { color: colors.gold, fontSize: 12, fontWeight: '900' },
  pos: { color: colors.gold, fontSize: 13, fontWeight: '900', width: 14, textAlign: 'center' },
  smallBtn: { height: 34, borderRadius: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  smallGold: { color: '#1D1405', fontSize: 12, fontWeight: '900' },
  smallDim: { color: colors.textDim, fontSize: 12, fontWeight: '800' },
  iconBtn: { width: 34, height: 34, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)', alignItems: 'center', justifyContent: 'center' },
  seeAll: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 10 },
  seeAllText: { color: colors.gold, fontSize: 12.5, fontWeight: '800' },
  cta2: { padding: 14, borderRadius: 18, backgroundColor: 'rgba(224,69,123,0.1)', borderWidth: 1, borderColor: 'rgba(224,69,123,0.35)', marginTop: 6 },
  cta2Title: { color: colors.text, fontSize: 15, fontWeight: '900', marginBottom: 2 },
  rules: { padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.04)', marginTop: 12 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  menuText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  balance: { color: colors.gold, fontSize: 12, fontWeight: '800' },
  giftGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, marginTop: 6 },
  gift: {
    width: '31%',
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.22)',
    gap: 2,
  },
  giftName: { color: colors.text, fontSize: 11.5, fontWeight: '800' },
  giftCost: { color: colors.gold, fontSize: 11, fontWeight: '700' },
  zemAmount: { color: colors.goldLight, fontSize: 17, fontWeight: '900' },
});

export { MAGENTA };
