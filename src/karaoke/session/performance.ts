import type { Performance, PerformanceStatus, Singer, SongAvailability, SongRef } from '../types';

// Les états d'une performance et les passages autorisés de l'un à l'autre.
//
//   WAITING → LOADING → READY → COUNTDOWN → PLAYING ⇄ PAUSED → COMPLETED
//   à tout moment avant la fin : CANCELLED (arrêt voulu) ou ERROR (panne) ; après ERROR on peut recharger.

export const COUNTDOWN_MS = 3000;

const NEXT: Record<PerformanceStatus, PerformanceStatus[]> = {
  WAITING: ['LOADING', 'CANCELLED'],
  LOADING: ['READY', 'ERROR', 'CANCELLED'],
  READY: ['COUNTDOWN', 'ERROR', 'CANCELLED'],
  COUNTDOWN: ['PLAYING', 'ERROR', 'CANCELLED'],
  PLAYING: ['PAUSED', 'COMPLETED', 'ERROR', 'CANCELLED'],
  PAUSED: ['PLAYING', 'COMPLETED', 'ERROR', 'CANCELLED'],
  ERROR: ['LOADING', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const canTransition = (from: PerformanceStatus, to: PerformanceStatus) => NEXT[from].includes(to);

/** La performance est finie (bien ou mal) : la scène est libre */
export const isOver = (s: PerformanceStatus) => s === 'COMPLETED' || s === 'CANCELLED';
/** La musique est lancée ou sur le point de l'être : le micro du chanteur est ouvert */
export const isLive = (s: PerformanceStatus) => s === 'COUNTDOWN' || s === 'PLAYING' || s === 'PAUSED';

export function newPerformance(id: string, singer: Singer, song: SongRef): Performance {
  return { id, singer, partner: null, song, status: 'WAITING', startAtMs: 0, error: null, applause: 0, gifts: 0, playedMs: 0 };
}

/**
 * Passe à un autre état si c'est permis ; sinon la performance est rendue telle quelle (un message en retard
 * d'un téléphone ne peut pas faire revenir une performance terminée en arrière).
 */
export function transition(p: Performance, to: PerformanceStatus, patch: Partial<Pick<Performance, 'startAtMs' | 'error' | 'playedMs'>> = {}): Performance {
  if (p.status === to) return Object.keys(patch).length ? { ...p, ...patch } : p;
  if (!canTransition(p.status, to)) return p;
  return { ...p, ...patch, status: to, error: to === 'ERROR' ? (patch.error ?? 'Un problème est survenu.') : to === 'LOADING' ? null : (patch.error ?? p.error ?? null) };
}

export type PreflightInput = {
  /** disponibilité et autorisations du fournisseur pour un live public */
  availability: SongAvailability;
  /** le micro est autorisé sur ce téléphone */
  micGranted: boolean;
  /** la musique est chargée dans le lecteur */
  audioLoaded: boolean;
  /** les paroles sont chargées (vrai aussi quand la chanson n'en a pas) */
  lyricsLoaded: boolean;
  /** le chanteur est bien dans la salle vidéo, prêt à envoyer sa voix */
  streamReady: boolean;
};

/** Vérifications avant le décompte : renvoie le premier problème, dans l'ordre où il faut le régler */
export function preflight(i: PreflightInput): { ok: true } | { ok: false; message: string } {
  if (!i.availability.available) return { ok: false, message: i.availability.message };
  if (!i.micGranted) return { ok: false, message: 'Autorise le micro pour chanter.' };
  if (!i.audioLoaded) return { ok: false, message: 'La musique n’a pas pu être chargée.' };
  if (!i.lyricsLoaded) return { ok: false, message: 'Les paroles n’ont pas pu être chargées.' };
  if (!i.streamReady) return { ok: false, message: 'La connexion au live n’est pas prête.' };
  return { ok: true };
}

/** Chiffre du décompte à afficher (3, 2, 1) pour une position négative avant le début ; null hors décompte */
export function countdownDigit(positionMs: number): number | null {
  if (positionMs >= 0 || positionMs < -COUNTDOWN_MS - 500) return null;
  return Math.min(3, Math.ceil(-positionMs / 1000));
}
