// Manche 3 — LE FACE-À-FACE.
//
// Deux finalistes (scores remis à 0), des définitions en 4 segments d'indices, lues en 20 secondes.
// Les 20 secondes sont 4 zones : 4 points (8 s), 3 points (6 s), 2 points (4 s), 1 point (2 s).
//
// 1. Avant chaque définition, l'animateur annonce le thème. Un candidat choisit : « Prendre la main » ou
//    « Laisser la main » (5 s, sinon il la prend). Le 1er choix revient au meilleur de la Série d'Or, puis il alterne.
// 2. « Attention… TOP ! » : celui qui commence a la main sur les zones 4 et 2, l'autre sur les zones 3 et 1.
//    Seul celui qui a la main peut buzzer. Le chronomètre s'arrête pendant qu'il répond.
// 3. Bonne réponse : il marque la valeur de la zone en cours. Le premier à 12 points (ou plus) est champion.
// 4. Mauvaise réponse (ou pas de réponse à temps) : 0 point, il est BLOQUÉ pour toute la définition ;
//    la main passe à l'adversaire avec la même zone et le temps qui restait. Les zones suivantes sont toutes à lui.
//    Les deux bloqués : la réponse est révélée, 0 point.
// 5. Les 20 secondes passent sans bonne réponse : la réponse est révélée, 0 point, définition suivante.
//
// Les indices ne sont envoyés aux téléphones qu'au moment où ils sont lus (jamais la réponse avant la fin).

import type { Category } from '../questionBank';
import type { Definition } from '../definitions';
import { buzzKeyOf, wordsOf, type Result } from './common';
import { WORDS_PER_SEC } from './rules';

export type DuelRules = {
  target: number;
  /** points de chaque zone (4, 3, 2, 1) */
  points: [number, number, number, number];
  /** durée de chaque zone en secondes (8, 6, 4, 2 : 20 s en tout) */
  zones: [number, number, number, number];
  /** secondes pour choisir « Prendre la main » / « Laisser la main » */
  chooseSec: number;
  /** après avoir buzzé : secondes pour commencer à répondre, puis pour finir sa réponse */
  startSec: number;
  answerSec: number;
};

/** Le temps laissé à l'animateur entre les étapes (il ne consomme jamais le chronomètre des 20 s) */
export type DuelPace = {
  /** annonce du thème, avant le décompte du choix de la main */
  theme: number;
  /** « Attention… TOP ! » */
  top: number;
  /** « Moussa a buzzé ! On t'écoute » : le délai de réponse commence après */
  floor: number;
  /** « Aïcha, la main est à toi ! » avant la reprise du chronomètre */
  handover: number;
};

/** Ce que tout le monde voit d'une définition : seulement les segments déjà lus */
export type PublicDef = { id: string; category: Category; clues: string[]; total: number };

/** Le dernier mouvement d'une case, pour les animations (transfert vers l'adversaire, gain de points) */
export type CaseMove = { kind: 'transfer' | 'win'; zone: number; to: string; at: number };

export type DuelState = {
  kind: 'duel';
  /**
   * ready : prêt pour la définition suivante ; choose : thème annoncé, choix de la main ; top : « Attention… TOP ! » ;
   * clue : lecture et chronomètre ; answer : un candidat répond (chronomètre arrêté) ;
   * handover : la main passe à l'adversaire après une erreur (chronomètre arrêté) ; reveal : réponse ; done : champion
   */
  phase: 'ready' | 'choose' | 'top' | 'clue' | 'answer' | 'handover' | 'reveal' | 'done';
  players: [string, string];
  target: number;
  scores: Record<string, number>;
  defNo: number;
  def: PublicDef | null;
  /** qui choisit la main pour cette définition (alterne), et jusqu'à quand */
  chooser: string;
  chooseAt: number;
  chooseEndsAt: number;
  /** celui qui commence : il a la main sur les zones 4 et 2 */
  starter: string;
  /** fin de l'étape en cours (TOP, passage de main) */
  stepEndsAt: number;
  /** zone en cours : 0 → 4 points, 1 → 3, 2 → 2, 3 → 1 */
  zone: number;
  /** chronomètre de la zone : fin (s'il tourne), temps restant (s'il est arrêté) */
  zoneEndsAt: number;
  zoneLeft: number;
  /** qui a la main en ce moment */
  hand: string;
  /** bloqués pour cette définition (mauvaise réponse ou pas de réponse) */
  blocked: string[];
  buzzKey: string | null;
  attempt: number;
  floor: string | null;
  startBy: number;
  floorEndsAt: number;
  spoke: boolean;
  /** dernière réponse fausse (pour l'annonce), ou résultat de la définition */
  result: Result | null;
  /** la définition s'arrête parce que personne n'a buzzé, ou que les deux sont bloqués */
  ending: 'time' | 'blocked' | null;
  move: CaseMove | null;
  champion: string | null;
  game: string;
  tag: string;
};

export const otherOf = (d: Pick<DuelState, 'players'>, uid: string) => (d.players[0] === uid ? d.players[1] : d.players[0]);

/** Durée d'une zone (ms) */
export const zoneMs = (rules: Pick<DuelRules, 'zones'>, zone: number) => (rules.zones[zone] ?? 0) * 1000;

/** Le propriétaire normal d'une zone : celui qui commence a les zones 4 et 2, l'autre les zones 3 et 1 */
export const zoneOwner = (d: Pick<DuelState, 'players' | 'starter'>, zone: number) => (zone % 2 === 0 ? d.starter : otherOf(d, d.starter));

/** Qui a la main sur cette zone, en tenant compte des candidats bloqués */
export function handFor(d: Pick<DuelState, 'players' | 'starter' | 'blocked'>, zone: number): string | null {
  const owner = zoneOwner(d, zone);
  if (!d.blocked.includes(owner)) return owner;
  const other = otherOf(d, owner);
  return d.blocked.includes(other) ? null : other;
}

/** `first` choisit la main à la première définition (le meilleur de la Série d'Or) */
export function newDuel(players: [string, string], first: string, target: number, game: string, tag: string): DuelState {
  return {
    kind: 'duel',
    phase: 'ready',
    players,
    target,
    scores: { [players[0]]: 0, [players[1]]: 0 },
    defNo: 0,
    def: null,
    // à la première définition, `first` choisit ; ensuite le choix alterne
    chooser: otherOf({ players }, first),
    chooseAt: 0,
    chooseEndsAt: 0,
    starter: first,
    stepEndsAt: 0,
    zone: 0,
    zoneEndsAt: 0,
    zoneLeft: 0,
    hand: first,
    blocked: [],
    buzzKey: null,
    attempt: 0,
    floor: null,
    startBy: 0,
    floorEndsAt: 0,
    spoke: false,
    result: null,
    ending: null,
    move: null,
    champion: null,
    game,
    tag,
  };
}

/** Qui ne peut pas buzzer en ce moment (lu par les règles du serveur) */
export const duelLocked = (d: DuelState) => (d.phase === 'clue' ? d.players.filter((p) => p !== d.hand) : [...d.players]);

const keyOf = (d: DuelState) => (d.def ? buzzKeyOf(d.game, d.tag, d.defNo, `${d.def.id}-z${d.zone}`, d.attempt) : null);

/** Nouvelle définition : le thème est annoncé, le candidat suivant choisit la main */
export function askDef(d: DuelState, def: Definition, pace: Pick<DuelPace, 'theme'>, rules: Pick<DuelRules, 'chooseSec'>, now: number): DuelState {
  if (d.phase !== 'ready') return d;
  const chooser = otherOf(d, d.chooser);
  const chooseAt = now + pace.theme * 1000;
  return {
    ...d,
    phase: 'choose',
    defNo: d.defNo + 1,
    def: { id: def.id, category: def.category, clues: [], total: def.clues.length },
    chooser,
    chooseAt,
    chooseEndsAt: chooseAt + rules.chooseSec * 1000,
    starter: chooser,
    hand: chooser,
    stepEndsAt: 0,
    zone: 0,
    zoneEndsAt: 0,
    zoneLeft: 0,
    blocked: [],
    buzzKey: null,
    attempt: 0,
    floor: null,
    startBy: 0,
    floorEndsAt: 0,
    spoke: false,
    result: null,
    ending: null,
    move: null,
  };
}

/** Le candidat qui choisit prend la main (`take`) ou la laisse à l'adversaire */
export function duelChoose(d: DuelState, uid: string, take: boolean, pace: Pick<DuelPace, 'top'>, now: number): DuelState {
  if (d.phase !== 'choose' || uid !== d.chooser) return d;
  const starter = take ? uid : otherOf(d, uid);
  return { ...d, phase: 'top', starter, hand: starter, stepEndsAt: now + pace.top * 1000 };
}

/** Une zone commence (ou reprend) : son segment d'indices est envoyé, la main va à son propriétaire */
function openZone(d: DuelState, def: Definition, zone: number, left: number, now: number, hand: string): DuelState {
  const next: DuelState = {
    ...d,
    phase: 'clue',
    zone,
    zoneEndsAt: now + left,
    zoneLeft: left,
    hand,
    def: d.def ? { ...d.def, clues: def.clues.slice(0, zone + 1) } : d.def,
    attempt: d.attempt + 1,
    floor: null,
    spoke: false,
  };
  return { ...next, buzzKey: keyOf(next) };
}

/** Fin de la définition sans points : la réponse est révélée */
function reveal(d: DuelState, def: Definition, ending: DuelState['ending'], given?: string, by?: string | null): DuelState {
  return {
    ...d,
    phase: 'reveal',
    floor: null,
    buzzKey: null,
    zoneEndsAt: 0,
    zoneLeft: 0,
    ending,
    def: d.def ? { ...d.def, clues: [...def.clues] } : d.def,
    result: { uid: by ?? null, ok: false, answer: def.answer, given, fact: def.fact },
  };
}

/** Le candidat qui a la main a buzzé (le serveur l'a désigné) : le chronomètre s'arrête, il a la parole */
export function duelBuzz(d: DuelState, uid: string, rules: Pick<DuelRules, 'startSec' | 'answerSec'>, pace: Pick<DuelPace, 'floor'>, now: number): DuelState {
  // la zone vient d'expirer : la zone suivante est déjà en vigueur (règle déterministe), ce buzz est refusé
  if (d.phase !== 'clue' || d.floor || uid !== d.hand || d.blocked.includes(uid) || now >= d.zoneEndsAt) return d;
  const speakAt = now + pace.floor * 1000;
  return {
    ...d,
    phase: 'answer',
    floor: uid,
    buzzKey: null,
    zoneLeft: d.zoneEndsAt - now,
    zoneEndsAt: 0,
    spoke: false,
    startBy: speakAt + rules.startSec * 1000,
    floorEndsAt: speakAt + rules.answerSec * 1000,
  };
}

export const duelSpoke = (d: DuelState): DuelState => (d.phase === 'answer' && !d.spoke ? { ...d, spoke: true } : d);

/** Verdict officiel sur la réponse du candidat qui a la parole (un 2e verdict pour la même réponse est ignoré) */
export function duelJudge(
  d: DuelState,
  ok: boolean,
  def: Definition,
  rules: Pick<DuelRules, 'points'>,
  pace: Pick<DuelPace, 'handover'>,
  now: number,
  given?: string,
  late = false,
): DuelState {
  const uid = d.floor;
  if (d.phase !== 'answer' || !uid) return d;
  if (ok) {
    const points = rules.points[Math.min(d.zone, rules.points.length - 1)];
    return {
      ...d,
      phase: 'reveal',
      floor: null,
      buzzKey: null,
      scores: { ...d.scores, [uid]: (d.scores[uid] ?? 0) + points },
      def: d.def ? { ...d.def, clues: [...def.clues] } : d.def,
      result: { uid, ok: true, answer: def.answer, given, fact: def.fact, points },
      ending: null,
      move: { kind: 'win', zone: d.zone, to: uid, at: now },
    };
  }
  // mauvaise réponse (ou silence) : bloqué pour cette définition, la main passe avec la même zone et le temps restant
  const blocked = [...d.blocked, uid];
  const other = otherOf(d, uid);
  if (blocked.includes(other)) return reveal({ ...d, blocked }, def, 'blocked', given, uid);
  return {
    ...d,
    phase: 'handover',
    floor: null,
    blocked,
    hand: other,
    stepEndsAt: now + pace.handover * 1000,
    result: { uid, ok: false, answer: '', given, late },
    move: { kind: 'transfer', zone: d.zone, to: other, at: now },
  };
}

/** Le temps passe : choix de la main, TOP, zones, délais de réponse, passage de main */
export function duelTick(
  d: DuelState,
  def: Definition | null,
  rules: Pick<DuelRules, 'points' | 'zones'>,
  pace: Pick<DuelPace, 'top' | 'handover'>,
  now: number,
): DuelState {
  if (!def) return d;
  switch (d.phase) {
    case 'choose':
      // pas de choix à temps : il prend la main
      return now >= d.chooseEndsAt ? duelChoose(d, d.chooser, true, pace, now) : d;
    case 'top':
      return now >= d.stepEndsAt ? openZone(d, def, 0, zoneMs(rules, 0), now, d.starter) : d;
    case 'handover':
      // le chronomètre repart du temps qui restait, dans la même zone
      return now >= d.stepEndsAt ? openZone(d, def, d.zone, d.zoneLeft, now, d.hand) : d;
    case 'answer':
      if ((!d.spoke && now >= d.startBy) || now >= d.floorEndsAt) return duelJudge(d, false, def, rules, pace, now, undefined, true);
      return d;
    case 'clue': {
      if (now < d.zoneEndsAt) return d;
      // zone écoulée : la suivante commence (la main va à son propriétaire, sauf s'il est bloqué)
      let cur = d;
      let at = d.zoneEndsAt;
      while (cur.phase === 'clue' && now >= cur.zoneEndsAt) {
        const zone = cur.zone + 1;
        if (zone >= rules.zones.length) return reveal(cur, def, 'time');
        const hand = handFor(cur, zone);
        if (!hand) return reveal(cur, def, 'blocked');
        cur = openZone(cur, def, zone, zoneMs(rules, zone), at, hand);
        at = cur.zoneEndsAt;
      }
      return cur;
    }
  }
  return d;
}

/** Après la réponse : définition suivante (blocages effacés), ou champion */
export function duelAfterReveal(d: DuelState): DuelState {
  if (d.phase !== 'reveal') return d;
  const winner = d.players.find((p) => (d.scores[p] ?? 0) >= d.target) ?? null;
  if (winner) return { ...d, phase: 'done', champion: winner, buzzKey: null };
  return { ...d, phase: 'ready', buzzKey: null, blocked: [] };
}

/** Un finaliste quitte la scène : l'autre est champion */
export function duelDrop(d: DuelState, uid: string): DuelState {
  if (!d.players.includes(uid)) return d;
  return { ...d, phase: 'done', champion: otherOf(d, uid), floor: null, buzzKey: null };
}

/** Pause de l'hôte : toutes les échéances sont décalées de la durée de la pause */
export function duelShift(d: DuelState, ms: number): DuelState {
  const s = (t: number) => (t ? t + ms : 0);
  return {
    ...d,
    chooseAt: s(d.chooseAt),
    chooseEndsAt: s(d.chooseEndsAt),
    stepEndsAt: s(d.stepEndsAt),
    zoneEndsAt: s(d.zoneEndsAt),
    startBy: s(d.startBy),
    floorEndsAt: s(d.floorEndsAt),
  };
}

// ───────── affichage ─────────

/** Temps restant dans la zone en cours (ms) : il ne bouge pas quand le chronomètre est arrêté */
export function duelZoneLeft(d: DuelState, now: number) {
  if (d.phase === 'clue') return Math.max(0, d.zoneEndsAt - now);
  if (d.phase === 'answer' || d.phase === 'handover') return d.zoneLeft;
  return 0;
}

/**
 * Mots affichés du segment en cours : au rythme de la voix de l'animateur, et au plus tard en entier à la fin
 * de sa zone. Les segments précédents sont entiers.
 */
export function duelWords(d: DuelState, rules: Pick<DuelRules, 'zones'>, now: number) {
  const text = d.def?.clues[d.zone];
  if (!text) return 0;
  const n = wordsOf(text).length;
  if (d.phase !== 'clue' && d.phase !== 'answer' && d.phase !== 'handover') return n;
  const total = zoneMs(rules, d.zone);
  const elapsed = total - duelZoneLeft(d, now);
  const rate = Math.max(WORDS_PER_SEC, n / Math.max(1, total / 1000));
  return Math.min(n, Math.ceil((elapsed / 1000) * rate));
}
