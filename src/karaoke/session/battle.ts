import type { BattleState, Singer, SongRef } from '../types';

// Battle : deux chanteurs passent l'un après l'autre, puis le public vote. Fonctions pures.
// Le vote est indépendant des cadeaux : une voix par compte, modifiable jusqu'à la fin du chrono,
// et les deux chanteurs ne votent pas.

/** Durée du vote après la deuxième prestation */
export const VOTE_MS = 30_000;

export type Votes = Record<string, 0 | 1>;

export function newBattle(id: string, a: Singer, b: Singer): BattleState {
  return { id, phase: 'setup', singers: [a, b], songs: [null, null], voteEndsAtMs: 0, tally: [0, 0], winner: null };
}

export function setBattleSong(b: BattleState, uid: string, song: SongRef): BattleState {
  if (b.phase !== 'setup') return b;
  const i = b.singers.findIndex((s) => s.uid === uid);
  if (i < 0) return b;
  const songs: BattleState['songs'] = [b.songs[0], b.songs[1]];
  songs[i] = song;
  return { ...b, songs };
}

/** Les deux chanteurs ont choisi leur chanson */
export const battleReady = (b: BattleState) => b.phase === 'setup' && !!b.songs[0] && !!b.songs[1];

/** Le chanteur dont c'est le tour (0 ou 1), ou null hors prestation */
export function activeIndex(b: BattleState | null): 0 | 1 | null {
  return b?.phase === 'first' ? 0 : b?.phase === 'second' ? 1 : null;
}

/** Lance la première prestation */
export function startBattle(b: BattleState): BattleState {
  return battleReady(b) ? { ...b, phase: 'first' } : b;
}

/** Une prestation vient de se terminer : place au deuxième chanteur, puis au vote */
export function afterTurn(b: BattleState, nowMs: number): BattleState {
  if (b.phase === 'first') return { ...b, phase: 'second' };
  if (b.phase === 'second') return { ...b, phase: 'voting', voteEndsAtMs: nowMs + VOTE_MS, tally: [0, 0], winner: null };
  return b;
}

/** Un vote est-il recevable ? */
export function canVote(b: BattleState | null, uid: string, nowMs: number): boolean {
  if (!b || b.phase !== 'voting' || !uid) return false;
  if (nowMs > b.voteEndsAtMs) return false;
  return !b.singers.some((s) => s.uid === uid);
}

/** Enregistre (ou change) la voix d'un spectateur ; un vote irrecevable est ignoré */
export function castVote(votes: Votes, b: BattleState | null, uid: string, choice: 0 | 1, nowMs: number): Votes {
  if (!canVote(b, uid, nowMs) || (choice !== 0 && choice !== 1)) return votes;
  if (votes[uid] === choice) return votes;
  return { ...votes, [uid]: choice };
}

export function tallyOf(votes: Votes): [number, number] {
  let a = 0;
  let b = 0;
  for (const v of Object.values(votes)) {
    if (v === 0) a += 1;
    else b += 1;
  }
  return [a, b];
}

/** L'hôte met à jour le compteur affiché pendant le vote */
export function withTally(b: BattleState, votes: Votes): BattleState {
  if (b.phase !== 'voting') return b;
  const t = tallyOf(votes);
  return t[0] === b.tally[0] && t[1] === b.tally[1] ? b : { ...b, tally: t };
}

/** Fin du chrono : le gagnant est celui qui a le plus de voix (égalité possible) */
export function closeVote(b: BattleState, votes: Votes): BattleState {
  if (b.phase !== 'voting') return b;
  const t = tallyOf(votes);
  return { ...b, phase: 'result', tally: t, winner: t[0] === t[1] ? 'tie' : t[0] > t[1] ? 0 : 1 };
}

/** Secondes restantes pour voter */
export const voteSecondsLeft = (b: BattleState, nowMs: number) => (b.phase === 'voting' ? Math.max(0, Math.ceil((b.voteEndsAtMs - nowMs) / 1000)) : 0);
