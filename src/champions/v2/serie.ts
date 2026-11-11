// Manche 2 — LA SÉRIE D'OR.
//
// Chaque candidat joue à son tour, seul, sans buzzer. Son chronomètre (40 s) part à la première question.
// L'animateur enchaîne des questions courtes : bonne réponse +1, mauvaise 0, « Je passe » 0 ; on passe tout de suite à la suivante.
// À zéro seconde la série s'arrête, le score est enregistré, le candidat suivant est appelé.
// Les deux meilleurs scores sont qualifiés ; égalité à la limite → départage.

import type { Question } from '../questionBank';
import { cut, type PublicQ } from './common';

export type SerieVerdict = 'ok' | 'no' | 'pass';

export type SerieState = {
  kind: 'serie';
  /** ready : le candidat est appelé, chrono pas encore lancé ; running : série en cours ; turnEnd : série terminée */
  phase: 'ready' | 'running' | 'turnEnd' | 'done';
  players: string[];
  /** ordre de passage */
  order: string[];
  turn: number;
  slots: number;
  seconds: number;
  scores: Record<string, number>;
  /** les réponses de chaque candidat, dans l'ordre (✓ / ✗ / passe) */
  history: Record<string, SerieVerdict[]>;
  /** fin du chronomètre du candidat en jeu (0 tant que la série n'a pas commencé) */
  endsAt: number;
  qNo: number;
  q: PublicQ | null;
  /** heure d'affichage de la question en cours */
  qAt: number;
  /** la dernière réponse (pour l'animateur et l'écran) */
  last: { uid: string; verdict: SerieVerdict; answer: string; given?: string } | null;
  qualified: string[];
  tie: { players: string[]; slots: number } | null;
};

export function newSerie(order: string[], slots: number, seconds: number): SerieState {
  return {
    kind: 'serie',
    phase: 'ready',
    players: [...order],
    order: [...order],
    turn: 0,
    slots,
    seconds,
    scores: Object.fromEntries(order.map((p) => [p, 0])),
    history: Object.fromEntries(order.map((p) => [p, []])),
    endsAt: 0,
    qNo: 0,
    q: null,
    qAt: 0,
    last: null,
    qualified: [],
    tie: null,
  };
}

/** Le candidat dont c'est le tour */
export const serieCurrent = (s: SerieState) => s.order[s.turn] ?? null;

const pub = (q: Question): PublicQ => ({ id: q.id, text: q.text, kind: 'oral', category: q.category });

/** Première question : le chronomètre part */
export function serieStart(s: SerieState, q: Question, now: number): SerieState {
  if (s.phase !== 'ready' || !serieCurrent(s)) return s;
  return { ...s, phase: 'running', endsAt: now + s.seconds * 1000, qNo: 1, q: pub(q), qAt: now, last: null };
}

/** Temps restant (ms) */
export const serieLeft = (s: SerieState, now: number) => (s.phase === 'running' ? Math.max(0, s.endsAt - now) : s.phase === 'ready' ? s.seconds * 1000 : 0);

/**
 * Réponse du candidat à la question en cours (verdict du moteur, ou « Je passe ») ; `next` : la question suivante.
 * Sans question suivante, ou si le temps est écoulé, la série s'arrête.
 */
export function serieAnswer(s: SerieState, verdict: SerieVerdict, q: Pick<Question, 'answer'>, next: Question | null, now: number, given?: string): SerieState {
  const uid = serieCurrent(s);
  if (s.phase !== 'running' || !uid) return s;
  const scored: SerieState = {
    ...s,
    scores: { ...s.scores, [uid]: (s.scores[uid] ?? 0) + (verdict === 'ok' ? 1 : 0) },
    history: { ...s.history, [uid]: [...(s.history[uid] ?? []), verdict] },
    last: { uid, verdict, answer: q.answer, given },
  };
  if (!next || now >= s.endsAt) return { ...scored, phase: 'turnEnd', q: null };
  return { ...scored, q: pub(next), qNo: s.qNo + 1, qAt: now };
}

/** La question en cours est restée sans réponse trop longtemps : on la passe (l'appelant fournit la suivante) */
export const serieQuestionExpired = (s: SerieState, perQuestionSec: number, now: number) => s.phase === 'running' && now - s.qAt >= perQuestionSec * 1000;

/** Le temps passe : à zéro seconde, la série s'arrête (la question en cours ne compte pas) */
export function serieTick(s: SerieState, now: number): SerieState {
  if (s.phase === 'running' && now >= s.endsAt) return { ...s, phase: 'turnEnd', q: null };
  return s;
}

/** Candidat suivant ; après le dernier, qualification au classement (égalité → `tie`) */
export function serieNextTurn(s: SerieState): SerieState {
  if (s.phase !== 'turnEnd' && s.phase !== 'ready') return s;
  if (s.turn + 1 < s.order.length) return { ...s, phase: 'ready', turn: s.turn + 1, endsAt: 0, qNo: 0, q: null, qAt: 0, last: null };
  const c = cut(s.players, s.scores, s.slots);
  return { ...s, phase: 'done', q: null, endsAt: 0, qualified: c.qualified, tie: c.tie };
}

/** Un candidat quitte la manche : s'il jouait, sa série s'arrête ; il ne peut plus être qualifié */
export function serieDrop(s: SerieState, uid: string): SerieState {
  if (!s.players.includes(uid)) return s;
  const playing = serieCurrent(s) === uid;
  const idx = s.order.indexOf(uid);
  const order = s.order.filter((p) => p !== uid);
  const players = s.players.filter((p) => p !== uid);
  if (playing) {
    const next: SerieState = { ...s, order, players, endsAt: 0, qNo: 0, q: null, qAt: 0, last: null };
    // c'était le dernier à jouer : la manche se termine ; sinon le suivant (même position) est appelé
    if (s.turn >= order.length) return serieNextTurn({ ...next, phase: 'turnEnd', turn: order.length - 1 });
    return { ...next, phase: 'ready' };
  }
  return { ...s, order, players, turn: idx >= 0 && idx < s.turn ? s.turn - 1 : s.turn };
}

/** Pause : le chronomètre s'arrête (les heures sont décalées de la durée de la pause) */
export const serieShift = (s: SerieState, d: number): SerieState => ({ ...s, endsAt: s.endsAt ? s.endsAt + d : 0, qAt: s.qAt ? s.qAt + d : 0 });
