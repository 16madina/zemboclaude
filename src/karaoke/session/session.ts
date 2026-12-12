import type { BattleState, KaraokeMode, KaraokeRoomConfig, KaraokeSessionState, Performance, PerformanceStatus, QueueEntry, Singer, SongRef, SyncPoint, UsageLogEntry } from '../types';
import { afterTurn, activeIndex, battleReady, closeVote, newBattle, setBattleSong, startBattle, withTally, type Votes } from './battle';
import { isOver, newPerformance, transition } from './performance';
import * as Q from './queue';
import { DEFAULT_SYNC } from './sync';

// L'état d'une salle de karaoké (KaraokeSessionState) et tout ce que l'hôte peut y faire.
// Le téléphone de l'hôte est l'arbitre : il applique ces fonctions (pures) puis publie le résultat ;
// les autres téléphones ne font que le suivre. Un spectateur qui arrive en cours de chanson lit cet état,
// puis se cale sur les repères du chanteur.

export const HISTORY_MAX = 20;

export function newSession(room: string, hostUid: string, config: Pick<KaraokeRoomConfig, 'mode' | 'join'>): KaraokeSessionState {
  return { v: 1, room, mode: config.mode, hostUid, join: config.join, performance: null, queue: [], battle: null, sync: DEFAULT_SYNC, last: null, history: [] };
}

/** Le Duo est préparé mais pas activé : on ne peut pas ouvrir de salle Duo tant que la latence n'est pas résolue */
export const MODE_ENABLED: Record<KaraokeMode, boolean> = { solo: true, party: true, battle: true, duo: false };

// ── file d'attente ──

const withQueue = (s: KaraokeSessionState, queue: QueueEntry[]): KaraokeSessionState => (queue === s.queue ? s : { ...s, queue });

export const askToSing = (s: KaraokeSessionState, who: Singer, song: SongRef, at: number) => {
  // en solo, seul l'hôte chante ; en battle, les chanteurs sont choisis par l'hôte
  if (s.mode === 'solo' || who.uid === s.performance?.singer.uid) return s;
  return withQueue(s, Q.ask(s.queue, who, song, at));
};
export const acceptRequest = (s: KaraokeSessionState, uid: string) => withQueue(s, Q.accept(s.queue, uid));
export const removeFromQueue = (s: KaraokeSessionState, uid: string) => withQueue(s, Q.remove(s.queue, uid));
export const inviteToSing = (s: KaraokeSessionState, who: Singer, at: number, song: SongRef | null = null) => withQueue(s, Q.invite(s.queue, who, at, song));
export const chooseQueueSong = (s: KaraokeSessionState, uid: string, song: SongRef) => withQueue(s, Q.chooseSong(s.queue, uid, song));
export const moveInQueue = (s: KaraokeSessionState, uid: string, dir: -1 | 1) => withQueue(s, Q.move(s.queue, uid, dir));
export const callNext = (s: KaraokeSessionState, uid?: string) => withQueue(s, Q.callNext(s.queue, uid).queue);
export const confirmReady = (s: KaraokeSessionState, uid: string) => withQueue(s, Q.confirmReady(s.queue, uid));

// ── performance ──

/** La scène est libre : pas de performance, ou une performance terminée */
export const stageFree = (s: KaraokeSessionState) => !s.performance || isOver(s.performance.status);

/** Lance une performance (chargement) : le chanteur quitte la file et monte sur scène */
export function startPerformance(s: KaraokeSessionState, id: string, singer: Singer, song: SongRef): KaraokeSessionState {
  if (!stageFree(s)) return s;
  const perf = transition(newPerformance(id, singer, song), 'LOADING');
  return { ...s, performance: perf, queue: Q.remove(s.queue, singer.uid), sync: { ...s.sync, last: null } };
}

/** Fait monter la prochaine personne de la file (celle qui est appelée, sinon la première) */
export function startNextFromQueue(s: KaraokeSessionState, id: string, uid?: string): KaraokeSessionState {
  if (!stageFree(s)) return s;
  const target = uid ? s.queue.find((e) => e.uid === uid) : (s.queue.find((e) => e.status === 'ready') ?? s.queue.find((e) => e.status === 'next') ?? Q.nextUp(s.queue));
  if (!target?.song || target.status === 'requested') return s;
  return startPerformance(s, id, { uid: target.uid, pseudo: target.pseudo }, target.song);
}

/** Change l'état de la performance en cours (les passages interdits sont ignorés) */
export function setPerformanceStatus(
  s: KaraokeSessionState,
  perfId: string,
  to: PerformanceStatus,
  patch: Partial<Pick<Performance, 'startAtMs' | 'error' | 'playedMs'>> = {},
): KaraokeSessionState {
  const p = s.performance;
  if (!p || p.id !== perfId) return s;
  const next = transition(p, to, patch);
  return next === p ? s : { ...s, performance: next };
}

/** Change la chanson avant que la musique ait commencé (retour au chargement) */
export function changeSong(s: KaraokeSessionState, perfId: string, song: SongRef): KaraokeSessionState {
  const p = s.performance;
  if (!p || p.id !== perfId || p.status === 'PLAYING' || p.status === 'PAUSED' || isOver(p.status)) return s;
  return { ...s, performance: { ...p, song, status: 'LOADING', error: null, startAtMs: 0 }, sync: { ...s.sync, last: null } };
}

export function addApplause(s: KaraokeSessionState, n = 1, gifts = 0): KaraokeSessionState {
  const p = s.performance;
  if (!p || isOver(p.status)) return s;
  return { ...s, performance: { ...p, applause: p.applause + n, gifts: p.gifts + gifts } };
}

/** Dernier repère du chanteur, gardé dans l'état pour les spectateurs qui arrivent en cours */
export function withSyncPoint(s: KaraokeSessionState, point: SyncPoint): KaraokeSessionState {
  if (s.sync.last && point.seq <= s.sync.last.seq) return s;
  return { ...s, sync: { ...s.sync, last: point } };
}

export function withLatency(s: KaraokeSessionState, patch: { singerOutputLatencyMs?: number; voiceLagMs?: number }): KaraokeSessionState {
  return { ...s, sync: { ...s.sync, ...patch } };
}

/**
 * Fin d'une performance (terminée ou arrêtée) : elle passe dans « dernière performance » pour l'écran de fin,
 * la chanson entre dans l'historique, et une battle avance d'une étape.
 */
export function finishPerformance(s: KaraokeSessionState, perfId: string, how: 'COMPLETED' | 'CANCELLED', playedMs: number, nowMs: number): KaraokeSessionState {
  const p = s.performance;
  if (!p || p.id !== perfId || isOver(p.status)) return s;
  let done = transition(p, how, { playedMs: Math.max(0, Math.round(playedMs)) });
  // une performance arrêtée avant d'avoir commencé à jouer (chargement, décompte) est simplement annulée
  if (done === p) done = { ...p, status: 'CANCELLED', playedMs: Math.max(0, Math.round(playedMs)) };
  const sung = done.playedMs > 0;
  const history = sung ? [done.song, ...s.history.filter((h) => h.key !== done.song.key)].slice(0, HISTORY_MAX) : s.history;
  const battle = s.battle && activeIndex(s.battle) !== null && s.battle.singers[activeIndex(s.battle)!].uid === done.singer.uid ? afterTurn(s.battle, nowMs) : s.battle;
  return { ...s, performance: null, last: done, history, battle, sync: { ...s.sync, last: null } };
}

/** Ferme l'écran de fin (l'hôte passe à la suite) */
export const clearLast = (s: KaraokeSessionState): KaraokeSessionState => (s.last ? { ...s, last: null } : s);

// ── battle ──

export function openBattle(s: KaraokeSessionState, id: string, a: Singer, b: Singer): KaraokeSessionState {
  if (s.mode !== 'battle' || !stageFree(s) || a.uid === b.uid) return s;
  return { ...s, battle: newBattle(id, a, b), last: null };
}
/** Remplace la battle ; rend le même état si rien ne change */
const withBattle = (s: KaraokeSessionState, f: (b: BattleState) => BattleState): KaraokeSessionState => {
  if (!s.battle) return s;
  const b = f(s.battle);
  return b === s.battle ? s : { ...s, battle: b };
};
export const pickBattleSong = (s: KaraokeSessionState, uid: string, song: SongRef) => withBattle(s, (b) => setBattleSong(b, uid, song));

/** Lance la prestation du chanteur dont c'est le tour */
export function startBattleTurn(s: KaraokeSessionState, perfId: string): KaraokeSessionState {
  if (!s.battle || !stageFree(s)) return s;
  const b = s.battle.phase === 'setup' ? (battleReady(s.battle) ? startBattle(s.battle) : s.battle) : s.battle;
  const i = activeIndex(b);
  if (i === null || !b.songs[i]) return s;
  return startPerformance({ ...s, battle: b, last: null }, perfId, b.singers[i], b.songs[i]!);
}
export const updateTally = (s: KaraokeSessionState, votes: Votes) => withBattle(s, (b) => withTally(b, votes));
export const endVote = (s: KaraokeSessionState, votes: Votes) => withBattle(s, (b) => closeVote(b, votes));
export const closeBattle = (s: KaraokeSessionState): KaraokeSessionState => (s.battle ? { ...s, battle: null } : s);

/** Qui a le micro ouvert pour la performance : le chanteur en cours, et lui seul */
export function activeSingerUid(s: KaraokeSessionState | null): string | null {
  const p = s?.performance;
  return p && !isOver(p.status) ? p.singer.uid : null;
}

/** Les personnes à montrer sur scène (en battle : les deux chanteurs, même quand un seul chante) */
export function onStageUids(s: KaraokeSessionState | null): string[] {
  if (!s) return [];
  const b: BattleState | null = s.battle;
  if (b && b.phase !== 'result') return [b.singers[0].uid, b.singers[1].uid];
  const p = s.performance;
  return p && !isOver(p.status) ? [p.singer.uid] : [];
}

// ── journal d'utilisation ──

/** Une ligne du journal pour les rapports de redevances (écrite à la fin de chaque performance qui a joué de la musique) */
export function usageEntry(
  s: KaraokeSessionState,
  p: Performance,
  ctx: { startedAtMs: number; territory: string; peakViewers: number },
): UsageLogEntry | null {
  if (p.playedMs <= 0) return null;
  return {
    song: p.song,
    provider: p.song.provider,
    room: s.room,
    performanceId: p.id,
    singerUid: p.singer.uid,
    startedAtMs: ctx.startedAtMs,
    playedMs: p.playedMs,
    territory: ctx.territory,
    peakViewers: ctx.peakViewers,
    mode: s.mode,
    completed: p.status === 'COMPLETED',
  };
}
