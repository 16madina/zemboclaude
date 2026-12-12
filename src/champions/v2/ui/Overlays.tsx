// Les annonces de l'émission : barre de manche, présentation d'une manche, bilan de fin de manche, champion, accueil.

import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { goldGradient } from '../../../theme';
import { GOLD } from '../../Studio';
import { ROUND_NAMES, type Match, type RoundNo } from '../match';
import type { MatchRules } from '../rules';
import type { Rect } from './layouts';

const ROUND_ICON: Record<RoundNo, keyof typeof Ionicons.glyphMap> = { 1: 'flash', 2: 'list', 3: 'search' };
const roundRules = (round: RoundNo, r: MatchRules) =>
  round === 1
    ? `Buzzez dès que vous savez, même pendant la lecture. 1 point par bonne réponse : les ${r.buzz.qualify} premiers à ${r.buzz.target} points sont qualifiés.`
    : round === 2
      ? `Le 1er de la manche choisit son thème parmi ${r.serie.themes}, le 2e parmi ceux qui restent, le dernier prend le dernier. Puis chacun son tour, ${r.serie.seconds} secondes pour répondre au maximum de questions. Les ${r.serie.qualify} meilleurs vont en finale.`
      : `Une définition se lit en ${r.duel.zones.reduce((a, b) => a + b, 0)} s : ${r.duel.points.join(', ')} points selon le moment. La main alterne ; seul celui qui l’a peut buzzer. Une erreur bloque pour la définition. Premier à ${r.duel.target} points : champion !`;

/** « Manche 1/3 · ⚡ Le Grand Buzz » sous le titre */
export function RoundBar({ rect, round, tiebreak, sub }: { rect: Rect; round: RoundNo; tiebreak?: boolean; sub?: string }) {
  return (
    <View style={[styles.abs, rect, styles.bar]} pointerEvents="none">
      <LinearGradient colors={goldGradient} style={styles.barRound}>
        <Text style={styles.barRoundText}>Manche {round} / 3</Text>
      </LinearGradient>
      <View style={styles.barName}>
        <Ionicons name={ROUND_ICON[round]} size={16} color={GOLD} />
        <View>
          <Text style={styles.barNameText} numberOfLines={1}>
            {tiebreak ? 'Départage' : ROUND_NAMES[round]}
          </Text>
          {!!sub && <Text style={styles.barSub}>{sub}</Text>}
        </View>
      </View>
    </View>
  );
}

/** Présentation d'une manche (pendant que l'animateur l'annonce) */
export function RoundIntro({ round, rules, players, nameOf }: { round: RoundNo; rules: MatchRules; players: string[]; nameOf: (id: string) => string }) {
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, friction: 6, useNativeDriver: true }).start();
  }, [round, pop]);
  return (
    <View style={[StyleSheet.absoluteFill, styles.center, { zIndex: 50 }]} pointerEvents="none">
      <Animated.View style={[styles.card, { opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }]}>
        <Text style={styles.kicker}>MANCHE {round} / 3</Text>
        <View style={styles.titleRow}>
          <Ionicons name={ROUND_ICON[round]} size={26} color={GOLD} />
          <Text style={styles.title}>{ROUND_NAMES[round]}</Text>
        </View>
        <Text style={styles.rules}>{roundRules(round, rules)}</Text>
        <Text style={styles.players}>{players.map(nameOf).join(' · ')}</Text>
      </Animated.View>
    </View>
  );
}

/** Fin de manche : les qualifiés, et le candidat qui rejoint les spectateurs */
export function RoundEndPanel({ m, nameOf }: { m: Match; nameOf: (id: string) => string }) {
  const p = m.play;
  const score = (id: string) => (p ? (p.scores[id] ?? 0) : 0);
  return (
    <View style={[StyleSheet.absoluteFill, styles.center, { zIndex: 50 }]} pointerEvents="none">
      <View style={styles.card}>
        <Text style={styles.kicker}>FIN DE LA MANCHE {m.round}</Text>
        <Text style={styles.title}>{m.round === 2 ? 'Les finalistes' : 'Les qualifiés'}</Text>
        {m.players.map((id, i) => (
          <View key={id} style={styles.rankRow}>
            <Text style={styles.rankN}>{i + 1}</Text>
            <Text style={styles.rankName}>{nameOf(id)}</Text>
            <Text style={styles.rankPts}>{score(id)} {score(id) > 1 ? 'pts' : 'pt'}</Text>
            <Ionicons name="checkmark-circle" size={18} color="#3BE07A" />
          </View>
        ))}
        {m.justOut.map((id) => (
          <View key={id} style={styles.rankRow}>
            <Text style={styles.rankN}>–</Text>
            <Text style={[styles.rankName, styles.outName]}>{nameOf(id)}</Text>
            <Text style={[styles.rankPts, { color: 'rgba(255,255,255,0.5)' }]}>{score(id)} {score(id) > 1 ? 'pts' : 'pt'}</Text>
            <Ionicons name="exit-outline" size={18} color="#F7A49B" />
          </View>
        ))}
        {m.justOut.length > 0 && <Text style={styles.note}>{m.justOut.map(nameOf).join(', ')} rejoint les spectateurs. Merci !</Text>}
      </View>
    </View>
  );
}

/** Le champion : couronne, confettis, son nom, ses victoires consécutives */
export function ChampionOverlay({
  m,
  nameOf,
  isHost,
  onNew,
  onEnd,
}: {
  m: Match;
  nameOf: (id: string) => string;
  isHost: boolean;
  onNew: () => void;
  onEnd: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const fall = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, friction: 5, useNativeDriver: true }).start();
    const loop = Animated.loop(Animated.timing(fall, { toValue: 1, duration: 3600, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [fall, pop]);
  const bits = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => ({
        x: (i * 97) % Math.max(1, width),
        d: ((i * 37) % 100) / 100,
        s: 6 + ((i * 13) % 8),
        r: (i * 53) % 360,
        c: i % 3 === 0 ? '#FFFFFF' : i % 2 ? GOLD : '#E9B949',
      })),
    [width],
  );
  const champ = m.champion;
  const p = m.play;
  const loser = m.justOut[0];
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 60 }]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(3,4,18,0.72)' }]} />
      {bits.map((b, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: b.x,
            top: -20,
            width: b.s,
            height: b.s * 0.5,
            backgroundColor: b.c,
            transform: [
              { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [-40 - b.d * height, height * 1.1 - b.d * height] }) },
              { rotate: `${b.r}deg` },
            ],
          }}
        />
      ))}
      <Animated.View style={[styles.champ, { transform: [{ scale: pop }] }]}>
        <MaterialCommunityIcons name="crown" size={70} color={GOLD} />
        <Text style={styles.kicker}>CHAMPION ZEMBO</Text>
        <Text style={styles.champName}>{champ ? nameOf(champ) : '—'}</Text>
        {p && champ && <Text style={styles.champPts}>{p.scores[champ] ?? 0} points en finale</Text>}
        {m.streak > 0 && (
          <View style={styles.streak}>
            <Ionicons name="flame" size={16} color="#1D1405" />
            <Text style={styles.streakText}>{m.streak > 1 ? `${m.streak} victoires d’affilée` : '1re victoire'}</Text>
          </View>
        )}
        {loser && p && (
          <View style={styles.rankRow}>
            <Text style={styles.rankN}>2</Text>
            <Text style={styles.rankName}>{nameOf(loser)}</Text>
            <Text style={styles.rankPts}>{p.scores[loser] ?? 0} {(p.scores[loser] ?? 0) > 1 ? 'pts' : 'pt'}</Text>
          </View>
        )}
        {isHost && (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16, alignSelf: 'stretch' }}>
            <Pressable onPress={onEnd} style={styles.ghost}>
              <Text style={styles.ghostText}>Terminer</Text>
            </Pressable>
            <Pressable onPress={onNew} style={{ flex: 1 }}>
              <LinearGradient colors={goldGradient} style={styles.btn}>
                <Text style={styles.btnText}>Nouvelle partie</Text>
              </LinearGradient>
            </Pressable>
          </View>
        )}
        {isHost && <Text style={styles.note}>Le champion garde sa place : choisis 3 nouveaux candidats.</Text>}
      </Animated.View>
    </View>
  );
}

/** Avant la partie */
export function Lobby({
  rect,
  title,
  text,
  action,
  onAction,
  secondary,
  onSecondary,
  inWall,
}: {
  rect: Rect;
  /** posé dans le grand écran du fond (comme la question) : pas de cadre, le mur se voit derrière */
  inWall?: boolean;
  title: string;
  text: string;
  action?: string;
  onAction?: () => void;
  secondary?: string;
  onSecondary?: () => void;
}) {
  return (
    <View style={[styles.abs, rect, styles.lobby, inWall && styles.lobbyWall]}>
      <Text style={styles.lobbyTitle}>{title}</Text>
      <Text style={styles.lobbyText}>{text}</Text>
      {(action || secondary) && (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          {!!secondary && (
            <Pressable onPress={onSecondary} style={styles.ghost}>
              <Text style={styles.ghostText}>{secondary}</Text>
            </Pressable>
          )}
          {!!action && (
            <Pressable onPress={onAction} style={{ flex: 1 }}>
              <LinearGradient colors={goldGradient} style={styles.btn}>
                <Text style={styles.btnText}>{action}</Text>
              </LinearGradient>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  center: { alignItems: 'center', justifyContent: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', zIndex: 21 },
  barRound: { height: 32, paddingHorizontal: 14, borderRadius: 16, justifyContent: 'center', zIndex: 2, borderWidth: 1.5, borderColor: '#FFF3C4' },
  barRoundText: { color: '#1D1405', fontSize: 15, fontWeight: '900', fontStyle: 'italic' },
  barName: {
    flex: 1,
    height: 32,
    marginLeft: -14,
    paddingLeft: 22,
    paddingRight: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(8,12,48,0.92)',
    borderWidth: 1.5,
    borderColor: 'rgba(243,210,122,0.8)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  barNameText: { color: '#fff', fontSize: 15, fontWeight: '900', fontStyle: 'italic' },
  barSub: { color: 'rgba(255,255,255,0.7)', fontSize: 9.5, fontWeight: '700', marginTop: -2 },
  card: {
    width: '86%',
    padding: 20,
    borderRadius: 24,
    backgroundColor: 'rgba(8,10,40,0.94)',
    borderWidth: 2,
    borderColor: GOLD,
    alignItems: 'center',
    gap: 6,
    shadowColor: GOLD,
    shadowOpacity: 0.7,
    shadowRadius: 20,
  },
  kicker: { color: GOLD, fontSize: 13, fontWeight: '900', letterSpacing: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: '#fff', fontSize: 26, fontWeight: '900', fontStyle: 'italic', textAlign: 'center' },
  rules: { color: 'rgba(255,255,255,0.85)', fontSize: 14, textAlign: 'center', lineHeight: 20, marginTop: 4 },
  players: { color: GOLD, fontSize: 14, fontWeight: '800', marginTop: 6, textAlign: 'center' },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5, alignSelf: 'stretch' },
  rankN: { width: 22, color: GOLD, fontSize: 15, fontWeight: '900', textAlign: 'center' },
  rankName: { flex: 1, color: '#fff', fontSize: 16, fontWeight: '800' },
  outName: { color: 'rgba(255,255,255,0.5)', textDecorationLine: 'line-through' },
  rankPts: { color: GOLD, fontSize: 14, fontWeight: '900' },
  note: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5, textAlign: 'center', marginTop: 6 },
  champ: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: '16%',
    alignItems: 'center',
    padding: 22,
    borderRadius: 26,
    backgroundColor: 'rgba(8,10,40,0.94)',
    borderWidth: 2,
    borderColor: GOLD,
  },
  champName: { color: '#fff', fontSize: 34, fontWeight: '900', marginTop: 2 },
  champPts: { color: 'rgba(255,255,255,0.8)', fontSize: 15, fontWeight: '800' },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: GOLD,
  },
  streakText: { color: '#1D1405', fontSize: 14, fontWeight: '900' },
  ghost: {
    height: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(243,210,122,0.6)',
  },
  ghostText: { color: GOLD, fontSize: 14, fontWeight: '900' },
  btn: { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#1D1405', fontSize: 16, fontWeight: '900' },
  lobby: {
    padding: 14,
    borderRadius: 22,
    backgroundColor: 'rgba(8,10,40,0.92)',
    borderWidth: 1.5,
    borderColor: 'rgba(243,210,122,0.7)',
    zIndex: 30,
  },
  lobbyWall: { justifyContent: 'center', borderWidth: 0, borderRadius: 14, backgroundColor: 'rgba(4,6,34,0.55)', paddingHorizontal: 16 },
  lobbyTitle: { color: GOLD, fontSize: 20, fontWeight: '900', textAlign: 'center' },
  lobbyText: { color: 'rgba(255,255,255,0.82)', fontSize: 13.5, textAlign: 'center', marginTop: 6, lineHeight: 19 },
});
