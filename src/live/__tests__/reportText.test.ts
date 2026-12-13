import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airedOn, average, grouped, lasted } from '../reportText';

test('bilan : nombres, durée et date en français', () => {
  assert.equal(grouped(12480), '12 480');
  assert.equal(grouped(1284360), '1 284 360');
  assert.equal(grouped(318), '318');
  assert.equal(lasted(84 * 60_000), '1 h 24 min');
  assert.equal(lasted(45_000), '45 s');
  assert.equal(lasted(9 * 60_000 + 59_000), '9 min');
  assert.equal(airedOn(new Date(2026, 11, 11, 19, 2).getTime(), new Date(2026, 11, 11, 20, 26).getTime()), '11 déc. 2026 • 19:02 – 20:26');
  assert.equal(average(34, 10), '3,4');
  assert.equal(average(30, 10), '3');
  assert.equal(average(5, 0), '0');
});
