import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../../theme';
import { tap } from '../../talk/LiveKit';
import { SECTIONS, type MusicCatalogService, type SectionId } from '../catalog/MusicCatalogService';
import type { KaraokeSong, SongRef } from '../types';
import { fmtTime } from './LyricsView';

// Choisir une chanson : recherche (titre ou artiste) sur tous les catalogues ouverts, sections, favoris,
// dernières chansons, et « Demander une chanson » quand un titre n'est pas disponible.
// Affiché dans l'écran (pas une fenêtre à part), au-dessus de la salle ou du formulaire de création.

const TINTS: [string, string][] = [
  ['#7A4B12', '#2A1905'],
  ['#5B1F4E', '#1E0A1B'],
  ['#12506B', '#061B26'],
  ['#1F5B3A', '#0A1E13'],
  ['#6B2A12', '#260E05'],
  ['#3B2A7A', '#120C2A'],
];

/** Pochette : l'image du fournisseur, sinon une pochette dessinée aux couleurs de la chanson */
export function SongCover({ song, size }: { song: { key: string; title: string; coverUrl?: string | null }; size: number }) {
  let h = 0;
  for (let i = 0; i < song.key.length; i++) h = (h * 31 + song.key.charCodeAt(i)) | 0;
  const tint = TINTS[Math.abs(h) % TINTS.length];
  const r = Math.round(size * 0.22);
  if (song.coverUrl) return <Image source={song.coverUrl} style={{ width: size, height: size, borderRadius: r }} contentFit="cover" />;
  return (
    <LinearGradient colors={tint} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: r, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(243,210,122,0.35)' }}>
      <Ionicons name="musical-notes" size={size * 0.34} color="rgba(243,210,122,0.9)" />
      <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: size * 0.2, fontWeight: '900', marginTop: 1 }}>{song.title.slice(0, 1).toUpperCase()}</Text>
    </LinearGradient>
  );
}

type PickerProps = {
  onClose: () => void;
  onPick: (ref: SongRef, song: KaraokeSong) => void;
  catalog: MusicCatalogService;
  title?: string;
  /** texte du bouton de sélection */
  action?: string;
};

/** Monté seulement quand il est ouvert : la recherche repart de zéro à chaque ouverture */
export function SongPicker({ open, ...rest }: PickerProps & { open: boolean }) {
  return open ? <PickerBody {...rest} /> : null;
}

function PickerBody({ onClose, onPick, catalog, title = 'Choisis ta chanson', action = 'Choisir' }: PickerProps) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  // résultats de la dernière recherche terminée, avec le texte cherché (pour ne pas montrer ceux d'une autre recherche)
  const [found, setFound] = useState<{ q: string; list: KaraokeSong[] } | null>(null);
  const q = text.trim();
  const searchingText = q.length >= 2;
  const results = searchingText && found && found.q === q ? found.list : null;
  const searching = searchingText && results === null;
  const [sections, setSections] = useState<{ id: SectionId; label: string; emoji: string; songs: KaraokeSong[] }[]>([]);
  const [favs, setFavs] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ title: string; artist: string } | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = (t: string) => {
    if (noteTimer.current) clearTimeout(noteTimer.current);
    setNote(t);
    noteTimer.current = setTimeout(() => setNote(null), 2600);
  };
  useEffect(() => () => void (noteTimer.current && clearTimeout(noteTimer.current)), []);

  // sections et favoris, à chaque ouverture
  useEffect(() => {
    let off = false;
    void (async () => {
      const all = await Promise.all(SECTIONS.map(async (s) => ({ ...s, songs: await catalog.section(s.id, 12).catch(() => []) })));
      const f = await catalog.favorites();
      if (off) return;
      setSections(all.filter((s) => s.songs.length > 0));
      setFavs(new Set(f.map((s) => s.key)));
    })();
    return () => {
      off = true;
    };
  }, [catalog]);

  // recherche pendant qu'on écrit (petite attente pour ne pas interroger à chaque lettre)
  useEffect(() => {
    if (q.length < 2) return;
    let off = false;
    const t = setTimeout(() => {
      catalog
        .search({ text: q, limit: 40 })
        .then((list) => !off && setFound({ q, list }))
        .catch(() => !off && setFound({ q, list: [] }));
    }, 280);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [q, catalog]);

  const pick = (song: KaraokeSong) => {
    tap();
    try {
      onPick(catalog.select(song), song);
    } catch (e) {
      say(e instanceof Error ? e.message : 'Cette chanson n’est pas disponible.');
    }
  };
  const toggleFav = async (song: KaraokeSong) => {
    tap();
    const on = await catalog.toggleFavorite(song);
    setFavs((f) => {
      const n = new Set(f);
      if (on) n.add(song.key);
      else n.delete(song.key);
      return n;
    });
  };
  const sendAsk = async () => {
    if (!ask) return;
    try {
      await catalog.requestSong(ask);
      setAsk(null);
      say('Demande envoyée à l’équipe Zembo 🙏');
    } catch (e) {
      // la collecte des demandes n'est pas encore ouverte côté serveur : on le dit simplement
      say(e instanceof Error && /Écris|Connecte/.test(e.message) ? e.message : 'Les demandes de chansons ouvriront bientôt.');
    }
  };

  const row = (song: KaraokeSong, key: string) => {
    const av = catalog.availability(song);
    const v = catalog.bestVersion(song) ?? song.versions[0];
    const others = song.versions.length - 1;
    return (
      <View key={key} style={styles.row}>
        <SongCover song={song} size={52} />
        <View style={{ flex: 1 }}>
          <Text style={styles.songTitle} numberOfLines={1}>
            {song.title}
          </Text>
          <Text style={styles.songArtist} numberOfLines={1}>
            {song.artist}
          </Text>
          <Text style={[styles.songMeta, !av.available && { color: '#F2A07A' }]} numberOfLines={1}>
            {av.available ? `${fmtTime(v?.durationMs ?? 0)} · Disponible${others > 0 ? ` · ${others + 1} versions` : ''}` : av.message}
          </Text>
        </View>
        <Pressable onPress={() => void toggleFav(song)} hitSlop={8} accessibilityLabel="Favori">
          <Ionicons name={favs.has(song.key) ? 'star' : 'star-outline'} size={20} color={favs.has(song.key) ? colors.gold : colors.textDim} />
        </Pressable>
        <Pressable onPress={() => pick(song)} disabled={!av.available} style={{ opacity: av.available ? 1 : 0.35 }}>
          <LinearGradient colors={goldGradient} style={styles.pickBtn}>
            <Text style={styles.pickText}>{action}</Text>
          </LinearGradient>
        </Pressable>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={[StyleSheet.absoluteFill, styles.root, { paddingTop: insets.top + 6 }]}>
      <View style={styles.head}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.back} accessibilityLabel="Fermer">
          <Ionicons name="chevron-down" size={22} color={colors.goldLight} />
        </Pressable>
        <Text style={styles.title}>{title}</Text>
        <View style={{ width: 38 }} />
      </View>
      <View style={styles.search}>
        <Ionicons name="search" size={17} color={colors.textDim} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Titre ou artiste"
          placeholderTextColor={colors.textFaint}
          style={styles.searchText}
          autoCorrect={false}
          returnKeyType="search"
          selectionColor={colors.gold}
        />
        {searching ? <ActivityIndicator size="small" color={colors.gold} /> : !!text && (
          <Pressable onPress={() => setText('')} hitSlop={12} accessibilityLabel="Effacer la recherche">
            <Ionicons name="close-circle" size={18} color={colors.textDim} />
          </Pressable>
        )}
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: insets.bottom + 30 }}>
        {searchingText ? (
          <>
            {(results ?? []).map((s) => row(s, s.key))}
            {results !== null && (
              <View style={styles.askCard}>
                <Text style={styles.askTitle}>{results.length ? 'Tu ne trouves pas ta chanson ?' : `Aucune chanson pour « ${q} »`}</Text>
                <Text style={styles.askSub}>Le catalogue grandit. Dis-nous quel titre tu veux chanter.</Text>
                <Pressable onPress={() => setAsk({ title: q, artist: '' })} style={styles.askBtn}>
                  <Ionicons name="add-circle-outline" size={16} color={colors.goldLight} />
                  <Text style={styles.askBtnText}>Demander une chanson</Text>
                </Pressable>
              </View>
            )}
          </>
        ) : (
          <>
            {sections.map((sec) => (
              <View key={sec.id} style={{ marginTop: 14 }}>
                <Text style={styles.section}>
                  {sec.emoji} {sec.label}
                </Text>
                {sec.songs.map((s) => row(s, `${sec.id}-${s.key}`))}
              </View>
            ))}
            {!sections.length && <ActivityIndicator color={colors.gold} style={{ marginTop: 40 }} />}
            <Pressable onPress={() => setAsk({ title: '', artist: '' })} style={[styles.askBtn, { alignSelf: 'center', marginTop: 22 }]}>
              <Ionicons name="add-circle-outline" size={16} color={colors.goldLight} />
              <Text style={styles.askBtnText}>Demander une chanson</Text>
            </Pressable>
            <Text style={styles.foot}>Chansons de démonstration créées pour Zembo. Les grands catalogues arrivent bientôt.</Text>
          </>
        )}
      </ScrollView>

      {ask && (
        <View style={[styles.askSheet, { paddingBottom: insets.bottom + 14 }]}>
          <Text style={styles.askTitle}>Demander une chanson</Text>
          <TextInput value={ask.title} onChangeText={(t) => setAsk({ ...ask, title: t })} placeholder="Titre de la chanson" placeholderTextColor={colors.textFaint} style={styles.askInput} maxLength={120} selectionColor={colors.gold} />
          <TextInput value={ask.artist} onChangeText={(t) => setAsk({ ...ask, artist: t })} placeholder="Artiste" placeholderTextColor={colors.textFaint} style={styles.askInput} maxLength={120} selectionColor={colors.gold} />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
            <Pressable onPress={() => setAsk(null)} style={[styles.sheetBtn, { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
              <Text style={{ color: colors.text, fontWeight: '800' }}>Annuler</Text>
            </Pressable>
            <Pressable onPress={() => void sendAsk()} style={{ flex: 1 }}>
              <LinearGradient colors={goldGradient} style={styles.sheetBtn}>
                <Text style={{ color: '#1D1405', fontWeight: '900' }}>Envoyer</Text>
              </LinearGradient>
            </Pressable>
          </View>
        </View>
      )}
      {note && (
        <View style={[styles.note, { bottom: insets.bottom + 24 }]} pointerEvents="none">
          <Text style={styles.noteText}>{note}</Text>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 70, backgroundColor: '#0A0806' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, marginBottom: 10 },
  back: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  title: { color: colors.text, fontSize: 18, fontWeight: '900' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, paddingHorizontal: 12, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: colors.border },
  searchText: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: 0 },
  section: { color: colors.goldLight, fontSize: 15, fontWeight: '900', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 },
  songTitle: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  songArtist: { color: colors.textDim, fontSize: 12.5, marginTop: 1 },
  songMeta: { color: 'rgba(127,216,168,0.9)', fontSize: 11, fontWeight: '700', marginTop: 2 },
  pickBtn: { height: 32, paddingHorizontal: 13, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  pickText: { color: '#1D1405', fontSize: 12.5, fontWeight: '900' },
  askCard: { marginTop: 18, padding: 16, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: colors.border, alignItems: 'center' },
  askTitle: { color: colors.text, fontSize: 15, fontWeight: '900', textAlign: 'center' },
  askSub: { color: colors.textDim, fontSize: 12.5, textAlign: 'center', marginTop: 4, marginBottom: 12 },
  askBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(243,210,122,0.5)' },
  askBtnText: { color: colors.goldLight, fontSize: 13, fontWeight: '800' },
  foot: { color: colors.textFaint, fontSize: 11.5, textAlign: 'center', marginTop: 14 },
  askSheet: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 18, gap: 10, backgroundColor: '#15100B', borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderColor: 'rgba(212,175,55,0.3)' },
  askInput: { height: 44, borderRadius: 12, paddingHorizontal: 12, color: colors.text, fontSize: 15, backgroundColor: 'rgba(255,255,255,0.07)' },
  sheetBtn: { flex: 1, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  note: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: 'rgba(15,11,7,0.96)', borderWidth: 1, borderColor: 'rgba(212,175,55,0.45)' },
  noteText: { color: colors.text, fontSize: 13, fontWeight: '700' },
});
