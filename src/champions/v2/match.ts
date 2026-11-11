// Une partie complète du Défi des Champions : 4 candidats → 3 → 2 → 1 champion.
//
//   Manche 1 — Le Grand Buzz   (4 → 3)
//   Manche 2 — La Série d'Or   (3 → 2)
//   Manche 3 — Le Face-à-face  (2 → 1)
//
// Tout est décidé ici (scores, qualifications, éliminations, champion), jamais par l'animateur IA.
// Fonctions pures : un état entre, un nouvel état sort. Le même code tourne sur le serveur (arbitre)
// et sur le téléphone (démo avec candidats virtuels).

import { activeOf, buzzDrop, buzzIn, buzzJudge, buzzShift, buzzSpoke, newBuzzRound, type BuzzState } from './buzzRound';
import { duelBuzz, duelDrop, duelJudge, duelLocked, duelShift, duelSpoke, newDuel, type DuelState } from './duel';
import { MATCH_RULES, type MatchRules } from './rules';
import { newSerie, serieAnswer, serieDrop, serieShift, type SerieState, type SerieVerdict } from './serie';
import type { Question } from '../questionBank';
import type { Definition } from '../definitions';

export type Play = BuzzState | SerieState | DuelState;
export type RoundNo = 1 | 2 | 3;

/** Le champion en titre au début de la partie, et ses victoires consécutives */
export type Reign = { uid: string; streak: number };

export type Match = {
  v: 2;
  /** identifiant de la partie (les clés de buzz ne servent qu'une fois) */
  game: string;
  /**
   * intro : accueil ; roundIntro : annonce de la manche ; play : la manche se joue ; tiebreak : départage ;
   * roundEnd : qualifiés et éliminé annoncés ; champion : fin de la partie
   */
  stage: 'intro' | 'roundIntro' | 'play' | 'tiebreak' | 'roundEnd' | 'champion';
  /** heure du dernier changement d'étape (rythme de l'émission) */
  since: number;
  round: RoundNo;
  paused: boolean;
  pausedAt: number;
  /** candidats encore en course */
  players: string[];
  /** éliminés (ou partis), dans l'ordre */
  out: string[];
  /** éliminés à la fin de la dernière manche (pour l'annonce et le retrait de la scène) */
  justOut: string[];
  /** classement de la dernière manche terminée (meilleur d'abord) */
  ranking: string[];
  /** pendant un départage : ceux qui étaient déjà sûrs d'être qualifiés */
  sure: string[];
  tiebreaks: number;
  play: Play | null;
  reign: Reign | null;
  champion: string | null;
  /** victoires consécutives du champion (avec celle-ci) */
  streak: number;
  /** manche 1 : propositions affichées (le candidat touche la lettre ou répond à voix haute) ou question ouverte */
  r1Kind: 'qcm' | 'oral';
  rules: MatchRules;
};

export const ROUND_NAMES: Record<RoundNo, string> = { 1: 'Le Grand Buzz', 2: 'La Série d’Or', 3: 'Le Face-à-face' };

/** La manche par laquelle on commence selon le nombre de candidats (4 → Grand Buzz, 3 → Série d'Or, 2 → Face-à-face) */
export const roundFor = (n: number): RoundNo => (n >= 4 ? 1 : n === 3 ? 2 : 3);

export function newMatch(
  players: string[],
  game: string,
  now: number,
  opts: { reign?: Reign | null; r1Kind?: 'qcm' | 'oral'; rules?: MatchRules } = {},
): Match {
  return {
    v: 2,
    game,
    stage: 'intro',
    since: now,
    round: roundFor(players.length),
    paused: false,
    pausedAt: 0,
    players: [...players],
    out: [],
    justOut: [],
    ranking: [...players],
    sure: [],
    tiebreaks: 0,
    play: null,
    reign: opts.reign ?? null,
    champion: null,
    streak: 0,
    r1Kind: opts.r1Kind ?? 'qcm',
    rules: opts.rules ?? MATCH_RULES,
  };
}

const at = (m: Match, stage: Match['stage'], now: number, patch: Partial<Match> = {}): Match => ({ ...m, ...patch, stage, since: now });

/** Annonce de la manche (l'animateur présente son nom et ses règles) */
export const announceRound = (m: Match, now: number): Match => (m.stage === 'intro' || m.stage === 'roundEnd' ? at(m, 'roundIntro', now) : m);

/** La manche commence */
export function startRound(m: Match, now: number): Match {
  if (m.stage !== 'roundIntro') return m;
  const n = m.players.length;
  const r = m.rules;
  if (n <= 1) return crown(m, m.players[0] ?? null, now);
  if (m.round === 1) {
    return at(m, 'play', now, { play: newBuzzRound(m.players, Math.min(r.buzz.qualify, n - 1), r.buzz.target, 'main', m.game, 'r1') });
  }
  if (m.round === 2) {
    // le moins bien classé ouvre la manche, le meilleur passe en dernier
    const order = [...m.ranking.filter((p) => m.players.includes(p))].reverse();
    for (const p of m.players) if (!order.includes(p)) order.push(p);
    return at(m, 'play', now, { play: newSerie(order, Math.min(r.serie.qualify, n - 1), r.serie.seconds) });
  }
  // Face-à-face : le mieux classé de la manche précédente a la main sur la première définition
  const [a, b] = m.players as [string, string];
  const starter = m.ranking.find((p) => m.players.includes(p)) ?? a;
  return at(m, 'play', now, { play: newDuel([a, b], starter, r.duel.target, m.game, 'r3') });
}

/** Le champion est désigné */
function crown(m: Match, champion: string | null, now: number, loser?: string): Match {
  const streak = champion && m.reign?.uid === champion ? m.reign.streak + 1 : champion ? 1 : 0;
  const justOut = loser ? [loser] : [];
  return at(m, 'champion', now, {
    play: m.play,
    champion,
    streak,
    players: champion ? [champion] : [],
    out: [...m.out, ...justOut],
    justOut,
  });
}

/** Classement d'une manche terminée (meilleur d'abord) */
function rankingOf(p: Play): string[] {
  if (p.kind === 'buzz') {
    const rest = p.players.filter((x) => !p.qualified.includes(x)).sort((a, b) => (p.scores[b] ?? 0) - (p.scores[a] ?? 0));
    return [...p.qualified, ...rest];
  }
  if (p.kind === 'serie') return [...p.players].sort((a, b) => (p.scores[b] ?? 0) - (p.scores[a] ?? 0));
  return [...p.players].sort((a, b) => (p.scores[b] ?? 0) - (p.scores[a] ?? 0));
}

/**
 * La manche (ou le départage) est terminée : qualifiés, éliminés, départage si égalité, ou champion.
 * À appeler quand `play.phase === 'done'`.
 */
export function settle(m: Match, now: number): Match {
  const p = m.play;
  if (!p || p.phase !== 'done' || (m.stage !== 'play' && m.stage !== 'tiebreak')) return m;
  if (p.kind === 'duel') {
    const loser = p.players.find((x) => x !== p.champion);
    return crown(m, p.champion, now, loser);
  }
  // fin d'un départage : les places gagnées s'ajoutent à celles déjà sûres
  const won = m.stage === 'tiebreak' ? [...m.sure, ...p.qualified] : p.qualified;
  if (m.stage === 'play' && p.tie) {
    const tb = newBuzzRound(p.tie.players, p.tie.slots, 1, 'tiebreak', m.game, `r${m.round}tb${m.tiebreaks + 1}`);
    return at(m, 'tiebreak', now, { sure: p.qualified, tiebreaks: m.tiebreaks + 1, ranking: rankingOf(p), play: tb });
  }
  // classement final : les qualifiés dans l'ordre de la manche, puis les autres
  const base = m.stage === 'tiebreak' ? m.ranking : rankingOf(p);
  const qualified = base.filter((x) => won.includes(x) && m.players.includes(x));
  for (const x of won) if (!qualified.includes(x) && m.players.includes(x)) qualified.push(x);
  const justOut = m.players.filter((x) => !qualified.includes(x));
  return at(m, 'roundEnd', now, { players: qualified, out: [...m.out, ...justOut], justOut, ranking: qualified, sure: [] });
}

/** Manche suivante (après l'annonce des qualifiés) */
export function nextRound(m: Match, now: number): Match {
  if (m.stage !== 'roundEnd') return m;
  if (m.players.length <= 1) return crown(m, m.players[0] ?? null, now);
  const round = Math.max(m.round + 1, roundFor(m.players.length)) as RoundNo;
  return at(m, 'roundIntro', now, { round: Math.min(3, round) as RoundNo, play: null, justOut: [] });
}

// ───────── ce qui arrive de l'extérieur : buzz, voix, verdict, pause, départ ─────────

const inPlay = (m: Match) => (m.stage === 'play' || m.stage === 'tiebreak') && !m.paused && m.play;

/** Le serveur a désigné le premier buzz */
export function onBuzz(m: Match, uid: string, now: number): Match {
  const p = inPlay(m);
  if (!p) return m;
  if (p.kind === 'buzz') return { ...m, play: buzzIn(p, uid, m.rules.buzz, now) };
  if (p.kind === 'duel') return { ...m, play: duelBuzz(p, uid, m.rules.duel, now) };
  return m;
}

/** Le candidat qui a la parole a commencé à répondre */
export function onSpoke(m: Match): Match {
  const p = inPlay(m);
  if (!p) return m;
  if (p.kind === 'buzz') return { ...m, play: buzzSpoke(p) };
  if (p.kind === 'duel') return { ...m, play: duelSpoke(p) };
  return m;
}

/** Verdict sur la réponse du candidat qui a la parole (Grand Buzz, départage, Face-à-face) */
export function onVerdict(m: Match, ok: boolean, item: Question | Definition, now: number, given?: string): Match {
  const p = inPlay(m);
  if (!p) return m;
  if (p.kind === 'buzz' && 'choices' in item) return { ...m, play: buzzJudge(p, ok, item, m.rules.buzz, now, given) };
  if (p.kind === 'duel' && 'clues' in item) return { ...m, play: duelJudge(p, ok, item, m.rules.duel, now, given) };
  return m;
}

/** Série d'Or : réponse (ou « Je passe ») du candidat en jeu ; `next` : la question suivante */
export function onSerieAnswer(m: Match, verdict: SerieVerdict, q: Question, next: Question | null, now: number, given?: string): Match {
  const p = inPlay(m);
  if (!p || p.kind !== 'serie') return m;
  return { ...m, play: serieAnswer(p, verdict, q, next, now, given) };
}

/** Pause de l'hôte : tous les chronomètres s'arrêtent ; à la reprise, ils repartent d'où ils étaient */
export function setPaused(m: Match, paused: boolean, now: number): Match {
  if (paused === m.paused) return m;
  if (paused) return { ...m, paused: true, pausedAt: now };
  const d = now - m.pausedAt;
  const p = m.play;
  const play = !p ? p : p.kind === 'buzz' ? buzzShift(p, d) : p.kind === 'serie' ? serieShift(p, d) : duelShift(p, d);
  return { ...m, paused: false, pausedAt: 0, since: m.since + d, play };
}

/** Un candidat quitte la partie (déconnexion, exclusion) : il rejoint les spectateurs */
export function dropPlayer(m: Match, uid: string, current: Question | null, now: number): Match {
  if (!m.players.includes(uid)) return m;
  const p = m.play;
  let play = p;
  if (p && (m.stage === 'play' || m.stage === 'tiebreak')) {
    if (p.kind === 'buzz') play = buzzDrop(p, uid, current, m.rules.buzz, now);
    else if (p.kind === 'serie') play = serieDrop(p, uid);
    else play = duelDrop(p, uid);
  }
  const next: Match = { ...m, play, players: m.players.filter((x) => x !== uid), out: [...m.out, uid], sure: m.sure.filter((x) => x !== uid) };
  // finale : l'autre finaliste est champion
  if (play?.kind === 'duel' && play.phase === 'done') return settle(next, now);
  if (next.players.length <= 1 && next.stage !== 'champion') return crown(next, next.players[0] ?? null, now);
  return next;
}

// ───────── ce que le serveur publie pour les règles du buzzer ─────────

/** Clé de buzz ouverte en ce moment (null : buzzers fermés) */
export function openBuzzKey(m: Match): string | null {
  if (m.paused || (m.stage !== 'play' && m.stage !== 'tiebreak') || !m.play) return null;
  return m.play.kind === 'serie' ? null : m.play.buzzKey;
}

/** Candidats qui ne peuvent pas buzzer en ce moment */
export function lockedNow(m: Match): string[] {
  const p = m.play;
  if (!p || p.kind === 'serie') return [...m.players];
  if (p.kind === 'duel') return duelLocked(p);
  // seuls jouent ceux de la manche (ou du départage) pas encore qualifiés et pas bloqués sur cette question
  const active = activeOf(p);
  return m.players.filter((x) => !active.includes(x) || p.locked.includes(x));
}

// ───────── régie de l'hôte ─────────

/** L'hôte annule la question en cours (incident, question ambiguë) : pas de points, on passe à la suivante */
export function cancelCurrent(m: Match): Match {
  const p = m.play;
  if (!p || (m.stage !== 'play' && m.stage !== 'tiebreak')) return m;
  const cancelled = { uid: null, ok: false, answer: '—' };
  if (p.kind === 'buzz' && (p.phase === 'reading' || p.phase === 'answer'))
    return { ...m, play: { ...p, phase: 'reveal', floor: null, buzzKey: null, result: cancelled } };
  if (p.kind === 'duel' && (p.phase === 'clue' || p.phase === 'answer'))
    return { ...m, play: { ...p, phase: 'reveal', floor: null, buzzKey: null, result: cancelled } };
  return m;
}

/** L'hôte termine la partie : le mieux placé de la manche en cours est déclaré champion */
export function endMatch(m: Match, now: number): Match {
  if (m.stage === 'champion') return m;
  const top = (m.play ? rankingOf(m.play) : m.ranking).find((x) => m.players.includes(x)) ?? m.players[0] ?? null;
  return crown({ ...m, out: [...m.out, ...m.players.filter((x) => x !== top)] }, top, now);
}

/** Identifie la réponse attendue en ce moment (une réponse envoyée pour une autre question est ignorée) */
export function answerKey(m: Match): string {
  const p = m.play;
  if (!p) return `${m.game}-${m.stage}`;
  if (p.kind === 'buzz') return `${m.game}-${m.round}-${m.stage}-${p.qNo}-${p.attempt}`;
  if (p.kind === 'serie') return `${m.game}-${m.round}-s-${p.turn}-${p.qNo}`;
  return `${m.game}-${m.round}-d-${p.defNo}-${p.attempt}`;
}

/** Qui a la parole en ce moment (Grand Buzz, départage, Face-à-face) ou qui joue sa série */
export function speaker(m: Match): string | null {
  const p = m.play;
  if (!p || (m.stage !== 'play' && m.stage !== 'tiebreak')) return null;
  if (p.kind === 'serie') return p.phase === 'running' ? (p.order[p.turn] ?? null) : null;
  return p.phase === 'answer' ? p.floor : null;
}
