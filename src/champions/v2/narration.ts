// Ce que dit l'animateur IA, déduit de ce que le moteur vient de décider (il n'invente jamais un score).
// On compare l'état d'avant et l'état d'après : chaque changement donne une ou plusieurs répliques,
// et des ordres pour l'avatar (lire un texte, se taire net au buzz).

import type { HostEvent } from '../hosts';
import type { Match } from './match';
import { serieCurrent, seriePickLeft, seriePicker } from './serie';
import { CATEGORY_LABEL } from './content';
import { duelWords } from './duel';
import { wordsOf } from './common';
import { WORDS_PER_SEC } from './rules';
import { joinNames } from '../hosts';

const themesOf = (list: string[]) => joinNames(list.map((c) => CATEGORY_LABEL[c as keyof typeof CATEGORY_LABEL] ?? c)).replace(/ et ([^ ]+)$/, ' ou $1');

export type Vars = { name?: string; names?: string[]; round?: number; answer?: string; theme?: string; score?: number; points?: number; streak?: number; target?: number; seconds?: number };

/** Une réplique (ou un ordre) ; `delay` : après combien de ms (pour enchaîner deux phrases) */
/** `readAt` / `wps` : la lecture commence à cette heure, à cette vitesse (mots par seconde), comme le texte à l'écran */
export type Cue = { ev?: HostEvent; vars?: Vars; delay?: number; read?: string; readAt?: number; wps?: number; stop?: number | null };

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
    if (b.phase === 'reading' && b.q && (!pa || pa.qNo !== b.qNo)) out.push({ ev: 'question', read: b.q.text, readAt: b.readAt, wps: WORDS_PER_SEC });
    if (pa && pa.phase === 'reading' && b.phase === 'answer')
      out.push({ stop: Math.max(0, m.players.indexOf(b.floor ?? '')) }, { ev: 'buzz', vars: { name: nameOf(b.floor) } });
    if (pa && pa.phase === 'answer' && b.phase === 'reading' && b.result) {
      out.push({ ev: b.result.late ? 'timeout' : 'wrong', vars: { name: nameOf(b.result.uid) } });
      // puis il reprend la lecture là où le buzz l'avait coupée, en même temps que le texte
      const rest = b.q ? wordsOf(b.q.text).slice(b.readFrom).join(' ') : '';
      // (pas s'il ne reste qu'un signe de ponctuation)
      if (/[\p{L}\d]/u.test(rest)) out.push({ read: rest, readAt: b.readAt, wps: WORDS_PER_SEC });
    }
    if (pa && pa.phase !== 'reveal' && b.phase === 'reveal' && b.result) {
      if (b.result.ok) {
        out.push({ ev: 'good', vars: { name: nameOf(b.result.uid), answer: b.result.answer } });
        const newly = b.qualified.filter((x) => !pa.qualified.includes(x));
        if (newly.length && b.purpose === 'main') out.push({ ev: 'qualified', vars: { name: nameOf(newly[0]), target: m.rules.buzz.target }, delay: 2600 });
      } else if (pa.phase === 'answer' && b.result.uid) {
        // il vient de se tromper (ou n'a rien dit à temps) et personne d'autre ne peut répondre : on le dit, avec la bonne réponse
        out.push({ ev: b.result.late ? 'timeoutEnd' : 'wrongEnd', vars: { name: nameOf(b.result.uid), answer: b.result.answer } });
      } else out.push({ ev: 'nobody', vars: { answer: b.result.answer } });
    }
  }

  // ── Série d'Or ──
  if (b.kind === 'serie') {
    const pa = a?.kind === 'serie' ? a : null;
    // le choix des thèmes : le meilleur d'abord, puis le suivant, le dernier prend ce qui reste
    const picker = seriePicker(b);
    const pickedBefore = pa ? Object.keys(pa.picks).length : 0;
    const pickedNow = Object.keys(b.picks).length;
    let afterPicks = 0;
    if (pa && pickedNow > pickedBefore && b.offer.length > 1) {
      const newly = b.pickOrder.filter((x) => b.picks[x] && !pa.picks[x]);
      // le dernier n'a pas choisi : il prend le thème qui reste
      const auto = b.phase !== 'pick' && newly.length >= 2 ? newly[newly.length - 1] : null;
      for (const uid of newly) {
        out.push({ ev: uid === auto ? 'serieLast' : 'seriePicked', vars: { name: nameOf(uid), theme: themesOf([b.picks[uid]]) }, delay: afterPicks });
        afterPicks += 2200;
      }
      if (picker) out.push({ ev: 'seriePickNext', vars: { name: nameOf(picker), theme: themesOf(seriePickLeft(b)) }, delay: afterPicks });
    } else if (picker && (!pa || !pa.offer.length)) {
      out.push({ ev: 'seriePick', vars: { name: nameOf(picker), theme: themesOf(b.offer) } });
    }
    if (b.phase === 'ready' && serieCurrent(b) && (!pa || pa.phase === 'pick' || pa.turn !== b.turn || prev.stage !== m.stage)) {
      out.push({ ev: 'serieTurn', vars: { name: nameOf(serieCurrent(b)), theme: themeLabel(m), seconds: m.rules.serie.seconds }, delay: afterPicks });
    }
    if (b.phase === 'running' && b.q && (!pa || pa.qNo !== b.qNo || pa.phase !== 'running')) {
      // il a déjà répondu : la voix laisse la question d'avant et lit la nouvelle, avec le texte à l'écran
      if (pa?.phase === 'running' && pa.turn === b.turn) out.push({ stop: null });
      out.push({ read: b.q.text });
    }
    // temps écoulé pendant une lecture : la voix s'arrête aussi
    if (pa?.phase === 'running' && b.phase === 'turnEnd') out.push({ stop: null });
    if (pa?.phase === 'running' && b.phase === 'turnEnd') {
      const who = serieCurrent(pa);
      out.push({ ev: 'serieEnd', vars: { name: nameOf(who), score: who ? (b.scores[who] ?? 0) : 0 } });
    }
  }

  // ── Face-à-face ──
  if (b.kind === 'duel') {
    const pa = a?.kind === 'duel' ? a : null;
    const other = (uid: string) => (b.players[0] === uid ? b.players[1] : b.players[0]);
    // thème annoncé, choix de la main
    if (b.phase === 'choose' && (!pa || pa.defNo !== b.defNo) && b.def)
      out.push({ ev: 'duelTheme', vars: { theme: CATEGORY_LABEL[b.def.category], name: nameOf(b.chooser), names: [nameOf(other(b.chooser))] } });
    if (pa?.phase === 'choose' && b.phase === 'top')
      out.push(
        b.starter === b.chooser
          ? { ev: 'handTake', vars: { name: nameOf(b.chooser) } }
          : { ev: 'handLeave', vars: { name: nameOf(b.chooser), names: [nameOf(b.starter)] } },
      );
    // lecture : un segment par zone ; après une erreur, la lecture reprend là où elle s'était arrêtée
    if (b.phase === 'clue' && b.def) {
      const seg = b.def.clues[b.zone] ?? '';
      if (pa?.phase === 'handover' && pa.zone === b.zone) {
        const done = duelWords(pa, m.rules.duel, Date.now());
        const rest = wordsOf(seg).slice(done).join(' ');
        if (rest) out.push({ read: rest });
      } else if (!pa || pa.defNo !== b.defNo || pa.zone !== b.zone || pa.phase === 'top') out.push({ read: seg });
    }
    if (pa && pa.phase === 'clue' && b.phase === 'answer')
      out.push({ stop: Math.max(0, b.players.indexOf(b.floor ?? '')) }, { ev: 'buzz', vars: { name: nameOf(b.floor) } });
    if (pa?.phase === 'answer' && b.phase === 'handover')
      out.push({ ev: b.result?.late ? 'duelTimeout' : 'handTo', vars: { name: nameOf(b.hand) } });
    if (pa && pa.phase !== 'reveal' && b.phase === 'reveal' && b.result) {
      if (b.result.ok) out.push({ ev: 'duelGood', vars: { name: nameOf(b.result.uid), answer: b.result.answer, points: b.result.points } });
      else if (b.ending === 'blocked') out.push({ ev: 'duelBothWrong', vars: { answer: b.result.answer } });
      else out.push({ ev: 'nobody', vars: { answer: b.result.answer } });
    }
  }
  return out;
}
