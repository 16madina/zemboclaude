// Tests du moteur du Défi des Champions : règles de chaque manche, puis des centaines de parties complètes
// jouées par des candidats simulés (buzz, bonnes et mauvaises réponses, silences, départs, pauses).
// Lancer : npx tsx --test src/champions/v2/__tests__/match.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTIONS, type Question } from '../../questionBank';
import { DEFINITIONS, type Definition } from '../../definitions';
import { cut } from '../common';
import { askBuzz, buzzAfterReveal, buzzIn, buzzJudge, buzzSpoke, buzzTick, buzzWords, newBuzzRound } from '../buzzRound';
import { askDef, duelAfterReveal, duelBuzz, duelJudge, duelTick, newDuel, type DuelState } from '../duel';
import { newSerie, serieAnswer, serieCurrent, serieNextTurn, serieStart, serieTick } from '../serie';
import { dropPlayer, lockedNow, newMatch, onBuzz, onSerieAnswer, onSpoke, onVerdict, openBuzzKey, setPaused, type Match } from '../match';
import { marked, step, type Content } from '../director';
import { MATCH_RULES } from '../rules';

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

test('Série d’Or : 40 s, +1 / 0 / je passe, puis le candidat suivant ; les 2 meilleurs passent', () => {
  let s = newSerie(['c', 'b', 'a'], 2, 40);
  assert.equal(serieCurrent(s), 'c');
  s = serieStart(s, Q(10), 0);
  s = serieAnswer(s, 'ok', Q(10), Q(11), 2000);
  s = serieAnswer(s, 'pass', Q(11), Q(12), 4000);
  s = serieAnswer(s, 'no', Q(12), Q(13), 6000);
  assert.equal(s.scores.c, 1);
  assert.deepEqual(s.history.c, ['ok', 'pass', 'no']);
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

test('Face-à-face : seul celui qui a la main buzze ; points selon l’indice (4-3-2-1)', () => {
  let d = newDuel(['a', 'b'], 'a', 12, 'g', 'r3');
  d = askDef(d, DEF, R.duel, 0);
  assert.equal(d.hand, 'a');
  assert.equal(d.def?.clues.length, 1);
  assert.equal(duelBuzz(d, 'b', R.duel, 500).phase, 'clue'); // b n'a pas la main
  d = duelBuzz(d, 'a', R.duel, 500);
  d = duelJudge({ ...d, spoke: true }, true, DEF, R.duel, 1000);
  assert.equal(d.scores.a, 4);
  assert.equal(d.result?.points, 4);
  assert.equal(d.def?.clues.length, 4); // tout est révélé
  d = duelAfterReveal(d);
  assert.equal(d.phase, 'ready');
  // définition suivante : la main de départ alterne
  d = askDef(d, DEFINITIONS[1], R.duel, 2000);
  assert.equal(d.hand, 'b');
});

test('Face-à-face : mauvaise réponse → la main passe et on lit l’indice suivant ; dernière chance après le 4e', () => {
  let d = askDef(newDuel(['a', 'b'], 'a', 12, 'g', 'r3'), DEF, R.duel, 0);
  d = duelJudge({ ...duelBuzz(d, 'a', R.duel, 100), spoke: true }, false, DEF, R.duel, 200);
  assert.equal(d.phase, 'clue');
  assert.equal(d.hand, 'b');
  assert.equal(d.clue, 1);
  // personne ne buzze : indices suivants, b garde la main
  d = duelTick(d, DEF, R.duel, d.clueEndsAt);
  assert.equal(d.clue, 2);
  assert.equal(d.hand, 'b');
  d = duelTick(d, DEF, R.duel, d.clueEndsAt);
  assert.equal(d.clue, 3);
  // b ne buzze pas sur le dernier indice : a a une dernière chance (1 point)
  d = duelTick(d, DEF, R.duel, d.clueEndsAt);
  assert.equal(d.lastChance, true);
  assert.equal(d.hand, 'a');
  d = duelJudge({ ...duelBuzz(d, 'a', R.duel, d.clueAt + 100), spoke: true }, true, DEF, R.duel, d.clueAt + 200);
  assert.equal(d.scores.a, 1);
  // personne ne trouve : réponse révélée, 0 point
  let e = askDef(newDuel(['a', 'b'], 'a', 12, 'g', 'r3'), DEF, R.duel, 0);
  for (let i = 0; i < 5; i++) e = duelTick(e, DEF, R.duel, e.clueEndsAt);
  assert.equal(e.phase, 'reveal');
  assert.equal(e.result?.uid, null);
  assert.equal(e.result?.answer, DEF.answer);
  assert.deepEqual(e.scores, { a: 0, b: 0 });
});

test('Face-à-face : premier à 12 points champion', () => {
  let d: DuelState = { ...askDef(newDuel(['a', 'b'], 'a', 12, 'g', 'r3'), DEF, R.duel, 0), scores: { a: 10, b: 11 } };
  d = duelJudge({ ...duelBuzz(d, 'a', R.duel, 100), spoke: true }, true, DEF, R.duel, 200);
  d = duelAfterReveal(d);
  assert.equal(d.phase, 'done');
  assert.equal(d.champion, 'a');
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
          const ok = p.kind === 'buzz' ? r() < 0.6 : r() < 0.3 + 0.2 * p.clue;
          if (item) apply((x) => onVerdict(onSpoke(x), ok, item as Question | Definition, now, ok ? 'bonne' : 'fausse'));
        }
      }
      if (p.kind === 'duel' && p.phase === 'clue' && r() < 0.004 * (p.clue + 1)) apply((x) => onBuzz(x, p.hand, now));
      if (p.kind === 'serie' && p.phase === 'running' && p.q) {
        if (!serieAt) serieAt = now + 1200 + Math.floor(r() * 2500);
        if (now >= serieAt) {
          serieAt = 0;
          const q = c.questionById(p.q.id);
          const v = r() < 0.1 ? 'pass' : r() < 0.6 ? 'ok' : 'no';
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
