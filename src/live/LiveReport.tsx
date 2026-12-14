import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Timestamp, collection, limit, onSnapshot, orderBy, query, where } from './db';
import { auth, db } from '../lib/firebase';
import { STORE } from '../lib/edition';
import { Avatar } from '../lib/profiles';
import { useSession } from '../lib/session';
import { Sheet, Toast, tap, useToast } from '../talk/LiveKit';
import { colors, goldGradient } from '../theme';
import { airedOn, average, grouped, lasted } from './reportText';

// « Ton LIVE est terminé » : le bilan montré à l'hôte (maquette de Madina, aux couleurs de Zembo).
// Les chiffres viennent du serveur, qui les compte à la fermeture du live (liveSessions) : ils arrivent en quelques secondes.
// Les cadeaux, les Zems et les rediffusions ne sont pas ouverts : on l'écrit, on n'invente aucun chiffre.

/** Le live qui vient de finir ; `startedAt` : l'heure du serveur, pour retrouver sa séance ; `from`, `to` : l'heure du téléphone */
export type LiveOver = { room: string; title: string; startedAt: number; from: number; to: number; /** chiffres propres au format (parties gagnées…) */ extra?: { label: string; value: string }[] };
type Numbers = { unique: number; peak: number; likes: number; comments: number; shares: number; followers: number; guests: number };
type MciName = ComponentProps<typeof MaterialCommunityIcons>['name'];

const INK = '#1D1405';
/** le serveur met quelques secondes à compter ; passé ce temps, on ne fait plus attendre */
const PATIENCE = 45_000;
const GOLD = colors.goldLight;
const SILVER = '#D5D8DE';
const BRONZE = '#D08A4E';

/** Les chiffres du serveur : null tant qu'ils n'arrivent pas, 'late' s'ils tardent trop */
function useNumbers(live: LiveOver): Numbers | null | 'late' {
  const [n, setN] = useState<Numbers | null | 'late'>(null);
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid || !live.startedAt) {
      const t = setTimeout(() => setN('late'), 0);
      return () => clearTimeout(t);
    }
    const late = setTimeout(() => setN((x) => x ?? 'late'), PATIENCE);
    const stop = onSnapshot(
      query(collection(db, 'liveSessions'), where('uid', '==', uid), orderBy('startedAt', 'desc'), limit(1)),
      (s) => {
        const d = s.docs[0]?.data();
        const at = d?.startedAt instanceof Timestamp ? d.startedAt.toMillis() : 0;
        // bien ce live-ci, et déjà compté
        if (!d || d.room !== live.room || !d.endedAt || Math.abs(at - live.startedAt) > 60_000) return;
        const num = (k: string) => Number(d[k]) || 0;
        setN({
          unique: num('uniqueViewers'),
          peak: num('peakViewers'),
          likes: num('likes'),
          comments: num('messages'),
          shares: num('shares'),
          followers: num('newFollowers'),
          guests: Array.isArray(d.guests) ? d.guests.length : 0,
        });
      },
      () => setN((x) => x ?? 'late'),
    );
    return () => {
      clearTimeout(late);
      stop();
    };
  }, [live]);
  return n;
}

/** Un live et, quand l'hôte le termine, son bilan à la place (le live se ferme pour de bon : salle quittée, accueil mis à jour) */
export function WithReport({ onClose, children }: { onClose: () => void; children: (end: (o: LiveOver) => void) => ReactNode }) {
  const [over, setOver] = useState<LiveOver | null>(null);
  return over ? <LiveReport live={over} onClose={onClose} /> : children(setOver);
}

export function LiveReport({ live, onClose }: { live: LiveOver; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { profile } = useSession();
  const toast = useToast();
  const numbers = useNumbers(live);
  const [details, setDetails] = useState(false);
  const me = auth.currentUser?.uid;
  const n = numbers === 'late' ? null : numbers;
  const show = (v: number | undefined, plus = false) => (v === undefined ? (numbers === 'late' ? '—' : '…') : `${plus && v ? '+ ' : ''}${grouped(v)}`);
  const minutes = Math.max(1, (live.to - live.from) / 60_000);
  const rows: { label: string; value: string }[] = [
    { label: 'Personnes montées avec toi', value: show(n?.guests) },
    { label: 'Commentaires par minute', value: n ? average(n.comments, minutes) : show(undefined) },
    { label: 'Likes par minute', value: n ? average(n.likes, minutes) : show(undefined) },
    { label: 'Commentaires par spectateur', value: n ? average(n.comments, n.unique) : show(undefined) },
    { label: 'Likes par spectateur', value: n ? average(n.likes, n.unique) : show(undefined) },
  ];

  return (
    <View style={styles.root}>
      <LinearGradient colors={['#2B1D08', '#120C05', '#0A0806', '#1C1306']} locations={[0, 0.32, 0.72, 1]} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={['rgba(210,120,40,0)', 'rgba(210,120,40,0.15)', 'rgba(210,120,40,0)']} start={{ x: 0, y: 0.55 }} end={{ x: 1, y: 0.1 }} style={StyleSheet.absoluteFill} pointerEvents="none" />

      <View style={[styles.top, { paddingTop: insets.top }]}>
        <Pressable onPress={onClose} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel="Fermer">
          <MaterialCommunityIcons name="close" size={29} color="#fff" />
        </Pressable>
        <Image source={require('../../assets/brand/zembo-logo.png')} style={{ width: 112, height: 36 }} contentFit="contain" accessibilityLabel="Zembo" />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <LinearGradient colors={goldGradient} style={styles.check}>
            <MaterialCommunityIcons name="check-bold" size={22} color={INK} />
          </LinearGradient>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>
              Ton LIVE est terminé
            </Text>
            <Text style={styles.thanks}>Merci pour ce moment en direct !</Text>
          </View>
        </View>

        <View style={styles.face}>
          <Avatar uid={me} name={profile?.pseudo || 'Toi'} size={88} />
          <LinearGradient colors={goldGradient} style={styles.tag}>
            <Text style={styles.tagText}>LIVE</Text>
          </LinearGradient>
        </View>

        <Card style={styles.about}>
          <View style={{ flex: 1 }}>
            <Text style={styles.small}>Titre du LIVE</Text>
            <Text style={styles.name} numberOfLines={1}>
              {live.title}
            </Text>
            <Text style={styles.small} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
              Diffusé le {airedOn(live.from, live.to)}
            </Text>
          </View>
          <View style={styles.time}>
            <Text style={styles.small}>Durée</Text>
            <View style={styles.timeRow}>
              <MaterialCommunityIcons name="clock-outline" size={14} color={GOLD} />
              <Text style={styles.timeText}>{lasted(live.to - live.from)}</Text>
            </View>
          </View>
        </Card>

        <Section icon="chart-bar" title="Performance du LIVE" />
        <View style={styles.grid}>
          <Tile icon="eye" label="Spectateurs uniques" value={show(n?.unique)} />
          <Tile icon="account-group" label="Pic simultané" value={show(n?.peak)} />
          <Tile icon="heart" label="Likes" value={show(n?.likes)} />
          <Tile icon="comment-processing" label="Commentaires" value={show(n?.comments)} />
          <Tile icon="share" label="Partages" value={show(n?.shares)} />
          <Tile icon="account-plus" label="Nouveaux abonnés" value={show(n?.followers, true)} />
        </View>
        {numbers === 'late' && <Text style={styles.late}>Les chiffres n’ont pas pu être lus. Ils restent gardés par Zembo.</Text>}

        {!!live.extra?.length && (
          <>
            <Section icon="controller-classic" title="Ta partie" />
            <Card style={{ paddingHorizontal: 14 }}>
              {live.extra.map((r, i) => (
                <View key={r.label} style={[styles.row, styles.rowSmall, !i && { borderTopWidth: 0 }]}>
                  <Text style={styles.rowLabel}>{r.label}</Text>
                  <Text style={styles.rowValue}>{r.value}</Text>
                </View>
              ))}
            </Card>
          </>
        )}

        {!STORE && (
          <>
        <LinearGradient colors={['rgba(176,108,30,0.55)', 'rgba(64,40,12,0.8)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.gains}>
          <View style={styles.gain}>
            <MaterialCommunityIcons name="gift" size={32} color={GOLD} />
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.small}>Cadeaux reçus</Text>
              <Text style={styles.value}>0</Text>
            </View>
          </View>
          <View style={styles.line} />
          <View style={[styles.gain, { flex: 1.15 }]}>
            <LinearGradient colors={goldGradient} style={styles.coin}>
              <Text style={styles.coinZ}>Z</Text>
            </LinearGradient>
            <View style={{ flex: 1 }}>
              <Text style={styles.small}>Gains estimés</Text>
              <Text style={[styles.value, { color: GOLD }]} numberOfLines={1} adjustsFontSizeToFit>
                0 <Text style={{ fontSize: 15 }}>Zems</Text>
              </Text>
            </View>
            <Pressable
              onPress={() => Alert.alert('Gains estimés', 'Les cadeaux et les Zems ne sont pas encore ouverts sur Zembo. Dès leur ouverture, tu verras ici ce que tes spectateurs t’ont offert pendant ton live.')}
              hitSlop={12}
              style={styles.info}
              accessibilityRole="button"
              accessibilityLabel="À propos des gains"
            >
              <MaterialCommunityIcons name="information-outline" size={17} color="rgba(255,255,255,0.8)" />
            </Pressable>
          </View>
        </LinearGradient>

        <Section icon="crown" title="Top soutiens" />
        <View style={styles.fans} accessible accessibilityLabel="Tes soutiens apparaîtront ici quand les cadeaux seront ouverts">
          {[GOLD, SILVER, BRONZE, colors.goldDeep, colors.goldDeep].map((tint, i) => (
            <View key={i} style={styles.fan}>
              <View style={styles.crown}>
                {i < 3 ? <MaterialCommunityIcons name="crown" size={23} color={tint} /> : <View style={styles.rank} />}
                <Text style={[styles.place, { color: i < 3 ? INK : '#fff', top: i < 3 ? 8 : 6 }]}>{i + 1}</Text>
              </View>
              <View style={[styles.empty, { borderColor: tint }]}>
                <MaterialCommunityIcons name="account" size={24} color="rgba(243,210,122,0.3)" />
              </View>
            </View>
          ))}
        </View>
        <Text style={styles.soon}>Tes soutiens apparaîtront ici à l’ouverture des cadeaux</Text>
          </>
        )}

        <View style={styles.two}>
          {!STORE && (
          <Pressable onPress={() => (tap(), toast.show('Les rediffusions ne sont pas encore ouvertes'))} style={[styles.second, { opacity: 0.6 }]} accessibilityRole="button">
            <MaterialCommunityIcons name="play" size={20} color="#fff" />
            <Text style={styles.secondText} numberOfLines={1} adjustsFontSizeToFit>
              Voir la rediffusion
            </Text>
          </Pressable>
          )}
          <Pressable onPress={() => (tap(), setDetails(true))} style={[styles.second, styles.secondOn]} accessibilityRole="button">
            <MaterialCommunityIcons name="chart-bar" size={19} color={GOLD} />
            <Text style={styles.secondText} numberOfLines={1} adjustsFontSizeToFit>
              Statistiques détaillées
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      <Pressable
        onPress={() => (tap(), onClose())}
        accessibilityRole="button"
        style={({ pressed }) => [{ marginHorizontal: 14, marginTop: 8, marginBottom: Math.max(14, insets.bottom - 8) }, pressed && { transform: [{ scale: 0.98 }] }]}
      >
        <LinearGradient colors={goldGradient} style={styles.done}>
          <Text style={styles.doneText}>Terminé</Text>
        </LinearGradient>
      </Pressable>

      <Toast text={toast.text} top={insets.top + 60} />
      <Sheet open={details} onClose={() => setDetails(false)} title="Statistiques détaillées" subtitle={`${live.title} · ${lasted(live.to - live.from)}`}>
        {rows.map((r) => (
          <View key={r.label} style={styles.row}>
            <Text style={styles.rowLabel}>{r.label}</Text>
            <Text style={styles.rowValue}>{r.value}</Text>
          </View>
        ))}
      </Sheet>
    </View>
  );
}

function Card({ style, children }: { style?: ViewStyle; children: ReactNode }) {
  return (
    <LinearGradient colors={['rgba(84,62,24,0.6)', 'rgba(34,26,14,0.75)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.card, style]}>
      {children}
    </LinearGradient>
  );
}
function Section({ icon, title }: { icon: MciName; title: string }) {
  return (
    <View style={styles.section}>
      <MaterialCommunityIcons name={icon} size={21} color={GOLD} />
      <Text style={styles.sectionText}>{title}</Text>
    </View>
  );
}
function Tile({ icon, label, value }: { icon: MciName; label: string; value: string }) {
  return (
    <Card style={styles.tile}>
      <MaterialCommunityIcons name={icon} size={26} color={GOLD} />
      <View style={{ flex: 1 }}>
        <Text style={styles.small} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
          {label}
        </Text>
        <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { alignItems: 'center', justifyContent: 'center' },
  close: { position: 'absolute', left: 14, bottom: 4 },
  body: { paddingHorizontal: 14, paddingBottom: 4 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 11, marginTop: 6 },
  check: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#fff', fontSize: 24, fontWeight: '800' },
  thanks: { color: 'rgba(255,255,255,0.78)', fontSize: 14, marginTop: 1 },
  face: { alignSelf: 'center', marginTop: 9, padding: 2.5, borderRadius: 50, borderWidth: 2.5, borderColor: colors.gold, zIndex: 2 },
  tag: { position: 'absolute', bottom: -7, alignSelf: 'center', borderRadius: 7, paddingHorizontal: 9, paddingVertical: 2.5 },
  tagText: { color: INK, fontSize: 13, fontWeight: '900', letterSpacing: 0.3 },

  card: { borderRadius: 13, borderWidth: 1, borderColor: 'rgba(243,210,122,0.3)' },
  about: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: -5, paddingLeft: 16, paddingRight: 10, paddingVertical: 10 },
  small: { color: 'rgba(255,255,255,0.78)', fontSize: 12 },
  name: { color: '#fff', fontSize: 16, fontWeight: '800', marginVertical: 2 },
  time: { alignItems: 'center', gap: 3, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, backgroundColor: 'rgba(0,0,0,0.28)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.2)' },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  timeText: { color: '#fff', fontSize: 14, fontWeight: '800' },

  section: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 10, marginBottom: 8 },
  sectionText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 7 },
  tile: { width: '48.8%', minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 12, paddingVertical: 6 },
  value: { color: '#fff', fontSize: 19, fontWeight: '800', fontVariant: ['tabular-nums'] },
  late: { color: GOLD, fontSize: 12.5, textAlign: 'center', marginTop: 8 },

  gains: { flexDirection: 'row', alignItems: 'center', marginTop: 9, borderRadius: 13, borderWidth: 1.5, borderColor: colors.gold, paddingVertical: 10, paddingHorizontal: 14 },
  gain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11 },
  line: { width: 1, alignSelf: 'stretch', backgroundColor: 'rgba(243,210,122,0.5)', marginHorizontal: 12 },
  coin: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  coinZ: { color: INK, fontSize: 18, fontWeight: '900' },
  info: { position: 'absolute', right: -4, top: -2 },

  fans: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8 },
  fan: { alignItems: 'center', width: 52 },
  crown: { height: 22, width: 24, alignItems: 'center', zIndex: 2, marginBottom: -7 },
  rank: { position: 'absolute', top: 4, width: 20, height: 16, borderRadius: 8, backgroundColor: '#3A2B10', borderWidth: 1, borderColor: colors.goldDeep },
  place: { position: 'absolute', fontSize: 9.5, fontWeight: '900' },
  empty: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  soon: { color: 'rgba(255,255,255,0.7)', fontSize: 12, textAlign: 'center', marginTop: 5 },

  two: { flexDirection: 'row', gap: 12, marginTop: 10 },
  second: { flex: 1, height: 42, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 9, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  secondOn: { backgroundColor: 'rgba(212,175,55,0.12)', borderColor: colors.gold },
  secondText: { flexShrink: 1, color: '#fff', fontSize: 13.5, fontWeight: '700' },
  done: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  doneText: { color: INK, fontSize: 18, fontWeight: '900' },

  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(243,210,122,0.25)' },
  rowSmall: { paddingVertical: 8 },
  rowLabel: { color: colors.text, fontSize: 14.5, fontWeight: '600' },
  rowValue: { color: GOLD, fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
