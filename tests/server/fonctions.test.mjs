import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { admin, call, calls, closeAll, code, db, erased, fire, fns, jwt, later, livekit, member, pushes, wipe } from './outils.mjs';

const { FieldValue, Timestamp } = admin;
const HOST = 'hostAAAA1111';
const VIEW = 'viewBBBB2222';
const GUEST = 'guesCCCC3333';
const ROOM = `live-${HOST}`;
const ADMIN = { email: 'lazoneclient@gmail.com', email_verified: true };

const onAir = (room = ROOM, more = {}) =>
  db.doc(`onAir/${room}`).set({ uid: HOST, format: room.split('-')[0], title: 'Bonsoir', pseudo: 'hote', name: 'Hôte', startedAt: FieldValue.serverTimestamp(), aliveAt: FieldValue.serverTimestamp(), ...more });
const start = async (room = ROOM, more) => {
  await onAir(room, more);
  const snap = await db.doc(`onAir/${room}`).get();
  await fire('liveStarted', { room }, snap);
  return { snap, sid: `${room}_${snap.createTime.toMillis()}` };
};
const end = async (snap, room = ROOM) => {
  const last = await db.doc(`onAir/${room}`).get();
  await db.doc(`onAir/${room}`).delete();
  await fire('liveEnded', { room }, last.exists ? last : snap);
};
const say = (uid, text) => db.collection(`onAir/${ROOM}/chat`).add({ uid, pseudo: 'x', text, createdAt: FieldValue.serverTimestamp() });
const enter = async (uid, room = ROOM) => {
  await db.doc(`onAir/${room}/viewers/${uid}`).set({ createdAt: FieldValue.serverTimestamp() });
  return fire('viewerJoined', { room, uid });
};

beforeEach(async () => {
  await wipe();
  await Promise.all([member(HOST), member(VIEW), member(GUEST)]);
});
after(closeAll);

// ── accès vidéo ──
test('accès vidéo : l’hôte publie, le spectateur regarde, 10 minutes au plus', async () => {
  const h = jwt((await call('livekitToken', HOST, { room: ROOM })).token);
  assert.equal(h.video.canPublish, true);
  assert.deepEqual(h.video.canPublishSources, ['camera', 'microphone', 'screen_share', 'screen_share_audio']);
  assert.ok(h.exp - Math.floor(Date.now() / 1000) <= 600);
  await onAir();
  const v = await call('livekitToken', VIEW, { room: ROOM });
  assert.equal(v.onStage, false);
  assert.equal(jwt(v.token).video.canPublish, false);
});

test('accès vidéo : refusé sans compte, hors des salles Zembo, live terminé', async () => {
  assert.equal(await code(call('livekitToken', null, { room: ROOM })), 'unauthenticated');
  for (const room of ['n-importe-quoi', 'abcdef', `foo-${HOST}`, '']) assert.equal(await code(call('livekitToken', VIEW, { room })), 'invalid-argument', room);
  assert.equal(await code(call('livekitToken', VIEW, { room: ROOM })), 'failed-precondition');
  assert.equal((await db.doc(`lives/${ROOM}`).get()).exists, false);
});

test('accès vidéo : refusé aux mineurs, aux dates absentes, aux comptes suspendus', async () => {
  await onAir();
  await member('kidDDDD4444', { naissance: '2014-01-01' });
  await member('noEEEE5555', { naissance: FieldValue.delete() }).catch(() => db.doc('users/noEEEE5555').set({ pseudo: 'no' }));
  assert.equal(await code(call('livekitToken', 'kidDDDD4444', { room: ROOM })), 'permission-denied');
  assert.equal(await code(call('livekitToken', 'noEEEE5555', { room: ROOM })), 'permission-denied');
  await db.doc(`sanctions/${VIEW}`).set({ banned: true });
  assert.equal(await code(call('livekitToken', VIEW, { room: ROOM })), 'permission-denied');
});

test('accès vidéo : bloqué, exclu, live d’abonnés', async () => {
  await onAir(ROOM, { audience: 'followers' });
  assert.equal(await code(call('livekitToken', VIEW, { room: ROOM })), 'permission-denied');
  await db.doc(`users/${HOST}/followers/${VIEW}`).set({});
  assert.equal(await code(call('livekitToken', VIEW, { room: ROOM })), 'ok');
  await db.doc(`lives/${ROOM}/bans/${VIEW}`).set({});
  assert.equal(await code(call('livekitToken', VIEW, { room: ROOM })), 'permission-denied');
  await db.doc(`lives/${ROOM}/bans/${VIEW}`).delete();
  await db.doc(`users/${VIEW}/blocked/${HOST}`).set({});
  assert.equal(await code(call('livekitToken', VIEW, { room: ROOM })), 'permission-denied');
});

test('accès vidéo : 60 demandes en 5 minutes, pas plus', async () => {
  await onAir();
  for (let i = 0; i < 60; i++) assert.equal(await code(call('livekitToken', VIEW, { room: ROOM })), 'ok');
  assert.equal(await code(call('livekitToken', VIEW, { room: ROOM })), 'resource-exhausted');
});

test('accès vidéo : chaque format de Zembo reste ouvert à son hôte et à ses joueurs', async () => {
  for (const f of ['table', 'slam', 'openmic', 'lettres', 'motdor', 'champions', 'karaoke']) {
    const room = `${f}-${HOST}`;
    const h = jwt((await call('livekitToken', HOST, { room })).token);
    assert.equal(h.video.canPublish, true, f);
    assert.equal(h.video.canPublishSources, undefined, f); // ces formats gardent leurs droits d'avant
    await onAir(room, { format: f });
    await db.doc(`lives/${room}`).set({ host: HOST, stage: [GUEST] }, { merge: true });
    assert.equal(jwt((await call('livekitToken', GUEST, { room })).token).video.canPublish, true, f);
  }
});

// ── micro coupé ──
const change = async (before, after, room = ROOM) => {
  const mk = (d) => ({ data: () => d });
  await fire('liveStageChanged', { room }, { before: mk(before), after: mk(after) });
};
test('micro coupé par l’hôte : le serveur retire le droit, puis le rend', async () => {
  await change({ host: HOST, stage: [GUEST], muted: [] }, { host: HOST, stage: [GUEST], muted: [GUEST] });
  assert.deepEqual(calls.at(-1)[3].permission.canPublishSources, [1]);
  await change({ host: HOST, stage: [GUEST], muted: [GUEST] }, { host: HOST, stage: [GUEST], muted: [] });
  assert.deepEqual(calls.at(-1)[3].permission.canPublishSources, [1, 2]);
  await db.doc(`lives/${ROOM}`).set({ host: HOST, stage: [GUEST], muted: [GUEST] });
  await onAir();
  assert.deepEqual(jwt((await call('livekitToken', GUEST, { room: ROOM })).token).video.canPublishSources, ['camera']);
});

test('caméra coupée par l’hôte : droit retiré, rendu, et refusé aussi à la reconnexion', async () => {
  const base = { host: HOST, stage: [GUEST], muted: [], camOff: [] };
  await change(base, { ...base, camOff: [GUEST] });
  assert.deepEqual(calls.at(-1)[3].permission.canPublishSources, [2]);
  await change({ ...base, camOff: [GUEST] }, { ...base, camOff: [GUEST], muted: [GUEST] });
  assert.equal(calls.at(-1)[3].permission.canPublish, false);
  await change({ ...base, camOff: [GUEST] }, base);
  assert.deepEqual(calls.at(-1)[3].permission.canPublishSources, [1, 2]);
  await db.doc(`lives/${ROOM}`).set({ ...base, camOff: [GUEST] });
  await onAir();
  assert.deepEqual(jwt((await call('livekitToken', GUEST, { room: ROOM })).token).video.canPublishSources, ['microphone']);
  assert.deepEqual(jwt((await call('livekitToken', HOST, { room: ROOM })).token).video.canPublishSources, ['camera', 'microphone', 'screen_share', 'screen_share_audio']);
});

test('salon audio : aucune caméra possible, ni à l’entrée ni en montant', async () => {
  await onAir(ROOM, { mode: 'audio' });
  await db.doc(`lives/${ROOM}`).set({ host: HOST, stage: [GUEST] });
  assert.deepEqual(jwt((await call('livekitToken', GUEST, { room: ROOM })).token).video.canPublishSources, ['microphone']);
  await change({ host: HOST, stage: [''] }, { host: HOST, stage: [GUEST] });
  assert.deepEqual(calls.at(-1)[3].permission.canPublishSources, [2]);
});

test('autres formats : le micro est coupé par le serveur, sans toucher aux droits', async () => {
  await change({ host: HOST, stage: [GUEST], muted: [] }, { host: HOST, stage: [GUEST], muted: [GUEST] }, `openmic-${HOST}`);
  assert.deepEqual(calls, [['mutePublishedTrack', `openmic-${HOST}`, GUEST, 'TR_micro', true]]);
});

test('descendre de scène retire le droit d’envoyer', async () => {
  await change({ host: HOST, stage: [GUEST] }, { host: HOST, stage: [''] });
  assert.equal(calls.at(-1)[3].permission.canPublish, false);
});

// ── compteur ──
test('compteur : 300 arrivées en même temps, le chiffre est exact', async () => {
  const { sid } = await start();
  await Promise.all(Array.from({ length: 300 }, (_, i) => enter(`vw${String(i).padStart(8, '0')}`)));
  assert.equal((await db.doc(`onAir/${ROOM}`).get()).data().viewers, 300);
  assert.equal((await db.doc(`liveSessions/${sid}`).get()).data().peakViewers, 300);
});

test('compteur : arrivées et départs mélangés pendant plusieurs secondes', async () => {
  await start();
  const jobs = [];
  for (let i = 0; i < 80; i++) {
    const uid = `mx${String(i).padStart(8, '0')}`;
    jobs.push(
      (async () => {
        await later(Math.random() * 2500);
        await enter(uid);
        if (i % 2) return;
        await db.doc(`onAir/${ROOM}/viewers/${uid}`).delete();
        await fire('viewerLeft', { room: ROOM, uid });
      })(),
    );
  }
  await Promise.all(jobs);
  assert.equal((await db.doc(`onAir/${ROOM}`).get()).data().viewers, 40);
});

test('compteur : un départ, et une app fermée brutalement', async () => {
  await start();
  await Promise.all([enter(VIEW), enter(GUEST)]);
  await db.doc(`onAir/${ROOM}/viewers/${VIEW}`).delete();
  await fire('viewerLeft', { room: ROOM, uid: VIEW });
  assert.equal((await db.doc(`onAir/${ROOM}`).get()).data().viewers, 1);
  // GUEST a disparu de la salle vidéo depuis longtemps : retiré au ménage des 5 minutes
  await db.doc(`onAir/${ROOM}/viewers/${GUEST}`).set({ createdAt: Timestamp.fromMillis(Date.now() - 600_000) });
  livekit.participants[ROOM] = [HOST];
  const real = Date.prototype.getMinutes;
  Date.prototype.getMinutes = () => 10;
  try {
    await fns.cleanStaleLives.run({});
  } finally {
    Date.prototype.getMinutes = real;
  }
  assert.equal((await db.doc(`onAir/${ROOM}/viewers/${GUEST}`).get()).exists, false);
  assert.equal((await db.doc(`onAir/${ROOM}`).get()).data().viewers, 0);
});

// ── historique ──
test('historique : un live terminé laisse sa séance et ses messages', async () => {
  const { snap, sid } = await start();
  await Promise.all([enter(VIEW), enter(GUEST)]);
  await change({ host: HOST, stage: [''] }, { host: HOST, stage: [GUEST] });
  await say(VIEW, 'Bonsoir !');
  await say(GUEST, 'Merci');
  await end(snap);
  const s = (await db.doc(`liveSessions/${sid}`).get()).data();
  assert.equal(s.uid, HOST);
  assert.equal(s.title, 'Bonsoir');
  assert.equal(s.messages, 2);
  assert.equal(s.uniqueViewers, 2);
  assert.equal(s.peakViewers, 2);
  assert.deepEqual(s.guests, [GUEST]);
  assert.equal(s.endReason, 'host');
  assert.ok(s.endedAt && s.seconds >= 0);
  // promesse faite aux membres : les messages s'effacent à la fin du live
  assert.equal((await db.collection(`liveSessions/${sid}/log`).get()).size, 0);
  assert.equal((await db.collection(`onAir/${ROOM}/chat`).get()).size, 0);
  assert.equal((await db.collection(`liveSessions/${sid}/seen`).get()).size, 0);
  assert.equal((await db.doc(`liveMeta/${ROOM}`).get()).exists, false);
  assert.deepEqual(calls.at(-1), ['deleteRoom', ROOM]);
});

test('bilan : likes, partages et nouveaux abonnés comptés, puis le détail effacé', async () => {
  await db.doc(`users/${HOST}/followers/ancien00000`).set({ createdAt: Timestamp.fromMillis(Date.now() - 86_400_000) });
  const { snap, sid } = await start();
  const at = FieldValue.serverTimestamp();
  await db.doc(`onAir/${ROOM}/reacts/${VIEW}`).set({ likes: 40, shares: 2, createdAt: at });
  await db.doc(`onAir/${ROOM}/reacts/${GUEST}`).set({ likes: 5, shares: 0, createdAt: at });
  await db.doc(`users/${HOST}/followers/${VIEW}`).set({ createdAt: at });
  await end(snap);
  const s = (await db.doc(`liveSessions/${sid}`).get()).data();
  assert.deepEqual([s.likes, s.shares, s.newFollowers], [45, 2, 1]);
  assert.equal((await db.collection(`onAir/${ROOM}/reacts`).get()).size, 0);
});

test('signal reçu deux fois : la séance n’est pas comptée deux fois', async () => {
  const { snap, sid } = await start();
  await say(VIEW, 'un');
  await end(snap);
  await fire('liveEnded', { room: ROOM }, snap);
  await fire('liveStarted', { room: ROOM }, snap);
  const s = (await db.doc(`liveSessions/${sid}`).get()).data();
  assert.equal(s.messages, 1);
  assert.ok(s.endedAt);
  assert.equal((await db.collection('liveSessions').get()).size, 1);
});

test('live relancé tout de suite : sa salle et ses nouveaux messages restent', async () => {
  const { snap, sid } = await start();
  await say(VIEW, 'ancien');
  const last = await db.doc(`onAir/${ROOM}`).get();
  await db.doc(`onAir/${ROOM}`).delete();
  const endedAt = new Date().toISOString();
  await later(30);
  const next = await start();
  await say(VIEW, 'nouveau');
  await fire('liveEnded', { room: ROOM }, last, endedAt);
  assert.equal(calls.filter((c) => c[0] === 'deleteRoom').length, 0);
  assert.deepEqual((await db.collection(`onAir/${ROOM}/chat`).get()).docs.map((d) => d.data().text), ['nouveau']);
  assert.notEqual(next.sid, sid);
  assert.equal((await db.doc(`liveMeta/${ROOM}`).get()).data().sid, next.sid);
  assert.ok(snap);
});

test('live signalé pendant le live : ses messages sont gardés pour la modération', async () => {
  const { snap, sid } = await start();
  await say(VIEW, 'message grave');
  const r = await db.collection('reports').add({ by: VIEW, type: 'live', ref: ROOM, status: 'open' });
  await fire('reportAdded', { rid: r.id }, await r.get());
  await end(snap);
  const log = (await db.collection(`liveSessions/${sid}/log`).get()).docs;
  assert.equal(log.length, 1);
  assert.equal(log[0].data().hold, true);
});

test('conservation activée : 30 jours, puis 180 si le live est signalé après coup', async () => {
  await db.doc('config/live').set({ keepChat: true });
  const { snap, sid } = await start();
  await say(VIEW, 'message grave');
  await end(snap);
  const r = await db.collection('reports').add({ by: VIEW, type: 'live', ref: ROOM, status: 'open' });
  await fire('reportAdded', { rid: r.id }, await r.get());
  assert.equal((await r.get()).data().sid, sid);
  const log = (await db.collection(`liveSessions/${sid}/log`).get()).docs[0].data();
  assert.equal(log.hold, true);
  assert.ok(log.expireAt.toMillis() > Date.now() + 170 * 86_400_000);
});

// ── liste de l'accueil ──
test('liste : un document, réécrit seulement quand quelque chose change', async () => {
  const { snap } = await start();
  const feed = () => db.doc('feeds/lives').get();
  const one = await feed();
  assert.deepEqual(one.data().lives.map((l) => l.room), [ROOM]);
  await db.doc(`onAir/${ROOM}`).update({ aliveAt: FieldValue.serverTimestamp() });
  livekit.participants[ROOM] = [HOST];
  await fns.cleanStaleLives.run({});
  assert.equal((await feed()).updateTime.toMillis(), one.updateTime.toMillis());
  await end(snap);
  assert.deepEqual((await feed()).data().lives, []);
});

test('hôte disparu : live fermé, sauf s’il est encore dans la salle vidéo', async () => {
  const { sid } = await start();
  const old = Timestamp.fromMillis(Date.now() - 400_000);
  await db.doc(`onAir/${ROOM}`).update({ aliveAt: old });
  livekit.participants[ROOM] = [HOST];
  await fns.cleanStaleLives.run({});
  assert.equal((await db.doc(`onAir/${ROOM}`).get()).exists, true);
  await db.doc(`onAir/${ROOM}`).update({ aliveAt: old });
  livekit.participants[ROOM] = [];
  const last = await db.doc(`onAir/${ROOM}`).get();
  await fns.cleanStaleLives.run({});
  assert.equal((await db.doc(`onAir/${ROOM}`).get()).exists, false);
  await fire('liveEnded', { room: ROOM }, last);
  assert.equal((await db.doc(`liveSessions/${sid}`).get()).data().endReason, 'lost');
});

// ── notifications ──
test('live lancé : 1 200 abonnés prévenus, et une seule fois si le live est relancé', async () => {
  const w = db.bulkWriter();
  for (let i = 0; i < 1200; i++) {
    const id = `fan${String(i).padStart(9, '0')}`;
    void w.set(db.doc(`users/${HOST}/followers/${id}`), {});
    void w.set(db.doc(`users/${id}`), { pushTokens: [`tel-${i}`] });
  }
  await w.close();
  const { snap } = await start();
  assert.equal(new Set(pushes.map((p) => p.to)).size, 1200);
  await end(snap);
  await later(20);
  await start();
  assert.equal(pushes.length, 1200);
});

// ── sanctions ──
test('live arrêté par l’administration : impossible de le relancer avant une heure', async () => {
  const { sid } = await start();
  const last = await db.doc(`onAir/${ROOM}`).get();
  assert.equal(await code(call('adminStopLive', VIEW, { room: ROOM }, { email: 'x@y.fr', email_verified: true })), 'permission-denied');
  await call('adminStopLive', 'chefFFFF6666', { room: ROOM, reason: 'test' }, ADMIN);
  await fire('liveEnded', { room: ROOM }, last);
  assert.equal((await db.doc(`liveSessions/${sid}`).get()).data().endReason, 'moderation');
  assert.equal(await code(call('livekitToken', HOST, { room: ROOM })), 'permission-denied');
  const until = (await db.doc(`sanctions/${HOST}`).get()).data().liveBlockedUntil.toMillis();
  assert.ok(Math.abs(until - Date.now() - 3_600_000) < 10_000);
  await db.doc(`sanctions/${HOST}`).update({ liveBlockedUntil: Timestamp.fromMillis(Date.now() - 1000) });
  assert.equal(await code(call('livekitToken', HOST, { room: ROOM })), 'ok');
});

// ── modération du chat ──
const write = async (uid, text, room = ROOM) => {
  const ref = await db.collection(`onAir/${room}/chat`).add({ uid, pseudo: 'x', text, createdAt: FieldValue.serverTimestamp() });
  await fire('liveChatAdded', { room, cid: ref.id }, await ref.get());
  return (await ref.get()).data()?.text;
};
test('chat : message répété effacé, puis sourdine de 5 minutes ; l’hôte reste libre', async () => {
  await start();
  assert.equal(await write(VIEW, 'Suivez mon compte'), 'Suivez mon compte');
  await write(VIEW, 'suivez mon compte');
  for (let i = 0; i < 3; i++) assert.equal(await write(VIEW, 'suivez mon compte !!'), undefined);
  assert.equal((await db.doc(`lives/${ROOM}/silenced/${VIEW}`).get()).exists, false);
  await write(VIEW, 'suivez mon compte');
  const s = (await db.doc(`lives/${ROOM}/silenced/${VIEW}`).get()).data();
  assert.ok(Math.abs(s.until.toMillis() - Date.now() - 300_000) < 10_000);
  for (let i = 0; i < 5; i++) assert.ok(await write(HOST, 'Merci à tous'));
});
test('chat : lien retiré, insultes masquées, trois insultes = avertissement, sourdine et historique', async () => {
  await start();
  assert.equal(await write(VIEW, 'va sur gagne.com'), 'va sur [lien retiré]');
  assert.equal(await write(HOST, 'mon site : deena.com'), 'mon site : deena.com');
  for (const t of ['connard un', 'connard deux', 'connard trois']) assert.match(await write(VIEW, t), /•/);
  assert.equal((await db.doc(`lives/${ROOM}/silenced/${VIEW}`).get()).data().auto, true);
  const h = (await db.collection(`sanctions/${VIEW}/history`).get()).docs.map((d) => d.data());
  assert.deepEqual(h.map((x) => [x.kind, x.auto]), [['warn', true]]);
});

// ── modérateurs ──
const MOD = 'modoGGGG7777';
const mod = (uid, action, d = {}) => call('liveMod', uid, { action, room: ROOM, ...d });
const name = (d = {}) => mod(HOST, 'name', { uid: MOD, scope: 'live', ...d });
const role = async () => (await db.doc(`liveMods/${HOST}/mods/${MOD}`).get()).data();
const state = async () => (await db.doc(`lives/${ROOM}/control/state`).get()).data();
const journal = async () => (await db.collection(`liveMods/${HOST}/log`).orderBy('at').get()).docs.map((d) => d.data());

test('modérateur : nommé par le créateur seulement, pour un live ou pour tous, 10 au plus', async () => {
  await member(MOD, { pushTokens: ['tel-modo'] });
  assert.equal(await code(name()), 'failed-precondition', 'pas de live en cours');
  await start();
  assert.equal(await code(name()), 'ok');
  assert.deepEqual((await state()).mods, [MOD]);
  assert.equal(pushes.length, 1);
  assert.equal((await role()).perms.includes('slow'), false);
  // un modérateur ne nomme personne dans les lives du créateur, et ne change pas ses propres droits
  assert.equal(await code(mod(MOD, 'name', { uid: VIEW, scope: 'live' })), 'failed-precondition');
  assert.equal(await code(mod(MOD, 'perms', { uid: MOD, perms: ['slow'] })), 'not-found');
  assert.equal((await role()).perms.includes('slow'), false);
  for (let i = 0; i < 9; i++) {
    await member(`autreMod${i}xx`);
    await name({ uid: `autreMod${i}xx`, scope: 'all' });
  }
  await member('onziemeXXXX');
  assert.equal(await code(name({ uid: 'onziemeXXXX' })), 'resource-exhausted');
});

test('modérateur : chaque permission est vérifiée, et retirée tout de suite', async () => {
  await member(MOD);
  await start();
  await name({ perms: ['mute'] });
  const msg = await say(VIEW, 'bof');
  assert.equal(await code(mod(MOD, 'mute', { uid: VIEW, minutes: 1, reason: 'Spam' })), 'ok');
  for (const [a, d] of [['delete', { id: msg.id }], ['ban', { uid: VIEW }], ['pin', { id: msg.id }], ['slow', { secs: 10 }], ['words', { word: 'foot' }], ['comments', { mode: 'none' }], ['accept', { uid: VIEW }], ['unban', { uid: VIEW }]])
    assert.equal(await code(mod(MOD, a, d)), 'permission-denied', a);
  assert.equal(await code(mod(VIEW, 'mute', { uid: GUEST, minutes: 1 })), 'permission-denied');
  assert.equal(await code(call('liveMod', null, { action: 'mute', room: ROOM })), 'unauthenticated');
  // le créateur change ses droits, puis le retire
  await mod(HOST, 'perms', { uid: MOD, perms: ['delete'] });
  assert.equal(await code(mod(MOD, 'mute', { uid: GUEST, minutes: 1 })), 'permission-denied');
  assert.equal(await code(mod(MOD, 'delete', { id: msg.id })), 'ok');
  await mod(HOST, 'unname', { uid: MOD });
  assert.deepEqual((await state()).mods, []);
  assert.equal(await code(mod(MOD, 'delete', { id: msg.id })), 'permission-denied');
});

test('modérateur : rien contre le créateur ni un autre modérateur ; un compte suspendu ne modère plus', async () => {
  await member(MOD);
  await start();
  await name();
  await name({ uid: GUEST });
  for (const uid of [HOST, GUEST, MOD]) assert.notEqual(await code(mod(MOD, 'ban', { uid })), 'ok', uid);
  const fromHost = await say(HOST, 'Bienvenue');
  assert.equal(await code(mod(MOD, 'delete', { id: fromHost.id })), 'permission-denied');
  await db.doc(`sanctions/${MOD}`).set({ banned: true });
  assert.equal(await code(mod(MOD, 'mute', { uid: VIEW, minutes: 1 })), 'permission-denied');
});

test('sourdine : durées permises, motif, levée ; exclusion : sortie, retour refusé, réintégration par le créateur', async () => {
  await member(MOD);
  await start();
  await name();
  assert.equal(await code(mod(MOD, 'mute', { uid: VIEW, minutes: 7 })), 'invalid-argument');
  for (const minutes of [0.5, 1, 5, 10, 0]) {
    await mod(MOD, 'mute', { uid: VIEW, minutes, reason: 'Insultes' });
    const s = (await db.doc(`lives/${ROOM}/silenced/${VIEW}`).get()).data();
    assert.ok(Math.abs(s.until.toMillis() - Date.now() - (minutes || 1440) * 60_000) < 10_000);
    assert.deepEqual([s.whole, s.reason, s.byName], [!minutes, 'Insultes', MOD.toLowerCase().slice(0, 12)]);
  }
  await mod(MOD, 'unmute', { uid: VIEW });
  assert.equal((await db.doc(`lives/${ROOM}/silenced/${VIEW}`).get()).exists, false);
  await enter(VIEW);
  calls.length = 0;
  await mod(MOD, 'ban', { uid: VIEW, reason: 'Harcèlement' });
  assert.ok(calls.some(([n, , uid]) => n === 'removeParticipant' && uid === VIEW));
  assert.equal((await db.doc(`onAir/${ROOM}/viewers/${VIEW}`).get()).exists, false);
  assert.equal(await code(call('livekitToken', VIEW, { room: ROOM })), 'permission-denied', 'reconnexion');
  assert.equal(await code(mod(MOD, 'unban', { uid: VIEW })), 'permission-denied');
  assert.equal(await code(mod(HOST, 'unban', { uid: VIEW })), 'ok');
  assert.equal(await code(call('livekitToken', VIEW, { room: ROOM })), 'ok');
  // l'historique : qui, sur qui, quoi, pourquoi, combien de temps ; et le compteur du modérateur
  const j = await journal();
  assert.deepEqual(j.map((x) => x.action), ['name', 'mute', 'mute', 'mute', 'mute', 'mute', 'unmute', 'ban', 'unban']);
  assert.deepEqual([j[1].by, j[1].uid, j[1].reason, j[1].minutes], [MOD, VIEW, 'Insultes', 0.5]);
  assert.deepEqual([(await role()).actions, (await role()).today.n], [7, 7]);
});

test('épingler, mode lent, mots interdits, anti-spam, commentaires fermés', async () => {
  await member(MOD);
  await start();
  await name({ perms: ['pin', 'slow', 'filter', 'delete'] });
  const msg = await say(VIEW, 'Question du jour');
  await mod(MOD, 'pin', { id: msg.id });
  assert.equal((await state()).pin.text, 'Question du jour');
  await mod(MOD, 'delete', { id: msg.id });
  assert.equal((await state()).pin, null);
  await mod(MOD, 'words', { word: 'Football' });
  assert.equal(await write(VIEW, 'allez le football'), 'allez le ••••••••');
  assert.equal((await db.doc(`modStrikes/${VIEW}`).get()).exists, false, 'pas une insulte');
  await mod(MOD, 'slow', { secs: 30 });
  assert.equal(await write(VIEW, 'trop tôt'), undefined);
  assert.equal(await write(MOD, 'moi je peux'), 'moi je peux');
  await mod(MOD, 'slow', { secs: 0 });
  await mod(MOD, 'spam', { on: false });
  for (let i = 0; i < 4; i++) assert.equal(await write(VIEW, 'encore encore'), 'encore encore');
  await mod(MOD, 'comments', { mode: 'none' });
  assert.equal((await db.doc(`onAir/${ROOM}`).get()).data().comments, 'none');
  assert.equal(await code(mod(MOD, 'comments', { mode: 'n’importe' })), 'invalid-argument');
});

test('demandes : un modérateur fait monter quelqu’un, sauf dans les jeux', async () => {
  await member(MOD);
  await start();
  await name();
  await db.doc(`lives/${ROOM}`).set({ host: HOST, stage: ['', ''], names: {} });
  await db.doc(`lives/${ROOM}/requests/${VIEW}`).set({ pseudo: 'vue' });
  await mod(MOD, 'accept', { uid: VIEW });
  assert.deepEqual((await db.doc(`lives/${ROOM}`).get()).data().stage, [VIEW, '']);
  assert.equal((await db.doc(`lives/${ROOM}/requests/${VIEW}`).get()).exists, false);
  assert.equal(await code(mod(MOD, 'accept', { uid: GUEST })), 'not-found');
  const game = `lettres-${HOST}`;
  await start(game);
  await db.doc(`lives/${game}`).set({ host: HOST, stage: [''] });
  await db.doc(`lives/${game}/requests/${VIEW}`).set({ pseudo: 'vue' });
  assert.equal(await code(call('liveMod', HOST, { action: 'accept', room: game, uid: VIEW })), 'failed-precondition');
  assert.equal(await code(call('liveMod', HOST, { action: 'decline', room: game, uid: VIEW })), 'ok');
});

test('fin du live : « ce LIVE uniquement » s’arrête, « tous mes LIVE » revient ; bloquer retire le rôle', async () => {
  await member(MOD);
  const { snap } = await start();
  await name();
  await name({ uid: GUEST, scope: 'all' });
  await mod(HOST, 'slow', { secs: 10 });
  await end(snap);
  assert.equal((await db.doc(`lives/${ROOM}/control/state`).get()).exists, false);
  assert.equal(await role(), undefined);
  assert.equal(await code(mod(GUEST, 'mute', { uid: VIEW, minutes: 1 })), 'failed-precondition', 'live terminé');
  await start();
  assert.deepEqual([(await state()).mods, (await state()).slow], [[GUEST], 0]);
  await fire('blockAdded', { uid: HOST, bid: GUEST }, null);
  assert.deepEqual((await state()).mods, []);
  assert.equal(await code(mod(GUEST, 'mute', { uid: VIEW, minutes: 1 })), 'permission-denied');
});

// ── signalements ──
const reportBy = async (uid, more = {}) => {
  const r = await db.collection('reports').add({ by: uid, type: 'live', ref: ROOM, targetUid: HOST, text: '', reason: 'spam', details: '', status: 'open', createdAt: FieldValue.serverTimestamp(), ...more });
  await fire('reportAdded', { rid: r.id }, await r.get());
};
test('signalement : l’administration est prévenue, sans répétition, sauf pour un mineur', async () => {
  await start();
  await member('chefFFFF6666', { email: 'lazoneclient@gmail.com', pushTokens: ['tel-chef'] });
  pushes.length = 0;
  await reportBy(VIEW);
  await reportBy(GUEST);
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].data.kind, 'report');
  await reportBy(GUEST, { reason: 'minor' });
  await reportBy(VIEW, { reason: 'minor' });
  assert.equal(pushes.length, 3);
  assert.match(pushes[2].title, /mineur/);
  assert.match(pushes[2].body, /4 signalements/);
});

// ── sanctions et contestation ──
const BOSS = 'chefFFFF6666';
test('interdit de live : durée choisie, live arrêté, personne prévenue, historique, levée', async () => {
  await member(BOSS, { email: 'lazoneclient@gmail.com' });
  await start();
  assert.equal(await code(call('adminAction', VIEW, { action: 'liveBlock', uid: HOST, hours: 24 })), 'permission-denied');
  await call('adminAction', BOSS, { action: 'liveBlock', uid: HOST, hours: 168, text: 'Arnaque' }, ADMIN);
  assert.equal((await db.doc(`onAir/${ROOM}`).get()).exists, false);
  const until = (await db.doc(`sanctions/${HOST}`).get()).data().liveBlockedUntil.toMillis();
  assert.ok(Math.abs(until - Date.now() - 168 * 3_600_000) < 10_000);
  assert.equal(await code(call('livekitToken', HOST, { room: ROOM })), 'permission-denied');
  assert.equal((await db.collection(`users/${HOST}/notices`).get()).size, 1);
  await call('adminAction', BOSS, { action: 'liveUnblock', uid: HOST }, ADMIN);
  assert.equal(await code(call('livekitToken', HOST, { room: ROOM })), 'ok');
  const h = (await db.collection(`sanctions/${HOST}/history`).orderBy('at').get()).docs.map((d) => d.data().kind);
  assert.deepEqual(h, ['live', 'lift']);
});
test('contestation : une seule par sanction, réponse de l’administration, sanction levée', async () => {
  await member(BOSS, { email: 'lazoneclient@gmail.com' });
  await call('adminAction', BOSS, { action: 'liveBlock', uid: HOST, hours: 24, text: 'Erreur' }, ADMIN);
  const id = (await db.collection(`sanctions/${HOST}/history`).get()).docs[0].id;
  assert.equal(await code(call('appealSanction', null, { id, text: 'Ce n’était pas moi' })), 'unauthenticated');
  assert.equal(await code(call('appealSanction', VIEW, { id, text: 'Ce n’était pas moi' })), 'not-found');
  assert.equal(await code(call('appealSanction', HOST, { id, text: 'non' })), 'invalid-argument');
  assert.equal(await code(call('appealSanction', HOST, { id, text: 'Ce n’était pas moi' })), 'ok');
  assert.equal(await code(call('appealSanction', HOST, { id, text: 'Ce n’était pas moi' })), 'already-exists');
  const ask = (await db.collection('support').get()).docs.map((d) => d.data());
  assert.deepEqual(ask.map((x) => [x.topic, x.sanctionId]), [['appeal', id]]);
  await call('adminAction', BOSS, { action: 'appeal', uid: HOST, sanctionId: id, accept: true, text: 'Tu avais raison' }, ADMIN);
  assert.equal((await db.doc(`sanctions/${HOST}`).get()).data().liveBlockedUntil, undefined);
  assert.equal((await db.doc(`sanctions/${HOST}/history/${id}`).get()).data().appeal.status, 'accepted');
  assert.equal(await code(call('adminAction', BOSS, { action: 'appeal', uid: HOST, sanctionId: id, accept: false }, ADMIN)), 'failed-precondition');
});
test('contenu retiré : la personne sait pourquoi', async () => {
  await member(BOSS, { email: 'lazoneclient@gmail.com' });
  await db.doc('posts/p1').set({ uid: VIEW });
  await call('adminAction', BOSS, { action: 'deletePost', postId: 'p1', text: 'Nudité' }, ADMIN);
  assert.equal((await db.doc('posts/p1').get()).exists, false);
  assert.match((await db.collection(`sanctions/${VIEW}/history`).get()).docs[0].data().reason, /Nudité/);
});

// ── erreurs ──
test('erreurs : regroupées, nettoyées, limitées', async () => {
  for (let i = 0; i < 3; i++) await call('clientError', VIEW, { where: 'vidéo', message: `Echec ${i} pour awa@test.fr`, stack: 'x', platform: 'ios', version: '2' });
  const all = await db.collection('clientErrors').get();
  assert.equal(all.size, 1);
  assert.equal(all.docs[0].data().count, 3);
  assert.ok(!JSON.stringify(all.docs[0].data()).includes('awa@'));
  for (let i = 0; i < 17; i++) await call('clientError', VIEW, { message: 'x' });
  assert.deepEqual(await call('clientError', VIEW, { message: 'trop' }), { ok: false });
});

// ── live à deux ──
const YVES = 'yvesFFFF6666';
const YROOM = `live-${YVES}`;
const duoOf = async (room) => (await db.doc(`onAir/${room}`).get()).data()?.duo;
const duo = (uid, action, more = {}) => call('liveDuo', uid, { action, ...more });
const both = async (a = {}, b = {}) => {
  await member(YVES);
  await onAir(ROOM, a);
  await onAir(YROOM, { uid: YVES, pseudo: 'yves', ...b });
  livekit.participants = { [ROOM]: [HOST, VIEW], [YROOM]: [YVES] };
};
const together = async () => {
  await both();
  await duo(HOST, 'invite', { to: YVES });
  await duo(YVES, 'accept', { to: HOST });
};

test('live à deux : invitation, accord, chacun est envoyé dans le live de l’autre', async () => {
  await both();
  await db.doc(`lives/${ROOM}`).set({ host: HOST, stage: [GUEST, ''] });
  assert.equal(await code(duo(YVES, 'accept', { to: HOST })), 'failed-precondition'); // sans invitation : rien
  assert.equal(await code(duo(HOST, 'invite', { to: YVES })), 'ok');
  assert.equal(await duoOf(ROOM), undefined); // rien ne s'ouvre sans son accord
  calls.length = 0;
  assert.equal((await duo(YVES, 'accept', { to: HOST })).joined, true);
  const [a, b] = [await duoOf(ROOM), await duoOf(YROOM)];
  assert.deepEqual([a.uid, a.pseudo, b.uid, b.pseudo, a.since === b.since], [YVES, 'yves', HOST, 'hote', true]);
  assert.deepEqual(calls.filter((c) => c[0] === 'forwardParticipant').map((c) => c.slice(1)).sort(), [[ROOM, HOST, YROOM], [YROOM, YVES, ROOM]].sort());
  assert.deepEqual((await db.doc(`lives/${ROOM}`).get()).data().stage, ['', '']); // les invités sont redescendus
  assert.equal((await db.collection('duoAsks').get()).size, 0);
  assert.deepEqual((await db.doc('feeds/lives').get()).data().lives.map((l) => l.busy), [true, true]);
});

test('live à deux : refusé sans compte, hors direct, à soi-même, audio, abonnés, bloqué, exclu, occupé', async () => {
  assert.equal(await code(duo(null, 'invite', { to: YVES })), 'unauthenticated');
  assert.equal(await code(duo(HOST, 'invite', { to: YVES })), 'failed-precondition');
  await both();
  for (const to of [HOST, '', 'a/b/c/dddd']) assert.equal(await code(duo(HOST, 'invite', { to })), 'invalid-argument');
  for (const action of ['autre', 'constructor', '']) assert.equal(await code(duo(HOST, action, { to: YVES })), 'invalid-argument');
  assert.equal(await code(duo(VIEW, 'invite', { to: YVES })), 'failed-precondition');
  for (const more of [{ mode: 'audio' }, { audience: 'followers' }, { duo: { uid: 'x' } }]) {
    await both({}, more);
    assert.equal(await code(duo(HOST, 'invite', { to: YVES })), 'failed-precondition');
    await both(more);
    assert.equal(await code(duo(HOST, 'invite', { to: YVES })), 'failed-precondition');
  }
  await both();
  for (const path of [`users/${YVES}/blocked/${HOST}`, `users/${HOST}/blocked/${YVES}`, `lives/${YROOM}/bans/${HOST}`]) {
    await db.doc(path).set({});
    assert.equal(await code(duo(HOST, 'invite', { to: YVES })), 'permission-denied', path);
    await db.doc(path).delete();
  }
  assert.equal(await code(duo(HOST, 'invite', { to: YVES })), 'ok');
});

test('live à deux : refuser, laisser passer la minute, s’inviter en même temps', async () => {
  await both();
  await duo(HOST, 'invite', { to: YVES });
  await duo(YVES, 'decline', { to: HOST });
  assert.equal(await code(duo(YVES, 'accept', { to: HOST })), 'failed-precondition');
  assert.equal(await code(duo(HOST, 'invite', { to: YVES })), 'failed-precondition'); // pas de harcèlement après un refus
  await db.doc(`duoAsks/${HOST}_${YVES}`).set({ from: HOST, to: YVES, state: 'wait', expireAt: new Date(Date.now() - 1000) });
  assert.equal(await code(duo(YVES, 'accept', { to: HOST })), 'failed-precondition');
  await duo(HOST, 'invite', { to: YVES });
  assert.equal((await duo(YVES, 'invite', { to: HOST })).joined, true);
});

test('live à deux : arrêter, couper le son chez soi, fin d’un des deux lives', async () => {
  await together();
  await duo(HOST, 'hush', { on: true });
  assert.deepEqual([(await duoOf(ROOM)).hush, (await duoOf(YROOM)).hush], [true, false]);
  calls.length = 0;
  await duo(YVES, 'stop');
  assert.deepEqual([await duoOf(ROOM), await duoOf(YROOM)], [undefined, undefined]);
  assert.deepEqual(calls.map((c) => c.join(' ')).sort(), [`removeParticipant ${ROOM} ${YVES}`, `removeParticipant ${YROOM} ${HOST}`].sort());
  assert.ok((await db.doc(`onAir/${ROOM}`).get()).exists && (await db.doc(`onAir/${YROOM}`).get()).exists);
  await together();
  await end(null, YROOM);
  assert.equal(await duoOf(ROOM), undefined);
  assert.ok((await db.doc(`onAir/${ROOM}`).get()).exists);
});

test('live à deux : liaison refaite après une coupure ; ratée au départ, tout est annulé', async () => {
  await together();
  calls.length = 0;
  livekit.participants = { [ROOM]: [HOST], [YROOM]: [YVES, HOST] };
  assert.equal((await duo(HOST, 'sync')).ok, true);
  assert.deepEqual(calls, [['forwardParticipant', YROOM, YVES, ROOM]]);
  await wipe();
  await member(HOST);
  await both();
  livekit.refuse = 'forwardParticipant';
  await duo(HOST, 'invite', { to: YVES });
  assert.equal(await code(duo(YVES, 'accept', { to: HOST })), 'unavailable');
  assert.deepEqual([await duoOf(ROOM), await duoOf(YROOM)], [undefined, undefined]);
});

test('live à deux : bloquer ou exclure l’autre créateur l’arrête tout de suite', async () => {
  await together();
  await fire('blockAdded', { uid: YVES, bid: HOST });
  assert.deepEqual([await duoOf(ROOM), await duoOf(YROOM)], [undefined, undefined]);
  await together();
  await fire('liveBanned', { room: ROOM, uid: VIEW });
  assert.ok(await duoOf(ROOM));
  await fire('liveBanned', { room: ROOM, uid: YVES });
  assert.deepEqual([await duoOf(ROOM), await duoOf(YROOM)], [undefined, undefined]);
});

test('demande de monter : l’hôte est prévenu, sauf s’il a invité la personne ou déjà répondu', async () => {
  await db.doc(`users/${HOST}`).update({ pushTokens: ['ExponentPushToken[x]'] });
  await start();
  const ref = db.doc(`lives/${ROOM}/requests/${VIEW}`);
  const activity = async () => (await db.collection(`users/${HOST}/activity`).get()).size;
  const ask = async () => fire('stageRequest', { room: ROOM, uid: VIEW }, await ref.get());
  await ref.set({ pseudo: 'view' });
  await db.doc(`lives/${ROOM}/calls/${VIEW}`).set({});
  await ask();
  assert.equal(await activity(), 0);
  await db.doc(`lives/${ROOM}/calls/${VIEW}`).delete();
  const snap = await ref.get();
  await ref.delete();
  await fire('stageRequest', { room: ROOM, uid: VIEW }, snap);
  assert.equal(await activity(), 0);
  await ref.set({ pseudo: 'view' });
  await ask();
  assert.equal(await activity(), 1);
});

// ── demander à participer ──
const asksOf = async (room = ROOM) => (await db.doc(`lives/${room}/control/state`).get()).data()?.asks;
const askAt = (uid, ms) => db.doc(`lives/${ROOM}/requests/${uid}`).set({ pseudo: uid.slice(0, 4), createdAt: Timestamp.fromMillis(ms) });

test('file d’attente : dans l’ordre d’arrivée, tenue par le serveur, et partir du live la quitte', async () => {
  await start();
  const t = Date.now();
  await askAt(VIEW, t - 2000);
  await askAt(GUEST, t - 5000);
  await fire('asksChanged', { room: ROOM, uid: VIEW });
  assert.deepEqual(await asksOf(), [GUEST, VIEW]);
  await fire('viewerLeft', { room: ROOM, uid: GUEST });
  assert.equal((await db.doc(`lives/${ROOM}/requests/${GUEST}`).get()).exists, false);
  await fire('asksChanged', { room: ROOM, uid: GUEST });
  assert.deepEqual(await asksOf(), [VIEW]);
});

test('demande sans objet : live terminé, déjà sur scène ou exclu, elle est retirée', async () => {
  const ref = db.doc(`lives/${ROOM}/requests/${VIEW}`);
  const ask = async () => {
    await askAt(VIEW, Date.now());
    await fire('stageRequest', { room: ROOM, uid: VIEW }, await ref.get());
    return (await ref.get()).exists;
  };
  assert.equal(await ask(), false);
  await start();
  assert.equal(await ask(), true);
  await db.doc(`lives/${ROOM}`).set({ host: HOST, stage: [VIEW, ''] });
  assert.equal(await ask(), false);
  await db.doc(`lives/${ROOM}`).set({ host: HOST, stage: ['', ''] });
  await db.doc(`lives/${ROOM}/bans/${VIEW}`).set({});
  assert.equal(await ask(), false);
});

test('fin du live : les demandes sont effacées, la file aussi', async () => {
  const { snap } = await start();
  await askAt(VIEW, Date.now() - 1000);
  await fire('asksChanged', { room: ROOM, uid: VIEW });
  await end(snap);
  assert.equal((await db.collection(`lives/${ROOM}/requests`).get()).size, 0);
  // la dernière mise à jour de la file arrive après la fin : elle ne la recrée pas
  await fire('asksChanged', { room: ROOM, uid: VIEW });
  assert.equal(await asksOf(), undefined);
});

test('acceptée : la personne est prévenue, pas l’hôte ni celle qui s’est assise elle-même', async () => {
  const inbox = async (uid) => (await db.collection(`users/${uid}/inbox`).get()).docs.map((d) => d.data());
  const up = (room, stage, more = {}) => fire('liveStageChanged', { room }, { before: { data: () => ({ host: HOST, stage: ['', ''] }) }, after: { data: () => ({ host: HOST, names: { [HOST]: 'hote' }, stage, ...more }) } });
  await up(ROOM, [VIEW, '']);
  const [n] = await inbox(VIEW);
  assert.equal(n.data.kind, 'accepted');
  assert.match(n.title, /@hote/);
  await up(`champions-${HOST}`, [GUEST, ''], { open: true });
  await up(`champions-${HOST}`, [HOST, '']);
  assert.deepEqual([(await inbox(GUEST)).length, (await inbox(HOST)).length], [0, 0]);
});

test('compte supprimé : messages privés, Zembo Meet, invitations, aide et photos effacés ; le reste des autres est gardé', async () => {
  const pair = [HOST, VIEW].sort().join('_');
  const other = [GUEST, HOST].sort().join('_');
  const row = (u, cid) => db.doc(`users/${u}/chats/${cid}`).set({ last: 'secret', at: FieldValue.serverTimestamp() });
  await Promise.all([
    row(HOST, pair), row(VIEW, pair), row(HOST, other), row(GUEST, other),
    db.collection(`chats/${pair}/messages`).add({ from: VIEW, text: 'secret' }),
    db.collection(`chats/${pair}/messages`).add({ from: HOST, text: 'réponse' }),
    db.collection(`chats/${other}/messages`).add({ from: GUEST, text: 'autre conversation' }),
    db.doc(`worldHellos/${VIEW}_${GUEST}`).set({ from: VIEW, to: GUEST }),
    db.doc(`worldHellos/${GUEST}_${VIEW}`).set({ from: GUEST, to: VIEW }),
    db.doc(`worldHellos/${HOST}_${GUEST}`).set({ from: HOST, to: GUEST }),
    db.doc(`worldMatches/${pair}`).set({ users: [HOST, VIEW].sort(), state: 'connected' }),
    db.collection(`worldMatches/${pair}/messages`).add({ from: VIEW, text: 'secret' }),
    db.collection('invites').add({ from: VIEW, to: GUEST, room: ROOM }),
    db.collection('support').add({ uid: VIEW, email: 'x@test.fr', text: 'aide' }),
    db.collection('support').add({ uid: HOST, email: 'y@test.fr', text: 'aide' }),
  ]);
  await fns.accountDeleted.run({ uid: VIEW }, {});
  const left = async (p) => (await db.collection(p).get()).size;
  assert.deepEqual(
    [await left(`chats/${pair}/messages`), await left(`users/${VIEW}/chats`), await left(`worldMatches`), await left(`worldMatches/${pair}/messages`), await left('worldHellos'), await left('invites'), await left('support')],
    [0, 0, 0, 0, 1, 0, 1],
  );
  assert.deepEqual((await db.collection(`users/${HOST}/chats`).get()).docs.map((d) => d.id), [other]);
  assert.equal(await left(`chats/${other}/messages`), 1);
  assert.equal((await db.doc(`users/${VIEW}`).get()).exists, false);
  for (const dir of ['posts', 'avatars', 'talk', 'world']) assert.ok(erased.includes(`${dir}/${VIEW}/`), dir);
});

// ── Partage : republier, partages, vues, page web ──
const POST = 'postHHHH1234567890';
const makePost = () => db.doc(`posts/${POST}`).set({ uid: HOST, kind: 'video', caption: 'Ma <vidéo>', pseudo: 'hote', thumb: 'https://firebasestorage.googleapis.com/t.jpg', likes: 0, comments: 0, shares: 0, saves: 0 });
const postData = async () => (await db.doc(`posts/${POST}`).get()).data();

test('republier : compteur, ligne du serveur, une notification par jour ; annuler ; vidéo supprimée', async () => {
  await makePost();
  const add = async () => {
    await db.doc(`posts/${POST}/reposts/${VIEW}`).set({ createdAt: FieldValue.serverTimestamp() });
    await db.doc(`users/${VIEW}/reposts/${POST}`).set({ createdAt: FieldValue.serverTimestamp() });
    await fire('repostAdded', { postId: POST, uid: VIEW }, await db.doc(`posts/${POST}/reposts/${VIEW}`).get());
  };
  const remove = async () => {
    const snap = await db.doc(`posts/${POST}/reposts/${VIEW}`).get();
    await db.doc(`posts/${POST}/reposts/${VIEW}`).delete();
    await db.doc(`users/${VIEW}/reposts/${POST}`).delete();
    await fire('repostRemoved', { postId: POST, uid: VIEW }, snap);
  };
  await add();
  assert.equal((await postData()).reposts, 1);
  const line = (await db.doc(`reposts/${VIEW}_${POST}`).get()).data();
  assert.equal(line.by, VIEW);
  assert.equal(line.postId, POST);
  assert.equal(line.postUid, HOST);
  assert.equal(pushes.filter((p) => p.data?.kind === 'repost').length, 0, 'pas de téléphone enregistré : seulement la boîte');
  const inbox = await db.collection(`users/${HOST}/inbox`).get();
  assert.equal(inbox.size, 1);
  assert.match(inbox.docs[0].data().body, /^@viewbbbb2222 a republié ta vidéo 🔁$/);
  assert.deepEqual(inbox.docs[0].data().data, { kind: 'repost', postId: POST, from: VIEW });
  await remove();
  assert.equal((await postData()).reposts, 0);
  assert.equal((await db.doc(`reposts/${VIEW}_${POST}`).get()).exists, false);
  await add();
  assert.equal((await db.collection(`users/${HOST}/inbox`).get()).size, 1, 'une seule notification par jour');
  // vidéo supprimée : les lignes et l'onglet « Republiés » partent
  const snap = await db.doc(`posts/${POST}`).get();
  await db.doc(`posts/${POST}`).delete();
  await fire('postRemoved', { postId: POST }, snap);
  assert.equal((await db.doc(`reposts/${VIEW}_${POST}`).get()).exists, false);
  assert.equal((await db.doc(`users/${VIEW}/reposts/${POST}`).get()).exists, false);
});

test('compte supprimé : ses republications partent et les compteurs baissent', async () => {
  await makePost();
  await db.doc(`posts/${POST}`).update({ reposts: 1 });
  await db.doc(`posts/${POST}/reposts/${VIEW}`).set({ createdAt: FieldValue.serverTimestamp() });
  await db.doc(`users/${VIEW}/reposts/${POST}`).set({ createdAt: FieldValue.serverTimestamp() });
  await db.doc(`reposts/${VIEW}_${POST}`).set({ by: VIEW, postId: POST, postUid: HOST });
  await fns.accountDeleted.run({ uid: VIEW }, {});
  assert.equal((await db.doc(`posts/${POST}/reposts/${VIEW}`).get()).exists, false);
  assert.equal((await db.doc(`reposts/${VIEW}_${POST}`).get()).exists, false);
  assert.equal((await db.doc(`users/${VIEW}/reposts/${POST}`).get()).exists, false);
});

test('partages : comptés une fois par heure et par façon, sans compte aussi, 30 par heure au plus', async () => {
  assert.equal(await code(call('postShared', VIEW, { postId: POST, how: 'whatsapp' })), 'not-found');
  await makePost();
  assert.equal(await code(call('postShared', VIEW, { postId: POST, how: 'pigeon' })), 'invalid-argument');
  assert.equal(await code(call('postShared', VIEW, { postId: '../x', how: 'copy' })), 'invalid-argument');
  assert.deepEqual(await call('postShared', VIEW, { postId: POST, how: 'whatsapp' }), { counted: true });
  assert.deepEqual(await call('postShared', VIEW, { postId: POST, how: 'whatsapp' }), { counted: false });
  assert.deepEqual(await call('postShared', VIEW, { postId: POST, how: 'copy' }), { counted: true });
  assert.deepEqual(await call('postShared', null, { postId: POST, how: 'native' }), { counted: true });
  assert.equal((await postData()).shares, 3);
});

test('vues : une par personne, par vidéo et par jour ; sans compte aussi', async () => {
  assert.deepEqual(await call('postViewed', VIEW, { postId: POST }), { counted: false }, 'vidéo absente');
  await makePost();
  await db.doc(`postViews/${POST}_${VIEW}`).delete();
  assert.equal(await code(call('postViewed', VIEW, { postId: 'a/b' })), 'invalid-argument');
  assert.deepEqual(await call('postViewed', VIEW, { postId: POST }), { counted: true });
  assert.deepEqual(await call('postViewed', VIEW, { postId: POST }), { counted: false });
  assert.deepEqual(await call('postViewed', HOST, { postId: POST }), { counted: true });
  assert.deepEqual(await call('postViewed', null, { postId: POST }), { counted: true });
  assert.equal((await postData()).views, 3);
  // un autre jour : comptée de nouveau
  await db.doc(`postViews/${POST}_${VIEW}`).set({ day: '2000-01-01' });
  assert.deepEqual(await call('postViewed', VIEW, { postId: POST }), { counted: true });
  assert.equal((await postData()).views, 4);
  assert.ok((await db.doc(`postViews/${POST}_${VIEW}`).get()).data().expireAt);
});

test('page web d’un lien partagé : vidéo, vidéo supprimée, live, live terminé', async () => {
  const get = (path) =>
    new Promise((resolve) => {
      const res = { headers: {}, statusCode: 200 };
      res.set = (k, v) => ((res.headers[k] = v), res);
      res.status = (c) => ((res.statusCode = c), res);
      res.send = (body) => resolve({ ...res, body });
      fns.sharePage({ method: 'GET', path, headers: {} }, res);
    });
  await makePost();
  let r = await get(`/v/${POST}`);
  assert.equal(r.statusCode, 200);
  assert.equal(r.headers['Cache-Control'], 'public, max-age=60');
  assert.ok(r.body.includes('Ma &lt;vidéo&gt;'));
  assert.ok(r.body.includes('og:image" content="https://firebasestorage.googleapis.com/t.jpg"'));
  r = await get('/v/inconnuXXXX1234');
  assert.equal(r.statusCode, 404);
  assert.ok(r.body.includes('Cette vidéo n’existe plus'));
  r = await get(`/live/${ROOM}`);
  assert.ok(r.body.includes('Ce live est terminé'));
  await onAir(ROOM, { audience: 'all' });
  r = await get(`/live/${ROOM}`);
  assert.ok(r.body.includes('@hote est en direct : Bonsoir'));
  r = await get('/v/../../users');
  assert.equal(r.statusCode, 404);
});
