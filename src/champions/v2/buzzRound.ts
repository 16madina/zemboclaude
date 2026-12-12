// Manche 1 — LE GRAND BUZZ (et les départages, qui suivent la même mécanique).
//
// L'animateur lit la question ; on peut buzzer dès le premier mot. Le serveur désigne le premier buzz (buzz.ts),
// la lecture s'arrête, le candidat a quelques secondes pour COMMENCER à répondre, puis pour finir.
// Bonne réponse : +1 point. Mauvaise : il est bloqué sur cette question, les autres buzzers se rouvrent et la lecture reprend.
// Le premier à `target` points est qualifié et ne joue plus ; quand toutes les places sont prises, la manche est finie.
// Au-delà de la limite de questions : qualification au classement, puis départage des ex-æquo.

import type { Question } from '../questionBank';
import { buzzKeyOf, cut, readEnd, wordsOf, wordsReadAt, type PublicQ, type Result } from './common';

export type BuzzRules = { target: number; startSec: number; answerSec: number; openSec: number; maxQuestions: number };

export type BuzzState = {
  kind: 'buzz';
  /** la manche 1, ou un départage (première bonne réponse = qualifié) */
  purpose: 'main' | 'tiebreak';
  /** ready : prêt pour la question suivante ; done : places toutes attribuées (ou départage nécessaire, voir `tie`) */
  phase: 'ready' | 'reading' | 'answer' | 'reveal' | 'done';
  players: string[];
  /** places à attribuer */
  slots: number;
  target: number;
  /** qualifiés, dans l'ordre où ils ont atteint l'objectif */
  qualified: string[];
  scores: Record<string, number>;
  /** heure du dernier point de chacun */
  reachedAt: Record<string, number>;
  qNo: number;
  q: PublicQ | null;
  /** lecture : reprise au mot `readFrom` à l'heure `readAt` ; `wordsShown` : mots lus quand elle s'est arrêtée */
  readFrom: number;
  readAt: number;
  wordsShown: number;
  /** clé de buzz ouverte (null : buzzers fermés), nouvelle à chaque tentative */
  buzzKey: string | null;
  attempt: number;
  /** ne peuvent pas buzzer sur cette question (déjà trompés, ou déjà qualifiés) */
  locked: string[];
  /** candidat qui a la parole */
  floor: string | null;
  /** il doit avoir commencé à parler avant `startBy`, et fini avant `floorEndsAt` */
  startBy: number;
  floorEndsAt: number;
  spoke: boolean;
  /** question entièrement lue : on peut encore buzzer jusqu'à cette heure */
  openEndsAt: number;
  result: Result | null;
  /** fin de manche avec égalité : départage nécessaire */
  tie: { players: string[]; slots: number } | null;
  /** pour fabriquer des clés de buzz uniques */
  game: string;
  tag: string;
};

/** Candidats qui jouent encore cette manche (pas encore qualifiés) */
export const activeOf = (b: BuzzState) => b.players.filter((p) => !b.qualified.includes(p));

export function newBuzzRound(players: string[], slots: number, target: number, purpose: BuzzState['purpose'], game: string, tag: string): BuzzState {
  return {
    kind: 'buzz',
    purpose,
    phase: 'ready',
    players: [...players],
    slots,
    target,
    qualified: [],
    scores: Object.fromEntries(players.map((p) => [p, 0])),
    reachedAt: Object.fromEntries(players.map((p) => [p, 0])),
    qNo: 0,
    q: null,
    readFrom: 0,
    readAt: 0,
    wordsShown: 0,
    buzzKey: null,
    attempt: 0,
    locked: [],
    floor: null,
    startBy: 0,
    floorEndsAt: 0,
    spoke: false,
    openEndsAt: 0,
    result: null,
    tie: null,
    game,
    tag,
  };
}

const keyOf = (b: BuzzState, attempt: number) => (b.q ? buzzKeyOf(b.game, b.tag, b.qNo, b.q.id, attempt) : null);

/**
 * Nouvelle question : l'animateur commence à lire, les buzzers s'ouvrent tout de suite.
 * `lead` : la lecture commence un instant plus tard (la voix du narrateur se prépare, voix et texte partent ensemble)
 */
export function askBuzz(b: BuzzState, q: Question, kind: 'oral' | 'qcm', now: number, lead = 0): BuzzState {
  if (b.phase !== 'ready') return b;
  const pub: PublicQ = { id: q.id, text: q.text, kind, category: q.category, ...(kind === 'qcm' ? { choices: [...q.choices] } : {}) };
  const next: BuzzState = {
    ...b,
    phase: 'reading',
    qNo: b.qNo + 1,
    q: pub,
    readFrom: 0,
    readAt: now + lead,
    wordsShown: 0,
    attempt: 0,
    // les qualifiés ne buzzent plus
    locked: [...b.qualified],
    floor: null,
    startBy: 0,
    floorEndsAt: 0,
    spoke: false,
    openEndsAt: 0,
    result: null,
  };
  return { ...next, buzzKey: keyOf(next, 0) };
}

/** Mots de la question affichés à cet instant */
export function buzzWords(b: BuzzState, now: number) {
  if (!b.q) return 0;
  if (b.phase === 'reading') return wordsReadAt(b.q.text, b.readFrom, b.readAt, now);
  if (b.phase === 'answer') return b.wordsShown;
  return wordsOf(b.q.text).length;
}

/** Le serveur a désigné le premier buzz : ce candidat prend la parole, la lecture s'arrête */
export function buzzIn(b: BuzzState, uid: string, rules: Pick<BuzzRules, 'startSec' | 'answerSec'>, now: number): BuzzState {
  if (b.phase !== 'reading' || b.floor || !activeOf(b).includes(uid) || b.locked.includes(uid)) return b;
  return {
    ...b,
    phase: 'answer',
    floor: uid,
    wordsShown: buzzWords(b, now),
    buzzKey: null,
    spoke: false,
    startBy: now + rules.startSec * 1000,
    floorEndsAt: now + rules.answerSec * 1000,
  };
}

/** Le candidat qui a la parole a commencé à répondre (voix détectée, ou il touche une proposition) */
export const buzzSpoke = (b: BuzzState): BuzzState => (b.phase === 'answer' && !b.spoke ? { ...b, spoke: true } : b);

/** Verdict du moteur sur la réponse du candidat qui a la parole */
export function buzzJudge(
  b: BuzzState,
  ok: boolean,
  q: Pick<Question, 'answer' | 'fact'>,
  rules: Pick<BuzzRules, 'openSec'>,
  now: number,
  given?: string,
  /** temps écoulé sans réponse (pas une mauvaise réponse) */
  late = false,
): BuzzState {
  const uid = b.floor;
  if (b.phase !== 'answer' || !uid || !b.q) return b;
  const total = wordsOf(b.q.text).length;
  if (ok) {
    const score = (b.scores[uid] ?? 0) + 1;
    const qualified = score >= b.target && !b.qualified.includes(uid) ? [...b.qualified, uid] : b.qualified;
    return {
      ...b,
      phase: 'reveal',
      floor: null,
      buzzKey: null,
      wordsShown: total,
      scores: { ...b.scores, [uid]: score },
      reachedAt: { ...b.reachedAt, [uid]: now },
      qualified,
      result: { uid, ok: true, answer: q.answer, given, fact: q.fact, points: 1 },
    };
  }
  const locked = [...b.locked, uid];
  // plus personne ne peut buzzer : on révèle la réponse
  if (!activeOf(b).some((p) => !locked.includes(p))) {
    return {
      ...b,
      phase: 'reveal',
      floor: null,
      buzzKey: null,
      locked,
      wordsShown: total,
      // on garde qui a répondu en dernier : l'animateur le nomme (« Pas tout à fait, X ! Il fallait dire… »)
      result: { uid, ok: false, answer: q.answer, given, fact: q.fact, late },
    };
  }
  // les autres peuvent buzzer : la lecture reprend là où elle s'était arrêtée
  const attempt = b.attempt + 1;
  const resumed: BuzzState = {
    ...b,
    phase: 'reading',
    floor: null,
    locked,
    attempt,
    readFrom: b.wordsShown,
    readAt: now,
    spoke: false,
    // la mauvaise réponse est connue de tous, mais pas la bonne
    result: { uid, ok: false, answer: '', given, late },
    openEndsAt: b.wordsShown >= total ? now + rules.openSec * 1000 : 0,
  };
  return { ...resumed, buzzKey: keyOf(resumed, attempt) };
}

/** Le temps passe : délai pour commencer à répondre, pour répondre, fin de lecture, fin du délai de buzz */
export function buzzTick(b: BuzzState, q: Pick<Question, 'answer' | 'fact'> | null, rules: Pick<BuzzRules, 'openSec'>, now: number): BuzzState {
  if (!q || !b.q) return b;
  if (b.phase === 'answer') {
    if ((!b.spoke && now >= b.startBy) || now >= b.floorEndsAt) return buzzJudge(b, false, q, rules, now, undefined, true);
    return b;
  }
  if (b.phase === 'reading') {
    const end = readEnd(b.q.text, b.readFrom, b.readAt);
    if (!b.openEndsAt && now >= end) return { ...b, openEndsAt: end + rules.openSec * 1000 };
    if (b.openEndsAt && now >= b.openEndsAt) {
      return { ...b, phase: 'reveal', buzzKey: null, wordsShown: wordsOf(b.q.text).length, result: { uid: null, ok: false, answer: q.answer, fact: q.fact } };
    }
  }
  return b;
}

/**
 * Après la réponse : question suivante (`ready`), ou fin de manche (`done`).
 * À la limite de questions : qualification au classement ; s'il y a égalité, `tie` dit qui doit être départagé.
 */
export function buzzAfterReveal(b: BuzzState, maxQuestions: number): BuzzState {
  if (b.phase !== 'reveal' && b.phase !== 'ready') return b;
  const active = activeOf(b);
  const left = b.slots - b.qualified.length;
  if (left <= 0) return { ...b, phase: 'done', q: null, buzzKey: null, tie: null };
  // il reste autant de candidats que de places (départ d'un candidat) : ils passent tous
  if (active.length <= left) return { ...b, phase: 'done', q: null, buzzKey: null, qualified: [...b.qualified, ...active], tie: null };
  if (b.qNo < maxQuestions) return { ...b, phase: 'ready', q: null, buzzKey: null };
  if (b.purpose === 'tiebreak') {
    // départage interminable : l'ordre d'arrivée (classement précédent) tranche
    return { ...b, phase: 'done', q: null, buzzKey: null, qualified: [...b.qualified, ...active.slice(0, left)], tie: null };
  }
  const c = cut(active, b.scores, left);
  return { ...b, phase: 'done', q: null, buzzKey: null, qualified: [...b.qualified, ...c.qualified], tie: c.tie };
}

/** Un candidat quitte la manche (déconnexion, exclusion) */
export function buzzDrop(b: BuzzState, uid: string, q: Pick<Question, 'answer' | 'fact'> | null, rules: Pick<BuzzRules, 'openSec'>, now: number): BuzzState {
  if (!b.players.includes(uid)) return b;
  let next = b.floor === uid && q ? buzzJudge(b, false, q, rules, now) : b;
  next = { ...next, players: next.players.filter((p) => p !== uid), qualified: next.qualified.filter((p) => p !== uid) };
  // plus personne ne peut buzzer sur la question en cours
  if (next.phase === 'reading' && q && next.q && !activeOf(next).some((p) => !next.locked.includes(p))) {
    next = {
      ...next,
      phase: 'reveal',
      buzzKey: null,
      wordsShown: wordsOf(next.q.text).length,
      result: { uid: null, ok: false, answer: q.answer, fact: q.fact },
    };
  }
  return next;
}

/** Pause : toutes les heures de la manche sont décalées de la durée de la pause */
export function buzzShift(b: BuzzState, d: number): BuzzState {
  const s = (t: number) => (t ? t + d : 0);
  return { ...b, readAt: s(b.readAt), startBy: s(b.startBy), floorEndsAt: s(b.floorEndsAt), openEndsAt: s(b.openEndsAt) };
}
