// Le Million d'Or : le moteur du jeu (sans écran, sans réseau).
// Un seul candidat à la fois répond à une suite de questions à 4 propositions ; chaque bonne réponse le fait monter
// d'un niveau. Il a trois jokers, peut s'arrêter avant de confirmer, et garde son dernier palier s'il se trompe.
//
// L'arbitre (aujourd'hui le téléphone de l'hôte, demain le serveur) est le seul à connaître la bonne réponse :
// elle n'est JAMAIS dans `Game` avant la révélation. Chaque fonction qui en a besoin la reçoit en paramètre (`answer`).
// Tout est pur : on donne une partie et une heure, on reçoit la nouvelle partie. Une action refusée rend la même partie.

import { MILLION_RULES as R, isSafe, pointsOf, safePoints } from './rules';

export type JokerId = 'half' | 'crowd' | 'friend';
export const JOKERS: JokerId[] = ['half', 'crowd', 'friend'];

export type Person = { id: string; name: string };

/** Une question telle que tout le live la voit (sans la bonne réponse) */
export type Asked = { id: string; text: string; choices: [string, string, string, string]; category: string };

export type Phase =
  /** personne dans le fauteuil */
  | 'waiting'
  /** le candidat est installé (il dit qu'il est prêt, puis la partie démarre) */
  | 'seated'
  /** générique et accueil */
  | 'intro'
  /** la question est posée : lecture, réflexion, jokers */
  | 'question'
  /** réponse confirmée : suspense */
  | 'locked'
  /** la bonne réponse est montrée */
  | 'reveal'
  /** bonne réponse : on monte d'un niveau */
  | 'climb'
  /** la partie du candidat est finie */
  | 'results';

/** Un joker avec un invité (public ou ami) : choix de la personne, invitation, puis intervention sur scène */
export type Help = {
  joker: 'crowd' | 'friend';
  stage: 'pick' | 'invite' | 'live';
  helper: Person | null;
  /** fin de l'étape en cours : réponse à l'invitation, ou fin de l'intervention (0 pendant le choix) */
  until: number;
  /** heure où l'on renonce si personne n'est monté (l'émission ne reste pas bloquée) */
  giveUpAt: number;
  /** ceux qui ont refusé ou n'ont pas répondu */
  refused: string[];
};

export type Game = {
  phase: Phase;
  player: Person | null;
  ready: boolean;
  /** nombre de questions de cette partie */
  total: number;
  /** numéro de la question en cours (1…total) ; 0 avant la première */
  level: number;
  q: Asked | null;
  /** propositions retirées par le joker « deux en moins » */
  hidden: number[];
  /** proposition touchée (pas encore définitive) */
  selected: number | null;
  /** proposition confirmée */
  locked: number | null;
  /** la bonne proposition : connue à la révélation seulement */
  correct: number | null;
  verdict: 'right' | 'wrong' | 'timeout' | null;
  used: JokerId[];
  help: Help | null;
  /** heure où l'animateur a commencé à lire la question (0 : pas encore) : le texte s'écrit à son rythme */
  saidAt: number;
  /** nombre de propositions déjà dites par l'animateur, donc affichées (0 à 4) : on ne lit pas en avance */
  open: number;
  /** l'animateur a fini de lire : le chronomètre peut tourner */
  read: boolean;
  /** chronomètre : heure de fin quand il tourne (0 : à l'arrêt), et temps restant quand il est à l'arrêt (ms) */
  endsAt: number;
  left: number;
  /** début de la phase en cours, et fin prévue des phases qui passent toutes seules */
  since: number;
  until: number;
  outcome: 'won' | 'lost' | 'walk' | null;
  /** points gardés à la fin de la partie */
  kept: number;
  /** bonnes réponses de la partie */
  right: number;
  /** questions déjà posées dans cette émission (jamais deux fois la même) */
  asked: string[];
  /** numéro de la partie dans l'émission */
  round: number;
};

export const newGame = (total: number = R.full): Game => ({
  phase: 'waiting',
  player: null,
  ready: false,
  total,
  level: 0,
  q: null,
  hidden: [],
  selected: null,
  locked: null,
  correct: null,
  verdict: null,
  used: [],
  help: null,
  saidAt: 0,
  open: 0,
  read: false,
  endsAt: 0,
  left: 0,
  since: 0,
  until: 0,
  outcome: null,
  kept: 0,
  right: 0,
  asked: [],
  round: 0,
});

/** Points acquis en ce moment (le dernier niveau réussi) */
export const earned = (g: Game) => (g.outcome ? g.kept : pointsOf(g.right));

/** Temps qu'il reste au chronomètre (ms) */
export const timeLeft = (g: Game, now: number) => (g.endsAt ? Math.max(0, g.endsAt - now) : g.left);

/** L'état de la partie, avec les noms du cahier des charges (pour la synchronisation et les journaux) */
export function statusOf(g: Game): string {
  switch (g.phase) {
    case 'waiting':
      return g.round ? 'WAITING_FOR_NEXT_PLAYER' : 'WAITING_FOR_PLAYER';
    case 'seated':
      return g.ready ? 'PLAYER_READY' : 'WAITING_FOR_PLAYER';
    case 'intro':
      return 'GAME_INTRO';
    case 'question':
      if (g.help) return g.help.stage === 'pick' ? 'LIFELINE_SELECTION' : g.help.stage === 'invite' ? 'LIFELINE_INVITATION' : 'LIFELINE_ACTIVE';
      if (g.selected !== null) return 'ANSWER_SELECTED';
      return g.read ? 'QUESTION_ACTIVE' : 'QUESTION_READING';
    case 'locked':
      return 'ANSWER_LOCKED';
    case 'reveal':
      return 'ANSWER_REVEAL';
    case 'climb':
      return 'LEVEL_TRANSITION';
    case 'results':
      return g.outcome === 'won' ? 'GAME_WON' : g.outcome === 'walk' ? 'GAME_WALK_AWAY' : g.outcome === 'lost' ? 'GAME_LOST' : 'GAME_RESULTS';
  }
}

// ───────────────────────── Le candidat ─────────────────────────

/** Un candidat s'installe : échelle au premier niveau, points à zéro, trois jokers neufs */
export function seat(g: Game, player: Person, now: number): Game {
  if (g.phase !== 'waiting' && g.phase !== 'results') return g;
  return { ...newGame(g.total), asked: g.asked, round: g.round + 1, phase: 'seated', player, since: now };
}

export function setReady(g: Game): Game {
  return g.phase === 'seated' && !g.ready ? { ...g, ready: true } : g;
}

/** L'hôte démarre la partie (le candidat a dit qu'il était prêt) */
export function start(g: Game, now: number): Game {
  if (g.phase !== 'seated' || !g.ready) return g;
  return { ...g, phase: 'intro', since: now, until: now + R.pace.intro * 1000 };
}

/** Le candidat quitte le fauteuil : la place est libre pour le suivant */
export function leave(g: Game, now: number): Game {
  if (g.phase !== 'results' && g.phase !== 'seated') return g;
  return { ...newGame(g.total), asked: g.asked, round: g.round, phase: 'waiting', since: now };
}

// ───────────────────────── La question ─────────────────────────

/** La question suivante est posée (après l'accueil ou après une bonne réponse) */
export function ask(g: Game, q: Asked, now: number): Game {
  if (g.phase !== 'intro' && g.phase !== 'climb') return g;
  if (g.level >= g.total) return g;
  return {
    ...g,
    phase: 'question',
    level: g.level + 1,
    q,
    hidden: [],
    selected: null,
    locked: null,
    correct: null,
    verdict: null,
    help: null,
    saidAt: 0,
    open: 0,
    read: false,
    endsAt: 0,
    left: R.answerSec * 1000,
    since: now,
    until: 0,
    asked: [...g.asked, q.id],
  };
}

/** L'animateur commence à lire la question : le texte s'écrit avec sa voix */
export function startReading(g: Game, now: number): Game {
  if (g.phase !== 'question' || g.saidAt) return g;
  return { ...g, saidAt: now };
}

/** L'animateur dit une proposition : elle s'affiche à ce moment-là (`n` : combien sont dites, 1 à 4) */
export function openChoices(g: Game, n: number): Game {
  if (g.phase !== 'question' || n <= g.open) return g;
  return { ...g, open: Math.min(4, n) };
}

/** L'animateur a fini de lire la question et les propositions : tout est affiché, le chronomètre part */
export function readDone(g: Game, now: number): Game {
  if (g.phase !== 'question' || g.read) return g;
  return { ...g, read: true, open: 4, saidAt: g.saidAt || now, endsAt: g.help ? 0 : now + g.left };
}

/**
 * L'animateur reprend la parole pendant la question (après un joker, par exemple) : le chronomètre s'arrête
 * et garde son temps ; il repartira avec `readDone`, quand l'animateur aura fini.
 */
export function hold(g: Game, now: number): Game {
  if (g.phase !== 'question' || !g.read) return g;
  return { ...g, read: false, left: timeLeft(g, now), endsAt: 0 };
}

/** Le candidat touche une proposition (il peut encore changer d'avis) */
export function select(g: Game, i: number): Game {
  // une proposition que l'animateur n'a pas encore dite ne se touche pas
  if (g.phase !== 'question' || !g.q || i < 0 || i >= g.open || g.hidden.includes(i)) return g;
  return g.selected === i ? g : { ...g, selected: i };
}

/** Le candidat confirme : les réponses se bloquent, le chronomètre s'arrête, le suspense commence */
export function confirm(g: Game, now: number): Game {
  if (g.phase !== 'question' || g.selected === null || g.help) return g;
  if (g.endsAt && now >= g.endsAt) return g;
  return { ...g, phase: 'locked', locked: g.selected, left: timeLeft(g, now), endsAt: 0, since: now, until: now + R.pace.suspense * 1000 };
}

/** L'arbitre montre la bonne réponse */
export function reveal(g: Game, answer: number, now: number): Game {
  if (g.phase !== 'locked' || g.locked === null) return g;
  const ok = g.locked === answer;
  return { ...g, phase: 'reveal', correct: answer, verdict: ok ? 'right' : 'wrong', right: g.right + (ok ? 1 : 0), since: now, until: now + R.pace.reveal * 1000 };
}

/** Le temps est écoulé sans réponse confirmée : la partie s'arrête (une réponse seulement touchée ne compte jamais) */
export function timeout(g: Game, answer: number, now: number): Game {
  if (g.phase !== 'question' || g.help || !g.endsAt || now < g.endsAt) return g;
  return { ...g, phase: 'reveal', correct: answer, verdict: 'timeout', selected: null, endsAt: 0, left: 0, since: now, until: now + R.pace.reveal * 1000 };
}

/** Après la révélation : on monte, on gagne, ou la partie s'arrête au dernier palier */
export function afterReveal(g: Game, now: number): Game {
  if (g.phase !== 'reveal') return g;
  if (g.verdict !== 'right') return { ...g, phase: 'results', outcome: 'lost', kept: safePoints(g.right), since: now, until: 0 };
  if (g.level >= g.total) return { ...g, phase: 'results', outcome: 'won', kept: pointsOf(g.level), since: now, until: 0 };
  return { ...g, phase: 'climb', since: now, until: now + R.pace.climb * 1000 };
}

/** Le candidat s'arrête et garde ses points (avant d'avoir confirmé une réponse) */
export function walkAway(g: Game, answer: number, now: number): Game {
  if (g.phase !== 'question' || g.help) return g;
  return { ...g, phase: 'results', outcome: 'walk', kept: pointsOf(g.right), correct: answer, selected: null, endsAt: 0, since: now, until: 0 };
}

/** Le niveau qui vient d'être réussi est-il un palier de sécurité ? */
export const reachedSafe = (g: Game) => g.verdict === 'right' && isSafe(g.level);

// ───────────────────────── Les jokers ─────────────────────────

export function canJoker(g: Game, id: JokerId): boolean {
  // les jokers s'ouvrent quand les quatre propositions sont affichées
  return g.phase === 'question' && !!g.q && g.open === 4 && g.locked === null && !g.help && !g.used.includes(id);
}

/** « Deux en moins » : l'arbitre retire deux mauvaises propositions ; il en reste une bonne et une mauvaise */
export function halve(g: Game, answer: number, rnd: () => number = Math.random): Game {
  if (!canJoker(g, 'half')) return g;
  const wrong = [0, 1, 2, 3].filter((i) => i !== answer);
  const kept = wrong[Math.floor(rnd() * wrong.length)];
  const hidden = wrong.filter((i) => i !== kept);
  return { ...g, hidden, used: [...g.used, 'half'], selected: g.selected !== null && hidden.includes(g.selected) ? null : g.selected };
}

/** Le chronomètre de la question s'arrête (il garde son temps restant) */
const paused = (g: Game, now: number): Game => ({ ...g, left: timeLeft(g, now), endsAt: 0 });
/** … et repart, si l'animateur a déjà fini de lire */
const resumed = (g: Game, now: number): Game => ({ ...g, help: null, endsAt: g.read ? now + g.left : 0 });

/** Joker avec un invité : le candidat ouvre la liste (le chronomètre s'arrête) */
export function openHelp(g: Game, joker: 'crowd' | 'friend', now: number): Game {
  if (!canJoker(g, joker)) return g;
  return { ...paused(g, now), help: { joker, stage: 'pick', helper: null, until: 0, giveUpAt: now + R.helpPickSec * 1000, refused: [] } };
}

/** Le candidat invite quelqu'un : il a quelques secondes pour accepter */
export function invite(g: Game, helper: Person, now: number): Game {
  const h = g.help;
  if (g.phase !== 'question' || !h || h.stage !== 'pick' || h.refused.includes(helper.id) || now >= h.giveUpAt) return g;
  return { ...g, help: { ...h, stage: 'invite', helper, until: Math.min(now + R.inviteSec * 1000, h.giveUpAt) } };
}

/** L'invité refuse (ou ne répond pas) : le candidat peut choisir quelqu'un d'autre. Le joker n'est pas consommé. */
export function declined(g: Game): Game {
  const h = g.help;
  if (!h || h.stage !== 'invite' || !h.helper) return g;
  return { ...g, help: { ...h, stage: 'pick', helper: null, until: 0, refused: [...h.refused, h.helper.id] } };
}

/** L'invité est monté sur scène : son intervention commence, et le joker est consommé à ce moment-là */
export function joined(g: Game, now: number): Game {
  const h = g.help;
  if (!h || h.stage !== 'invite' || !h.helper || g.used.includes(h.joker)) return g;
  return { ...g, used: [...g.used, h.joker], help: { ...h, stage: 'live', until: now + R.helpSec * 1000 } };
}

/** Fin de l'aide (temps écoulé, ou « Terminer l'aide ») : l'invité retourne dans le public, le chronomètre reprend */
export function endHelp(g: Game, now: number): Game {
  if (!g.help || g.help.stage !== 'live') return g;
  return resumed(g, now);
}

/** Le candidat renonce avant que quelqu'un soit monté : le joker reste disponible */
export function cancelHelp(g: Game, now: number): Game {
  if (!g.help || g.help.stage === 'live') return g;
  return resumed(g, now);
}

// ───────────────────────── Le temps qui passe ─────────────────────────

/**
 * Ce qui arrive tout seul avec le temps : invitation sans réponse, fin d'une aide, temps écoulé, suspense, révélation.
 * (Poser une question demande une question : c'est l'arbitre qui appelle `ask` après l'accueil ou la montée.)
 */
export function tick(g: Game, answer: number | null, now: number): Game {
  if (g.phase === 'question') {
    const h = g.help;
    if (h) {
      if (h.stage === 'live') return now >= h.until ? endHelp(g, now) : g;
      if (now >= h.giveUpAt) return cancelHelp(g, now);
      if (h.stage === 'invite' && now >= h.until) return declined(g);
      return g;
    }
    return answer !== null ? timeout(g, answer, now) : g;
  }
  if (g.phase === 'locked') return answer !== null && now >= g.until ? reveal(g, answer, now) : g;
  if (g.phase === 'reveal') return now >= g.until ? afterReveal(g, now) : g;
  return g;
}
