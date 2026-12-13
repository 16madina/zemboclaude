import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leftText, logText, minutesText, waitLeft, whenText } from '../mod/words';

test('historique : qui, quoi, combien de temps, pourquoi', () => {
  assert.deepEqual(logText({ action: 'mute', pseudo: 'lina', reason: 'Spam', minutes: 0.5 }), { text: 'a mis @lina en sourdine', detail: '30 secondes · Motif : Spam' });
  assert.deepEqual(logText({ action: 'ban', pseudo: 'kader', reason: '', minutes: null }), { text: 'a exclu @kader du LIVE', detail: '' });
  assert.equal(minutesText(0), 'jusqu’à la fin du LIVE');
  assert.equal(minutesText(1), '1 minute');
});
test('temps : durée restante, heure, attente du mode lent', () => {
  const now = new Date(2026, 11, 13, 21, 0).getTime();
  assert.equal(leftText(now + 252_000, false, now), 'encore 4 min 12 s');
  assert.equal(leftText(now + 9_000, false, now), 'encore 9 s');
  assert.equal(leftText(now, true, now), 'jusqu’à la fin du LIVE');
  assert.equal(whenText(now, now), 'aujourd’hui à 21:00');
  assert.equal(whenText(now - 86_400_000, now), '12/12 à 21:00');
  assert.equal(waitLeft(now - 4000, 10, now), 6);
  assert.equal(waitLeft(0, 10, now), 0);
});
