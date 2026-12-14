import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, StyleSheet, Switch, Text, TextInput, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { deleteObject, getStorage, ref } from 'firebase/storage';
import { Card, GAMES } from '../components/CreateSheet';
import { upload } from '../post/posts';
import { colors, goldGradient } from '../theme';
import { app, auth } from '../lib/firebase';
import { STORE } from '../lib/edition';
import { useKeyboardOpen } from '../lib/keyboard';
import { filterText } from '../lib/moderation';
import { Avatar } from '../lib/profiles';
import { useSafety } from '../lib/safety';
import { useSession } from '../lib/session';
import { OptionRow, Sheet, Toast, tap, useToast } from '../talk/LiveKit';
import { showLiveInfo } from './chatAccess';
import { setEssai, useEssai } from './essai/mode';
import { screenShareAvailable } from '../../modules/zembo-face';
import { CameraPreview, mediaAvailable } from './media';
import { MyMods } from './mod/MyMods';
import { blockedText, liveBlockedUntil, type AudienceMode, type CommentsMode } from './onair';

// L'écran avant le live, d'après la maquette de Madina (décembre 2026), aux couleurs de Zembo (or et noir).
// La caméra et les réglages seulement : Basculer, Beauté, Filtres… apparaissent une fois le live lancé.

export type LiveConfig = {
  title: string;
  category: string;
  audience: AudienceMode;
  comments: CommentsMode;
  /** audio : salon audio (pas de caméra, huit places) ; multi : la liste des invités s'ouvre tout de suite ; screen : le partage d'écran aussi */
  mode: 'video' | 'audio' | 'multi' | 'screen';
  /** lien de la photo de couverture */
  cover?: string;
};

const GOLD = colors.goldLight;
const INK = '#1D1405';

export const CATEGORIES = ['Discussion', 'Mindset & Motivation', 'Amour & Relations', 'Business', 'Musique', 'Beauté & Mode', 'Cuisine', 'Foi & Spiritualité', 'Humour', 'Éducation', 'Sport', 'Voyage'];
const AUDIENCES: { id: AudienceMode; label: string; sub: string }[] = [
  { id: 'all', label: 'Tout le monde', sub: 'Ton live est ouvert à tous' },
  { id: 'followers', label: 'Mes abonnés', sub: 'Il faut s’abonner à toi pour entrer' },
];
const COMMENTS: { id: CommentsMode; label: string }[] = [
  { id: 'all', label: 'Tout le monde' },
  { id: 'followers', label: 'Abonnés' },
  { id: 'none', label: 'Personne' },
];

type MciName = keyof typeof MaterialCommunityIcons.glyphMap;

const MODES: { id: LiveConfig['mode'] | 'gaming'; label: string; icon: MciName }[] = [
  { id: 'video', label: 'LIVE Vidéo', icon: 'video-outline' },
  { id: 'audio', label: 'Audio', icon: 'microphone-outline' },
  { id: 'multi', label: 'Multi-invité', icon: 'account-group-outline' },
  { id: 'screen', label: 'Écran', icon: 'monitor-share' },
  { id: 'gaming', label: 'Gaming', icon: 'gamepad-variant-outline' },
];

export function LivePrepare({ onClose, onStart, onGame }: { onClose: () => void; onStart: (c: LiveConfig) => void; onGame: (g: 'game' | 'motdor' | 'champions') => void }) {
  const insets = useSafeAreaInsets();
  const { height: H, width: W } = useWindowDimensions();
  const { profile } = useSession();
  const safety = useSafety();
  const toast = useToast();
  const kbOpen = useKeyboardOpen();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);

  // le titre est facultatif ; celui du dernier live revient tout seul
  // (le champ garde lui-même son texte : rien ne se redessine à chaque lettre, aucune ne se perd en tapant vite)
  const [lastTitle, setLastTitle] = useState('');
  const title = useRef('');
  const typed = useRef(false);
  const uid = auth.currentUser?.uid;
  const titleKey = uid ? `zembo.live.title.${uid}` : null;
  useEffect(() => {
    if (!titleKey) return;
    AsyncStorage.getItem(titleKey)
      .then((t) => {
        if (!t || typed.current) return;
        title.current = t;
        setLastTitle(t);
      })
      .catch(() => {});
  }, [titleKey]);
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [audience, setAudience] = useState<AudienceMode>('all');
  const [comments, setComments] = useState<CommentsMode>('all');
  const [mode, setMode] = useState<LiveConfig['mode']>('video');
  const [sheet, setSheet] = useState<'category' | 'audience' | 'center' | 'cover' | 'gaming' | null>(null);

  // photo de couverture : envoyée dès qu'elle est choisie, gardée pour les prochains lives
  const coverKey = uid ? `zembo.live.cover.${uid}` : null;
  const [cover, setCover] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!coverKey) return;
    AsyncStorage.getItem(coverKey)
      .then((c) => c && setCover((now) => now ?? c))
      .catch(() => {});
  }, [coverKey]);
  const keepCover = (url: string | null) => {
    const old = cover;
    setCover(url);
    if (coverKey) (url ? AsyncStorage.setItem(coverKey, url) : AsyncStorage.removeItem(coverKey)).catch(() => {});
    // l'ancienne photo ne sert plus à rien : on l'efface du stockage
    if (old) deleteObject(ref(getStorage(app), old)).catch(() => {});
  };
  const pickCover = async () => {
    if (!uid || sending) return;
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [3, 4], quality: 0.6 });
      const photo = res.canceled ? null : res.assets[0]?.uri;
      if (!photo) return;
      setSending(true);
      keepCover(await upload(`avatars/${uid}/live-${Date.now()}.jpg`, photo, 'image/jpeg'));
    } catch {
      toast.show('La photo n’a pas pu être envoyée. Réessaie.');
    } finally {
      setSending(false);
    }
  };
  const touchCover = () => {
    tap();
    if (sending) return;
    if (cover) return setSheet('cover');
    void pickCover();
  };

  // répétition choisie dans le menu « + » : ce bouton ne doit surtout pas ouvrir un vrai live
  const essai = useEssai();
  const [modsOpen, setModsOpen] = useState(false);
  const checking = useRef(false);
  const go = async (rehearsal: boolean) => {
    if (sending) return toast.show('Ta photo de couverture s’envoie, encore un instant');
    if (checking.current) return;
    checking.current = true;
    // sans réseau, on n'attend pas : la base refuse de toute façon un live suspendu
    const until = await Promise.race([liveBlockedUntil(), new Promise<number>((r) => setTimeout(() => r(0), 1500))]);
    checking.current = false;
    if (until) return Alert.alert('Lives suspendus', blockedText(until));
    const t = filterText(title.current.trim()).slice(0, 80);
    // gardé sur ce téléphone pour le prochain live (titre effacé : on l'oublie aussi)
    if (titleKey) (t ? AsyncStorage.setItem(titleKey, t) : AsyncStorage.removeItem(titleKey)).catch(() => {});
    setEssai(rehearsal);
    onStart({ title: t || (rehearsal ? 'Répétition' : ''), category, audience, comments, mode, ...(cover ? { cover } : {}) });
  };
  const giftsSoon = () => toast.show('Les cadeaux et les Zems ne sont pas encore ouverts');
  const pickMode = (m: (typeof MODES)[number]['id']) => {
    tap();
    if (m === 'gaming') return setSheet('gaming');
    if (m === 'screen' && !screenShareAvailable) return toast.show('Le partage d’écran demande la nouvelle version de l’app');
    setMode(m);
  };

  return (
    <View style={styles.root}>
      <LinearGradient colors={['#3A2B10', '#120D06', '#0A0806']} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', paddingTop: H * 0.24 }]}>
        <View style={styles.face}>
          <Avatar uid={auth.currentUser?.uid} name={profile?.pseudo || 'Toi'} size={120} />
        </View>
      </View>
      <CameraPreview active={mediaAvailable && mode !== 'audio'} style={StyleSheet.absoluteFill as object} />
      <LinearGradient
        colors={['rgba(0,0,0,0.6)', 'transparent', 'transparent', 'rgba(10,8,6,0.85)', '#0A0806']}
        locations={[0, 0.18, 0.5, 0.78, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {/* en haut : fermer, Centre LIVE, les Zems, puis le logo */}
      <View style={[styles.top, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
        <View style={styles.topRow}>
          <View style={{ flex: 1, alignItems: 'flex-start' }}>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Fermer">
              <Ionicons name="close" size={28} color="#fff" />
            </Pressable>
          </View>
          <Pressable onPress={() => (tap(), setSheet('center'))} style={styles.centre} accessibilityRole="button">
            <MaterialCommunityIcons name="broadcast" size={17} color={GOLD} />
            <Text style={styles.centreText}>Centre LIVE</Text>
          </Pressable>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            {!STORE && (
            <Pressable onPress={giftsSoon} style={styles.coins} accessibilityRole="button" accessibilityLabel="Mes Zems : 0">
              <LinearGradient colors={goldGradient} style={styles.coin}>
                <Text style={styles.coinZ}>Z</Text>
              </LinearGradient>
              <Text style={styles.coinsText}>0</Text>
            </Pressable>
            )}
          </View>
        </View>
        <View style={styles.logoRow} pointerEvents="none">
          <Image source={require('../../assets/brand/zembo-logo.png')} style={{ width: 104, height: 34 }} contentFit="contain" />
          <LinearGradient colors={goldGradient} style={styles.liveTag}>
            <Text style={styles.liveTagText}>LIVE</Text>
            <MaterialCommunityIcons name="access-point" size={13} color={INK} />
          </LinearGradient>
        </View>
      </View>

      {/* en bas : les réglages, le bouton, le type de live */}
      <KeyboardAvoidingView behavior="padding" style={styles.bottom} pointerEvents="box-none">
        <View style={{ paddingHorizontal: 14, paddingBottom: kbOpen ? 10 : insets.bottom + 4, gap: 11 }}>
          <View style={styles.card}>
            <View style={styles.titleRow}>
              <Pressable onPress={touchCover} accessibilityRole="button" accessibilityLabel={cover ? 'Changer la photo de couverture' : 'Ajouter une photo de couverture'}>
                <Image source={cover ?? require('../../assets/brand/zembo-icon-original.png')} style={styles.cover} contentFit="cover" transition={150} />
                <View style={styles.coverEdit}>
                  {sending ? <ActivityIndicator size="small" color={GOLD} /> : <MaterialCommunityIcons name="camera-plus-outline" size={13} color={GOLD} />}
                  <Text style={styles.coverText}>{sending ? 'Envoi…' : 'Photo'}</Text>
                </View>
              </Pressable>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.titleLabel}>
                  Titre de ton LIVE <Text style={styles.optional}>(facultatif)</Text>
                </Text>
                <View style={styles.titleBox}>
                  <TextInput
                    ref={input}
                    key={lastTitle}
                    defaultValue={lastTitle}
                    maxLength={80}
                    onChangeText={(t) => {
                      typed.current = true;
                      title.current = t;
                    }}
                    placeholder="L’amour avant tout ❤️"
                    placeholderTextColor="rgba(255,255,255,0.45)"
                    style={styles.titleInput}
                    selectionColor={colors.gold}
                    returnKeyType="done"
                    accessibilityLabel="Titre de ton live"
                  />
                  <Pressable onPress={() => input.current?.focus()} hitSlop={8} accessibilityLabel="Modifier le titre">
                    <MaterialCommunityIcons name="pencil-outline" size={19} color="#fff" />
                  </Pressable>
                </View>
              </View>
            </View>
            {!kbOpen && (
              <>
                <Row icon="chat-processing-outline" label="Catégorie" value={category} onPress={() => setSheet('category')} />
                <Row icon="account-group-outline" label="Audience" value={AUDIENCES.find((a) => a.id === audience)!.label} onPress={() => setSheet('audience')} />
                {!STORE && (
                <View style={styles.row}>
                  <MaterialCommunityIcons name="gift-outline" size={20} color={GOLD} />
                  <Text style={styles.rowLabel}>Objectif de cadeaux</Text>
                  <Switch value={false} onValueChange={giftsSoon} trackColor={{ true: colors.gold, false: 'rgba(255,255,255,0.22)' }} style={{ alignSelf: 'center', transform: [{ scale: 0.82 }] }} accessibilityLabel="Objectif de cadeaux" />
                </View>
                )}
              </>
            )}
          </View>

          <Pressable onPress={() => (tap(), void go(essai))} accessibilityRole="button" style={({ pressed }) => pressed && { transform: [{ scale: 0.98 }] }}>
            <LinearGradient colors={goldGradient} style={styles.go}>
              <MaterialCommunityIcons name="broadcast" size={21} color={INK} />
              <Text style={styles.goText}>{essai ? 'Commencer la répétition' : 'Passer en DIRECT'}</Text>
            </LinearGradient>
          </Pressable>

          {!kbOpen && (
            <View style={styles.modes}>
              {MODES.map((m) => {
                const on = m.id === mode;
                return (
                  <Pressable key={m.id} onPress={() => pickMode(m.id)} style={[styles.mode, on && styles.modeOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                    <MaterialCommunityIcons name={m.icon} size={24} color={on ? GOLD : '#fff'} />
                    <Text style={[styles.modeText, on && { color: GOLD }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>

      <Toast text={toast.text} top={insets.top + 100} />

      <Sheet open={sheet === 'gaming'} onClose={() => setSheet(null)} title="Gaming" subtitle="Choisis ton jeu : il s’ouvre avec ses propres réglages">
        <View style={styles.games}>
          {GAMES.map((g) => (
            <Card
              key={g.id}
              o={g}
              w={(Math.min(W, 520) - 56) / 3}
              imageH={((Math.min(W, 520) - 56) / 3) * 0.95}
              small
              onPress={() => {
                tap();
                setSheet(null);
                onGame(g.id as 'game' | 'motdor' | 'champions');
              }}
            />
          ))}
        </View>
      </Sheet>
      <Sheet open={sheet === 'cover'} onClose={() => setSheet(null)} title="Photo de couverture" subtitle="On la voit dans Découvrir et sur l’accueil avant d’entrer dans ton live">
        <OptionRow
          emoji="🖼️"
          title="Choisir une autre photo"
          sub="Depuis ta galerie"
          onPress={() => {
            setSheet(null);
            setTimeout(() => void pickCover(), 350);
          }}
        />
        <OptionRow
          emoji="🗑️"
          title="Retirer la photo"
          sub="Ta photo de profil la remplace"
          danger
          onPress={() => {
            setSheet(null);
            keepCover(null);
          }}
        />
      </Sheet>
      <Sheet open={sheet === 'category'} onClose={() => setSheet(null)} title="Catégorie" subtitle="De quoi vas-tu parler ?">
        <View style={styles.wrap}>
          {CATEGORIES.map((c) => (
            <Chip key={c} label={c} on={c === category} onPress={() => (setCategory(c), setSheet(null))} />
          ))}
        </View>
      </Sheet>
      <Sheet open={sheet === 'audience'} onClose={() => setSheet(null)} title="Audience">
        <Text style={styles.sheetLabel}>Qui peut regarder ?</Text>
        {AUDIENCES.map((a) => (
          <Pressable key={a.id} onPress={() => (tap(), setAudience(a.id))} style={styles.option} accessibilityRole="radio" accessibilityState={{ selected: a.id === audience }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.optionText}>{a.label}</Text>
              <Text style={styles.optionSub}>{a.sub}</Text>
            </View>
            <Ionicons name={a.id === audience ? 'radio-button-on' : 'radio-button-off'} size={22} color={GOLD} />
          </Pressable>
        ))}
        <Text style={[styles.sheetLabel, { marginTop: 12 }]}>Qui peut commenter ?</Text>
        <View style={styles.wrap}>
          {COMMENTS.map((c) => (
            <Chip key={c.id} label={c.label} on={c.id === comments} onPress={() => setComments(c.id)} />
          ))}
        </View>
      </Sheet>
      <MyMods open={modsOpen} onClose={() => setModsOpen(false)} />
      <Sheet open={sheet === 'center'} onClose={() => setSheet(null)} title="Centre LIVE">
        <OptionRow
          emoji="🎬"
          title="Mode répétition (privé)"
          sub="Personne ne te voit : un public fictif commente, demande à monter, et tu t’entraînes à modérer"
          onPress={() => {
            setSheet(null);
            setTimeout(() => void go(true), 240);
          }}
        />
        <OptionRow
          emoji="🛡"
          title="Mes modérateurs"
          sub="Les personnes qui t’aident pendant tes lives"
          onPress={() => {
            setSheet(null);
            setTimeout(() => setModsOpen(true), 240);
          }}
        />
        <OptionRow
          emoji="🚫"
          title="Comptes bloqués"
          sub="Ils ne peuvent pas entrer dans ton live"
          onPress={() => {
            setSheet(null);
            setTimeout(safety.openBlockedList, 240);
          }}
        />
        <OptionRow
          emoji="📄"
          title="Règles du live"
          sub="Ce qui est permis sur Zembo"
          onPress={() => {
            setSheet(null);
            setTimeout(() => showLiveInfo('Règles des lives'), 240);
          }}
        />
      </Sheet>
    </View>
  );
}

function Row({ icon, label, value, onPress }: { icon: MciName; label: string; value: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} style={styles.row} accessibilityRole="button" accessibilityLabel={`${label} : ${value}`}>
      <MaterialCommunityIcons name={icon} size={20} color={GOLD} />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>
        {value}
      </Text>
      <Ionicons name="chevron-forward" size={17} color="rgba(255,255,255,0.8)" />
    </Pressable>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} style={[styles.chip, on && { backgroundColor: GOLD, borderColor: GOLD }]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
      <Text style={[styles.chipText, on && { color: INK }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0A0806' },
  face: { borderRadius: 70, borderWidth: 2, borderColor: colors.gold, padding: 4 },

  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 14 },
  topRow: { flexDirection: 'row', alignItems: 'center' },
  centre: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 34, paddingHorizontal: 16, borderRadius: 17, backgroundColor: 'rgba(40,30,14,0.75)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.35)' },
  centreText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  coins: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingLeft: 7, paddingRight: 12, borderRadius: 17, borderWidth: 1, borderColor: 'rgba(243,210,122,0.6)', backgroundColor: 'rgba(0,0,0,0.5)' },
  coin: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  coinZ: { color: INK, fontSize: 12, fontWeight: '900' },
  coinsText: { color: '#fff', fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  logoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 12 },
  liveTag: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, height: 20, borderRadius: 7 },
  liveTagText: { color: INK, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.5 },


  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  card: { borderRadius: 20, backgroundColor: 'rgba(28,22,13,0.82)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.28)', overflow: 'hidden' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 11 },
  cover: { width: 66, height: 66, borderRadius: 13 },
  coverEdit: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 21, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: 'rgba(0,0,0,0.68)', borderBottomLeftRadius: 13, borderBottomRightRadius: 13 },
  coverText: { color: GOLD, fontSize: 11, fontWeight: '800' },
  games: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  optional: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '600' },
  titleLabel: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  titleBox: { flexDirection: 'row', alignItems: 'center', height: 38, borderRadius: 19, paddingHorizontal: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', backgroundColor: 'rgba(0,0,0,0.25)' },
  titleInput: { flex: 1, color: '#fff', fontSize: 14.5, fontWeight: '600', paddingVertical: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 40, marginHorizontal: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.18)' },
  rowLabel: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '700' },
  rowValue: { flexShrink: 1, color: 'rgba(255,255,255,0.88)', fontSize: 13.5, fontWeight: '600' },


  go: { height: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  goText: { color: INK, fontSize: 17.5, fontWeight: '900' },
  modes: { flexDirection: 'row', justifyContent: 'space-between' },
  mode: { flex: 1, height: 54, borderRadius: 13, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 3, borderWidth: 1.5, borderColor: 'transparent' },
  modeOn: { borderColor: colors.gold, backgroundColor: 'rgba(212,175,55,0.16)' },
  modeText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },

  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 4 },
  chip: { paddingHorizontal: 14, height: 38, borderRadius: 19, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(243,210,122,0.4)' },
  chipText: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
  sheetLabel: { color: GOLD, fontSize: 13, fontWeight: '900', marginBottom: 6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  optionText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  optionSub: { color: colors.textDim, fontSize: 12.5, marginTop: 1 },
});
