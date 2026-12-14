import { Modal, Pressable, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { STORE } from '../lib/edition';
import { setEssai, setEssaiRole, useEssai, useEssaiRole } from '../live/essai/mode';

export type LoungeKind = 'talk' | 'table' | 'world' | 'game' | 'motdor' | 'champions' | 'million' | 'live';

type Option = { id: LoungeKind; title: string; desc: string; /** photo de la carte ; sans photo, la carte est dessinée (Lancer un live) */ image?: number; /** photo large à deux personnes : chaque moitié est recadrée sur un visage */ duo?: [string, string] };

// Le menu, volontairement court : le live normal et la Table, puis les trois jeux.
const LIVES: Option[] = [
  { id: 'live', title: 'Lancer un live', desc: 'Passe en direct et fais monter du monde avec toi.' },
  { id: 'table', title: 'Zembo Table', desc: 'Un live autour d’une table de 2 à 8 personnes.', image: require('../../assets/create/table.jpg') },
];
export const GAMES: Option[] = [
  { id: 'game', title: 'Lettres d’Or', desc: 'Le jeu des lettres et des chiffres, 4 joueurs sur scène.', image: require('../../assets/create/lettres.jpg') },
  { id: 'motdor', title: 'Mot d’Or', desc: 'Trouve le mot caché en 6 essais, de 4 à 9 lettres.', image: require('../../assets/create/motdor.jpg') },
  { id: 'champions', title: 'Défi des Champions', desc: 'Quiz télé : 4 candidats, un buzzer.', image: require('../../assets/create/champions.jpg'), duo: ['18%', '84%'] },
];
// Cachés pour l'instant (décision de Madina, décembre 2026), à rajouter plus tard dans des bulles :
// Zembo Meet ('world'), Le Million d'Or ('million'), Talk Show ('talk' : Mic d'Or Thérapie, Micro Ouvert, Karaoké Live).
// Leurs écrans restent branchés dans App.tsx : il suffit de remettre une entrée ici.

// Menu du bouton « + » : choisir le type de live à lancer
export function CreateSheet({
  visible,
  onClose,
  onPick,
  onPublish,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (k: LoungeKind) => void;
  onPublish: (k: 'video' | 'photo') => void;
}) {
  const insets = useSafeAreaInsets();
  const essai = useEssai();
  const role = useEssaiRole();
  const { width } = useWindowDimensions();
  const inner = width - 32;
  const smallW = (inner - 2 * 10) / 3;
  const bigW = (inner - 10) / 2;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
        <View style={styles.grabber} />
        <Text style={styles.title}>
          Créer sur <Text style={{ color: colors.goldLight }}>Zembo</Text>
        </Text>
        <Text style={styles.sub}>Publie sur l’accueil ou lance un live</Text>
        <View style={styles.publishRow}>
          <PublishButton icon="videocam" label="Vidéo" sub="60 s max" onPress={() => onPublish('video')} />
          <PublishButton icon="image" label="Photo" sub="Galerie ou caméra" onPress={() => onPublish('photo')} />
        </View>
        {/* répétition : les mêmes écrans, avec un public fictif ; vaut pour tous les lives et les jeux ci-dessous */}
        {!STORE && (
        <Pressable onPress={() => setEssai(!essai)} style={[styles.essai, essai && styles.essaiOn]} accessibilityRole="switch" accessibilityState={{ checked: essai }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.essaiTitle}>Répétition</Text>
            <Text style={styles.essaiSub}>{essai ? 'Tout est fictif : personne ne te verra.' : 'Essaie un live avec un public fictif'}</Text>
          </View>
          <Switch value={essai} onValueChange={setEssai} trackColor={{ true: colors.gold, false: '#4A4854' }} />
        </Pressable>
        )}
        {essai && (
          <View style={styles.roles}>
            {(
              [
                ['host', 'Je suis l’hôte', 'Je lance le live'],
                ['viewer', 'Je suis spectateur', 'Je regarde et je demande à monter'],
              ] as const
            ).map(([id, label, what]) => (
              <Pressable key={id} onPress={() => setEssaiRole(id)} style={[styles.role, role === id && styles.essaiOn]} accessibilityRole="radio" accessibilityState={{ checked: role === id }}>
                <Text style={[styles.roleText, role === id && { color: colors.goldLight }]}>{label}</Text>
                <Text style={styles.essaiSub}>{what}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <Text style={styles.section}>{essai ? (role === 'viewer' ? 'ENTRER DANS UN LIVE FICTIF' : 'RÉPÉTER UN LIVE') : 'EN DIRECT'}</Text>
        <View style={styles.row}>
          {LIVES.map((o) => (
            <Card key={o.id} o={o} w={bigW} imageH={bigW * 0.72} onPress={() => onPick(o.id)} />
          ))}
        </View>
        <Text style={styles.section}>{essai ? (role === 'viewer' ? 'ENTRER DANS UNE PARTIE FICTIVE' : 'RÉPÉTER UN JEU') : 'JEUX EN LIVE'}</Text>
        <View style={styles.row}>
          {GAMES.map((o) => (
            <Card key={o.id} o={o} w={smallW} imageH={smallW * 0.82} small onPress={() => onPick(o.id)} />
          ))}
        </View>
      </View>
    </Modal>
  );
}

function PublishButton({ icon, label, sub, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; sub: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ flex: 1 }, pressed && { transform: [{ scale: 0.97 }], opacity: 0.9 }]}>
      <LinearGradient colors={['#F6DF94', '#E9B949', '#B8862B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.publish}>
        <View style={styles.publishIcon}>
          <Ionicons name={icon} size={22} color="#F3D27A" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.publishTitle}>{label}</Text>
          <Text style={styles.publishSub} numberOfLines={1}>
            {sub}
          </Text>
        </View>
      </LinearGradient>
    </Pressable>
  );
}

/** La carte « Lancer un live », dessinée : une caméra dorée et la pastille LIVE */
function LiveArt() {
  return (
    <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      <LinearGradient colors={['#7A1532', '#3A0E3F', '#16141E']} style={StyleSheet.absoluteFill} />
      <View style={styles.liveRing}>
        <LinearGradient colors={['#F6DF94', '#E9B949', '#B8862B']} style={styles.liveCam}>
          <Ionicons name="videocam" size={30} color="#1A1408" />
        </LinearGradient>
      </View>
      <View style={styles.livePill}>
        <Text style={styles.livePillText}>LIVE</Text>
      </View>
    </View>
  );
}

export function Card({ o, w, imageH, small, onPress }: { o: Option; w: number; imageH: number; small?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, { width: w }, pressed && { transform: [{ scale: 0.97 }], opacity: 0.9 }]}>
      <View style={{ height: imageH }}>
        {o.image && o.duo ? (
          <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
            {o.duo.map((left) => (
              <Image key={left} source={o.image} style={{ flex: 1 }} contentFit="cover" contentPosition={{ left: left as `${number}%`, top: 0 }} />
            ))}
          </View>
        ) : o.image ? (
          <Image source={o.image} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <LiveArt />
        )}
        <LinearGradient colors={['transparent', 'rgba(22,20,30,0.95)']} locations={[0.55, 1]} style={StyleSheet.absoluteFill} />
      </View>
      <View style={[styles.text, small && { paddingHorizontal: 6 }]}>
        <Text style={[styles.cardTitle, small && { fontSize: 15 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
          {o.title}
        </Text>
        <Text style={[styles.cardDesc, small && { fontSize: 11 }]} numberOfLines={small ? 4 : 3}>
          {o.desc}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: '#1E1D24',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
    paddingHorizontal: 16,
  },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)', marginTop: 8 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900', marginTop: 14 },
  sub: { color: colors.textDim, fontSize: 14, marginTop: 2, marginBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  publishRow: { flexDirection: 'row', gap: 10 },
  publish: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 62, borderRadius: 18, paddingHorizontal: 12 },
  publishIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#1E1D24', alignItems: 'center', justifyContent: 'center' },
  publishTitle: { color: '#1A1408', fontSize: 17, fontWeight: '900' },
  publishSub: { color: 'rgba(26,20,8,0.75)', fontSize: 11.5, fontWeight: '700' },
  essai: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.05)' },
  essaiOn: { borderColor: colors.gold, backgroundColor: 'rgba(212,175,55,0.14)' },
  roles: { flexDirection: 'row', gap: 10, marginTop: 10 },
  role: { flex: 1, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.05)' },
  roleText: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  essaiTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  essaiSub: { color: colors.textDim, fontSize: 12.5, marginTop: 1 },
  section: { color: colors.textDim, fontSize: 12, fontWeight: '900', letterSpacing: 1.5, marginTop: 16, marginBottom: 8 },
  card: {
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(233,185,73,0.85)',
    backgroundColor: '#16141E',
    shadowColor: '#E9B949',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  text: { alignItems: 'center', paddingHorizontal: 10, paddingBottom: 12, marginTop: -6 },
  cardTitle: { color: '#fff', fontSize: 19, fontWeight: '900', textAlign: 'center' },
  liveRing: { width: 78, height: 78, borderRadius: 39, borderWidth: 2, borderColor: 'rgba(246,223,148,0.45)', alignItems: 'center', justifyContent: 'center', marginTop: -12 },
  liveCam: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center' },
  livePill: { position: 'absolute', top: 10, left: 10, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: '#FF2D55' },
  livePillText: { color: '#fff', fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  cardDesc: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, textAlign: 'center', marginTop: 4, lineHeight: 16 },
});
