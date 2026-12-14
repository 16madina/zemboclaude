import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { test } from 'node:test';
import { crowd } from '../essai/crowd';
import { Mark, MemCol, MemDb, MemRef, type MemQuerySnap, type MemSnap } from '../essai/mem';
import { isFake, TROLL } from '../essai/people';

const ROOM = 'table-moi';
const stamp = (ms: number) => ({ toMillis: () => ms });
const wait = () => new Promise((r) => setTimeout(r, 0));

/** une répétition dont on fait avancer l'heure à la main */
function setup() {
  let ms = 1_000_000;
  const mem = new MemDb(() => stamp(ms));
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) % 1000) / 1000;
  const c = crowd(mem, () => 'moi', stamp, rnd, () => ms);
  mem.set(`lives/${ROOM}`, { host: 'moi', stage: ['', '', ''], names: {}, muted: [], queue: [] });
  mem.set(`onAir/${ROOM}`, { uid: 'moi', comments: 'all' });
  const go = (s: number) => {
    for (let i = 0; i < s; i++) {
      ms += 1000;
      c.tick();
    }
  };
  const chat = () => mem.list(`onAir/${ROOM}/chat`).map((m) => m.data);
  return { mem, c, go, chat };
}

test('mémoire : fusion, case précise, listes, compteur', () => {
  const mem = new MemDb(() => 5);
  mem.set('a/b', { n: 1, names: { x: 'X' }, l: ['1'] });
  mem.update('a/b', { 'names.y': 'Y', l: new Mark('union', ['1', '2']), n: new Mark('inc', [2]), t: new Mark('time') });
  assert.deepEqual(mem.read('a/b'), { n: 3, names: { x: 'X', y: 'Y' }, l: ['1', '2'], t: 5 });
  mem.set('a/b', { names: { z: 'Z' } }, true);
  assert.deepEqual(mem.read('a/b')?.names, { x: 'X', y: 'Y', z: 'Z' });
  assert.throws(() => mem.update('a/absent', { n: 1 }), { code: 'not-found' });
});

test('mémoire : une écoute triée et limitée reçoit les changements', async () => {
  const mem = new MemDb(() => 0);
  const seen: string[][] = [];
  const changes: string[] = [];
  const off = mem.listen(new MemCol('c', { field: 'at', desc: true }, 2), ((s: MemQuerySnap) => {
    seen.push(s.docs.map((d) => d.id));
    changes.push(...s.docChanges().map((x) => `${x.type}:${x.doc.id}`));
  }) as never);
  await wait();
  for (const i of [1, 2, 3]) mem.set(`c/${i}`, { at: i });
  await wait();
  mem.remove('c/3');
  await wait();
  off();
  mem.set('c/9', { at: 9 });
  await wait();
  assert.deepEqual(seen, [[], ['3', '2'], ['2', '1']]);
  assert.deepEqual(changes, ['added:3', 'added:2', 'removed:3', 'added:1']);
});

test('mémoire : un document suivi dit quand il disparaît', async () => {
  const mem = new MemDb(() => 0);
  const seen: boolean[] = [];
  mem.listen(new MemRef('a/b'), ((s: MemSnap) => seen.push(s.exists())) as never);
  await wait();
  mem.set('a/b', {});
  await wait();
  mem.remove('a/b');
  await wait();
  assert.deepEqual(seen, [false, true, false]);
});

test('le public arrive, commente et demande à monter', () => {
  const { mem, go, chat } = setup();
  go(60);
  assert.ok(chat().length > 8);
  assert.ok(chat().every((m) => isFake(String(m.uid))));
  assert.equal(mem.read(`onAir/${ROOM}`)?.viewers, 14);
  const asks = mem.list(`lives/${ROOM}/requests`);
  assert.ok(asks.length >= 2 && asks.length <= 3);
  assert.ok(asks.every((a) => a.id !== TROLL));
});

test('l’hôte écrit : quelqu’un lui répond', () => {
  const { mem, go, chat } = setup();
  go(10);
  mem.set(`onAir/${ROOM}/chat/mien`, { uid: 'moi', pseudo: 'Madina', text: 'Bonsoir !' });
  go(4);
  assert.ok(chat().some((m) => (m.reply as { id?: string } | undefined)?.id === 'mien'));
});

test('appelé par l’hôte, il répond par une demande', () => {
  const { mem, go } = setup();
  go(30);
  mem.set(`lives/${ROOM}/calls/${TROLL}`, { createdAt: new Mark('time') });
  go(4);
  assert.ok(mem.read(`lives/${ROOM}/requests/${TROLL}`));
});

test('sourdine et exclusion se voient tout de suite', async () => {
  const { mem, c, go, chat } = setup();
  go(30);
  await c.mod({ action: 'mute', room: ROOM, uid: TROLL, minutes: 5 });
  const before = chat().filter((m) => m.uid === TROLL).length;
  go(120);
  assert.equal(chat().filter((m) => m.uid === TROLL).length, before);
  const seated = 'essai-awa';
  mem.update(`lives/${ROOM}`, { stage: [seated, '', ''] });
  await c.mod({ action: 'ban', room: ROOM, uid: seated, reason: 'Spam' });
  go(30);
  assert.deepEqual((mem.read(`lives/${ROOM}`)?.stage as string[]).includes(seated), false);
  assert.equal(mem.read(`onAir/${ROOM}/viewers/${seated}`), undefined);
  await c.mod({ action: 'comments', room: ROOM, mode: 'none' });
  const n = chat().length;
  go(30);
  assert.equal(chat().length, n);
});

test('nommer un modérateur : seulement quelqu’un de fictif ; l’historique le garde', async () => {
  const { mem, c, go } = setup();
  go(5);
  await c.mod({ action: 'name', uid: 'essai-awa', scope: 'live', perms: ['mute'] });
  assert.deepEqual(mem.read(`lives/${ROOM}/control/state`)?.mods, ['essai-awa']);
  await assert.rejects(c.mod({ action: 'name', uid: 'unVraiCompte' }));
  assert.deepEqual(mem.list('liveMods/moi/log').map((l) => l.data.action), ['name']);
});

test('fin de la répétition : tout est effacé', () => {
  const { mem, c, go } = setup();
  go(20);
  mem.remove(`onAir/${ROOM}`);
  assert.equal(c.room(), '');
  assert.equal(mem.read(`lives/${ROOM}`), undefined);
});

test('aucun écran de live ne parle directement à la vraie base', () => {
  // sinon une répétition écrirait sur le serveur
  const found = execSync("grep -rl \"'firebase/firestore'\" src/live src/games src/champions src/table src/talk src/karaoke || true", { encoding: 'utf8' }).trim().split('\n');
  assert.deepEqual(found.filter((f) => !f.includes('__tests__')), ['src/live/db.ts']);
});

// ── en spectateur : l'hôte est fictif ──
function watching(fmt: string) {
  let ms = 1_000_000;
  const mem = new MemDb(() => stamp(ms));
  const c = crowd(mem, () => 'moi', stamp, () => 0.5, () => ms);
  c.open(fmt);
  const room = `${fmt}-essai-aissatou`;
  const go = (s: number) => {
    for (let i = 0; i < s; i++) {
      ms += 1000;
      c.tick();
    }
  };
  const live = () => mem.read(`lives/${room}`) as { stage: string[]; muted: string[]; names: Record<string, string> };
  return { mem, c, go, live, room };
}

test('spectateur : ma demande est acceptée, même quand tout est pris', () => {
  const { mem, go, live, room } = watching('table');
  assert.equal(live().stage.filter(Boolean).length, 3);
  go(10);
  mem.update(`lives/${room}`, { stage: ['essai-awa', 'essai-marco', 'essai-sophie', 'essai-junior', 'essai-kader'] });
  mem.set(`lives/${room}/requests/moi`, { pseudo: 'Madina', createdAt: new Mark('time') });
  go(7);
  assert.ok(live().stage.includes('moi'));
  assert.equal(live().names.moi, 'Madina');
  assert.ok(live().muted.includes('moi'));
  assert.equal(mem.read(`lives/${room}/requests/moi`), undefined);
  // je lève la main : l'hôte me donne la parole
  mem.set(`lives/${room}/hands/moi`, { createdAt: new Mark('time') });
  go(5);
  assert.equal(live().muted.includes('moi'), false);
});

test('spectateur : si je ne demande rien, l’hôte m’invite une fois', () => {
  const { mem, go, room } = watching('live');
  go(50);
  assert.ok(mem.read(`lives/${room}/calls/moi`));
  mem.remove(`lives/${room}/calls/moi`);
  go(60);
  assert.equal(mem.read(`lives/${room}/calls/moi`), undefined);
});

test('la file d’attente suit les demandes, dans l’ordre', () => {
  const { mem, go, room } = watching('table');
  go(3);
  mem.set(`lives/${room}/requests/moi`, { pseudo: 'Madina', createdAt: new Mark('time') });
  const asks = () => mem.read(`lives/${room}/control/state`)?.asks;
  assert.deepEqual(asks(), ['moi']);
  mem.remove(`lives/${room}/requests/moi`);
  assert.deepEqual(asks(), []);
});
