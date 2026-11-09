import { useEffect, useRef, type ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';

// Le bilan d'un live de jeu, montré à l'hôte quand il le termine (comme sur TikTok) :
// durée, spectateurs, joueurs, parties et tournois gagnés, bonnes réponses, messages.

export type Recap = {
  startedAt: number;
  /** le plus de spectateurs en même temps */
  peakViewers: number;
  /** joueurs passés sur scène (moi exclu) */
  players: Set<string>;
  realPlayers: Set<string>;
  messages: number;
  /** manches (Lettres d'Or) ou mots (Mot d'Or) */
  rounds: number;
  roundsWon: number;
  /** tournois / parties complètes */
  games: number;
  gamesWon: number;
  answers: number;
  goodAnswers: number;
  /** points gagnés par l'hôte */
  points: number;
};

const fresh = (): Recap => ({
  startedAt: 0,
  peakViewers: 0,
  players: new Set(),
  realPlayers: new Set(),
  messages: 0,
  rounds: 0,
  roundsWon: 0,
  games: 0,
  gamesWon: 0,
  answers: 0,
  goodAnswers: 0,
  points: 0,
});

/**
 * Côté hôte : on note ce qui se passe pendant le live.
 * `live` : le live est en direct ; `viewers` : spectateurs en ce moment ; `stage` : joueurs sur scène.
 */
export function useLiveRecap(live: boolean, viewers: number, stage: { id: string; me?: boolean; real?: boolean }[]) {
  const r = useRef<Recap>(fresh());
  useEffect(() => {
    if (live && !r.current.startedAt) r.current.startedAt = Date.now();
  }, [live]);
  useEffect(() => {
    if (live) r.current.peakViewers = Math.max(r.current.peakViewers, viewers);
  }, [live, viewers]);
  const stageKey = stage.map((p) => p.id).join(',');
  useEffect(() => {
    if (!live) return;
    for (const p of stage) {
      if (p.me) continue;
      r.current.players.add(p.id);
      if (p.real) r.current.realPlayers.add(p.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, stageKey]);
  return r;
}

const duration = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return '< 1 min';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};

/** L'écran de bilan (par-dessus le jeu), avec un bouton pour sortir */
export function LiveSummary({
  recap,
  game,
  roundsLabel,
  answers = true,
  onClose,
}: {
  recap: Recap;
  game: string;
  /** « Manches gagnées » (Lettres d'Or), « Mots trouvés » (Mot d'Or) */
  roundsLabel: string;
  /** afficher « Bonnes réponses » */
  answers?: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const r = recap;
  const bots = r.players.size - r.realPlayers.size;
  const tiles: { icon: ComponentProps<typeof Ionicons>['name']; value: string; label: string }[] = [
    { icon: 'time-outline', value: r.startedAt ? duration(Date.now() - r.startedAt) : '—', label: 'Durée du live' },
    { icon: 'eye-outline', value: String(r.peakViewers), label: 'Spectateurs en même temps (max)' },
    { icon: 'people-outline', value: String(r.players.size + 1), label: bots > 0 ? `Joueurs (dont ${bots} IA)` : 'Joueurs (toi compris)' },
    { icon: 'trophy-outline', value: `${r.gamesWon}/${r.games}`, label: 'Tournois gagnés' },
    { icon: 'ribbon-outline', value: `${r.roundsWon}/${r.rounds}`, label: roundsLabel },
    ...(answers ? [{ icon: 'checkmark-circle-outline' as const, value: `${r.goodAnswers}/${r.answers}`, label: 'Bonnes réponses' }] : []),
    { icon: 'star-outline', value: String(r.points), label: 'Points gagnés' },
    { icon: 'chatbubbles-outline', value: String(r.messages), label: 'Messages reçus' },
  ];
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }]}>
      <ScrollView contentContainerStyle={{ alignItems: 'center', paddingHorizontal: 20 }} showsVerticalScrollIndicator={false}>
        <View style={styles.badge}>
          <Ionicons name="radio" size={28} color={colors.gold} />
        </View>
        <Text style={styles.title}>Ton live est terminé</Text>
        <Text style={styles.sub}>Voici le bilan de ton live {game}. Merci d’avoir animé la communauté !</Text>
        <View style={styles.grid}>
          {tiles.map((t) => (
            <View key={t.label} style={styles.tile}>
              <Ionicons name={t.icon} size={20} color={colors.gold} />
              <Text style={styles.value}>{t.value}</Text>
              <Text style={styles.label}>{t.label}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
      <Pressable onPress={onClose} style={{ alignSelf: 'stretch', marginHorizontal: 20 }}>
        <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.btn}>
          <Text style={styles.btnText}>Terminer</Text>
        </LinearGradient>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 200, backgroundColor: 'rgba(6,5,12,0.97)' },
  badge: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(243,210,122,0.12)', alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.white, fontSize: 24, fontWeight: '900', marginTop: 14 },
  sub: { color: colors.textDim, fontSize: 14, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12, marginTop: 22, alignSelf: 'stretch' },
  tile: { width: '48%', paddingVertical: 14, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.25)' },
  value: { color: colors.white, fontSize: 24, fontWeight: '900', marginTop: 6 },
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700', marginTop: 2 },
  btn: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  btnText: { color: '#1D1405', fontSize: 16, fontWeight: '900' },
});
