import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { sendMove } from './gameSync';

// Un joueur sur scène s'absente (appel, mise à jour, réseau coupé) dans Lettres d'Or ou Mot d'Or :
// - son téléphone prévient l'hôte dès que l'app passe en arrière-plan, et à son retour ;
// - l'hôte voit aussi s'il a quitté la salle vidéo (app fermée, plus de réseau) ;
// - sa case devient grise « Absent » chez tout le monde, son tour passe sans faire attendre les autres ;
// - il garde sa place 2 minutes ; après, il descend et la partie continue sans lui ;
// - s'il rouvre Zembo à temps, l'app lui propose de revenir dans le live.

/** Combien de temps un joueur absent garde sa place */
export const AWAY_KEEP_MS = 120_000;
const SEAT_KEY = 'zembo.mySeat';

export type MySeat = { room: string; at: number };

/** Côté joueur sur scène : prévient l'hôte quand je quitte l'app et quand je reviens */
export function useAwaySignal(room: string | null, onStage: boolean) {
  useEffect(() => {
    if (!room || !onStage) return;
    let away = false;
    let soon: ReturnType<typeof setTimeout> | null = null;
    const tell = (a: boolean) => {
      if (a === away) return;
      away = a;
      sendMove(room, { away: a, seq: Date.now() }).catch(() => {});
    };
    // je suis sur scène : si l'app se ferme, je pourrai revenir (voir lastSeat)
    const remember = () => void AsyncStorage.setItem(SEAT_KEY, JSON.stringify({ room, at: Date.now() } satisfies MySeat)).catch(() => {});
    remember();
    // je suis (re)venu : si l'hôte me croyait absent, il sait que je suis là
    sendMove(room, { away: false, seq: Date.now() }).catch(() => {});
    const keep = setInterval(remember, 20_000);
    const sub = AppState.addEventListener('change', (s) => {
      if (soon) clearTimeout(soon);
      soon = null;
      if (s === 'active') return tell(false);
      remember();
      // « inactive » : un appel qui sonne, le centre de contrôle… on attend un peu avant de dire « absent »
      if (s === 'background') tell(true);
      else soon = setTimeout(() => tell(true), 4000);
    });
    return () => {
      sub.remove();
      clearInterval(keep);
      if (soon) clearTimeout(soon);
    };
  }, [room, onStage]);
}

/** J'ai quitté la partie normalement : plus rien à reprendre */
export const forgetSeat = () => void AsyncStorage.removeItem(SEAT_KEY).catch(() => {});

/** La place que j'avais sur scène avant que l'app se ferme (si c'était il y a moins de 2 minutes) */
export async function lastSeat(): Promise<MySeat | null> {
  try {
    const raw = await AsyncStorage.getItem(SEAT_KEY);
    const s = raw ? (JSON.parse(raw) as MySeat) : null;
    if (!s?.room || Date.now() - s.at > AWAY_KEEP_MS) return null;
    return s;
  } catch {
    return null;
  }
}

type Who = { id: string; name: string; real?: boolean; me?: boolean };

/**
 * Côté hôte : qui est absent en ce moment, depuis quand (heure de l'hôte).
 * present(id) : la personne est-elle dans la salle vidéo (null : pas de vidéo, on se fie à son téléphone).
 */
export function useAbsences({
  active,
  players,
  present,
  onAway,
  onBack,
  onGone,
}: {
  active: boolean;
  players: Who[];
  present: ((id: string) => boolean) | null;
  onAway: (p: Who) => void;
  onBack: (p: Who) => void;
  onGone: (p: Who) => void;
}) {
  const [away, setAway] = useState<Record<string, number>>({});
  const flags = useRef<Record<string, boolean>>({});
  const seen = useRef(new Set<string>());
  const gone = useRef(new Set<string>());
  const [pokeN, poke] = useState(0);
  const cb = useRef({ players, present, onAway, onBack, onGone });
  cb.current = { players, present, onAway, onBack, onGone };

  const awayRef = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!active) {
      awayRef.current = {};
      setAway({});
      return;
    }
    const check = () => {
      const { players: ps, present: here } = cb.current;
      const now = Date.now();
      const prev = awayRef.current;
      const next: Record<string, number> = {};
      for (const p of ps) {
        if (!p.real || p.me) continue;
        // la salle vidéo ne compte qu'une fois la personne vue dedans (sinon : pas encore connectée)
        let out = !!flags.current[p.id];
        if (here) {
          if (here(p.id)) seen.current.add(p.id);
          else if (seen.current.has(p.id)) out = true;
        }
        if (!out) {
          if (prev[p.id]) cb.current.onBack(p);
          gone.current.delete(p.id);
          continue;
        }
        next[p.id] = prev[p.id] ?? now;
        if (!prev[p.id]) cb.current.onAway(p);
        if (now - next[p.id] >= AWAY_KEEP_MS && !gone.current.has(p.id)) {
          gone.current.add(p.id);
          cb.current.onGone(p);
        }
      }
      const same = Object.keys(next).length === Object.keys(prev).length && Object.keys(next).every((k) => prev[k] === next[k]);
      if (same) return;
      awayRef.current = next;
      setAway(next);
    };
    check();
    const t = setInterval(check, 1000);
    return () => clearInterval(t);
  }, [active, pokeN]);

  /** Le téléphone du joueur a prévenu : il part (true) ou il revient (false) */
  const flag = (id: string, isAway: boolean) => {
    flags.current[id] = isAway;
    // un joueur qui revient par le téléphone est forcément là : on oublie l'ancien état vidéo
    if (!isAway) seen.current.delete(id);
    poke((x) => x + 1);
  };

  return { away, flag };
}

/** Les absents, à publier dans l'état de la partie : depuis combien de temps (ms) au moment de l'envoi */
export const awayForShare = (away: Record<string, number>, now = Date.now()) =>
  Object.fromEntries(Object.entries(away).map(([k, since]) => [k, Math.max(0, now - since)]));

/** Chez un joueur : à partir de l'état reçu, quand la place sera perdue (sur MON horloge) */
export const awayEndsFromShare = (shared: Record<string, number> | undefined, receivedAt: number) =>
  Object.fromEntries(Object.entries(shared ?? {}).map(([k, ago]) => [k, receivedAt + AWAY_KEEP_MS - ago]));

/** Chez l'hôte : quand la place sera perdue */
export const awayEndsLocal = (away: Record<string, number>) => Object.fromEntries(Object.entries(away).map(([k, since]) => [k, since + AWAY_KEEP_MS]));

/** Sur la case d'un joueur absent : grisé, « Absent », et le temps qu'il lui reste pour revenir */
export function AwayBadge({ endsAt, compact }: { endsAt: number; compact?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, '0');
  // compact : petite bulle ronde (Zembo Table) : « Absent » et le temps restant, centrés
  if (compact) {
    return (
      <View style={[styles.shade, styles.compact]} pointerEvents="none">
        <Ionicons name="call" size={14} color="#fff" />
        <Text style={styles.compactTitle}>Absent</Text>
        <Text style={styles.compactSub}>{left > 0 ? `${mm}:${ss}` : '—'}</Text>
      </View>
    );
  }
  return (
    <View style={styles.shade} pointerEvents="none">
      <Ionicons name="call" size={22} color="#fff" />
      <Text style={styles.title}>Absent</Text>
      <Text style={styles.sub} numberOfLines={2}>
        {left > 0 ? `De retour bientôt\n${mm}:${ss}` : 'Place perdue'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  shade: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(20,18,40,0.78)',
    alignItems: 'center',
    // en haut de la case : le nom du joueur reste lisible en bas
    justifyContent: 'flex-start',
    paddingTop: 14,
    paddingHorizontal: 4,
  },
  title: { color: '#fff', fontSize: 14, fontWeight: '900', marginTop: 4 },
  compact: { justifyContent: 'center', paddingTop: 0 },
  compactTitle: { color: '#fff', fontSize: 11, fontWeight: '900', marginTop: 1 },
  compactSub: { color: 'rgba(255,255,255,0.9)', fontSize: 10.5, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '700', textAlign: 'center', marginTop: 2 },
});
