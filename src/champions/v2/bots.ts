// Les candidats virtuels du mode démo : ils buzzent, répondent juste ou faux, se taisent parfois,
// disent « Je passe ». Ils passent par les mêmes entrées que les vrais candidats (onBuzz, onVerdict…).

import type { Content } from './director';
import { marked } from './director';
import { lockedNow, onBuzz, onSerieAnswer, onSpoke, onVerdict, openBuzzKey, type Match } from './match';
import { serieCurrent } from './serie';

export type Bot = { id: string; skill: number };

/** Mémoire des candidats virtuels entre deux appels */
export type BotMemory = { key: string; answerAt: number; silent: boolean; serieKey: string; serieAt: number };
export const newBotMemory = (): BotMemory => ({ key: '', answerAt: 0, silent: false, serieKey: '', serieAt: 0 });

/** Fait jouer les candidats virtuels à l'instant `now` (appelé plusieurs fois par seconde) */
export function botsTick(m: Match, bots: Bot[], mem: BotMemory, c: Content, now: number, dt: number, rnd = Math.random): Match {
  if (m.paused || (m.stage !== 'play' && m.stage !== 'tiebreak') || !m.play) return m;
  const p = m.play;
  const skill = (id: string) => bots.find((b) => b.id === id)?.skill ?? 0;
  const isBot = (id: string | null) => !!id && bots.some((b) => b.id === id);
  const perSec = (x: number) => 1 - Math.pow(1 - x, dt / 1000);
  let cur = m;
  const apply = (f: (x: Match) => Match) => {
    cur = marked(cur, f(cur), now);
  };

  // Grand Buzz / départage : ils buzzent quand ils pensent savoir
  if (p.kind === 'buzz' && p.phase === 'reading' && openBuzzKey(m)) {
    const locked = lockedNow(m);
    for (const b of bots) {
      if (!m.players.includes(b.id) || locked.includes(b.id)) continue;
      if (rnd() < perSec(0.08 + 0.12 * b.skill)) {
        apply((x) => onBuzz(x, b.id, now));
        break;
      }
    }
  }
  // Face-à-face : celui qui a la main buzze, de plus en plus volontiers au fil des indices
  if (p.kind === 'duel' && p.phase === 'clue' && isBot(p.hand) && rnd() < perSec(0.04 + 0.06 * p.clue + 0.05 * skill(p.hand))) {
    apply((x) => onBuzz(x, p.hand, now));
  }
  // ils répondent après un petit temps de réflexion
  const q = cur.play;
  if (q && (q.kind === 'buzz' || q.kind === 'duel') && q.phase === 'answer' && isBot(q.floor)) {
    const key = `${q.kind}-${q.floor}-${q.kind === 'buzz' ? q.qNo : q.defNo}-${q.attempt}`;
    if (mem.key !== key) {
      mem.key = key;
      mem.answerAt = now + 900 + rnd() * 2200;
      mem.silent = rnd() < 0.05;
    }
    if (!mem.silent && now >= mem.answerAt) {
      const s = skill(q.floor!);
      const ok = q.kind === 'buzz' ? rnd() < 0.45 + 0.25 * s : rnd() < 0.2 + 0.18 * q.clue + 0.15 * s;
      const item = q.kind === 'buzz' ? (q.q ? c.questionById(q.q.id) : null) : q.def ? c.definitionById(q.def.id) : null;
      if (item) apply((x) => onVerdict(onSpoke(x), ok, item, now, ok ? item.answer : undefined));
    }
  }
  // Série d'Or : le candidat virtuel en jeu répond vite
  if (q && q.kind === 'serie' && q.phase === 'running' && q.q && isBot(serieCurrent(q))) {
    const key = `${q.turn}-${q.qNo}`;
    if (mem.serieKey !== key) {
      mem.serieKey = key;
      mem.serieAt = now + 1300 + rnd() * 2200;
    }
    if (now >= mem.serieAt) {
      const s = skill(serieCurrent(q)!);
      const r = rnd();
      const v = r < 0.08 ? 'pass' : r < 0.08 + 0.5 + 0.25 * s ? 'ok' : 'no';
      const item = c.questionById(q.q.id);
      if (item) apply((x) => onSerieAnswer(x, v, item, c.serieQuestion(x), now, v === 'ok' ? item.answer : undefined));
    }
  }
  return cur;
}
