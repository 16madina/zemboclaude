import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentAsk, duoCreators, readDuoAsk } from '../duoRules';

const ask = (from: string, expireAt: number, state: 'wait' | 'no' = 'wait') => ({ from, to: 'moi', pseudo: from, state, expireAt });

test('live à deux : on montre l’invitation la plus ancienne encore valable', () => {
  assert.equal(currentAsk([ask('b', 900), ask('a', 500), ask('vieux', 90), ask('non', 400, 'no')], 100)?.from, 'a');
  assert.equal(currentAsk([ask('a', 100)], 100), null);
});

test('live à deux : une invitation abîmée est ignorée', () => {
  const ms = (t: unknown) => (typeof t === 'number' ? t : 0);
  assert.deepEqual(readDuoAsk({ from: 'a', to: 'b', state: 'wait', expireAt: 5 }, ms), { from: 'a', to: 'b', pseudo: 'Un créateur', state: 'wait', expireAt: 5 });
  for (const bad of [{}, { from: 'a', to: 'b', state: 'oui', expireAt: 5 }, { from: 'a', to: 'b', state: 'wait' }]) assert.equal(readDuoAsk(bad, ms), null);
});

test('live à deux : on voit tout le monde en live, ceux qu’on peut inviter d’abord', () => {
  const l = (uid: string, more = {}) => ({ uid, format: 'live', mode: 'video', audience: 'all', pseudo: uid, name: '', viewers: 1, busy: false, ...more });
  const all = [l('moi'), l('table', { format: 'table', viewers: 50 }), l('occupe', { busy: true, viewers: 99 }), l('audio', { mode: 'audio' }), l('nora'), l('yves', { viewers: 8 }), l('abo', { audience: 'followers', viewers: 0 })];
  const norm = (t: string) => t.toLowerCase();
  const list = duoCreators(all, 'moi', '', norm);
  assert.deepEqual(list.map((x) => x.uid), ['yves', 'nora', 'occupe', 'audio', 'abo', 'table']);
  assert.deepEqual(list.filter((x) => x.can).map((x) => x.uid), ['yves', 'nora']);
  assert.deepEqual(duoCreators(all, 'moi', ' YV ', norm).map((x) => x.uid), ['yves']);
});
