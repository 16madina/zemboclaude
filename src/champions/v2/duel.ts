// Manche 3 — LE FACE-À-FACE.
//
// Deux finalistes, des définitions en 4 indices, du plus difficile au plus facile (4, 3, 2, 1 points).
// Un candidat a la main : lui seul peut buzzer. L'animateur lit les indices un par un.
// Bonne réponse : il marque les points de l'indice atteint. Mauvaise réponse : 0 point, la main passe à l'adversaire
// et on lit l'indice suivant. Après le 4e indice, l'adversaire a une dernière chance (1 point).
// Personne ne trouve : la réponse est révélée, 0 point. La main de départ alterne à chaque définition.
// Le premier à `target` points est le champion.

import type { Definition } from '../definitions';
import { buzzKeyOf, readEnd, wordsOf, wordsReadAt, type Result } from './common';

export type DuelRules = { target: number; points: [number, number, number, number]; waitSec: number; startSec: number; answerSec: number };

/** Ce que tout le monde voit d'une définition : seulement les indices déjà lus */
export type PublicDef = { id: string; category: Definition['category']; clues: string[]; total: number };

export type DuelState = {
  kind: 'duel';
  /** ready : prêt pour la définition suivante ; clue : lecture d'un indice ; answer : un candidat répond */
  phase: 'ready' | 'clue' | 'answer' | 'reveal' | 'done';
  players: [string, string];
  target: number;
  scores: Record<string, number>;
  defNo: number;
  def: PublicDef | null;
  /** indice en cours (0 à 3) : il vaut points[clue] */
  clue: number;
  /** lecture de l'indice en cours (heure de début) ; après sa lecture, le candidat qui a la main a jusqu'à `clueEndsAt` */
  clueAt: number;
  clueEndsAt: number;
  /** qui a la main en ce moment, et qui l'avait au début de cette définition */
  hand: string;
  starter: string;
  /** après le 4e indice, l'adversaire tente sa dernière chance */
  lastChance: boolean;
  buzzKey: string | null;
  attempt: number;
  floor: string | null;
  startBy: number;
  floorEndsAt: number;
  spoke: boolean;
  /** mots de l'indice lus quand le candidat a buzzé */
  wordsShown: number;
  result: Result | null;
  champion: string | null;
  game: string;
  tag: string;
};

export const otherOf = (d: Pick<DuelState, 'players'>, uid: string) => (d.players[0] === uid ? d.players[1] : d.players[0]);

export function newDuel(players: [string, string], starter: string, target: number, game: string, tag: string): DuelState {
  return {
    kind: 'duel',
    phase: 'ready',
    players,
    target,
    scores: { [players[0]]: 0, [players[1]]: 0 },
    defNo: 0,
    def: null,
    clue: 0,
    clueAt: 0,
    clueEndsAt: 0,
    // à la première définition, `starter` a la main ; ensuite elle alterne
    hand: starter,
    starter: otherOf({ players }, starter),
    lastChance: false,
    buzzKey: null,
    attempt: 0,
    floor: null,
    startBy: 0,
    floorEndsAt: 0,
    spoke: false,
    wordsShown: 0,
    result: null,
    champion: null,
    game,
    tag,
  };
}

/** Le candidat qui n'a pas la main ne peut pas buzzer (lu par les règles du serveur) */
export const duelLocked = (d: DuelState) => (d.phase === 'clue' ? [otherOf(d, d.hand)] : [...d.players]);

const keyOf = (d: DuelState) => (d.def ? buzzKeyOf(d.game, d.tag, d.defNo, d.def.id, d.attempt) : null);
const clueEnd = (def: Definition, clue: number, at: number, waitSec: number) => readEnd(def.clues[clue], 0, at) + waitSec * 1000;

/** Nouvelle définition : la main de départ alterne, l'animateur lit le premier indice */
export function askDef(d: DuelState, def: Definition, rules: Pick<DuelRules, 'waitSec'>, now: number): DuelState {
  if (d.phase !== 'ready') return d;
  const starter = otherOf(d, d.starter);
  const next: DuelState = {
    ...d,
    phase: 'clue',
    defNo: d.defNo + 1,
    def: { id: def.id, category: def.category, clues: [def.clues[0]], total: def.clues.length },
    clue: 0,
    clueAt: now,
    clueEndsAt: clueEnd(def, 0, now, rules.waitSec),
    hand: starter,
    starter,
    lastChance: false,
    attempt: 0,
    floor: null,
    startBy: 0,
    floorEndsAt: 0,
    spoke: false,
    wordsShown: 0,
    result: null,
  };
  return { ...next, buzzKey: keyOf(next) };
}

/** Mots de l'indice en cours affichés à cet instant */
export function duelWords(d: DuelState, now: number) {
  const text = d.def?.clues[d.clue];
  if (!text) return 0;
  if (d.phase === 'clue' && !d.lastChance) return wordsReadAt(text, 0, d.clueAt, now);
  if (d.phase === 'answer') return d.wordsShown;
  return wordsOf(text).length;
}

/** Le candidat qui a la main a buzzé (le serveur l'a désigné) : la lecture s'arrête, il a la parole */
export function duelBuzz(d: DuelState, uid: string, rules: Pick<DuelRules, 'startSec' | 'answerSec'>, now: number): DuelState {
  if (d.phase !== 'clue' || d.floor || uid !== d.hand) return d;
  return {
    ...d,
    phase: 'answer',
    floor: uid,
    buzzKey: null,
    wordsShown: duelWords(d, now),
    spoke: false,
    startBy: now + rules.startSec * 1000,
    floorEndsAt: now + rules.answerSec * 1000,
  };
}

export const duelSpoke = (d: DuelState): DuelState => (d.phase === 'answer' && !d.spoke ? { ...d, spoke: true } : d);

/** Passe à l'indice suivant (ou à la dernière chance de l'adversaire, ou révèle la réponse) */
function advance(d: DuelState, def: Definition, rules: Pick<DuelRules, 'waitSec'>, now: number, handTo: string): DuelState {
  if (d.lastChance) return reveal(d, def, null);
  const attempt = d.attempt + 1;
  if (d.clue < def.clues.length - 1) {
    const clue = d.clue + 1;
    const next: DuelState = {
      ...d,
      phase: 'clue',
      clue,
      clueAt: now,
      clueEndsAt: clueEnd(def, clue, now, rules.waitSec),
      def: d.def ? { ...d.def, clues: def.clues.slice(0, clue + 1) } : d.def,
      hand: handTo,
      attempt,
      floor: null,
      spoke: false,
    };
    return { ...next, buzzKey: keyOf(next) };
  }
  // tous les indices sont lus : l'adversaire du dernier à avoir eu la main tente sa chance
  const next: DuelState = {
    ...d,
    phase: 'clue',
    lastChance: true,
    hand: handTo,
    clueAt: now,
    clueEndsAt: now + rules.waitSec * 1000,
    attempt,
    floor: null,
    spoke: false,
  };
  return { ...next, buzzKey: keyOf(next) };
}

function reveal(d: DuelState, def: Definition, r: Result | null): DuelState {
  return {
    ...d,
    phase: 'reveal',
    floor: null,
    buzzKey: null,
    def: d.def ? { ...d.def, clues: [...def.clues] } : d.def,
    result: r ?? { uid: null, ok: false, answer: def.answer, fact: def.fact },
  };
}

/** Verdict du moteur sur la réponse du candidat qui a la parole */
export function duelJudge(d: DuelState, ok: boolean, def: Definition, rules: Pick<DuelRules, 'points' | 'waitSec'>, now: number, given?: string): DuelState {
  const uid = d.floor;
  if (d.phase !== 'answer' || !uid) return d;
  if (ok) {
    const points = rules.points[Math.min(d.clue, rules.points.length - 1)];
    const scored = { ...d, scores: { ...d.scores, [uid]: (d.scores[uid] ?? 0) + points } };
    return reveal(scored, def, { uid, ok: true, answer: def.answer, given, fact: def.fact, points });
  }
  // mauvaise réponse : la main passe à l'adversaire
  const after = advance({ ...d, result: { uid, ok: false, answer: '', given } }, def, rules, now, otherOf(d, uid));
  return after.phase === 'reveal' ? { ...after, result: { uid: null, ok: false, answer: def.answer, given, fact: def.fact } } : after;
}

/** Le temps passe : délais de réponse, et indice suivant si celui qui a la main ne buzze pas */
export function duelTick(d: DuelState, def: Definition | null, rules: Pick<DuelRules, 'points' | 'waitSec'>, now: number): DuelState {
  if (!def) return d;
  if (d.phase === 'answer') {
    if ((!d.spoke && now >= d.startBy) || now >= d.floorEndsAt) return duelJudge(d, false, def, rules, now);
    return d;
  }
  if (d.phase === 'clue' && now >= d.clueEndsAt) {
    // il ne buzze pas : indice suivant, il garde la main ; après le dernier indice, l'adversaire a sa chance
    const last = d.clue >= def.clues.length - 1;
    return advance(d, def, rules, now, last ? otherOf(d, d.hand) : d.hand);
  }
  return d;
}

/** Après la réponse : définition suivante, ou champion */
export function duelAfterReveal(d: DuelState): DuelState {
  if (d.phase !== 'reveal') return d;
  const winner = d.players.find((p) => (d.scores[p] ?? 0) >= d.target) ?? null;
  if (winner) return { ...d, phase: 'done', champion: winner, buzzKey: null };
  return { ...d, phase: 'ready', buzzKey: null };
}

/** Un finaliste s'en va : l'autre est champion */
export function duelDrop(d: DuelState, uid: string): DuelState {
  if (!d.players.includes(uid)) return d;
  return { ...d, phase: 'done', champion: otherOf(d, uid), floor: null, buzzKey: null };
}

export function duelShift(d: DuelState, ms: number): DuelState {
  const s = (t: number) => (t ? t + ms : 0);
  return { ...d, clueAt: s(d.clueAt), clueEndsAt: s(d.clueEndsAt), startBy: s(d.startBy), floorEndsAt: s(d.floorEndsAt) };
}
