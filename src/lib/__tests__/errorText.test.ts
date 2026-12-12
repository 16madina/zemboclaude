import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sameError, shrink } from '../errorText';

const more = { fatal: false, platform: 'ios 26', version: '2.0.0' };

test('une erreur, un texte ou un objet donnent un message lisible et court', () => {
  assert.equal(shrink('a', new TypeError('raté'), more).message, 'TypeError: raté');
  assert.equal(shrink('a', 'simple', more).message, 'simple');
  assert.equal(shrink('a', undefined, more).message, 'undefined');
  assert.match(shrink('a', Object.assign(new Error('non'), { code: 'permission-denied' }), more).message, /^\[permission-denied\]/);
  assert.equal(shrink('a', 'x'.repeat(5000), more).message.length, 300);
});

test('la même erreur avec un autre numéro compte pour une seule', () => {
  assert.equal(sameError({ where: 'a', message: 'ligne 12' }), sameError({ where: 'a', message: 'ligne 98' }));
  assert.notEqual(sameError({ where: 'a', message: 'x' }), sameError({ where: 'b', message: 'x' }));
});
