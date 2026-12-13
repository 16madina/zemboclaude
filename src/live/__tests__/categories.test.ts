import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL, inCategory, isGame, liveCategories } from '../categories';

test('Découvrir : seulement les catégories qui ont un live, les jeux ensemble', () => {
  const lives = [{ format: 'live', category: 'Business' }, { format: 'motdor', category: '' }, { format: 'lettres', category: '' }, { format: 'live', category: '' }];
  assert.deepEqual(liveCategories(lives), [ALL, 'Jeux', 'Business', 'Discussion']);
  assert.deepEqual(liveCategories([]), [ALL]);
  assert.equal(inCategory(lives, 'Jeux').length, 2);
  assert.equal(inCategory(lives, ALL).length, 4);
});

test('Zembo Game : seulement les lives de jeux', () => {
  const formats = ['live', 'lettres', 'table', 'motdor', 'slam', 'champions', 'openmic', 'karaoke'];
  assert.deepEqual(formats.filter((format) => isGame({ format })), ['lettres', 'motdor', 'champions']);
});
