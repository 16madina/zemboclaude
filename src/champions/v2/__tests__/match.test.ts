// Tests du moteur du Défi des Champions : règles de chaque manche, puis des centaines de parties complètes
// jouées par des candidats simulés (buzz, bonnes et mauvaises réponses, silences, départs, pauses).
// Lancer : npx tsx --test src/champions/v2/__tests__/match.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTIONS, type Question } from '../../questionBank';
import { DEFINITIONS, type Definition } from '../../definitions';
import { cut } from '../common';
import { askBuzz, buzzAfterReveal, buzzIn, buzzJudge, buzzSpoke, buzzTick, buzzWords, newBuzzRound } from '../buzzRound';
import { askDef, duelAfterReveal, duelBuzz, duelChoose, duelJudge, duelSpoke, duelTick, duelWords, duelZoneLeft, newDuel, type DuelState } from '../duel';
import { newSerie, serieAnswer, serieChoose, serieCurrent, serieNextTurn, serieOffer, seriePickLeft, seriePicker, seriePickTick, serieStart, serieTick } from '../serie';
import { announceRound, dropPlayer, lockedNow, newMatch, nextRound, onBuzz, onDuelChoose, onSerieAnswer, onSerieChoose, onSpoke, onVerdict, openBuzzKey, setHold, setPaused, settle, startRound, type Match } from '../match';
import { makeContent } from '../content';
import { normalize } from '../../answer';
import { marked, step, type Content } from '../director';
import { MATCH_RULES } from '../rules';
import { cues } from '../narration';
import { layoutDuel, layoutSerie } from '../ui/layouts';
import { readFileSync } from 'node:fs';

const Q = (i: number) => QUESTIONS[i];
const R = MATCH_RULES;

// ───────── règles ─────────

test('classement avec ex-æquo à la limite', () => {
  assert.deepEqual(cut(['a', 'b', 'c'], { a: 5, b: 3, c: 1 }, 2), { qualified: ['a', 'b'], tie: null });
  assert.deepEqual(cut(['a', 'b', 'c'], { a: 5, b: 3, c: 3 }, 2), { qualified: ['a'], tie: { players: ['b', 'c'], slots: 1 } });
  assert.deepEqual(cut(['a', 'b', 'c'], { a: 3, b: 3, c: 3 }, 2), { qualified: [], tie: { players: ['a', 'b', 'c'], slots: 2 } });
});

test('Grand Buzz : buzz pendant la lecture, mauvaise réponse → bloqué, la lecture reprend au même mot', () => {
  let b = newBuzzRound(['a', 'b', 'c', 'd'], 3, 9, 'main', 'g', 'r1');
  b = askBuzz(b, Q(0), 'oral', 0);
  assert.equal(b.phase, 'reading');
  assert.ok(b.buzzKey);
  b = buzzIn(b, 'a', R.buzz, 1500);
  assert.equal(b.phase, 'answer');
  const shown = b.wordsShown;
  assert.ok(shown > 0 && shown < 10);
  // un 2e buzz ne change rien (le serveur n'en accepte qu'un)
  assert.equal(buzzIn(b, 'b', R.buzz, 1600), b);
  b = buzzSpoke(b);
  b = buzzJudge(b, false, Q(0), R.buzz, 3000);
  assert.equal(b.phase, 'reading');
  assert.ok(b.locked.includes('a'));
  assert.equal(b.readFrom, shown);
  assert.equal(buzzWords(b, 3000), shown);
  // le candidat bloqué ne peut plus buzzer sur cette question
  assert.equal(buzzIn(b, 'a', R.buzz, 3100).phase, 'reading');
  b = buzzIn(b, 'b', R.buzz, 3200);
  b = buzzSpoke(b);
  b = buzzJudge(b, true, Q(0), R.buzz, 4000);
  assert.equal(b.phase, 'reveal');
  assert.equal(b.scores.b, 1);
  assert.equal(b.scores.a, 0);
});

test('Grand Buzz : 5 secondes pour commencer à répondre', () => {
  let b = askBuzz(newBuzzRound(['a', 'b'], 1, 9, 'main', 'g', 'r1'), Q(1), 'oral', 0);
  b = buzzIn(b, 'a', R.buzz, 1000);
  assert.equal(buzzTick(b, Q(1), R.buzz, 5900).phase, 'answer');
  // silence : réponse comptée fausse, a est bloqué et b peut encore buzzer (la lecture reprend)
  const t = buzzTick(b, Q(1), R.buzz, 6000);
  assert.equal(t.phase, 'reading');
  assert.ok(t.locked.includes('a'));
  assert.equal(t.scores.a, 0);
  // s'il a commencé à parler, il a jusqu'à la fin du temps de réponse
  const spoke = buzzSpoke(b);
  assert.equal(buzzTick(spoke, Q(1), R.buzz, 6000).phase, 'answer');
  assert.equal(buzzTick(spoke, Q(1), R.buzz, 1000 + R.buzz.answerSec * 1000).phase, 'reading');
});

test('Grand Buzz : qualifié à 9 points, il ne joue plus ; la manche finit quand 3 sont qualifiés', () => {
  let b = newBuzzRound(['a', 'b', 'c', 'd'], 3, 9, 'main', 'g', 'r1');
  b = { ...b, scores: { a: 8, b: 8, c: 8, d: 0 } };
  for (const who of ['a', 'b', 'c']) {
    b = askBuzz(b, Q(2), 'oral', 0);
    b = buzzSpoke(buzzIn(b, who, R.buzz, 100));
    b = buzzJudge(b, true, Q(2), R.buzz, 200);
    assert.ok(b.qualified.includes(who));
    b = buzzAfterReveal(b, R.buzz.maxQuestions);
    if (who !== 'c') {
      assert.equal(b.phase, 'ready');
      // le qualifié ne peut plus buzzer
      const nb = askBuzz(b, Q(3), 'oral', 0);
      assert.ok(nb.locked.includes(who));
    }
  }
  assert.equal(b.phase, 'done');
  assert.deepEqual(b.qualified, ['a', 'b', 'c']);
});

test('Grand Buzz : limite de questions → classement, égalité → départage', () => {
  let b = newBuzzRound(['a', 'b', 'c', 'd'], 3, 9, 'main', 'g', 'r1');
  b = { ...b, phase: 'reveal', qNo: R.buzz.maxQuestions, scores: { a: 7, b: 5, c: 4, d: 4 } };
  b = buzzAfterReveal(b, R.buzz.maxQuestions);
  assert.equal(b.phase, 'done');
  assert.deepEqual(b.qualified, ['a', 'b']);
  assert.deepEqual(b.tie, { players: ['c', 'd'], slots: 1 });
});

test('Série d’Or : le 1er choisit parmi 3 thèmes, le 2e parmi les 2 qui restent, le dernier prend le dernier', () => {
  // classement de la manche 1 : a, b, c (a le meilleur) ; pour jouer, c ouvre et a passe en dernier
  let s = newSerie(['c', 'b', 'a'], 2, 40, ['a', 'b', 'c']);
  assert.equal(s.phase, 'pick');
  assert.equal(seriePicker(s), null, 'pas de choix avant le tirage');
  s = serieOffer(s, ['geo', 'histoire', 'sport'], 12, 0);
  assert.equal(seriePicker(s), 'a');
  assert.equal(serieChoose(s, 'b', 'geo', 12, 1000), s, 'b ne choisit pas avant a');
  s = serieChoose(s, 'a', 'histoire', 12, 1000);
  assert.equal(seriePicker(s), 'b');
  assert.deepEqual(seriePickLeft(s), ['geo', 'sport']);
  assert.equal(serieChoose(s, 'b', 'histoire', 12, 2000), s, 'un thème déjà pris ne peut plus être choisi');
  s = serieChoose(s, 'b', 'sport', 12, 2000);
  assert.equal(s.phase, 'ready', 'le dernier ne choisit pas');
  assert.deepEqual(s.picks, { a: 'histoire', b: 'sport', c: 'geo' });
  assert.equal(serieCurrent(s), 'c');
});

test('Série d’Or : celui qui tarde à choisir reçoit le premier thème libre ; un seul thème → pas de choix', () => {
  let s = serieOffer(newSerie(['c', 'b', 'a'], 2, 40, ['a', 'b', 'c']), ['musique', 'cinema', 'sport'], 12, 0);
  assert.equal(seriePickTick(s, 12, 11_999), s);
  s = seriePickTick(s, 12, 12_000);
  assert.equal(s.picks.a, 'musique');
  assert.equal(seriePicker(s), 'b');
  s = seriePickTick(s, 12, 24_000);
  assert.deepEqual(s.picks, { a: 'musique', b: 'cinema', c: 'sport' });
  const one = serieOffer(newSerie(['c', 'b', 'a'], 2, 40), ['geo'], 12, 0);
  assert.equal(one.phase, 'ready');
  assert.deepEqual(one.picks, { a: 'geo', b: 'geo', c: 'geo' });
});

test('Série d’Or : 40 s sans limite par question, +1 / 0, puis le candidat suivant ; les 2 meilleurs passent', () => {
  let s = serieOffer(newSerie(['c', 'b', 'a'], 2, 40), ['geo'], 12, 0);
  assert.equal(serieCurrent(s), 'c');
  s = serieStart(s, Q(10), 0);
  s = serieAnswer(s, 'ok', Q(10), Q(11), 2000);
  s = serieAnswer(s, 'no', Q(11), Q(12), 6000);
  assert.equal(s.scores.c, 1);
  assert.deepEqual(s.history.c, ['ok', 'no']);
  // il peut rester 30 secondes sur la même question : elle ne passe pas toute seule
  assert.equal(serieTick(s, 36_000).qNo, 3);
  assert.equal(serieTick(s, 39_999).phase, 'running');
  s = serieTick(s, 40_000);
  assert.equal(s.phase, 'turnEnd');
  s = serieNextTurn(s);
  assert.equal(serieCurrent(s), 'b');
  s = serieStart(s, Q(14), 50_000);
  s = serieAnswer(s, 'ok', Q(14), Q(15), 51_000);
  s = serieAnswer(s, 'ok', Q(15), Q(16), 52_000);
  s = serieNextTurn(serieTick(s, 90_000));
  s = serieStart(s, Q(17), 100_000);
  s = serieNextTurn(serieTick(s, 140_000));
  assert.equal(s.phase, 'done');
  assert.deepEqual(s.qualified, ['b', 'c']);
  assert.equal(s.tie, null);
});

const DEF: Definition = DEFINITIONS[0];

// Face-à-face : a = Moussa (à gauche), b = Aïcha (à droite). Les numéros renvoient au cahier des charges (§22).
const D = R.duel;
const P = R.pace;
const T0 = 1000 + P.top * 1000; // la zone à 4 points démarre ici
/** Une définition qui commence : a choisit (et prend la main, sauf `take` faux) ; la zone à 4 points est ouverte à T0 */
function startDef(scores: Record<string, number> = { a: 0, b: 0 }, take = true): DuelState {
  let d: DuelState = { ...newDuel(['a', 'b'], 'a', 12, 'g', 'r3'), scores };
  d = askDef(d, DEF, P, D, 0);
  d = duelChoose(d, 'a', take, P, 1000);
  return duelTick(d, DEF, D, P, d.stepEndsAt);
}
const buzz = (d: DuelState, uid: string, at: number) => duelBuzz(d, uid, D, P, at);
const judge = (d: DuelState, ok: boolean, at: number) => duelJudge(duelSpoke(d), ok, DEF, D, P, at, ok ? DEF.answer : 'faux');
const tick = (d: DuelState, at: number) => duelTick(d, DEF, D, P, at);

test('Face-à-face : choix de la main (5 s, sinon il la prend), puis il alterne ; laisser la main inverse les zones', () => {
  let d = askDef(newDuel(['a', 'b'], 'a', 12, 'g', 'r3'), DEF, P, D, 0);
  assert.equal(d.phase, 'choose');
  assert.equal(d.chooser, 'a', 'le meilleur de la Série d’Or choisit en premier');
  assert.equal(d.def?.clues.length, 0, 'aucun indice avant le TOP');
  assert.equal(duelChoose(d, 'b', true, P, 100), d, 'b ne choisit pas à la place de a');
  // pas de choix dans les 5 s (après l'annonce du thème) : a prend la main
  assert.equal(tick(d, d.chooseEndsAt - 1).phase, 'choose');
  const t = tick(d, d.chooseEndsAt);
  assert.equal(t.phase, 'top');
  assert.equal(t.starter, 'a');
  // a laisse la main : b a les zones 4 et 2
  d = tick(duelChoose(d, 'a', false, P, 1000), T0);
  assert.equal(d.phase, 'clue');
  assert.equal(d.hand, 'b');
  d = tick(d, T0 + 8000);
  assert.equal(d.hand, 'a');
  // définition suivante : c'est b qui choisit
  const e = askDef(duelAfterReveal({ ...d, phase: 'reveal' }), DEFINITIONS[1], P, D, 50_000);
  assert.equal(e.chooser, 'b');
});

test('Face-à-face (3) : zones 8/6/4/2 s, la main alterne a-b-a-b ; personne ne buzze → réponse révélée, 0 point', () => {
  let d = startDef();
  assert.equal(d.zone, 0);
  assert.equal(d.hand, 'a');
  assert.equal(d.zoneEndsAt, T0 + 8000);
  assert.equal(d.def?.clues.length, 1, 'seul le 1er segment est envoyé');
  d = tick(d, T0 + 7999);
  assert.equal(d.zone, 0);
  d = tick(d, T0 + 8000);
  assert.deepEqual([d.zone, d.hand, d.def?.clues.length], [1, 'b', 2]);
  d = tick(d, T0 + 14_000);
  assert.deepEqual([d.zone, d.hand], [2, 'a']);
  d = tick(d, T0 + 18_000);
  assert.deepEqual([d.zone, d.hand], [3, 'b']);
  d = tick(d, T0 + 20_000);
  assert.equal(d.phase, 'reveal');
  assert.equal(d.ending, 'time');
  assert.equal(d.result?.answer, DEF.answer);
  assert.deepEqual(d.scores, { a: 0, b: 0 });
  assert.equal(d.def?.clues.length, 4);
});

test('Face-à-face (1, 2) : bonne réponse dans la zone à 4 points, puis dans la zone à 3 points', () => {
  let d = buzz(startDef(), 'a', T0 + 3000);
  assert.equal(d.phase, 'answer');
  assert.equal(d.zoneLeft, 5000);
  d = judge(d, true, T0 + 5000);
  assert.equal(d.scores.a, 4);
  assert.deepEqual(d.move, { kind: 'win', zone: 0, to: 'a', at: T0 + 5000 });
  let e = tick(startDef(), T0 + 8000);
  e = judge(buzz(e, 'b', T0 + 9000), true, T0 + 10_000);
  assert.deepEqual(e.scores, { a: 0, b: 3 });
});

test('Face-à-face (4, 5, 6, 18) : erreur → bloqué ; la main passe avec la même zone et le temps restant ; plus jamais la main', () => {
  let d = buzz(startDef({ a: 5, b: 6 }), 'a', T0 + 5000);
  // le chronomètre est arrêté pendant la réponse
  assert.equal(duelZoneLeft(d, T0 + 9000), 3000);
  const wordsAtBuzz = duelWords(d, D, T0 + 5000);
  d = judge(d, false, T0 + 7000);
  assert.equal(d.phase, 'handover');
  assert.deepEqual(d.blocked, ['a']);
  assert.equal(d.hand, 'b');
  assert.equal(d.zone, 0, 'la case à 4 points reste en jeu');
  assert.equal(d.zoneLeft, 3000, 'le temps restant est conservé');
  assert.deepEqual(d.move, { kind: 'transfer', zone: 0, to: 'b', at: T0 + 7000 });
  assert.equal(duelWords(d, D, T0 + 8000), wordsAtBuzz, 'la lecture ne recommence pas et n’avance pas');
  // « Aïcha, la main est à toi ! » ne consomme pas le chronomètre
  d = tick(d, d.stepEndsAt);
  const resumed = d.stepEndsAt;
  assert.equal(d.phase, 'clue');
  assert.equal(d.zoneEndsAt, resumed + 3000);
  assert.equal(buzz(d, 'a', resumed + 100), d, 'a est bloqué (10)');
  // b ne buzze pas : zone 3 points pour b, puis zone 2 points encore pour b (a bloqué)
  d = tick(d, resumed + 3000);
  assert.deepEqual([d.zone, d.hand], [1, 'b']);
  const z2 = d.zoneEndsAt;
  d = tick(d, z2);
  assert.deepEqual([d.zone, d.hand], [2, 'b']);
  // retour dans la zone 3 points : b trouve
  let e = tick(judge(buzz(startDef({ a: 5, b: 6 }), 'a', T0 + 5000), false, T0 + 7000), T0 + 7000 + P.handover * 1000);
  e = tick(e, e.zoneEndsAt);
  e = judge(buzz(e, 'b', e.zoneEndsAt - 3000), true, e.zoneEndsAt - 2000);
  assert.deepEqual(e.scores, { a: 5, b: 9 });
  // définition suivante : plus aucun blocage
  e = askDef(duelAfterReveal(e), DEFINITIONS[2], P, D, 99_000);
  assert.deepEqual(e.blocked, []);
});

test('Face-à-face (7) : les deux se trompent → réponse révélée, 0 point ; les blocages s’effacent ensuite', () => {
  let d = judge(buzz(startDef(), 'a', T0 + 1000), false, T0 + 2000);
  d = tick(d, d.stepEndsAt);
  d = judge(buzz(d, 'b', d.stepEndsAt + 500), false, d.stepEndsAt + 1500);
  assert.equal(d.phase, 'reveal');
  assert.equal(d.ending, 'blocked');
  assert.deepEqual(d.scores, { a: 0, b: 0 });
  assert.equal(duelAfterReveal(d).blocked.length, 0);
});

test('Face-à-face (8) : il buzze sans répondre → bloqué, la main passe', () => {
  let d = buzz(startDef(), 'a', T0 + 1000);
  d = tick(d, d.startBy - 1);
  assert.equal(d.phase, 'answer');
  d = tick(d, d.startBy);
  assert.equal(d.phase, 'handover');
  assert.deepEqual(d.blocked, ['a']);
  assert.equal(d.hand, 'b');
  assert.equal(d.result?.late, true, 'l’animateur annonce « temps écoulé » et non « mauvaise réponse »');
  assert.equal(judge(buzz(startDef(), 'a', T0 + 1000), false, T0 + 2000).result?.late, false);
});

test('Face-à-face (9, 11, 12, 13) : buzz sans la main, buzz simultanés, buzz au changement de zone, double verdict', () => {
  const d = startDef();
  assert.equal(buzz(d, 'b', T0 + 1000), d, 'b n’a pas la main');
  const a = buzz(d, 'a', T0 + 1000);
  assert.equal(buzz(a, 'a', T0 + 1001), a, 'un 2e buzz pendant la réponse est ignoré');
  assert.equal(buzz(a, 'b', T0 + 1001), a);
  // pile au changement de zone : la zone suivante est déjà en vigueur, le buzz de a est refusé, b peut buzzer
  assert.equal(buzz(d, 'a', T0 + 8000), d);
  assert.equal(buzz(tick(d, T0 + 8000), 'b', T0 + 8000).phase, 'answer');
  // la même bonne réponse reçue deux fois : les points ne sont comptés qu'une fois
  const once = judge(a, true, T0 + 2000);
  assert.equal(judge(once, true, T0 + 2100).scores.a, 4);
  assert.equal(duelJudge(once, true, DEF, D, P, T0 + 2100), once);
});

test('Face-à-face (14, 15) : champion à 12 points tout juste, ou au-delà', () => {
  let d = judge(buzz(startDef({ a: 8, b: 6 }), 'a', T0 + 1000), true, T0 + 2000);
  d = duelAfterReveal(d);
  assert.deepEqual([d.phase, d.champion, d.scores.a], ['done', 'a', 12]);
  let e = tick(startDef({ a: 5, b: 10 }), T0 + 8000);
  e = duelAfterReveal(judge(buzz(e, 'b', T0 + 9000), true, T0 + 9500));
  assert.deepEqual([e.phase, e.champion, e.scores.b], ['done', 'b', 13]);
  // 11 points : pas encore champion, définition suivante (a se trompe, b reprend la case à 4 points)
  let f = tick(judge(buzz(startDef({ a: 0, b: 7 }), 'a', T0 + 100), false, T0 + 200), T0 + 200 + P.handover * 1000);
  f = judge(buzz(f, 'b', f.zoneEndsAt - 1000), true, f.zoneEndsAt);
  assert.equal(f.scores.b, 11);
  assert.equal(duelAfterReveal(f).phase, 'ready');
});

test('Face-à-face (16, 17) : pause de l’hôte puis reprise au temps exact ; un finaliste qui quitte la scène', () => {
  let m: Match = newMatch(['a', 'b'], 'g', 0);
  m = startRound(announceRound(m, 0), 0);
  assert.equal(m.play?.kind, 'duel');
  m = { ...m, play: startDef() };
  m = setPaused(m, true, T0 + 2000);
  m = setPaused(m, false, T0 + 32_000);
  const d = m.play as DuelState;
  assert.equal(d.zoneEndsAt - (T0 + 32_000), 6000, 'il reste 6 s dans la zone à 4 points');
  m = onDuelChoose(m, 'a', true, T0 + 33_000);
  assert.equal(m.play, d, 'pas de choix de main en pleine définition');
  m = dropPlayer(m, 'a', null, T0 + 40_000);
  assert.equal(m.stage, 'champion');
  assert.equal(m.champion, 'b');
});

test('Face-à-face : le meilleur de la Série d’Or choisit la main ; à égalité, le classement de la manche 1 départage', () => {
  let m: Match = newMatch(['a', 'b', 'c'], 'g', 0);
  m = { ...announceRound(m, 0), ranking: ['b', 'a', 'c'] };
  m = startRound(m, 0);
  const s = m.play;
  assert.equal(s?.kind, 'serie');
  if (s?.kind !== 'serie') return;
  m = { ...m, play: { ...s, phase: 'done', scores: { a: 5, b: 5, c: 2 }, qualified: ['a', 'b'], tie: null } };
  m = settle(m, 1000);
  assert.deepEqual(m.ranking, ['b', 'a']);
  m = startRound(nextRound(m, 2000), 3000);
  const d = m.play as DuelState;
  assert.equal(askDef(d, DEF, P, D, 4000).chooser, 'b');
});

// ───────── parties complètes simulées ─────────

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function contentFor(r: () => number): Content {
  const pool = [...QUESTIONS].sort(() => r() - 0.5);
  let qi = 0;
  let di = 0;
  const defs = [...DEFINITIONS].sort(() => r() - 0.5);
  const next = () => pool[qi++ % pool.length];
  return {
    question: next,
    serieOffer: () => ['geo', 'histoire', 'sport'],
    serieQuestion: next,
    definition: () => defs[di++ % defs.length],
    questionById: (id) => QUESTIONS.find((q) => q.id === id) ?? null,
    definitionById: (id) => DEFINITIONS.find((d) => d.id === id) ?? null,
  };
}

type Sim = { m: Match; log: string[]; rounds: number[]; maxTime: number };

/** Une partie complète : 4 candidats simulés, avec des pauses et parfois un départ */
function simulate(seed: number, opts: { drop?: boolean; pause?: boolean; reign?: boolean } = {}): Sim {
  const r = rng(seed);
  const c = contentFor(r);
  const players = ['p1', 'p2', 'p3', 'p4'];
  let now = 0;
  let m = newMatch(players, `g${seed}`, now, { reign: opts.reign ? { uid: 'p1', streak: 2 } : null });
  const rounds: number[] = [];
  const log: string[] = [];
  const silent = new Set<string>(); // ce candidat ne répondra pas à cette prise de parole
  let answerAt = 0;
  let serieAt = 0;
  let lastKey = '';
  const dropAt = opts.drop ? 60_000 + Math.floor(r() * 900_000) : Infinity;
  const pauseAt = opts.pause ? 30_000 + Math.floor(r() * 600_000) : Infinity;
  let dropped = false;
  let paused = false;
  const apply = (f: (x: Match) => Match) => {
    const before = m;
    m = marked(before, f(before), now);
  };
  while (m.stage !== 'champion' && now < 4 * 3600_000) {
    now += 100;
    // pause de l'hôte (20 s)
    if (!paused && now >= pauseAt) {
      paused = true;
      apply((x) => setPaused(x, true, now));
    }
    if (paused && m.paused && now >= pauseAt + 20_000) apply((x) => setPaused(x, false, now));
    if (m.paused) continue;
    // un candidat quitte le live
    if (!dropped && now >= dropAt && m.players.length > 1) {
      dropped = true;
      const who = m.players[Math.floor(r() * m.players.length)];
      const cur = m.play && m.play.kind === 'buzz' && m.play.q ? c.questionById(m.play.q.id) : null;
      apply((x) => dropPlayer(x, who, cur, now));
      log.push(`départ ${who}`);
    }
    const p = m.play;
    if (p && (m.stage === 'play' || m.stage === 'tiebreak')) {
      if (p.kind === 'buzz' && p.phase === 'reading' && p.q) {
        const key = openBuzzKey(m);
        // les candidats buzzent après avoir entendu une partie de la question ; le premier arrivé gagne
        const locked = lockedNow(m);
        const cands = m.players.filter((x) => !locked.includes(x));
        for (const who of cands) {
          if (key && r() < 0.02) {
            apply((x) => onBuzz(x, who, now));
            break;
          }
        }
      }
      if ((p.kind === 'buzz' || p.kind === 'duel') && p.phase === 'answer' && p.floor) {
        const k = `${p.floor}-${p.kind === 'buzz' ? `${p.qNo}.${p.attempt}` : `${p.defNo}.${p.attempt}`}`;
        if (k !== lastKey) {
          lastKey = k;
          answerAt = now + 800 + Math.floor(r() * 2500);
          if (r() < 0.08) silent.add(k);
        }
        if (!silent.has(k) && now >= answerAt) {
          const item = p.kind === 'buzz' ? (p.q ? c.questionById(p.q.id) : null) : p.def ? c.definitionById(p.def.id) : null;
          const ok = p.kind === 'buzz' ? r() < 0.6 : r() < 0.3 + 0.2 * p.zone;
          if (item) apply((x) => onVerdict(onSpoke(x), ok, item as Question | Definition, now, ok ? 'bonne' : 'fausse'));
        }
      }
      if (p.kind === 'duel' && p.phase === 'choose' && r() < 0.01) apply((x) => onDuelChoose(x, p.chooser, r() < 0.7, now));
      if (p.kind === 'duel' && p.phase === 'clue') {
        assert.ok(!p.blocked.includes(p.hand), 'un candidat bloqué n’a jamais la main');
        if (r() < 0.004 * (p.zone + 1)) apply((x) => onBuzz(x, p.hand, now));
      }
      // choix des thèmes : le mieux classé de la manche 1 choisit en premier ; parfois le candidat tarde (choix automatique)
      if (p.kind === 'serie' && p.phase === 'pick' && seriePicker(p)) {
        const who = seriePicker(p)!;
        if (!Object.keys(p.picks).length) assert.equal(who, m.ranking.find((x) => p.players.includes(x)), 'le meilleur choisit en premier');
        if (r() < 0.05) apply((x) => onSerieChoose(x, who, seriePickLeft(p)[0], now));
      }
      if (p.kind === 'serie' && p.phase === 'ready' && p.offer.length > 1) {
        const themes = p.players.map((x) => p.picks[x]);
        assert.equal(new Set(themes).size, themes.length, `un thème différent pour chacun : ${JSON.stringify(p.picks)}`);
      }
      if (p.kind === 'serie' && p.phase === 'running' && p.q) {
        if (!serieAt) serieAt = now + 1200 + Math.floor(r() * 2500);
        if (now >= serieAt) {
          serieAt = 0;
          const q = c.questionById(p.q.id);
          const v = r() < 0.6 ? 'ok' : 'no';
          if (q) apply((x) => onSerieAnswer(x, v, q, c.serieQuestion(x), now));
        }
      }
    }
    const before = m;
    m = step(m, now, c);
    if (m.stage !== before.stage) {
      log.push(`${now / 1000}s ${before.stage} → ${m.stage} (manche ${m.round}, ${m.players.length} en course)`);
      if (m.stage === 'roundEnd') rounds.push(m.players.length);
    }
  }
  return { m, log, rounds, maxTime: now };
}

function checkMatch(s: Sim, label: string) {
  const { m } = s;
  assert.equal(m.stage, 'champion', `${label} : la partie doit se terminer (${s.log.slice(-5).join(' / ')})`);
  assert.ok(m.champion, `${label} : un champion`);
  assert.ok(!m.out.includes(m.champion!), `${label} : le champion n'est pas éliminé`);
  assert.equal(new Set(m.out).size, m.out.length, `${label} : chaque éliminé une seule fois`);
  assert.equal(m.out.length + 1, 4, `${label} : 3 éliminés pour 4 candidats`);
}

test('300 parties complètes sans incident : 4 → 3 → 2 → 1 champion', () => {
  let totalTime = 0;
  let tiebreaks = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const s = simulate(seed);
    checkMatch(s, `partie ${seed}`);
    assert.deepEqual(s.rounds, [3, 2], `partie ${seed} : 3 qualifiés puis 2 finalistes (${s.rounds})`);
    // le champion a bien atteint le score de la finale
    const d = s.m.play;
    assert.equal(d?.kind, 'duel');
    if (d?.kind === 'duel') assert.ok((d.scores[s.m.champion!] ?? 0) >= s.m.rules.duel.target, `partie ${seed} : ${JSON.stringify(d.scores)}`);
    totalTime += s.maxTime;
    tiebreaks += s.m.tiebreaks;
  }
  console.log(`  durée moyenne d'une partie simulée : ${Math.round(totalTime / 300 / 60_000)} min ; départages : ${tiebreaks}`);
});

test('200 parties avec une pause de l’hôte et un départ de candidat', () => {
  for (let seed = 1001; seed <= 1200; seed++) {
    const s = simulate(seed, { drop: true, pause: true });
    assert.equal(s.m.stage, 'champion', `partie ${seed} : ${s.log.slice(-4).join(' / ')}`);
    assert.ok(s.m.champion);
    assert.ok(!s.m.out.includes(s.m.champion!));
  }
});

test('le champion en titre : sa série de victoires continue s’il gagne, sinon un nouveau champion commence à 1', () => {
  let kept = 0;
  let lost = 0;
  for (let seed = 2001; seed <= 2100; seed++) {
    const s = simulate(seed, { reign: true });
    if (s.m.champion === 'p1') {
      assert.equal(s.m.streak, 3);
      kept++;
    } else {
      assert.equal(s.m.streak, 1);
      lost++;
    }
  }
  assert.ok(kept > 0 && lost > 0);
});

test('pause : les chronomètres reprennent là où ils étaient', () => {
  const c = contentFor(rng(7));
  let m = newMatch(['a', 'b', 'c', 'd'], 'g', 0);
  let now = 0;
  while (!(m.play?.kind === 'buzz' && m.play.phase === 'reading')) m = step(m, (now += 100), c);
  const p = m.play;
  assert.ok(p.kind === 'buzz' && p.q);
  m = onBuzz(m, 'a', now);
  const endsBefore = m.play?.kind === 'buzz' ? m.play.floorEndsAt - now : 0;
  m = setPaused(m, true, now);
  m = step(m, now + 60_000, c); // rien ne bouge pendant la pause
  assert.equal(m.play?.phase, 'answer');
  m = setPaused(m, false, now + 60_000);
  assert.equal(m.play?.kind === 'buzz' ? m.play.floorEndsAt - (now + 60_000) : -1, endsBefore);
});

test('le narrateur parle : la lecture et les chronomètres attendent, mais on peut buzzer et répondre', () => {
  const c = contentFor(rng(7));
  let m = newMatch(['a', 'b', 'c', 'd'], 'g', 0);
  let now = 0;
  while (!(m.play?.kind === 'buzz' && m.play.phase === 'reading')) m = step(m, (now += 100), c);
  const readAt = m.play?.kind === 'buzz' ? m.play.readAt : 0;
  // il parle 5 s : rien n'avance, la lecture repart ensuite d'où elle était
  m = setHold(m, true, now);
  assert.equal(step(m, now + 5000, c), m);
  m = setHold(m, false, now + 5000);
  assert.equal(m.play?.kind === 'buzz' ? m.play.readAt : -1, readAt + 5000);
  assert.equal(m.hold, 0);
  // pendant qu'il parle, un buzz compte ; le délai de réponse commence quand il a fini
  m = setHold(m, true, now + 5000);
  m = onBuzz(setHold(m, false, now + 6000), 'a', now + 6000);
  m = { ...m, hold: now + 6000 };
  assert.equal(m.play?.phase, 'answer');
  m = setHold(m, false, now + 8000);
  assert.equal(m.play?.kind === 'buzz' ? m.play.floorEndsAt : -1, now + 8000 + R.buzz.answerSec * 1000);
});

test('départage : seuls les ex-æquo peuvent buzzer, les qualifiés sûrs sont bloqués', () => {
  const c = contentFor(rng(9));
  let m = newMatch(['a', 'b', 'c', 'd'], 'g', 0);
  let now = 0;
  while (m.stage !== 'play') m = step(m, (now += 100), c);
  // fin de manche forcée à la limite de questions, avec égalité c / d
  m = { ...m, play: m.play?.kind === 'buzz' ? { ...m.play, phase: 'reveal', qNo: R.buzz.maxQuestions, scores: { a: 7, b: 5, c: 4, d: 4 } } : m.play };
  m = step(m, (now += 4000), c);
  assert.equal(m.stage, 'tiebreak');
  m = step(m, (now += 100), c);
  const locked = lockedNow(m);
  assert.ok(locked.includes('a') && locked.includes('b'));
  assert.ok(!locked.includes('c') && !locked.includes('d'));
  // c répond juste : il prend la dernière place, d est éliminé
  m = marked(m, onVerdict(onSpoke(onBuzz(m, 'c', now)), true, c.questionById(m.play?.kind === 'buzz' ? m.play.q!.id : '')!, now), now);
  for (let i = 0; i < 60 && m.stage !== 'roundEnd'; i++) m = step(m, (now += 100), c);
  assert.equal(m.stage, 'roundEnd');
  assert.deepEqual(m.justOut, ['d']);
  assert.deepEqual([...m.players].sort(), ['a', 'b', 'c']);
});

// ───────── fragilités corrigées ─────────

test('Série d’Or : une réponse qui arrive après la fin du chronomètre ne compte pas', () => {
  let s = serieStart(serieOffer(newSerie(['a', 'b', 'c'], 2, 40), ['geo'], 12, 0), Q(0), 0);
  s = serieAnswer(s, 'ok', Q(0), Q(1), 39_900);
  assert.equal(s.scores.a, 1);
  // le régisseur n'est pas encore passé, mais le temps est écoulé
  s = serieAnswer(s, 'ok', Q(1), Q(2), 40_050);
  assert.equal(s.scores.a, 1);
  assert.equal(s.phase, 'turnEnd');
  assert.deepEqual(s.history.a, ['ok']);
});

test('finale sans définition restante : celui qui mène gagne ; à égalité, une question de rapidité départage', () => {
  const none = { ...contentFor(rng(3)), definition: () => null };
  const duel = (scores: Record<string, number>): Match => {
    let m = newMatch(['x', 'y'], 'g', 0);
    let now = 0;
    while (m.stage !== 'play') m = step(m, (now += 100), contentFor(rng(3)));
    return { ...m, since: now, play: m.play?.kind === 'duel' ? { ...m.play, phase: 'ready', def: null, scores } : m.play };
  };
  // y mène : il est champion, x est éliminé
  let m = step(duel({ x: 5, y: 8 }), 60_000, none);
  assert.equal(m.stage, 'champion');
  assert.equal(m.champion, 'y');
  assert.deepEqual(m.justOut, ['x']);
  // égalité : pas de champion désigné d'office, on passe par une question de rapidité
  m = step(duel({ x: 7, y: 7 }), 60_000, none);
  assert.equal(m.stage, 'tiebreak');
  assert.equal(m.champion, null);
  assert.equal(m.play?.kind, 'buzz');
  let now = 60_100;
  m = step(m, now, none);
  assert.ok(openBuzzKey(m));
  assert.deepEqual(lockedNow(m), []);
  // y trouve : y est champion
  m = marked(m, onVerdict(onSpoke(onBuzz(m, 'y', now)), true, none.questionById(m.play?.kind === 'buzz' ? m.play.q!.id : '')!, now), now);
  for (let i = 0; i < 80 && m.stage !== 'champion'; i++) m = step(m, (now += 100), none);
  assert.equal(m.stage, 'champion');
  assert.equal(m.champion, 'y');
  assert.deepEqual(m.justOut, ['x']);
  assert.deepEqual(m.players, ['y']);
});

test('Série d’Or : jamais deux fois la même question tant que la banque n’est pas épuisée', () => {
  for (const theme of ['cinema', 'langue', 'musique'] as const) {
    const c = makeContent(theme, new Set<string>(), rng(11));
    const m = { ...newMatch(['a', 'b', 'c'], 'g', 0), round: 2 as const, stage: 'play' as const, play: newSerie(['a', 'b', 'c'], 2, 40) };
    const seen = new Set<string>();
    // bien plus de questions qu'il n'y a de questions courtes dans ce thème
    for (let i = 0; i < 40; i++) {
      const q = c.serieQuestion(m);
      assert.ok(q, `question ${i} (${theme})`);
      assert.ok(!seen.has(q!.id), `question répétée après ${i} questions (${theme})`);
      seen.add(q!.id);
    }
  }
});

test('banque de définitions : identifiants uniques, 4 indices, la réponse n’est pas donnée par les premiers indices', () => {
  assert.ok(DEFINITIONS.length >= 36);
  assert.equal(new Set(DEFINITIONS.map((d) => d.id)).size, DEFINITIONS.length);
  assert.equal(new Set(DEFINITIONS.map((d) => normalize(d.answer))).size, DEFINITIONS.length);
  for (const d of DEFINITIONS) {
    assert.equal(d.clues.length, 4, d.id);
    assert.ok(d.accept.length > 0, d.id);
    const answer = normalize(d.answer);
    // les trois premiers indices (4, 3 et 2 points) ne doivent pas contenir la réponse
    for (const clue of d.clues.slice(0, 3)) assert.ok(!normalize(clue).includes(answer), `${d.id} : « ${clue} »`);
    for (const a of d.accept) assert.match(a, /^[a-z0-9 ]+$/, `${d.id} : variante « ${a} » à écrire en minuscules sans accents`);
  }
});

test('Série d’Or : chaque question est lue ; après une réponse, la voix laisse la précédente et lit la nouvelle', () => {
  const base = newMatch(['a', 'b', 'c'], 'g', 0);
  const at = (play: ReturnType<typeof serieStart>): Match => ({ ...base, stage: 'play', round: 2, play });
  const s0 = serieOffer(newSerie(['c', 'b', 'a'], 2, 40), ['geo'], 12, 0);
  const s1 = serieStart(s0, Q(10), 0);
  const s2 = serieAnswer(s1, 'ok', Q(10), Q(11), 2000);
  const said = (x: Match, y: Match) => cues(x, y, (id) => id ?? '', () => 'Géographie').filter((c) => c.read || c.stop !== undefined);
  assert.deepEqual(said(at(s0), at(s1)), [{ read: Q(10).text }]);
  assert.deepEqual(said(at(s1), at(s2)), [{ stop: null }, { read: Q(11).text }]);
  assert.deepEqual(said(at(s2), at(serieTick(s2, 40_000))), [{ stop: null }]);
});

test('la couche des cœurs reste derrière la scène (sinon elle prend les touches des thèmes et de la main)', () => {
  const src = readFileSync(new URL('../../ChampionsShow.tsx', `file://${__filename}`), 'utf8');
  const i = src.indexOf('dock.liked())');
  assert.ok(i > 0);
  const layer = src.slice(src.lastIndexOf('<Pressable', i), i);
  assert.ok(!layer.includes('zIndex'), 'pas de zIndex sur la couche des cœurs');
  assert.ok(i < src.indexOf("view === 'buzz' ? renderBuzz()"), 'elle est dessinée avant la scène');
});

test('mise en page : les commentaires ne recouvrent jamais le jeu', () => {
  for (const s of [{ W: 402, H: 874, top: 62, bottom: 34 }, { W: 440, H: 956, top: 62, bottom: 34 }, { W: 390, H: 844, top: 47, bottom: 34 }, { W: 375, H: 812, top: 50, bottom: 34 }, { W: 375, H: 667, top: 20, bottom: 0 }]) {
    const d = layoutDuel(s);
    const chatTop = s.H - d.chatBottom - d.chatH;
    const name = `${s.W}x${s.H}`;
    assert.ok(d.panel.top + d.panel.height <= d.hand.top, `${name} : la définition ne passe pas sur la barre`);
    assert.ok(d.hand.top + d.hand.height <= chatTop, `${name} : la barre reste au-dessus des commentaires`);
    const q = layoutSerie(s).question.top + 70;
    assert.ok(q <= chatTop, `${name} : la question reste au-dessus des commentaires (${q} / ${chatTop})`);
  }
});

test('voix : sans l’accord de la personne, ni sa voix ni son pseudo ne partent au service d’intelligence artificielle', () => {
  const src = readFileSync(new URL('../../ChampionsShow.tsx', `file://${__filename}`), 'utf8');
  // qui écouter : chaque vraie personne doit avoir accepté
  const i = src.indexOf('const listenTarget');
  const target = src.slice(i, src.indexOf('useSpokenAnswers(', i));
  assert.equal(target.split('!botOf(').length - 1, 2);
  assert.equal(target.split('mayHear(').length - 1, 2, 'chaque personne écoutée passe par mayHear');
  // le nom prononcé par le narrateur : jamais le pseudo sans accord ; sans réponse, c'est non
  assert.ok(src.includes('nameOf: spokenName,'));
  assert.ok(/mayHear = \(uid: string\) => \(uid === me \? myVoice\.value === 'yes' : voiceOk\[uid\] === true\)/.test(src));
});

