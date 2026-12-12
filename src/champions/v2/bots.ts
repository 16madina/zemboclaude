// Les candidats virtuels (démo, ou montés sur scène pour tester) : ils buzzent, répondent juste ou faux, se taisent parfois,
// choisissent leur thème à la Série d'Or. Ils passent par les mêmes entrées que les vrais candidats (onBuzz, onVerdict…).

import type { Content } from './director';
import { marked } from './director';
import { lockedNow, onBuzz, onDuelChoose, onSerieAnswer, onSerieChoose, onSpoke, onVerdict, openBuzzKey, type Match } from './match';
import { serieCurrent, seriePickLeft, seriePicker } from './serie';
import { readEnd } from './common';

export type Bot = { id: string; skill: number };

/** Mémoire des candidats virtuels entre deux appels */
export type BotMemory = {
  key: string;
  answerAt: number;
  silent: boolean;
  serieKey: string;
  serieAt: number;
  pickKey: string;
  pickAt: number;
  /** Grand Buzz : à quelle heure chaque candidat virtuel buzzera sur cette question (Infinity : il ne sait pas) */
  buzzKey: string;
  buzzAt: Record<string, number>;
};
/** Fin d'une attente (le narrateur parlait) : leurs heures prévues sont décalées d'autant ; `mark` évite de décaler deux fois */
export function shiftBotMemory(mem: BotMemory & { shiftMark?: string }, d: number, mark: string) {
  if (mem.shiftMark === mark) return;
  mem.shiftMark = mark;
  mem.answerAt += d;
  mem.serieAt += d;
  mem.pickAt += d;
  for (const k of Object.keys(mem.buzzAt)) mem.buzzAt[k] += d;
}
export const newBotMemory = (): BotMemory => ({ key: '', answerAt: 0, silent: false, serieKey: '', serieAt: 0, pickKey: '', pickAt: 0, buzzKey: '', buzzAt: {} });

/** Fait jouer les candidats virtuels à l'instant `now` (appelé plusieurs fois par seconde) */
export function botsTick(m: Match, bots: Bot[], mem: BotMemory, c: Content, now: number, dt: number, rnd = Math.random): Match {
  if (m.paused || m.hold || (m.stage !== 'play' && m.stage !== 'tiebreak') || !m.play) return m;
  const p = m.play;
  const skill = (id: string) => bots.find((b) => b.id === id)?.skill ?? 0;
  const isBot = (id: string | null) => !!id && bots.some((b) => b.id === id);
  const perSec = (x: number) => 1 - Math.pow(1 - x, dt / 1000);
  let cur = m;
  const apply = (f: (x: Match) => Match) => {
    cur = marked(cur, f(cur), now);
  };

  // Grand Buzz / départage : ils laissent aux vrais joueurs le temps d'écouter la question.
  // Chacun décide s'il connaît la réponse ; il ne buzze jamais pendant la lecture, mais plusieurs secondes après la fin
  // (le temps pour un vrai joueur de lire les propositions et de buzzer). Un sur quatre environ ne sait pas.
  if (p.kind === 'buzz' && p.phase === 'reading' && p.q && openBuzzKey(m)) {
    const key = `${m.game}-${p.tag}-${p.qNo}-${p.attempt}`;
    if (mem.buzzKey !== key) {
      mem.buzzKey = key;
      mem.buzzAt = {};
      const end = readEnd(p.q.text, p.readFrom, p.readAt);
      for (const b of bots) {
        if (rnd() < 0.28 - 0.12 * b.skill) mem.buzzAt[b.id] = Infinity;
        // première lecture : ils laissent 4 à 8 secondes aux vrais joueurs après la fin de la question ;
        // après une mauvaise réponse (la question est connue), un peu moins
        else mem.buzzAt[b.id] = end + (p.attempt ? 2500 + rnd() * 2500 : 4000 + rnd() * 4000) - 500 * b.skill;
      }
    }
    const locked = lockedNow(m);
    const ready = bots
      .filter((b) => m.players.includes(b.id) && !locked.includes(b.id) && now >= (mem.buzzAt[b.id] ?? Infinity))
      .sort((a, b) => mem.buzzAt[a.id] - mem.buzzAt[b.id]);
    if (ready.length) apply((x) => onBuzz(x, ready[0].id, now));
  }
  // Face-à-face : le candidat désigné prend la main (le plus souvent) ou la laisse, après un instant de réflexion
  if (p.kind === 'duel' && p.phase === 'choose' && isBot(p.chooser) && now >= p.chooseAt + 900 + (p.defNo % 3) * 500) {
    const take = rnd() < 0.8;
    apply((x) => onDuelChoose(x, p.chooser, take, now));
  }
  // Face-à-face : celui qui a la main buzze, de plus en plus volontiers au fil des zones
  if (p.kind === 'duel' && p.phase === 'clue' && isBot(p.hand) && !p.blocked.includes(p.hand) && rnd() < perSec(0.05 + 0.08 * p.zone + 0.05 * skill(p.hand))) {
    apply((x) => onBuzz(x, p.hand, now));
  }
  // ils répondent après un petit temps de réflexion
  const q = cur.play;
  if (q && (q.kind === 'buzz' || q.kind === 'duel') && q.phase === 'answer' && isBot(q.floor)) {
    const key = `${q.kind}-${q.floor}-${q.kind === 'buzz' ? q.qNo : q.defNo}-${q.attempt}`;
    if (mem.key !== key) {
      mem.key = key;
      mem.answerAt = now + 1500 + rnd() * 2000;
      mem.silent = rnd() < 0.05;
    }
    if (!mem.silent && now >= mem.answerAt) {
      const s = skill(q.floor!);
      const ok = q.kind === 'buzz' ? rnd() < 0.45 + 0.25 * s : rnd() < 0.25 + 0.18 * q.zone + 0.15 * s;
      const item = q.kind === 'buzz' ? (q.q ? c.questionById(q.q.id) : null) : q.def ? c.definitionById(q.def.id) : null;
      if (item) apply((x) => onVerdict(onSpoke(x), ok, item, now, ok ? item.answer : undefined));
    }
  }
  // Série d'Or : le candidat virtuel qui choisit son thème réfléchit un instant, puis en prend un au hasard
  if (q && q.kind === 'serie' && q.phase === 'pick' && isBot(seriePicker(q))) {
    const who = seriePicker(q)!;
    const key = `${m.game}-${who}`;
    if (mem.pickKey !== key) {
      mem.pickKey = key;
      mem.pickAt = now + 1500 + rnd() * 2000;
    }
    const left = seriePickLeft(q);
    if (now >= mem.pickAt && left.length) apply((x) => onSerieChoose(x, who, left[Math.floor(rnd() * left.length)], now));
  }
  // Série d'Or : le candidat virtuel en jeu répond vite (toujours une réponse, bonne ou mauvaise)
  if (q && q.kind === 'serie' && q.phase === 'running' && q.q && isBot(serieCurrent(q))) {
    const key = `${q.turn}-${q.qNo}`;
    if (mem.serieKey !== key) {
      mem.serieKey = key;
      mem.serieAt = now + 1300 + rnd() * 2200;
    }
    if (now >= mem.serieAt) {
      const s = skill(serieCurrent(q)!);
      const v = rnd() < 0.55 + 0.25 * s ? 'ok' : 'no';
      const item = c.questionById(q.q.id);
      if (item) apply((x) => onSerieAnswer(x, v, item, c.serieQuestion(x), now, v === 'ok' ? item.answer : undefined));
    }
  }
  return cur;
}
