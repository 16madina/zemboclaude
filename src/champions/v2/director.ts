// Le régisseur : il fait avancer l'émission avec le temps, au rythme prévu dans les règles.
// Appelé régulièrement (plusieurs fois par seconde) par l'arbitre sur le serveur, ou par le téléphone en démo.
// Il ne s'occupe que de ce qui arrive tout seul (chronomètres, question suivante, annonces) ;
// les buzz, les réponses et les verdicts arrivent par onBuzz / onSpoke / onVerdict / onSerieAnswer (match.ts).

import { askBuzz, buzzAfterReveal, buzzTick } from './buzzRound';
import { VOICE_LEAD_MS } from './rules';
import { askDef, duelAfterReveal, duelTick } from './duel';
import { announceRound, finalTiebreak, nextRound, settle, startRound, type Match } from './match';
import { serieCurrent, serieNextTurn, serieOffer, seriePickTick, serieStart, serieTick } from './serie';
import type { Category, Question } from '../questionBank';
import type { Definition } from '../definitions';

/** D'où viennent les questions (banque, historique d'utilisation) */
export type Content = {
  /** question de rapidité (Grand Buzz, départages) */
  question: (m: Match) => Question | null;
  /** Série d'Or : les thèmes proposés au choix des candidats */
  serieOffer: (m: Match) => Category[];
  /** question courte de la Série d'Or, sur le thème du candidat en jeu */
  serieQuestion: (m: Match) => Question | null;
  /** définition du Face-à-face */
  definition: (m: Match) => Definition | null;
  /** retrouver une question ou une définition (pour juger, révéler la réponse) */
  questionById: (id: string) => Question | null;
  definitionById: (id: string) => Definition | null;
};

/** Ce qui identifie une étape : quand elle change, l'horloge du rythme repart */
const signature = (m: Match) => {
  const p = m.play;
  const n = !p ? '' : p.kind === 'serie' ? `${p.turn}.${p.qNo}.${Object.keys(p.picks).length}` : p.kind === 'duel' ? `${p.defNo}.${p.zone}.${p.hand}` : `${p.qNo}`;
  return `${m.stage}|${m.round}|${p?.kind ?? ''}|${p?.phase ?? ''}|${n}`;
};

/** Remplace la manche en cours ; si rien n'a changé, renvoie le même état (pas de nouvel affichage, pas de publication) */
const put = (m: Match, play: Match['play']): Match => (play === m.play ? m : { ...m, play });

function once(m: Match, now: number, c: Content): Match {
  const waited = (sec: number) => now - m.since >= sec * 1000;
  const pace = m.rules.pace;
  switch (m.stage) {
    case 'intro':
      return waited(pace.intro) ? announceRound(m, now) : m;
    case 'roundIntro':
      return waited(pace.roundIntro) ? startRound(m, now) : m;
    case 'roundEnd':
      return waited(pace.roundEnd) ? nextRound(m, now) : m;
    case 'champion':
      return m;
  }
  const p = m.play;
  if (!p) return m;

  if (p.kind === 'buzz') {
    const limit = p.purpose === 'main' ? m.rules.buzz.maxQuestions : m.rules.tiebreak.maxQuestions;
    switch (p.phase) {
      case 'ready': {
        const q = c.question(m);
        // plus de questions disponibles : on termine au classement
        if (!q) return put(m, buzzAfterReveal(p, p.qNo));
        return put(m, askBuzz(p, q, m.r1Kind, now, VOICE_LEAD_MS));
      }
      case 'reading':
      case 'answer':
        return put(m, buzzTick(p, p.q ? c.questionById(p.q.id) : null, m.rules.buzz, now));
      case 'reveal':
        return waited(pace.reveal) ? put(m, buzzAfterReveal(p, limit)) : m;
      case 'done':
        return settle(m, now);
    }
  }

  if (p.kind === 'serie') {
    switch (p.phase) {
      case 'pick':
        // les thèmes sont tirés, puis chacun choisit à son tour (on choisit pour lui s'il tarde)
        if (!p.offer.length) return put(m, serieOffer(p, c.serieOffer(m), m.rules.serie.pickSec, now));
        return put(m, seriePickTick(p, m.rules.serie.pickSec, now));
      case 'ready': {
        if (!serieCurrent(p)) return put(m, serieNextTurn(p));
        // juste après le choix des thèmes, on laisse l'animateur annoncer les choix
        const first = p.turn === 0 && p.offer.length > 1;
        if (!waited(pace.turnIntro + (first ? pace.picksShown : 0))) return m;
        const q = c.serieQuestion(m);
        return q ? put(m, serieStart(p, q, now)) : put(m, serieNextTurn({ ...p, phase: 'turnEnd' }));
      }
      case 'running':
        // pas de limite par question : seul le chronomètre de la série compte
        return put(m, serieTick(p, now));
      case 'turnEnd':
        return waited(pace.turnEnd) ? put(m, serieNextTurn(p)) : m;
      case 'done':
        return settle(m, now);
    }
  }

  if (p.kind === 'duel') {
    switch (p.phase) {
      case 'ready': {
        const d = c.definition(m);
        if (d) return put(m, askDef(p, d, m.rules.pace, m.rules.duel, now));
        // plus de définitions : celui qui mène l'emporte ; à égalité, une question de rapidité les départage
        return finalTiebreak(m, now);
      }
      case 'choose':
      case 'top':
      case 'clue':
      case 'answer':
      case 'handover':
        return put(m, duelTick(p, p.def ? c.definitionById(p.def.id) : null, m.rules.duel, m.rules.pace, now));
      case 'reveal':
        return waited(pace.reveal) ? put(m, duelAfterReveal(p)) : m;
      case 'done':
        return settle(m, now);
    }
  }
  return m;
}

/** Fait avancer l'émission jusqu'à l'heure `now` (plusieurs étapes d'un coup si besoin) */
export function step(m: Match, now: number, c: Content): Match {
  if (m.paused || m.hold) return m;
  let cur = m;
  for (let i = 0; i < 8; i++) {
    const next = once(cur, now, c);
    if (next === cur) break;
    cur = signature(next) !== signature(cur) && next.since === cur.since ? { ...next, since: now } : next;
  }
  return cur;
}

/** Après un événement extérieur (buzz, verdict…), remet l'horloge du rythme si l'étape a changé */
export function marked(before: Match, after: Match, now: number): Match {
  return signature(after) !== signature(before) && after.since === before.since ? { ...after, since: now } : after;
}
