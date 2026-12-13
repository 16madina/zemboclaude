import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeTally, MAX_LIKES, type Tally } from '../tally';

test('likes : beaucoup de touchers, une seule écriture, jamais plus que la limite', async () => {
  const sent: Tally[] = [];
  const t = makeTally(async (x) => void sent.push(x), 20);
  for (let i = 0; i < 12; i++) t.add('likes');
  t.add('shares');
  assert.equal(sent.length, 0);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(sent, [{ likes: 12, shares: 1 }]);
  for (let i = 0; i < MAX_LIKES + 50; i++) t.add('likes');
  t.flush();
  t.flush();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].likes, MAX_LIKES);
});
