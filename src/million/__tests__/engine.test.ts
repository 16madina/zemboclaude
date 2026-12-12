// Les règles du Million d'Or, vérifiées sans écran : npx tsx --test src/million/__tests__/engine.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  afterReveal,
  ask,
  cancelHelp,
  canJoker,
  confirm,
  declined,
  earned,
  endHelp,
  halve,
  hold,
  invite,
  joined,
  newGame,
  openChoices,
  openHelp,
  readDone,
  reveal,
  seat,
  select,
  setReady,
  start,
  startReading,
  statusOf,
  tick,
  timeLeft,
  walkAway,
  type Asked,
  type Game,
} from '../engine';
import { LADDER, MILLION_RULES as R, fmt, pointsOf, safePoints } from '../rules';
import { difficultyOf, drawQuestion } from '../questions';
import { QUESTIONS } from '../../champions/questionBank';

const Q = (n: number): Asked => ({ id: `q${n}`, text: `Question ${n} ?`, choices: ['a', 'b', 'c', 'd'], category: 'Test' });
const T0 = 1_000_000;
const moussa = { id: 'u1', name: 'Moussa' };

/** une partie prête à recevoir sa première question */
const opened = (total = 15): Game => start(setReady(seat(newGame(total), moussa, T0)), T0);
/** répond juste à la question en cours et monte (ou gagne) */
function passOne(g: Game, now: number): Game {
  const n = g.level + 1;
  let x = readDone(ask(g, Q(n), now), now);
  x = confirm(select(x, 0), now + 1000);
  x = reveal(x, 0, now + 4000);
  return afterReveal(x, now + 7000);
}
const passMany = (g: Game, n: number) => {
  let x = g;
  for (let i = 0; i < n; i++) x = passOne(x, T0 + i * 10_000);
  return x;
};

test('l’échelle : 15 niveaux, paliers à 2 000 et 50 000', () => {
  assert.equal(LADDER.length, 15);
  assert.equal(pointsOf(7), 10_000);
  assert.equal(pointsOf(15), 1_000_000);
  assert.equal(safePoints(3), 0);
  assert.equal(safePoints(7), 2000);
  assert.equal(safePoints(12), 50_000);
  assert.equal(fmt(1_000_000).replace(/\s/g, ' '), '1 000 000');
});

test('le candidat s’installe, dit qu’il est prêt, puis la partie démarre', () => {
  let g = seat(newGame(), moussa, T0);
  assert.equal(statusOf(g), 'WAITING_FOR_PLAYER');
  assert.equal(start(g, T0), g, 'pas de départ tant qu’il n’est pas prêt');
  g = setReady(g);
  assert.equal(statusOf(g), 'PLAYER_READY');
  g = start(g, T0);
  assert.equal(statusOf(g), 'GAME_INTRO');
});

test('le chronomètre ne part qu’après la lecture', () => {
  let g = ask(opened(), Q(1), T0);
  assert.equal(statusOf(g), 'QUESTION_READING');
  assert.equal(g.endsAt, 0);
  assert.equal(timeLeft(g, T0 + 9000), R.answerSec * 1000);
  g = readDone(g, T0 + 9000);
  assert.equal(statusOf(g), 'QUESTION_ACTIVE');
  assert.equal(timeLeft(g, T0 + 19_000), 20_000);
});

test('une réponse touchée peut changer ; seule la confirmation compte', () => {
  let g = readDone(ask(opened(), Q(1), T0), T0);
  assert.equal(confirm(g, T0), g, 'rien à confirmer');
  g = select(g, 1);
  assert.equal(statusOf(g), 'ANSWER_SELECTED');
  g = select(g, 2);
  assert.equal(g.selected, 2);
  g = confirm(g, T0 + 5000);
  assert.equal(statusOf(g), 'ANSWER_LOCKED');
  assert.equal(g.correct, null, 'la bonne réponse reste cachée pendant le suspense');
  assert.equal(select(g, 0), g, 'plus de changement après la confirmation');
  assert.equal(confirm(g, T0 + 6000), g, 'pas de double validation');
  assert.equal(tick(g, 2, T0 + 5100), g, 'le suspense dure');
  g = tick(g, 2, g.until);
  assert.equal(g.verdict, 'right');
  assert.equal(g.correct, 2);
});

test('les points ne s’additionnent pas : on vaut le dernier niveau réussi', () => {
  const g = passMany(opened(), 7);
  assert.equal(g.phase, 'climb');
  assert.equal(earned(g), 10_000);
});

test('mauvaise réponse : on garde le dernier palier', () => {
  for (const [passed, kept] of [[3, 0], [7, 2000], [12, 50_000]] as const) {
    let g = passMany(opened(), passed);
    g = readDone(ask(g, Q(99), T0), T0);
    g = reveal(confirm(select(g, 1), T0 + 1000), 0, T0 + 4000);
    assert.equal(g.verdict, 'wrong');
    g = afterReveal(g, T0 + 7000);
    assert.equal(statusOf(g), 'GAME_LOST');
    assert.equal(g.kept, kept);
  }
});

test('temps écoulé : la partie s’arrête, une réponse seulement touchée n’est jamais validée', () => {
  let g = passMany(opened(), 6);
  g = select(readDone(ask(g, Q(7), T0), T0), 0);
  assert.equal(tick(g, 0, T0 + 29_000), g);
  g = tick(g, 0, T0 + 30_000);
  assert.equal(g.verdict, 'timeout');
  assert.equal(g.locked, null);
  g = afterReveal(g, T0 + 33_000);
  assert.equal(g.outcome, 'lost');
  assert.equal(g.kept, 2000);
  assert.equal(confirm(select(readDone(ask(passMany(opened(), 1), Q(2), T0), T0), 0), T0 + 31_000).phase, 'question', 'trop tard pour confirmer');
});

test('s’arrêter : on repart avec ses points, avant d’avoir confirmé', () => {
  let g = passMany(opened(), 9);
  g = readDone(ask(g, Q(10), T0), T0);
  const locked = confirm(select(g, 0), T0 + 1000);
  assert.equal(walkAway(locked, 0, T0 + 2000), locked, 'trop tard une fois la réponse confirmée');
  g = walkAway(g, 0, T0 + 2000);
  assert.equal(statusOf(g), 'GAME_WALK_AWAY');
  assert.equal(g.kept, 25_000);
});

test('quinze bonnes réponses : le million', () => {
  const g = passMany(opened(), 15);
  assert.equal(statusOf(g), 'GAME_WON');
  assert.equal(g.kept, 1_000_000);
  assert.equal(g.right, 15);
});

test('l’essai à 5 questions s’arrête au premier palier', () => {
  const g = passMany(opened(5), 5);
  assert.equal(g.outcome, 'won');
  assert.equal(g.kept, 2000);
});

test('deux en moins : il reste la bonne réponse et une mauvaise, une seule fois', () => {
  let g = select(readDone(ask(opened(), Q(1), T0), T0), 3);
  g = halve(g, 0, () => 0);
  assert.deepEqual(g.hidden, [2, 3]);
  assert.equal(g.selected, null, 'la réponse touchée a disparu');
  assert.equal(select(g, 3), g, 'une proposition retirée ne se touche plus');
  assert.equal(canJoker(g, 'half'), false);
  assert.equal(halve(g, 0), g);
  // plusieurs jokers sur la même question
  assert.equal(canJoker(g, 'crowd'), true);
});

test('aide d’un invité : chronomètre en pause, joker consommé seulement quand l’invité est monté', () => {
  let g = readDone(ask(opened(), Q(1), T0), T0);
  g = openHelp(g, 'crowd', T0 + 10_000);
  assert.equal(statusOf(g), 'LIFELINE_SELECTION');
  assert.equal(timeLeft(g, T0 + 50_000), 20_000, 'le chronomètre est arrêté');
  assert.equal(confirm(select(g, 0), T0 + 11_000).phase, 'question', 'pas de confirmation pendant un joker');
  assert.equal(canJoker(g, 'friend'), false, 'un seul joker à la fois');
  const awa = { id: 'awa', name: 'Awa' };
  g = invite(g, awa, T0 + 12_000);
  assert.equal(statusOf(g), 'LIFELINE_INVITATION');
  // pas de réponse en 15 secondes : on peut inviter quelqu'un d'autre, le joker n'est pas perdu
  g = tick(g, 0, T0 + 27_000);
  assert.equal(g.help?.stage, 'pick');
  assert.deepEqual(g.used, []);
  assert.equal(invite(g, awa, T0 + 28_000), g, 'on ne réinvite pas quelqu’un qui a refusé');
  g = invite(g, { id: 'ibra', name: 'Ibrahim' }, T0 + 28_000);
  g = joined(g, T0 + 30_000);
  assert.equal(statusOf(g), 'LIFELINE_ACTIVE');
  assert.deepEqual(g.used, ['crowd']);
  assert.equal(tick(g, 0, T0 + 59_000), g);
  g = tick(g, 0, T0 + 60_000);
  assert.equal(g.help, null);
  assert.equal(timeLeft(g, T0 + 65_000), 15_000, 'le chronomètre reprend où il s’était arrêté');
  assert.equal(canJoker(g, 'crowd'), false);
});

test('aide : refus, abandon et fin anticipée', () => {
  let g = readDone(ask(opened(), Q(1), T0), T0);
  g = invite(openHelp(g, 'friend', T0), { id: 'a', name: 'A' }, T0);
  g = declined(g);
  assert.equal(g.help?.stage, 'pick');
  // personne n'est monté avant la limite : le jeu reprend, le joker reste disponible
  g = tick(g, 0, T0 + R.helpPickSec * 1000);
  assert.equal(g.help, null);
  assert.equal(canJoker(g, 'friend'), true);
  g = joined(invite(openHelp(g, 'friend', T0 + 70_000), { id: 'b', name: 'B' }, T0 + 70_000), T0 + 71_000);
  assert.equal(cancelHelp(g, T0 + 72_000), g, 'on ne renonce plus une fois l’invité sur scène');
  g = endHelp(g, T0 + 80_000);
  assert.equal(g.help, null);
  assert.deepEqual(g.used, ['friend']);
});

test('lecture : la question s’écrit avec la voix, les propositions s’ouvrent une à une', () => {
  let g = ask(opened(), Q(1), T0);
  assert.equal(g.saidAt, 0, 'rien ne s’écrit pendant « première question, pour 100 points »');
  assert.equal(g.open, 0);
  assert.equal(select(g, 0), g, 'une proposition pas encore dite ne se touche pas');
  assert.equal(canJoker(g, 'half'), false, 'pas de joker avant les quatre propositions');
  g = startReading(g, T0 + 4000);
  assert.equal(g.saidAt, T0 + 4000);
  assert.equal(startReading(g, T0 + 5000), g);
  g = openChoices(g, 1);
  assert.equal(select(g, 1), g, 'B n’est pas encore dite');
  g = select(g, 0);
  assert.equal(g.selected, 0, 'A se touche dès qu’elle est dite');
  g = openChoices(g, 3);
  assert.equal(openChoices(g, 2), g, 'on ne referme jamais une proposition');
  assert.equal(canJoker(g, 'crowd'), false);
  g = openChoices(g, 4);
  assert.equal(g.endsAt, 0, 'le chronomètre attend la fin de la lecture');
  // joker dès que tout est affiché, avant même la fin de la lecture : le chronomètre attend la fin de l'aide
  g = openHelp(g, 'crowd', T0 + 9000);
  assert.equal(g.help?.stage, 'pick');
  g = readDone(g, T0 + 10_000);
  assert.equal(g.endsAt, 0);
  g = cancelHelp(g, T0 + 14_000);
  assert.equal(g.endsAt, T0 + 14_000 + R.answerSec * 1000);
});

test('voix en panne : à la fin de la lecture, tout est affiché quand même', () => {
  const g = readDone(ask(opened(), Q(1), T0), T0 + 8000);
  assert.equal(g.open, 4);
  assert.ok(g.saidAt > 0);
});

test('l’animateur reparle après un joker : le chronomètre attend qu’il ait fini', () => {
  let g = readDone(ask(opened(), Q(1), T0), T0);
  g = hold(halve(g, 0), T0 + 12_000);
  assert.equal(g.endsAt, 0);
  assert.equal(tick(g, 0, T0 + 60_000), g, 'pas de temps écoulé pendant que l’animateur parle');
  g = readDone(g, T0 + 20_000);
  assert.equal(timeLeft(g, T0 + 20_000), 18_000);
  // après une aide : même chose
  g = joined(invite(openHelp(g, 'crowd', T0 + 22_000), { id: 'a', name: 'A' }, T0 + 22_000), T0 + 23_000);
  g = hold(endHelp(g, T0 + 40_000), T0 + 40_000);
  assert.equal(g.endsAt, 0);
  g = readDone(g, T0 + 47_000);
  assert.equal(timeLeft(g, T0 + 47_000), 16_000);
});

test('nouveau candidat : échelle, points et jokers repartent de zéro, sans redite de question', () => {
  let g = passMany(opened(5), 2);
  g = halve(readDone(ask(g, Q(3), T0), T0), 0);
  // il choisit la mauvaise réponse qui reste après le joker
  const wrong = [1, 2, 3].find((i) => !g.hidden.includes(i))!;
  g = afterReveal(reveal(confirm(select(g, wrong), T0), 0, T0), T0);
  assert.equal(g.phase, 'results');
  const next = seat(g, { id: 'u2', name: 'Awa' }, T0);
  assert.equal(next.level, 0);
  assert.equal(next.right, 0);
  assert.deepEqual(next.used, []);
  assert.deepEqual(next.asked, ['q1', 'q2', 'q3']);
  assert.equal(next.round, 2);
});

test('les questions : difficulté qui monte, jamais deux fois la même, bonne réponse à part', () => {
  assert.deepEqual([1, 5, 6, 10, 11, 15].map(difficultyOf), [1, 1, 2, 2, 3, 3]);
  const asked: string[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280), seed / 233280);
  for (let level = 1; level <= 15; level++) {
    const d = drawQuestion(level, asked, rnd)!;
    assert.ok(d, `question ${level}`);
    assert.ok(!asked.includes(d.q.id));
    const src = QUESTIONS.find((q) => q.id === d.q.id)!;
    assert.equal(src.difficulty, difficultyOf(level));
    assert.equal(d.q.choices[d.answer], src.answer);
    assert.ok(!('answer' in d.q), 'la question montrée au live ne contient pas la réponse');
    asked.push(d.q.id);
  }
});
