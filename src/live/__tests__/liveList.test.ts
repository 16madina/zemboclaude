import assert from 'node:assert/strict';
import { test } from 'node:test';
import { watchLiveList } from '../liveList';

function source() {
  const s = { feeds: 0, directs: 0, stops: 0, push: (_: number[]) => {}, pushDirect: (_: number[]) => {}, fail: () => {} };
  return {
    s,
    src: {
      feed: (next: (l: number[]) => void, fail: () => void) => {
        s.feeds++;
        s.push = next;
        s.fail = fail;
        return () => void s.stops++;
      },
      direct: (next: (l: number[]) => void) => {
        s.directs++;
        s.pushDirect = next;
        return () => void s.stops++;
      },
    },
  };
}

test('quatre écrans ouverts : une seule écoute', () => {
  const { s, src } = source();
  const got: number[][] = [[], [], [], []];
  const stops = got.map((_, i) => watchLiveList<number>(src, (l) => (got[i] = l)));
  s.push([1, 2]);
  assert.equal(s.feeds, 1);
  assert.deepEqual(got, [[1, 2], [1, 2], [1, 2], [1, 2]]);
  stops.slice(0, 3).forEach((f) => f());
  assert.equal(s.stops, 0);
  stops[3]();
  assert.equal(s.stops, 1);
});

test('un écran ouvert plus tard reçoit tout de suite la dernière liste', () => {
  const { s, src } = source();
  const a = watchLiveList<number>(src, () => {});
  s.push([7]);
  let late: number[] = [];
  const b = watchLiveList<number>(src, (l) => (late = l));
  assert.deepEqual(late, [7]);
  a();
  b();
});

test('serveur pas encore à jour : on repasse à l’ancien chemin, une seule fois', () => {
  const { s, src } = source();
  let got: number[] = [];
  const stop = watchLiveList<number>(src, (l) => (got = l));
  s.fail();
  s.fail();
  assert.equal(s.directs, 1);
  s.pushDirect([3]);
  assert.deepEqual(got, [3]);
  stop();
  assert.equal(s.stops, 2);
});

test('tout fermé puis rouvert : une nouvelle écoute', () => {
  const { s, src } = source();
  watchLiveList<number>(src, () => {})();
  const stop = watchLiveList<number>(src, () => {});
  assert.equal(s.feeds, 2);
  stop();
});
