// Ce que dit l'animateur IA, déduit de ce que le moteur vient de décider (il n'invente jamais un score).
// On compare l'état d'avant et l'état d'après : chaque changement donne une ou plusieurs répliques,
// et des ordres pour l'avatar (lire un texte, se taire net au buzz).

import type { HostEvent } from '../hosts';
import type { Match } from './match';
import { serieCurrent } from './serie';

export type Vars = { name?: string; names?: string[]; round?: number; answer?: string; theme?: string; score?: number; points?: number; streak?: number; target?: number; seconds?: number };

/** Une réplique (ou un ordre) ; `delay` : après combien de ms (pour enchaîner deux phrases) */
export type Cue = { ev?: HostEvent; vars?: Vars; delay?: number; read?: string; stop?: number | null };

export function cues(prev: Match | null, m: Match, nameOf: (id: string | null | undefined) => string, themeLabel: (m: Match) => string): Cue[] {
  const out: Cue[] = [];
  if (!prev || prev.game !== m.game) {
    if (m.stage === 'intro') out.push({ ev: 'intro' }, { ev: 'welcome', vars: { names: m.players.map(nameOf) }, delay: 3400 });
    return out;
  }
  // ── changements d'étape ──
  if (m.stage !== prev.stage) {
    if (m.stage === 'roundIntro') out.push({
        ev: m.round === 1 ? 'round1' : m.round === 2 ? 'round2' : 'round3',
        vars: { target: m.round === 1 ? m.rules.buzz.target : m.rules.duel.target, seconds: m.rules.serie.seconds },
      });
    if (m.stage === 'tiebreak' && m.play?.kind === 'buzz') out.push({ ev: 'tiebreak', vars: { names: m.play.players.map(nameOf) } });
    if (m.stage === 'roundEnd') {
      out.push({ ev: 'roundQualified', vars: { names: m.players.map(nameOf) } });
      if (m.justOut.length) out.push({ ev: 'out', vars: { names: m.justOut.map(nameOf) }, delay: 3600 });
    }
    if (m.stage === 'champion' && m.champion) {
      out.push({ ev: 'champion', vars: { name: nameOf(m.champion) } });
      if (m.streak > 1) out.push({ ev: 'streak', vars: { name: nameOf(m.champion), streak: m.streak }, delay: 3600 });
    }
  }
  const a = prev.play;
  const b = m.play;
  if (!b || (m.stage !== 'play' && m.stage !== 'tiebreak')) return out;

  // ── Grand Buzz et départages ──
  if (b.kind === 'buzz') {
    const pa = a?.kind === 'buzz' ? a : null;
    if (b.phase === 'reading' && b.q && (!pa || pa.qNo !== b.qNo)) out.push({ ev: 'question', read: b.q.text });
    if (pa && pa.phase === 'reading' && b.phase === 'answer')
      out.push({ stop: Math.max(0, m.players.indexOf(b.floor ?? '')) }, { ev: 'buzz', vars: { name: nameOf(b.floor) } });
    if (pa && pa.phase === 'answer' && b.phase === 'reading' && b.result) out.push({ ev: 'wrong', vars: { name: nameOf(b.result.uid) } });
    if (pa && pa.phase !== 'reveal' && b.phase === 'reveal' && b.result) {
      if (b.result.ok) {
        out.push({ ev: 'good', vars: { name: nameOf(b.result.uid), answer: b.result.answer } });
        const newly = b.qualified.filter((x) => !pa.qualified.includes(x));
        if (newly.length && b.purpose === 'main') out.push({ ev: 'qualified', vars: { name: nameOf(newly[0]), target: m.rules.buzz.target }, delay: 2600 });
      } else out.push({ ev: 'nobody', vars: { answer: b.result.answer } });
    }
  }

  // ── Série d'Or ──
  if (b.kind === 'serie') {
    const pa = a?.kind === 'serie' ? a : null;
    if (b.phase === 'ready' && serieCurrent(b) && (!pa || pa.turn !== b.turn || pa.kind !== b.kind || prev.stage !== m.stage)) {
      out.push({ ev: 'serieTurn', vars: { name: nameOf(serieCurrent(b)), theme: themeLabel(m), seconds: m.rules.serie.seconds } });
    }
    if (b.phase === 'running' && b.q && (!pa || pa.qNo !== b.qNo || pa.phase !== 'running')) out.push({ read: b.q.text });
    if (pa?.phase === 'running' && b.phase === 'turnEnd') {
      const who = serieCurrent(pa);
      out.push({ ev: 'serieEnd', vars: { name: nameOf(who), score: who ? (b.scores[who] ?? 0) : 0 } });
    }
  }

  // ── Face-à-face ──
  if (b.kind === 'duel') {
    const pa = a?.kind === 'duel' ? a : null;
    if (b.phase === 'clue' && b.def && (!pa || pa.defNo !== b.defNo)) out.push({ ev: 'definition' }, { read: b.def.clues[0], delay: 1200 });
    else if (b.phase === 'clue' && b.def && pa && pa.defNo === b.defNo && pa.clue !== b.clue) out.push({ read: b.def.clues[b.clue] });
    if (pa && pa.phase === 'clue' && b.phase === 'answer')
      out.push({ stop: Math.max(0, b.players.indexOf(b.floor ?? '')) }, { ev: 'buzz', vars: { name: nameOf(b.floor) } });
    if (pa && pa.phase === 'answer' && b.phase === 'clue' && pa.hand !== b.hand) out.push({ ev: 'handTo', vars: { name: nameOf(b.hand) } });
    if (pa && pa.phase !== 'reveal' && b.phase === 'reveal' && b.result) {
      if (b.result.ok) out.push({ ev: 'duelGood', vars: { name: nameOf(b.result.uid), answer: b.result.answer, points: b.result.points } });
      else out.push({ ev: 'nobody', vars: { answer: b.result.answer } });
    }
  }
  return out;
}
