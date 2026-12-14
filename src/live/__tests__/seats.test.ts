import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillSeats, realFirst } from '../../games/seats';

type P = { id: string; bot?: boolean };
const p = (id: string): P => ({ id, bot: id.startsWith('ia') });
const isBot = (x: P) => !!x.bot;
const ids = (l: P[]) => l.map((x) => x.id).join(' ');
const open = { size: 4, isBot, may: () => true, kept: () => false };

test('les vraies personnes passent avant les joueurs virtuels, dans l’ordre d’arrivée', () => {
  assert.equal(ids(realFirst([p('ia1'), p('awa'), p('ia2'), p('marco')], isBot)), 'awa marco ia1 ia2');
});
test('place libre : elle se remplit ; tout est pris : un joueur virtuel cède la sienne', () => {
  const r = fillSeats([p('moi'), p('ia1'), p('ia2')], [p('awa'), p('marco')], { ...open, free: 1 });
  assert.equal(ids(r.seats), 'moi marco ia2 awa');
  assert.deepEqual([ids(r.up), ids(r.out)], ['awa marco', 'ia1']);
});
test('personne ne chasse une vraie personne, et un joueur virtuel ne chasse personne', () => {
  const full = [p('a'), p('b'), p('c'), p('d')];
  assert.equal(fillSeats(full, [p('e')], { ...open, free: 0 }).up.length, 0);
  assert.equal(fillSeats([p('a'), p('ia1')], [p('ia2')], { ...open, size: 2, free: 0 }).up.length, 0);
});
test('entre amis : seuls l’invité ou la personne acceptée s’assoient', () => {
  const r = fillSeats([p('moi'), p('ia1')], [p('inconnu'), p('ami')], { ...open, size: 2, free: 0, may: () => false, kept: (x) => x.id === 'ami' });
  assert.equal(ids(r.seats), 'moi ami');
});
