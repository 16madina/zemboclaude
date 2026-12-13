import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goneIds, silenceText } from '../chatText';

const m = (id: string, at: number) => ({ id, at });
test('commentaire effacé : retiré ; commentaire trop ancien pour la liste : gardé', () => {
  // « b » effacé par l'hôte
  assert.deepEqual(goneIds([m('a', 1), m('b', 2), m('c', 3)], [m('a', 1), m('c', 3)]), ['b']);
  // « a » est seulement sorti de la liste des derniers messages
  assert.deepEqual(goneIds([m('a', 1), m('b', 2), m('c', 3)], [m('b', 2), m('c', 3), m('d', 4)]), []);
  assert.deepEqual(goneIds([m('a', 1)], []), ['a']);
});
test('sourdine : une heure précise, ou tout le live', () => {
  const now = new Date(2026, 11, 13, 21, 0).getTime();
  assert.equal(silenceText(now + 5 * 60_000, now), 'jusqu’à 21:05');
  assert.equal(silenceText(now + 24 * 3_600_000, now), 'pour ce live');
});
