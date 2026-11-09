// Moteur du Défi des Champions : il décide seul des questions, des points, des éliminations et du champion.
// L'animateur IA (Deena ou Yves) ne fait qu'annoncer ce que le moteur a décidé.
// Les fonctions sont pures : un état entre, un nouvel état sort (faciles à tester, à rejouer, à tracer).
// Qui a buzzé en premier n'est PAS décidé ici : c'est le serveur (voir buzz.ts) ; le moteur reçoit le gagnant.

import type { Category, Question } from './questionBank';

export type HostId = 'deena' | 'yves';
export type Mode = 'oral' | 'qcm' | 'mixte';

export type ChampConfig = {
  host: HostId;
  title: string;
  description: string;
  /** public : tout le monde peut demander à jouer ; amis : seulement les invités */
  visibility: 'public' | 'amis';
  /** candidats sur scène (2 à 4) */
  seats: number;
  /** manches (la dernière est la finale) */
  rounds: number;
  perRound: number;
  /** secondes pour répondre après un buzz */
  answerSec: number;
  category: Category | 'all';
  /** oral : questions ouvertes, réponse à voix haute ; qcm : 4 propositions ; mixte : les deux */
  mode: Mode;
  comments: 'all' | 'followers' | 'none';
  gifts: boolean;
  queue: boolean;
  /** règles réglables après les premiers tests */
  rules: Rules;
};

export type Rules = {
  /** points d'une bonne réponse (manches de qualification, puis finale) */
  good: number;
  goodFinal: number;
  /** points retirés pour une mauvaise réponse (0 = rien) */
  wrong: number;
  /** éliminés à la fin de chaque manche de qualification */
  outPerRound: number;
  /** nombre de finalistes */
  finalists: number;
  /** secondes laissées pour buzzer une fois la question entièrement lue */
  openSec: number;
};

export const DEFAULT_RULES: Rules = { good: 10, goodFinal: 20, wrong: 0, outPerRound: 1, finalists: 2, openSec: 6 };

export const DEFAULT_CONFIG: ChampConfig = {
  host: 'yves',
  title: 'Le Défi des Champions',
  description: '',
  visibility: 'public',
  seats: 4,
  rounds: 3,
  perRound: 5,
  answerSec: 8,
  category: 'all',
  mode: 'mixte',
  comments: 'all',
  gifts: true,
  queue: true,
  rules: DEFAULT_RULES,
};

export type Phase = 'lobby' | 'intro' | 'reading' | 'answer' | 'reveal' | 'roundEnd' | 'champion';
export type Mood = 'neutral' | 'happy' | 'sad' | 'excited' | 'point' | 'clap';

/** Ce que tout le monde voit d'une question (jamais la réponse avant qu'elle soit révélée) */
export type PublicQ = { id: string; text: string; kind: 'oral' | 'qcm'; choices?: string[]; category: Category };

export type Show = {
  v: 1;
  /** identifiant de la partie (les clés de buzz ne servent qu'une fois, même si on relance une émission) */
  game: string;
  phase: Phase;
  paused: boolean;
  round: number;
  qNo: number;
  q: PublicQ | null;
  /** lecture de la question : à partir de quel mot, depuis quand (horloge de l'hôte) */
  readFrom: number;
  readAt: number;
  /** mots déjà lus quand la lecture s'est arrêtée (buzz, pause) */
  wordsShown: number;
  /** clé de buzz ouverte (null : buzzers fermés). Change à chaque nouvelle tentative. */
  buzzKey: string | null;
  attempt: number;
  /** candidats qui ne peuvent plus buzzer sur cette question */
  locked: string[];
  /** candidat qui a la parole */
  floor: string | null;
  floorEndsAt: number;
  /** la question est entièrement lue : on peut encore buzzer jusqu'à cette heure */
  openEndsAt: number;
  players: string[];
  out: string[];
  scores: Record<string, number>;
  /** heure du dernier point marqué (départage : celui qui a marqué le plus tard est éliminé) */
  reachedAt: Record<string, number>;
  good: Record<string, number>;
  result: { uid: string | null; ok: boolean; answer: string; given?: string; fact?: string } | null;
  champion: string | null;
  /** éliminés à la fin de la dernière manche (pour l'annonce) */
  justOut: string[];
};

export const WORDS_PER_SEC = 2.6;
export const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

export const isFinal = (s: Show, cfg: ChampConfig) => s.round >= cfg.rounds;

export function newShow(players: string[], game: string): Show {
  return {
    v: 1,
    game,
    phase: 'intro',
    paused: false,
    round: 1,
    qNo: 0,
    q: null,
    readFrom: 0,
    readAt: 0,
    wordsShown: 0,
    buzzKey: null,
    attempt: 0,
    locked: [],
    floor: null,
    floorEndsAt: 0,
    openEndsAt: 0,
    players: [...players],
    out: [],
    scores: Object.fromEntries(players.map((p) => [p, 0])),
    reachedAt: Object.fromEntries(players.map((p) => [p, 0])),
    good: Object.fromEntries(players.map((p) => [p, 0])),
    result: null,
    champion: null,
    justOut: [],
  };
}

/** Choisit la prochaine question dans la banque (catégorie, difficulté qui monte, jamais deux fois la même) */
export function pickQuestion(bank: Question[], cfg: ChampConfig, round: number, used: Set<string>, rnd = Math.random): Question | null {
  const pool = bank.filter((q) => !used.has(q.id) && (cfg.category === 'all' || q.category === cfg.category));
  if (!pool.length) return null;
  // manche 1 : plutôt facile ; finale : plutôt difficile
  const want = Math.min(3, Math.max(1, Math.round(1 + ((round - 1) * 2) / Math.max(1, cfg.rounds - 1)))) as 1 | 2 | 3;
  const near = pool.filter((q) => Math.abs(q.difficulty - want) <= 1);
  const from = near.length ? near : pool;
  return from[Math.floor(rnd() * from.length)];
}

const keyOf = (s: Show, q: PublicQ, attempt: number) => `${s.game}-r${s.round}q${s.qNo}-${q.id}-${attempt}`;

/** Une nouvelle question : l'animateur commence à la lire, les buzzers s'ouvrent tout de suite */
export function askQuestion(s: Show, q: Question, cfg: ChampConfig, now: number, rnd = Math.random): Show {
  const kind: 'oral' | 'qcm' = cfg.mode === 'mixte' ? (rnd() < 0.5 ? 'oral' : 'qcm') : cfg.mode;
  const pub: PublicQ = { id: q.id, text: q.text, kind, category: q.category, ...(kind === 'qcm' ? { choices: [...q.choices] } : {}) };
  const qNo = s.qNo + 1;
  const next = {
    ...s,
    phase: 'reading' as const,
    qNo,
    q: pub,
    readFrom: 0,
    readAt: now,
    wordsShown: 0,
    attempt: 0,
    locked: [],
    floor: null,
    floorEndsAt: 0,
    openEndsAt: 0,
    result: null,
    justOut: [],
  };
  return { ...next, buzzKey: keyOf(next, pub, 0) };
}

/** Combien de mots de la question sont lus à cet instant */
export function wordsAt(s: Show, now: number) {
  if (!s.q) return 0;
  const total = wordsOf(s.q.text).length;
  if (s.phase === 'reading' && !s.paused) return Math.min(total, s.readFrom + Math.floor(((now - s.readAt) / 1000) * WORDS_PER_SEC));
  // lecture arrêtée (buzz, pause) : on reste au mot où elle s'est arrêtée
  if (s.phase === 'answer' || s.phase === 'reading') return Math.min(total, s.wordsShown);
  return total;
}

/** Heure à laquelle la lecture sera finie */
export function readEndsAt(s: Show) {
  if (!s.q) return s.readAt;
  const left = wordsOf(s.q.text).length - s.readFrom;
  return s.readAt + Math.ceil((left / WORDS_PER_SEC) * 1000);
}

/** Le serveur a désigné le premier buzz : ce candidat prend la parole, la lecture s'arrête */
export function giveFloor(s: Show, uid: string, cfg: ChampConfig, now: number): Show {
  if (s.phase !== 'reading' || s.paused || s.floor || !s.players.includes(uid) || s.locked.includes(uid)) return s;
  return { ...s, phase: 'answer', floor: uid, wordsShown: wordsAt(s, now), buzzKey: null, floorEndsAt: now + cfg.answerSec * 1000 };
}

/** Verdict sur la réponse du candidat qui a la parole (oral : l'hôte ou la reconnaissance vocale ; QCM : automatique) */
export function judge(s: Show, ok: boolean, q: Question, cfg: ChampConfig, now: number, given?: string): Show {
  const uid = s.floor;
  if (s.phase !== 'answer' || !uid) return s;
  const final = isFinal(s, cfg);
  if (ok) {
    const pts = final ? cfg.rules.goodFinal : cfg.rules.good;
    return {
      ...s,
      phase: 'reveal',
      floor: null,
      buzzKey: null,
      wordsShown: wordsOf(s.q?.text ?? '').length,
      scores: { ...s.scores, [uid]: (s.scores[uid] ?? 0) + pts },
      reachedAt: { ...s.reachedAt, [uid]: now },
      good: { ...s.good, [uid]: (s.good[uid] ?? 0) + 1 },
      result: { uid, ok: true, answer: q.answer, given, fact: q.fact },
    };
  }
  const scores = cfg.rules.wrong ? { ...s.scores, [uid]: Math.max(0, (s.scores[uid] ?? 0) - cfg.rules.wrong) } : s.scores;
  const locked = [...s.locked, uid];
  const left = s.players.filter((p) => !locked.includes(p));
  // plus personne ne peut buzzer : on révèle la réponse
  if (!left.length) {
    return {
      ...s,
      phase: 'reveal',
      floor: null,
      buzzKey: null,
      locked,
      scores,
      wordsShown: wordsOf(s.q?.text ?? '').length,
      result: { uid: null, ok: false, answer: q.answer, fact: q.fact },
    };
  }
  // les autres peuvent buzzer : la lecture reprend là où elle s'était arrêtée
  const attempt = s.attempt + 1;
  const total = wordsOf(s.q?.text ?? '').length;
  const resumed = {
    ...s,
    phase: 'reading' as const,
    floor: null,
    locked,
    scores,
    attempt,
    readFrom: s.wordsShown,
    readAt: now,
    result: { uid, ok: false, answer: '', given },
  };
  return { ...resumed, buzzKey: s.q ? keyOf(s, s.q, attempt) : null, openEndsAt: s.wordsShown >= total ? now + cfg.rules.openSec * 1000 : 0 };
}

/** Le temps passe (appelé par l'hôte chaque seconde) : fin de lecture, délai de buzz, délai de réponse */
export function tick(s: Show, q: Question | null, cfg: ChampConfig, now: number): Show {
  if (s.paused || !q) return s;
  if (s.phase === 'answer' && s.floor && now >= s.floorEndsAt) return judge(s, false, q, cfg, now);
  if (s.phase === 'reading') {
    const end = readEndsAt(s);
    if (now >= end && !s.openEndsAt) return { ...s, openEndsAt: end + cfg.rules.openSec * 1000 };
    if (s.openEndsAt && now >= s.openEndsAt) {
      return {
        ...s,
        phase: 'reveal',
        buzzKey: null,
        wordsShown: wordsOf(s.q?.text ?? '').length,
        result: { uid: null, ok: false, answer: q.answer, fact: q.fact },
      };
    }
  }
  return s;
}

/** Après la réponse : question suivante, fin de manche (éliminations), ou champion */
export function afterReveal(s: Show, cfg: ChampConfig): Show {
  if (s.qNo < cfg.perRound) return { ...s, phase: 'reading', q: null }; // l'hôte enchaîne avec askQuestion
  return endRound(s, cfg);
}

/** Classement : plus de points d'abord ; à égalité, celui qui a marqué en premier passe devant */
export function ranking(s: Show) {
  return [...s.players].sort((a, b) => (s.scores[b] ?? 0) - (s.scores[a] ?? 0) || (s.reachedAt[a] || Infinity) - (s.reachedAt[b] || Infinity));
}

export function endRound(s: Show, cfg: ChampConfig): Show {
  const rank = ranking(s);
  if (isFinal(s, cfg) || rank.length <= 1) {
    return { ...s, phase: 'champion', q: null, buzzKey: null, champion: rank[0] ?? null, justOut: [] };
  }
  // manche de qualification : les derniers sont éliminés, sans descendre sous le nombre de finalistes
  const isLastQualif = s.round + 1 >= cfg.rounds;
  const keep = isLastQualif ? Math.min(rank.length, cfg.rules.finalists) : Math.max(cfg.rules.finalists, rank.length - cfg.rules.outPerRound);
  const players = rank.slice(0, keep);
  const justOut = rank.slice(keep);
  return { ...s, phase: 'roundEnd', q: null, buzzKey: null, players, out: [...s.out, ...justOut], justOut };
}

/** Manche suivante */
export function nextRound(s: Show): Show {
  return { ...s, phase: 'reading', round: s.round + 1, qNo: 0, q: null, justOut: [], result: null };
}

/** L'hôte annule la question (incident, question ambiguë) : pas de points, on passe */
export function cancelQuestion(s: Show): Show {
  return { ...s, phase: 'reveal', floor: null, buzzKey: null, result: { uid: null, ok: false, answer: '—' } };
}

/** Pause / reprise par l'hôte : la lecture reprend au même mot */
export function setPaused(s: Show, paused: boolean, now: number): Show {
  if (paused === s.paused) return s;
  if (paused)
    return {
      ...s,
      paused: true,
      wordsShown: wordsAt(s, now),
      floorEndsAt: s.floorEndsAt ? s.floorEndsAt - now : 0,
      openEndsAt: s.openEndsAt ? s.openEndsAt - now : 0,
    };
  // à la reprise, les délais restants repartent de maintenant
  return {
    ...s,
    paused: false,
    readFrom: s.phase === 'reading' ? s.wordsShown : s.readFrom,
    readAt: now,
    floorEndsAt: s.floorEndsAt ? now + s.floorEndsAt : 0,
    openEndsAt: s.openEndsAt ? now + s.openEndsAt : 0,
  };
}

/** Un candidat quitte la partie (exclu, parti) : il garde ses points mais ne joue plus */
export function dropPlayer(s: Show, uid: string, cfg: ChampConfig, q: Question | null, now: number): Show {
  if (!s.players.includes(uid)) return s;
  let next: Show = s.floor === uid && q ? judge(s, false, q, cfg, now) : s;
  next = { ...next, players: next.players.filter((p) => p !== uid), out: [...next.out, uid] };
  if (next.players.length <= 1 && next.phase !== 'champion') return { ...next, phase: 'champion', q: null, buzzKey: null, champion: next.players[0] ?? null };
  return next;
}
