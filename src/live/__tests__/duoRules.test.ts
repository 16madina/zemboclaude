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

test('live à deux : seulement les lives vidéo ouverts à tous, les occupés en dernier', () => {
  const l = (uid: string, more = {}) => ({ uid, format: 'live', mode: 'video', audience: 'all', pseudo: uid, name: '', viewers: 1, busy: false, ...more });
  const all = [l('moi'), l('occupe', { busy: true, viewers: 99 }), l('audio', { mode: 'audio' }), l('table', { format: 'table' }), l('abo', { audience: 'followers' }), l('nora'), l('yves', { viewers: 8 })];
  const norm = (t: string) => t.toLowerCase();
  assert.deepEqual(duoCreators(all, 'moi', '', norm).map((x) => x.uid), ['yves', 'nora', 'occupe']);
  assert.deepEqual(duoCreators(all, 'moi', ' YV ', norm).map((x) => x.uid), ['yves']);
});
