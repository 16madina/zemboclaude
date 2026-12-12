import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { tap } from '../talk/LiveKit';
import { auth } from '../lib/firebase';
import { filterText } from '../lib/moderation';
import type { CommentsMode } from '../live/onair';
import { useKaraokeCatalog } from './catalog';
import { MODE_ENABLED } from './session/session';
import type { JoinPolicy, KaraokeMode, KaraokeRoomConfig, SongRef } from './types';
import { SongCover, SongPicker } from './ui/SongPicker';

// Créer une salle de karaoké : titre, mode, qui peut chanter, commentaires, première chanson (facultative).

const GOLD = '#F3C24A';

export const KARAOKE_MODES: { id: KaraokeMode; emoji: string; name: string; desc: string }[] = [
  { id: 'solo', emoji: '🎤', name: 'Solo', desc: 'Tu chantes, ton public t’écoute.' },
  { id: 'party', emoji: '🎉', name: 'Karaoké Party', desc: 'Chacun son tour : tes spectateurs montent chanter.' },
  { id: 'battle', emoji: '⚔️', name: 'Battle', desc: 'Deux chanteurs, l’un après l’autre. Le public vote.' },
  { id: 'duo', emoji: '👥', name: 'Duo', desc: 'Deux voix sur la même chanson.' },
];
export const modeName = (m: KaraokeMode) => KARAOKE_MODES.find((x) => x.id === m)?.name ?? 'Karaoké';

const JOIN: { id: JoinPolicy; icon: keyof typeof Ionicons.glyphMap; label: string }[] = [
  { id: 'all', icon: 'people-outline', label: 'Tout le monde peut demander' },
  { id: 'followers', icon: 'heart-outline', label: 'Mes abonnés seulement' },
  { id: 'invite', icon: 'mail-outline', label: 'Seulement les personnes que j’invite' },
];
const COMMENTS: { id: CommentsMode; label: string }[] = [
  { id: 'all', label: 'Tout le monde' },
  { id: 'followers', label: 'Abonnés' },
  { id: 'none', label: 'Personne' },
];

export function KaraokeSetup({ open, onClose, onStart }: { open: boolean; onClose: () => void; onStart: (c: KaraokeRoomConfig) => void }) {
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>{open && <Body onClose={onClose} onStart={onStart} />}</SafeAreaProvider>
    </Modal>
  );
}

function Body({ onClose, onStart }: { onClose: () => void; onStart: (c: KaraokeRoomConfig) => void }) {
  const insets = useSafeAreaInsets();
  const catalog = useKaraokeCatalog(auth.currentUser?.uid);
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<KaraokeMode>('party');
  const [join, setJoin] = useState<JoinPolicy>('all');
  const [comments, setComments] = useState<CommentsMode>('all');
  const [song, setSong] = useState<SongRef | null>(null);
  const [picker, setPicker] = useState(false);

  const start = () => {
    tap();
    // en battle, les chansons se choisissent une fois les deux chanteurs sur scène
    onStart({ title: filterText(title.trim().slice(0, 80)) || 'Karaoké Live', mode, coverUrl: null, join, firstSong: mode === 'battle' ? null : song, comments });
  };

  return (
    <View style={styles.root}>
      <LinearGradient colors={['rgba(150,96,22,0.5)', 'rgba(60,34,8,0.2)', 'transparent']} style={styles.glow} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={[styles.head, { paddingTop: insets.top + 6 }]}>
          <Pressable onPress={onClose} hitSlop={10} style={styles.back}>
            <Ionicons name="chevron-back" size={24} color={GOLD} />
          </Pressable>
          <View style={{ alignItems: 'center', flex: 1 }}>
            <Text style={styles.h1}>
              Karaoké <Text style={{ color: GOLD }}>Live</Text>
            </Text>
            <Text style={styles.h2}>Choisis ta chanson, prends le micro et chante devant ton public.</Text>
          </View>
          <View style={{ width: 42 }} />
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
          <Text style={styles.label}>TITRE DE LA SALLE</Text>
          <TextInput value={title} onChangeText={setTitle} placeholder="Soirée karaoké entre amis" placeholderTextColor={colors.textFaint} style={styles.input} maxLength={80} selectionColor={colors.gold} />

          <Text style={styles.label}>MODE</Text>
          <View style={styles.modes}>
            {KARAOKE_MODES.map((m) => {
              const ok = MODE_ENABLED[m.id];
              const on = mode === m.id;
              return (
                <Pressable key={m.id} disabled={!ok} onPress={() => (tap(), setMode(m.id))} style={[styles.mode, on && styles.modeOn, !ok && { opacity: 0.45 }]}>
                  <Text style={{ fontSize: 22 }}>{m.emoji}</Text>
                  <Text style={styles.modeName}>{m.name}</Text>
                  <Text style={styles.modeDesc}>{m.desc}</Text>
                  {!ok && (
                    <View style={styles.soon}>
                      <Text style={styles.soonText}>BIENTÔT</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>

          {mode !== 'solo' && (
            <>
              <Text style={styles.label}>QUI PEUT CHANTER</Text>
              {JOIN.map((j) => (
                <Pressable key={j.id} onPress={() => (tap(), setJoin(j.id))} style={[styles.option, join === j.id && styles.optionOn]}>
                  <Ionicons name={j.icon} size={18} color={join === j.id ? GOLD : colors.textDim} />
                  <Text style={[styles.optionText, join === j.id && { color: colors.text }]}>{j.label}</Text>
                  {join === j.id && <Ionicons name="checkmark-circle" size={18} color={GOLD} />}
                </Pressable>
              ))}
            </>
          )}

          <Text style={styles.label}>QUI PEUT COMMENTER</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {COMMENTS.map((c) => (
              <Pressable key={c.id} onPress={() => (tap(), setComments(c.id))} style={[styles.chip, comments === c.id && styles.chipOn]}>
                <Text style={[styles.chipText, comments === c.id && { color: '#1D1405' }]}>{c.label}</Text>
              </Pressable>
            ))}
          </View>

          {mode !== 'battle' && (
            <>
              <Text style={styles.label}>TA PREMIÈRE CHANSON (FACULTATIF)</Text>
              {song ? (
                <View style={styles.song}>
                  <SongCover song={{ key: song.key, title: song.title }} size={48} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.songTitle} numberOfLines={1}>
                      {song.title}
                    </Text>
                    <Text style={styles.songArtist} numberOfLines={1}>
                      {song.artist}
                    </Text>
                  </View>
                  <Pressable onPress={() => setPicker(true)} hitSlop={8}>
                    <Text style={styles.link}>Changer</Text>
                  </Pressable>
                  <Pressable onPress={() => setSong(null)} hitSlop={8}>
                    <Ionicons name="close-circle" size={20} color={colors.textDim} />
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => (tap(), setPicker(true))} style={styles.pick}>
                  <Ionicons name="musical-notes" size={18} color={GOLD} />
                  <Text style={styles.pickText}>Choisir une chanson</Text>
                  <Text style={styles.pickSub}>ou démarre sans chanson</Text>
                </Pressable>
              )}
            </>
          )}
          <Text style={styles.tip}>🎧 Pour chanter, mets des écouteurs : ton public entendra ta voix bien nette, calée sur la musique.</Text>
        </ScrollView>

        <View style={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 12 }}>
          <Pressable onPress={start}>
            <LinearGradient colors={goldGradient} style={styles.cta}>
              <Ionicons name="radio" size={18} color="#1D1405" />
              <Text style={styles.ctaText}>Démarrer le live</Text>
            </LinearGradient>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
      <SongPicker open={picker} onClose={() => setPicker(false)} catalog={catalog} title="Ta première chanson" onPick={(ref) => (setSong(ref), setPicker(false))} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#07060C' },
  glow: { position: 'absolute', top: 0, left: 0, right: 0, height: 300 },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  back: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  h1: { color: '#fff', fontSize: 26, fontWeight: '900' },
  h2: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '600', marginTop: 3, textAlign: 'center' },
  label: { color: GOLD, fontSize: 11, fontWeight: '900', letterSpacing: 1.4, marginTop: 20, marginBottom: 8 },
  input: { height: 48, borderRadius: 14, paddingHorizontal: 14, color: colors.text, fontSize: 15.5, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: colors.border },
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  mode: { width: '48%', flexGrow: 1, padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.08)' },
  modeOn: { borderColor: GOLD, backgroundColor: 'rgba(243,194,74,0.12)' },
  modeName: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 4 },
  modeDesc: { color: colors.textDim, fontSize: 12, lineHeight: 16, marginTop: 3 },
  soon: { position: 'absolute', top: 10, right: 10, paddingHorizontal: 7, height: 18, borderRadius: 9, backgroundColor: 'rgba(255,255,255,0.14)', justifyContent: 'center' },
  soonText: { color: colors.text, fontSize: 9, fontWeight: '900', letterSpacing: 0.8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, height: 46, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'transparent', marginBottom: 8 },
  optionOn: { borderColor: 'rgba(243,194,74,0.55)', backgroundColor: 'rgba(243,194,74,0.08)' },
  optionText: { flex: 1, color: colors.textDim, fontSize: 14, fontWeight: '700' },
  chip: { flex: 1, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  chipOn: { backgroundColor: GOLD, borderColor: GOLD },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  song: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: colors.border },
  songTitle: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  songArtist: { color: colors.textDim, fontSize: 12.5, marginTop: 1 },
  link: { color: GOLD, fontSize: 13, fontWeight: '800' },
  pick: { alignItems: 'center', gap: 4, paddingVertical: 16, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(243,194,74,0.5)' },
  pickText: { color: colors.text, fontSize: 15, fontWeight: '900' },
  pickSub: { color: colors.textDim, fontSize: 12 },
  tip: { color: colors.textDim, fontSize: 12.5, lineHeight: 18, marginTop: 20 },
  cta: { flexDirection: 'row', gap: 8, height: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1D1405', fontSize: 16.5, fontWeight: '900' },
});
