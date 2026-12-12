import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { keepConnected, STEADY_MS, type LinkState, type RoomLike } from '../connection';
import { finalReason, MAX_TRIES, onMediaBack, refused, retryDelay } from '../reconnect';

// Une fausse salle vidéo, pour rejouer chaque coupure.
class FakeRoom implements RoomLike {
  cbs = new Map<string, (r?: number) => void>();
  gone = false;
  on(e: string, cb: (r?: number) => void) {
    this.cbs.set(e, cb);
  }
  removeAllListeners() {
    this.cbs.clear();
  }
  disconnect() {
    this.gone = true;
  }
  fire(e: string, r?: number) {
    this.cbs.get(e)?.(r);
  }
}
const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const refusal = (code: string, message: string) => Object.assign(new Error(message), { code: `functions/${code}` });

function setup(connect: (n: number) => void = () => {}) {
  const rooms: FakeRoom[] = [];
  const states: LinkState[] = [];
  let prepared = 0;
  let current: FakeRoom | null = null;
  const reports: unknown[] = [];
  const link = keepConnected<FakeRoom, string>({
    create: () => {
      const r = new FakeRoom();
      rooms.push(r);
      return r;
    },
    prepare: async () => void prepared++,
    token: async () => 'accès',
    connect: async () => connect(rooms.length),
    onRoom: (r) => {
      current = r;
    },
    onState: (s) => states.push(s),
    report: (e) => reports.push(e),
  });
  return { rooms, states, link, reports, last: () => states[states.length - 1], current: () => current, prepared: () => prepared };
}

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => mock.timers.reset());

test('entrée normale', async () => {
  const t = setup();
  assert.equal(t.last().status, 'connecting');
  await settle();
  assert.deepEqual(t.last(), { status: 'on', lost: false, error: null, why: null });
  assert.equal(t.prepared(), 1);
});

test('petite coupure : LiveKit revient seul, on prévient puis on signale le retour', async () => {
  const t = setup();
  let back = 0;
  const off = onMediaBack(() => back++);
  await settle();
  t.rooms[0].fire('reconnecting');
  assert.equal(t.last().lost, true);
  assert.equal(t.last().status, 'on');
  t.rooms[0].fire('reconnected');
  assert.equal(t.last().lost, false);
  assert.equal(back, 1);
  assert.equal(t.rooms.length, 1);
  off();
});

test('vraie coupure : une nouvelle salle est ouverte, le son n’est réservé qu’une fois', async () => {
  const t = setup();
  let back = 0;
  const off = onMediaBack(() => back++);
  await settle();
  t.rooms[0].fire('disconnected', 9);
  assert.deepEqual([t.last().status, t.last().lost], ['connecting', true]);
  assert.equal(t.rooms[0].gone, true);
  assert.equal(t.current(), null);
  mock.timers.tick(1500);
  await settle();
  assert.equal(t.rooms.length, 2);
  assert.equal(t.last().status, 'on');
  assert.equal(t.prepared(), 1);
  assert.equal(back, 1);
  off();
});

test('réseau absent longtemps : les essais continuent puis s’arrêtent avec un message', async () => {
  let down = false;
  const t = setup(() => {
    if (down) throw new Error('réseau');
  });
  await settle();
  down = true;
  t.rooms[0].fire('disconnected');
  for (let i = 0; i < MAX_TRIES + 3; i++) {
    mock.timers.tick(20_000);
    await settle();
  }
  assert.equal(t.last().status, 'error');
  assert.equal(t.last().why, null);
  assert.equal(t.rooms.length, MAX_TRIES + 1);
});

test('le réseau revient au 4e essai : on est de nouveau dans le live', async () => {
  const t = setup((n) => {
    if (n > 1 && n < 5) throw new Error('réseau');
  });
  await settle();
  t.rooms[0].fire('disconnected');
  for (let i = 0; i < 5; i++) {
    mock.timers.tick(20_000);
    await settle();
  }
  assert.equal(t.last().status, 'on');
  assert.equal(t.rooms.length, 5);
});

test('exclu par l’hôte, ou entré depuis un autre appareil : on ne revient pas tout seul', async () => {
  for (const [reason, text] of [[4, /plus dans ce live/], [2, /autre appareil/]] as const) {
    const t = setup();
    await settle();
    t.rooms[0].fire('disconnected', reason);
    mock.timers.tick(60_000);
    await settle();
    assert.equal(t.last().status, 'error');
    assert.match(t.last().why ?? '', text);
    assert.equal(t.rooms.length, 1);
  }
});

test('refus du serveur : son message est montré, sans nouvel essai ni rapport d’erreur', async () => {
  const t = setup(() => {
    throw refusal('permission-denied', 'Ton compte est suspendu.');
  });
  await settle();
  mock.timers.tick(60_000);
  await settle();
  assert.equal(t.last().why, 'Ton compte est suspendu.');
  assert.equal(t.rooms.length, 1);
  assert.equal(t.reports.length, 0);
});

test('première entrée ratée : dite tout de suite, puis réussie en silence', async () => {
  const t = setup((n) => {
    if (n === 1) throw new Error('réseau');
  });
  await settle();
  assert.deepEqual([t.last().status, t.last().lost], ['error', false]);
  assert.equal(t.reports.length, 1);
  mock.timers.tick(1500);
  await settle();
  assert.equal(t.last().status, 'on');
});

test('quitter pendant une attente ou pendant la connexion : plus rien ne se passe', async () => {
  const t = setup();
  await settle();
  t.rooms[0].fire('disconnected');
  const n = t.states.length;
  t.link.stop();
  mock.timers.tick(60_000);
  await settle();
  assert.equal(t.rooms.length, 1);
  assert.equal(t.states.length, n);
  const u = setup();
  u.link.stop();
  await settle();
  assert.equal(u.rooms[0].gone, true);
  assert.ok(!u.states.some((s) => s.status === 'on'));
});

test('retour dans l’app : l’essai suivant part tout de suite', async () => {
  const t = setup((n) => {
    if (n > 1 && n < 5) throw new Error('réseau');
  });
  await settle();
  t.rooms[0].fire('disconnected');
  t.link.hurry();
  await settle();
  assert.equal(t.rooms.length, 2);
});

test('après 30 s de bonne connexion, la coupure suivante repart d’une attente courte', async () => {
  const t = setup();
  await settle();
  for (let i = 0; i < 4; i++) {
    t.rooms[t.rooms.length - 1].fire('disconnected');
    mock.timers.tick(20_000);
    await settle();
  }
  mock.timers.tick(STEADY_MS);
  const n = t.rooms.length;
  t.rooms[n - 1].fire('disconnected');
  mock.timers.tick(1300);
  await settle();
  assert.equal(t.rooms.length, n + 1);
});

test('délais : de plus en plus longs, jamais plus de 18 s, puis on s’arrête', () => {
  assert.equal(retryDelay(0, 0.5), 1000);
  assert.equal(retryDelay(3, 0.5), 8000);
  assert.ok((retryDelay(10, 1) ?? 0) <= 18_000);
  assert.equal(retryDelay(MAX_TRIES), null);
  assert.equal(finalReason(undefined), null);
  assert.equal(finalReason(5), null);
  assert.equal(refused(new Error('x')), false);
  assert.equal(refused({ code: 'functions/failed-precondition' }), true);
});
