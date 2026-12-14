import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveLetters } from '../../games/engine';
import { LEVELS, pool } from '../../games/motdorEngine';
import { isRude } from '../../games/rude';

test('les jeux ne proposent jamais un mot déplacé', () => {
  for (const l of LEVELS) assert.deepEqual(pool(l).filter(isRude), []);
  for (const w of ['NAZI', 'SEXE', 'VIOL', 'PUTES', 'ENCULE']) assert.ok(isRude(w), w);
  assert.equal(solveLetters([...'SEXEBATON']).words.includes('SEXE'), false);
});
test('les mots ordinaires restent jouables', () => {
  for (const w of ['VIOLON', 'VIOLET', 'CULTURE', 'CHIEN', 'HEROS', 'PENSER', 'SALON', 'TRAVAIL', 'CAMERA', 'VERGER']) assert.equal(isRude(w), false, w);
  assert.ok(pool(4).length > 300);
});
