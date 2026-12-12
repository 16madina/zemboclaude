// Manche 2 — LA SÉRIE D'OR.
//
// 1. Le choix des thèmes : trois thèmes tirés au hasard. Le meilleur de la manche précédente choisit le sien
//    parmi les trois, le deuxième parmi les deux qui restent, le dernier prend celui qui reste.
// 2. Chaque candidat joue à son tour, seul, sans buzzer, sur SON thème. Son chronomètre (40 s) part à la première question.
//    Il doit répondre à chaque question : bonne réponse +1, mauvaise 0, puis la suivante tout de suite.
//    Pas de « Je passe », pas de limite par question : s'il reste 20 secondes sur une question, c'est son choix.
// 3. À zéro seconde la série s'arrête, le score est enregistré, le candidat suivant est appelé.
// Les deux meilleurs scores sont qualifiés ; égalité à la limite → départage.

import type { Category, Question } from '../questionBank';
import { cut, type PublicQ } from './common';

export type SerieVerdict = 'ok' | 'no';

export type SerieState = {
  kind: 'serie';
  /**
   * pick : choix des thèmes ; ready : le candidat est appelé, chrono pas encore lancé ;
   * running : série en cours ; turnEnd : série terminée ; done : manche terminée
   */
  phase: 'pick' | 'ready' | 'running' | 'turnEnd' | 'done';
  players: string[];
  /** ordre de passage */
  order: string[];
  turn: number;
  slots: number;
  seconds: number;
  /** les thèmes proposés (vide tant qu'ils ne sont pas tirés) */
  offer: Category[];
  /** ordre de choix : le meilleur de la manche précédente d'abord */
  pickOrder: string[];
  /** le thème de chaque candidat */
  picks: Record<string, Category>;
  /** fin du temps pour choisir (le candidat qui choisit en ce moment) ; 0 avant le tirage */
  pickEndsAt: number;
  scores: Record<string, number>;
  /** les réponses de chaque candidat, dans l'ordre (✓ / ✗) */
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

export function newSerie(order: string[], slots: number, seconds: number, pickOrder: string[] = order): SerieState {
  return {
    kind: 'serie',
    phase: 'pick',
    players: [...order],
    order: [...order],
    turn: 0,
    slots,
    seconds,
    offer: [],
    pickOrder: pickOrder.filter((p) => order.includes(p)),
    picks: {},
    pickEndsAt: 0,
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

/** Le candidat dont c'est le tour de jouer */
export const serieCurrent = (s: SerieState) => (s.phase === 'pick' ? null : (s.order[s.turn] ?? null));

/** Les thèmes encore libres */
export const seriePickLeft = (s: SerieState) => s.offer.filter((c) => !Object.values(s.picks).includes(c));

/** Le candidat qui choisit son thème en ce moment */
export const seriePicker = (s: SerieState) => (s.phase === 'pick' && s.offer.length ? (s.pickOrder.find((p) => !s.picks[p]) ?? null) : null);

/** Le thème du candidat en jeu (ou d'un candidat donné) */
export const serieThemeOf = (s: SerieState, uid: string | null = serieCurrent(s)): Category | null => (uid ? (s.picks[uid] ?? null) : null);

/**
 * Les thèmes sont tirés. Avec un seul thème (l'hôte a choisi une catégorie), tout le monde l'a et on joue tout de suite.
 * Quand il ne reste qu'un candidat sans thème, il prend le dernier, sans choisir.
 */
export function serieOffer(s: SerieState, offer: Category[], pickSec: number, now: number): SerieState {
  if (s.phase !== 'pick' || s.offer.length) return s;
  if (offer.length < 2) {
    const only = offer[0];
    return { ...s, offer, picks: only ? Object.fromEntries(s.order.map((p) => [p, only])) : {}, phase: 'ready' };
  }
  return settlePicks({ ...s, offer, pickEndsAt: now + pickSec * 1000 }, pickSec, now);
}

/** Le dernier sans thème prend celui qui reste ; quand tout le monde a son thème, la première série commence */
function settlePicks(s: SerieState, pickSec: number, now: number): SerieState {
  const waiting = s.pickOrder.filter((p) => !s.picks[p]);
  const left = seriePickLeft(s);
  if (waiting.length === 1 && left.length) {
    return { ...s, picks: { ...s.picks, [waiting[0]]: left[0] }, phase: 'ready', pickEndsAt: 0 };
  }
  if (!waiting.length || !left.length) {
    // plus de thème libre (ne devrait pas arriver) : les derniers reprennent le premier thème
    const picks = { ...s.picks };
    for (const p of waiting) picks[p] = s.offer[0];
    return { ...s, picks, phase: 'ready', pickEndsAt: 0 };
  }
  return { ...s, pickEndsAt: now + pickSec * 1000 };
}

/** Un candidat choisit son thème (seulement celui dont c'est le tour, et seulement un thème libre) */
export function serieChoose(s: SerieState, uid: string, theme: Category, pickSec: number, now: number): SerieState {
  if (seriePicker(s) !== uid || !seriePickLeft(s).includes(theme)) return s;
  return settlePicks({ ...s, picks: { ...s.picks, [uid]: theme } }, pickSec, now);
}

/** Le temps de choisir est écoulé : on choisit pour lui le premier thème libre */
export function seriePickTick(s: SerieState, pickSec: number, now: number): SerieState {
  const who = seriePicker(s);
  if (!who || !s.pickEndsAt || now < s.pickEndsAt) return s;
  return serieChoose(s, who, seriePickLeft(s)[0], pickSec, now);
}

const pub = (q: Question): PublicQ => ({ id: q.id, text: q.text, kind: 'oral', category: q.category });

/** Première question : le chronomètre part */
export function serieStart(s: SerieState, q: Question, now: number): SerieState {
  if (s.phase !== 'ready' || !serieCurrent(s)) return s;
  return { ...s, phase: 'running', endsAt: now + s.seconds * 1000, qNo: 1, q: pub(q), qAt: now, last: null };
}

/** Temps restant (ms) */
export const serieLeft = (s: SerieState, now: number) =>
  s.phase === 'running' ? Math.max(0, s.endsAt - now) : s.phase === 'ready' || s.phase === 'pick' ? s.seconds * 1000 : 0;

/**
 * Réponse du candidat à la question en cours (verdict du moteur) ; `next` : la question suivante.
 * Sans question suivante, ou si le temps est écoulé, la série s'arrête.
 */
export function serieAnswer(s: SerieState, verdict: SerieVerdict, q: Pick<Question, 'answer'>, next: Question | null, now: number, given?: string): SerieState {
  const uid = serieCurrent(s);
  if (s.phase !== 'running' || !uid) return s;
  // le chronomètre est déjà à zéro (la réponse arrive juste avant que le régisseur arrête la série) : elle ne compte pas
  if (now >= s.endsAt) return { ...s, phase: 'turnEnd', q: null };
  const scored: SerieState = {
    ...s,
    scores: { ...s.scores, [uid]: (s.scores[uid] ?? 0) + (verdict === 'ok' ? 1 : 0) },
    history: { ...s.history, [uid]: [...(s.history[uid] ?? []), verdict] },
    last: { uid, verdict, answer: q.answer, given },
  };
  if (!next) return { ...scored, phase: 'turnEnd', q: null };
  return { ...scored, q: pub(next), qNo: s.qNo + 1, qAt: now };
}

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
export function serieDrop(s: SerieState, uid: string, pickSec = 10, now = 0): SerieState {
  if (!s.players.includes(uid)) return s;
  const order = s.order.filter((p) => p !== uid);
  const players = s.players.filter((p) => p !== uid);
  const pickOrder = s.pickOrder.filter((p) => p !== uid);
  if (s.phase === 'pick') {
    const picks = { ...s.picks };
    delete picks[uid];
    const next: SerieState = { ...s, order, players, pickOrder, picks };
    return next.offer.length ? settlePicks(next, pickSec, now) : next;
  }
  const playing = serieCurrent(s) === uid;
  const idx = s.order.indexOf(uid);
  if (playing) {
    const next: SerieState = { ...s, order, players, pickOrder, endsAt: 0, qNo: 0, q: null, qAt: 0, last: null };
    // c'était le dernier à jouer : la manche se termine ; sinon le suivant (même position) est appelé
    if (s.turn >= order.length) return serieNextTurn({ ...next, phase: 'turnEnd', turn: order.length - 1 });
    return { ...next, phase: 'ready' };
  }
  return { ...s, order, players, pickOrder, turn: idx >= 0 && idx < s.turn ? s.turn - 1 : s.turn };
}

/** Pause : les chronomètres s'arrêtent (les heures sont décalées de la durée de la pause) */
export const serieShift = (s: SerieState, d: number): SerieState => ({
  ...s,
  endsAt: s.endsAt ? s.endsAt + d : 0,
  qAt: s.qAt ? s.qAt + d : 0,
  pickEndsAt: s.pickEndsAt ? s.pickEndsAt + d : 0,
});
