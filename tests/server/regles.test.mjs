import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, increment, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { admin, closeAll, code, db, member, phone, wipe } from './outils.mjs';

const { Timestamp } = admin;
const HOST = 'hostAAAA1111';
const VIEW = 'viewBBBB2222';
const ROOM = `live-${HOST}`;
const day = (years, days = 0) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear() - years, d.getUTCMonth(), d.getUTCDate() + days)).toISOString().slice(0, 10);
};
const air = (uid = HOST, more = {}) => ({ uid, format: 'live', title: '', pseudo: uid.toLowerCase().slice(0, 12), name: 'H', startedAt: serverTimestamp(), aliveAt: serverTimestamp(), comments: 'all', audience: 'all', category: 'Musique', description: '', rules: 'r', ...more });
const go = (uid = HOST, more) => setDoc(doc(phone(uid), 'onAir', `live-${uid}`), air(uid, more));
const chat = (uid, room = ROOM) => addDoc(collection(phone(uid), 'onAir', room, 'chat'), { uid, pseudo: uid.toLowerCase().slice(0, 12), text: 'bonjour', createdAt: serverTimestamp() });
const signUp = (uid, naissance) => {
  const p = phone(uid);
  const b = writeBatch(p);
  b.set(doc(p, 'usernames', uid.toLowerCase()), { uid });
  b.set(doc(p, 'users', uid), { nom: 'N', prenom: 'P', pseudo: uid.toLowerCase(), email: 'a@b.fr', pays: '', telephone: '', createdAt: serverTimestamp(), ...(naissance ? { naissance } : {}) });
  return b.commit();
};
const NO = 'permission-denied';

beforeEach(async () => {
  await wipe();
  await Promise.all([member(HOST), member(VIEW)]);
});
after(closeAll);

test('inscription : 18 ans aujourd’hui oui, demain non, sans date non', async () => {
  assert.equal(await code(signUp('adulte01', day(18))), 'ok');
  assert.equal(await code(signUp('presque1', day(18, 1))), NO);
  assert.equal(await code(signUp('enfant01', '2014-05-01')), NO);
  assert.equal(await code(signUp('sansdate', null)), NO);
  assert.equal(await code(signUp('bizarre1', '99/99/1990')), NO);
});

test('lancer un live : adulte oui ; mineur, sans date, suspendu ou interdit de live non', async () => {
  assert.equal(await code(go()), 'ok');
  await member('kidCCCC3333', { naissance: day(17) });
  assert.equal(await code(go('kidCCCC3333')), NO);
  await db.doc('users/oldDDDD4444').set({ pseudo: 'olddddd4444' });
  assert.equal(await code(go('oldDDDD4444')), NO);
  await db.doc(`sanctions/${VIEW}`).set({ banned: true });
  assert.equal(await code(go(VIEW)), NO);
  await db.doc(`sanctions/${VIEW}`).set({ banned: false, liveBlockedUntil: Timestamp.fromMillis(Date.now() + 60_000) });
  assert.equal(await code(go(VIEW)), NO);
  await db.doc(`sanctions/${VIEW}`).set({ liveBlockedUntil: Timestamp.fromMillis(Date.now() - 60_000) });
  assert.equal(await code(go(VIEW)), 'ok');
});

test('un ancien membre qui donne une date de mineur est bloqué, et ne peut plus la changer', async () => {
  await db.doc('users/oldDDDD4444').set({ nom: 'N', prenom: 'P', pseudo: 'olddddd4444', email: 'a@b.fr' });
  const me = doc(phone('oldDDDD4444'), 'users', 'oldDDDD4444');
  assert.equal(await code(updateDoc(me, { naissance: day(15) })), 'ok');
  assert.equal(await code(updateDoc(me, { naissance: '1990-01-01' })), NO);
  assert.equal(await code(go('oldDDDD4444')), NO);
});

test('tous les formats de Zembo peuvent toujours se lancer', async () => {
  for (const f of ['table', 'slam', 'openmic', 'lettres', 'motdor', 'champions', 'karaoke', 'live']) {
    const r = setDoc(doc(phone(HOST), 'onAir', `${f}-${HOST}`), { uid: HOST, format: f, title: 'T', pseudo: 'hostaaaa1111', name: 'H', startedAt: serverTimestamp(), aliveAt: serverTimestamp() });
    assert.equal(await code(r), 'ok', f);
  }
});

test('compte suspendu : plus de message, d’invitation, de demande, de publication ni de spectateur', async () => {
  await go();
  assert.equal(await code(chat(VIEW)), 'ok');
  await db.doc(`sanctions/${VIEW}`).set({ banned: true });
  const p = phone(VIEW);
  assert.equal(await code(chat(VIEW)), NO);
  assert.equal(await code(addDoc(collection(p, 'invites'), { from: VIEW, to: HOST, room: ROOM, createdAt: serverTimestamp() })), NO);
  assert.equal(await code(setDoc(doc(p, 'lives', ROOM, 'requests', VIEW), { pseudo: 'viewbbbb2222', createdAt: serverTimestamp() })), NO);
  assert.equal(await code(setDoc(doc(p, 'onAir', ROOM, 'viewers', VIEW), { createdAt: serverTimestamp() })), NO);
});

test('chat : lu par les membres connectés ; live d’abonnés : seulement les abonnés', async () => {
  await go();
  const read = (who, room = ROOM) => getDocs(query(collection(who, 'onAir', room, 'chat'), orderBy('createdAt', 'desc'), limit(30)));
  assert.equal(await code(read(phone(null))), NO);
  assert.equal(await code(read(phone(VIEW))), 'ok');
  await db.doc(`onAir/${ROOM}`).update({ audience: 'followers' });
  assert.equal(await code(read(phone(VIEW))), NO);
  assert.equal(await code(read(phone(HOST))), 'ok');
  await db.doc(`users/${HOST}/followers/${VIEW}`).set({});
  assert.equal(await code(read(phone(VIEW))), 'ok');
});

test('chat : l’hôte peut l’écouter avant même que son live soit écrit', async () => {
  assert.equal(await code(getDocs(query(collection(phone(HOST), 'onAir', ROOM, 'chat'), orderBy('createdAt', 'desc'), limit(30)))), 'ok');
});

test('spectateurs : liste fermée sans compte, se signaler deux fois est sans effet', async () => {
  await go();
  assert.equal(await code(getDocs(collection(phone(null), 'onAir', ROOM, 'viewers'))), NO);
  const me = doc(phone(VIEW), 'onAir', ROOM, 'viewers', VIEW);
  assert.equal(await code(setDoc(me, { createdAt: serverTimestamp() })), 'ok');
  assert.equal(await code(setDoc(me, { createdAt: serverTimestamp() })), NO);
  assert.equal(await code(deleteDoc(me)), 'ok');
});

test('historique : visible par son créateur et la modération, modifiable par personne', async () => {
  const sid = `${ROOM}_1`;
  await db.doc(`liveSessions/${sid}`).set({ uid: HOST, room: ROOM });
  await db.doc(`liveSessions/${sid}/log/a`).set({ uid: VIEW, text: 'x' });
  const boss = phone('chefFFFF6666', { email: 'lazoneclient@gmail.com', email_verified: true });
  assert.equal(await code(getDoc(doc(phone(HOST), 'liveSessions', sid))), 'ok');
  assert.equal(await code(getDoc(doc(phone(VIEW), 'liveSessions', sid))), NO);
  assert.equal(await code(getDocs(collection(phone(HOST), 'liveSessions', sid, 'log'))), NO);
  assert.equal(await code(getDocs(collection(boss, 'liveSessions', sid, 'log'))), 'ok');
  assert.equal(await code(updateDoc(doc(phone(HOST), 'liveSessions', sid), { peakViewers: 9999 })), NO);
});

test('likes et partages : les miens seulement, ils ne font que monter, sans abus', async () => {
  const react = (uid, d, as = uid) => setDoc(doc(phone(as), 'onAir', ROOM, 'reacts', uid), { createdAt: serverTimestamp(), ...d });
  const more = (uid, d) => updateDoc(doc(phone(uid), 'onAir', ROOM, 'reacts', uid), d);
  assert.equal(await code(react(VIEW, { likes: 3, shares: 0 })), NO, 'pas de live');
  await go();
  assert.equal(await code(react(VIEW, { likes: 9999, shares: 0 })), NO);
  assert.equal(await code(react(VIEW, { likes: 3, shares: 0 }, HOST)), NO);
  assert.equal(await code(react(VIEW, { likes: 3, shares: 0 })), 'ok');
  assert.equal(await code(more(VIEW, { likes: increment(12), shares: increment(1) })), 'ok');
  assert.equal(await code(more(VIEW, { likes: 1 })), NO);
  assert.equal(await code(more(VIEW, { likes: increment(500) })), NO);
  assert.equal(await code(getDoc(doc(phone(HOST), 'onAir', ROOM, 'reacts', VIEW))), NO);
  // l'hôte peut partager son live, pas l'aimer
  assert.equal(await code(react(HOST, { likes: 5, shares: 0 })), NO);
  assert.equal(await code(react(HOST, { likes: 0, shares: 1 })), 'ok');
  // exclu du live
  await db.doc(`lives/${ROOM}/bans/${VIEW}`).set({});
  assert.equal(await code(more(VIEW, { likes: increment(1) })), NO);
  // son bilan : l'hôte retrouve son dernier live
  await db.doc(`liveSessions/${ROOM}_5`).set({ uid: HOST, room: ROOM, startedAt: Timestamp.fromMillis(5) });
  assert.equal(await code(getDocs(query(collection(phone(HOST), 'liveSessions'), where('uid', '==', HOST), orderBy('startedAt', 'desc'), limit(1)))), 'ok');
  assert.equal(await code(getDocs(query(collection(phone(VIEW), 'liveSessions'), where('uid', '==', HOST), orderBy('startedAt', 'desc'), limit(1)))), NO);
});

test('commentaires : supprimés par l’hôte ; sourdine posée par le serveur seulement ; fermés pendant le live', async () => {
  await go();
  await member('autreEEE5555');
  const msg = await chat(VIEW);
  const at = (uid) => doc(phone(uid), 'onAir', ROOM, 'chat', msg.id);
  assert.equal(await code(deleteDoc(at('autreEEE5555'))), NO);
  assert.equal(await code(deleteDoc(at(HOST))), 'ok');
  const until = (mins) => Timestamp.fromMillis(Date.now() + mins * 60_000);
  assert.equal(await code(setDoc(doc(phone(HOST), 'lives', ROOM, 'silenced', VIEW), { until: until(5).toDate() })), NO);
  await db.doc(`lives/${ROOM}/silenced/${VIEW}`).set({ pseudo: 'x', until: until(5) });
  assert.equal(await code(chat(VIEW)), NO);
  assert.equal(await code(chat('autreEEE5555')), 'ok');
  assert.equal(await code(deleteDoc(doc(phone(VIEW), 'lives', ROOM, 'silenced', VIEW))), NO);
  assert.equal(await code(getDoc(doc(phone(VIEW), 'lives', ROOM, 'silenced', VIEW))), 'ok');
  // la durée est passée
  await db.doc(`lives/${ROOM}/silenced/${VIEW}`).update({ until: until(-1) });
  assert.equal(await code(chat(VIEW)), 'ok');
  // commentaires fermés pendant le live
  assert.equal(await code(updateDoc(doc(phone(HOST), 'onAir', ROOM), { comments: 'none' })), 'ok');
  assert.equal(await code(chat(VIEW)), NO);
  assert.equal(await code(chat(HOST)), 'ok');
});

test('modérateurs : chacun lit ce que ses permissions permettent, personne n’écrit', async () => {
  await go();
  const MOD = 'modoGGGG7777';
  await member(MOD);
  const role = db.doc(`liveMods/${HOST}/mods/${MOD}`);
  await role.set({ uid: MOD, perms: ['mute'], scope: 'live', room: ROOM });
  await db.doc(`lives/${ROOM}/silenced/${VIEW}`).set({ pseudo: 'x' });
  await db.doc(`lives/${ROOM}/bans/autreEEE5555`).set({ pseudo: 'x' });
  await db.doc(`liveMods/${HOST}`).set({ words: ['a'] });
  await db.doc(`liveMods/${HOST}/log/a`).set({ action: 'mute' });
  const list = (uid, ...path) => code(getDocs(collection(phone(uid), ...path)));
  assert.equal(await list(MOD, 'lives', ROOM, 'silenced'), 'ok');
  assert.equal(await list(MOD, 'lives', ROOM, 'bans'), NO);
  assert.equal(await list(VIEW, 'lives', ROOM, 'silenced'), NO);
  assert.equal(await list(MOD, 'lives', ROOM, 'requests'), NO);
  await role.update({ perms: ['ban', 'guests', 'filter'] });
  assert.equal(await list(MOD, 'lives', ROOM, 'bans'), 'ok');
  assert.equal(await list(MOD, 'lives', ROOM, 'requests'), 'ok');
  assert.equal(await list(MOD, 'lives', ROOM, 'silenced'), NO);
  const settings = (uid) => code(getDoc(doc(phone(uid), 'liveMods', HOST)));
  assert.deepEqual([await settings(HOST), await settings(MOD), await settings(VIEW)], ['ok', 'ok', NO]);
  // l'historique : le créateur seulement
  assert.deepEqual([await list(HOST, 'liveMods', HOST, 'log'), await list(MOD, 'liveMods', HOST, 'log')], ['ok', NO]);
  // un rôle pour un autre live ne vaut rien ici
  await role.update({ room: `table-${HOST}` });
  assert.equal(await list(MOD, 'lives', ROOM, 'bans'), NO);
  // personne ne se nomme, ni ne change ses droits
  for (const uid of [MOD, VIEW, HOST]) assert.equal(await code(setDoc(doc(phone(uid), 'liveMods', HOST, 'mods', uid), { perms: ['ban'] })), NO);
  assert.equal(await code(setDoc(doc(phone(HOST), 'lives', ROOM, 'control', 'state'), { slow: 5 })), NO);
});

test('historique des sanctions : lu par la personne, écrit par le serveur seulement', async () => {
  await db.doc(`sanctions/${VIEW}/history/a`).set({ kind: 'warn', reason: 'x' });
  const at = (uid) => doc(phone(uid), 'sanctions', VIEW, 'history', 'a');
  assert.equal(await code(getDoc(at(VIEW))), 'ok');
  assert.equal(await code(getDoc(at(HOST))), NO);
  assert.equal(await code(updateDoc(at(VIEW), { reason: '' })), NO);
  assert.equal(await code(deleteDoc(at(VIEW))), NO);
});

test('données du serveur : aucun téléphone ne peut les écrire', async () => {
  const p = phone(HOST);
  for (const path of [`sanctions/${HOST}`, 'feeds/lives', `liveMeta/${ROOM}`, 'clientErrors/a', `rate/${HOST}_livekit`, 'liveSessions/faux']) {
    assert.equal(await code(setDoc(doc(p, path), { banned: false })), NO, path);
  }
  assert.equal(await code(getDoc(doc(phone(null), 'feeds/lives'))), 'ok');
  assert.equal(await code(getDoc(doc(phone(VIEW), `sanctions/${HOST}`))), NO);
});

test('nombre de spectateurs : l’hôte ne peut pas le gonfler', async () => {
  await go();
  await db.doc(`onAir/${ROOM}`).update({ viewers: 3 });
  const me = doc(phone(HOST), 'onAir', ROOM);
  assert.equal(await code(updateDoc(me, { aliveAt: serverTimestamp() })), 'ok');
  assert.equal(await code(updateDoc(me, { viewers: 5000 })), NO);
});

test('couper une caméra : l’hôte seulement ; l’invité ne peut pas se la rendre', async () => {
  await go();
  await db.doc(`lives/${ROOM}`).set({ host: HOST, stage: [VIEW, ''], names: {}, muted: [], camOff: [VIEW] });
  const at = (u) => doc(phone(u), 'lives', ROOM);
  assert.equal(await code(updateDoc(at(VIEW), { camOff: [] })), NO);
  assert.equal(await code(updateDoc(at(VIEW), { muted: [] })), NO);
  assert.equal(await code(updateDoc(at(HOST), { camOff: [] })), 'ok');
  assert.equal(await code(updateDoc(at(HOST), { camOff: 'tout' })), NO);
});

test('salon audio : le type est « video » ou « audio », avec 8 places', async () => {
  assert.equal(await code(go(HOST, { mode: 'audio' })), 'ok');
  assert.equal(await code(go(VIEW, { mode: 'autre' })), NO);
  const at = doc(phone(HOST), 'lives', ROOM);
  assert.equal(await code(setDoc(at, { host: HOST, stage: Array(8).fill(''), names: {}, muted: [], capacity: 9 })), 'ok');
});

test('live à deux : seul le serveur écrit l’autre créateur et les invitations', async () => {
  const at = doc(phone(HOST), 'onAir', ROOM);
  const duo = { uid: VIEW, pseudo: 'v', since: 1, hush: false };
  assert.equal(await code(go(HOST, { duo })), NO);
  assert.equal(await code(go(HOST)), 'ok');
  assert.equal(await code(updateDoc(at, { duo })), NO);
  await db.doc(`onAir/${ROOM}`).update({ duo });
  assert.equal(await code(updateDoc(at, { aliveAt: serverTimestamp() })), 'ok'); // le signe de vie passe toujours
  assert.equal(await code(updateDoc(at, { 'duo.uid': 'autre' })), NO);
  await db.doc('duoAsks/a').set({ from: HOST, to: VIEW, state: 'wait' });
  for (const [uid, res] of [[HOST, 'ok'], [VIEW, 'ok'], ['autreDDDD4444', NO]]) assert.equal(await code(getDoc(doc(phone(uid), 'duoAsks', 'a'))), res, uid);
  assert.equal(await code(setDoc(doc(phone(VIEW), 'duoAsks', 'b'), { from: HOST, to: VIEW, state: 'wait' })), NO);
});

test('répondre à un commentaire : le vrai commentaire, mot pour mot', async () => {
  await go(HOST);
  const first = await chat(HOST);
  const at = collection(phone(VIEW), 'onAir', ROOM, 'chat');
  const said = (reply) => addDoc(at, { uid: VIEW, pseudo: VIEW.toLowerCase().slice(0, 12), text: 'bien dit', createdAt: serverTimestamp(), reply });
  const good = { id: first.id, uid: HOST, pseudo: HOST.toLowerCase().slice(0, 12), text: 'bonjour' };
  assert.equal(await code(said(good)), 'ok');
  for (const bad of [{ ...good, text: 'autre chose' }, { ...good, uid: VIEW }, { ...good, pseudo: 'x' }, { ...good, id: 'absent' }, { ...good, plus: 1 }, { id: first.id }, 'texte']) assert.equal(await code(said(bad)), NO, JSON.stringify(bad));
  assert.equal(await code(chat(VIEW)), 'ok');
});

test('inviter à monter : seulement l’hôte, vu et effacé par la personne invitée, pas une personne exclue', async () => {
  const OTHER = 'autrDDDD4444';
  await member(OTHER);
  const call = (as, uid = VIEW, data = { createdAt: serverTimestamp() }) => setDoc(doc(phone(as), 'lives', ROOM, 'calls', uid), data);
  assert.equal(await code(call(OTHER)), NO);
  assert.equal(await code(call(VIEW)), NO);
  assert.equal(await code(call(HOST, VIEW, { createdAt: serverTimestamp(), plus: 1 })), NO);
  assert.equal(await code(call(HOST)), 'ok');
  assert.equal(await code(getDoc(doc(phone(VIEW), 'lives', ROOM, 'calls', VIEW))), 'ok');
  assert.equal(await code(getDoc(doc(phone(OTHER), 'lives', ROOM, 'calls', VIEW))), NO);
  assert.equal(await code(deleteDoc(doc(phone(OTHER), 'lives', ROOM, 'calls', VIEW))), NO);
  assert.equal(await code(getDocs(collection(phone(HOST), 'lives', ROOM, 'calls'))), 'ok');
  assert.equal(await code(deleteDoc(doc(phone(VIEW), 'lives', ROOM, 'calls', VIEW))), 'ok');
  await db.doc(`lives/${ROOM}/bans/${VIEW}`).set({});
  assert.equal(await code(call(HOST)), NO);
});

test('photo de couverture : seulement un fichier à moi dans Zembo', async () => {
  const at = (uid) => `https://firebasestorage.googleapis.com/v0/b/zembo-claude.firebasestorage.app/o/avatars%2F${uid}%2Flive-1.jpg?alt=media&token=x`;
  assert.equal(await code(go(HOST, { cover: at(VIEW) })), NO);
  assert.equal(await code(go(HOST, { cover: 'https://ailleurs.com/a.jpg' })), NO);
  assert.equal(await code(go(HOST, { cover: 3 })), NO);
  assert.equal(await code(go(HOST, { cover: at(HOST) })), 'ok');
});

test('demander à participer : pendant le live seulement, une seule fois, et seulement pour soi', async () => {
  const ask = (uid, to = uid, pseudo = 'viewbbbb2222') => setDoc(doc(phone(uid), 'lives', ROOM, 'requests', to), { pseudo, createdAt: serverTimestamp() });
  await db.doc(`lives/${ROOM}`).set({ host: HOST, stage: ['', ''] });
  assert.equal(await code(ask(VIEW)), NO);
  await go();
  assert.equal(await code(ask(VIEW)), 'ok');
  assert.equal(await code(ask(VIEW)), NO); // pas de doublon
  assert.equal(await code(ask(VIEW, HOST)), NO);
  assert.equal(await code(deleteDoc(doc(phone(VIEW), 'lives', ROOM, 'requests', VIEW))), 'ok');
  await db.doc(`lives/${ROOM}/bans/${VIEW}`).set({});
  assert.equal(await code(ask(VIEW)), NO);
});

// ── Partage : republier, carte dans les messages privés, « Pas intéressé » ──
const POST = 'postHHHH1234567890';
const makePost = (uid = HOST) => db.doc(`posts/${POST}`).set({ uid, kind: 'video', caption: 'c', pseudo: uid.toLowerCase().slice(0, 12), likes: 0, comments: 0, shares: 0, saves: 0 });
const repost = (uid, id = POST) => {
  const p = phone(uid);
  const b = writeBatch(p);
  b.set(doc(p, 'posts', id, 'reposts', uid), { createdAt: serverTimestamp() });
  b.set(doc(p, 'users', uid, 'reposts', id), { createdAt: serverTimestamp() });
  return b.commit();
};

test('republier : pas sa propre vidéo, pas en cas de blocage ; lisible par les membres ; annuler', async () => {
  assert.equal(await code(repost(VIEW)), NO, 'publication absente');
  await makePost();
  assert.equal(await code(repost(HOST)), NO, 'sa propre vidéo');
  assert.equal(await code(setDoc(doc(phone(VIEW), 'posts', POST, 'reposts', HOST), { createdAt: serverTimestamp() })), NO, 'au nom de quelqu’un d’autre');
  assert.equal(await code(setDoc(doc(phone(VIEW), 'users', VIEW, 'reposts', POST), { createdAt: serverTimestamp(), n: 1 })), NO, 'autre champ');
  assert.equal(await code(repost(VIEW)), 'ok');
  assert.equal(await code(getDoc(doc(phone(HOST), 'users', VIEW, 'reposts', POST))), 'ok');
  assert.equal(await code(getDoc(doc(phone(null), 'users', VIEW, 'reposts', POST))), NO);
  assert.equal(await code(getDoc(doc(phone(null), 'posts', POST, 'reposts', VIEW))), 'ok');
  // la ligne du serveur : lue par les membres, écrite par personne
  await db.doc(`reposts/${VIEW}_${POST}`).set({ by: VIEW, postId: POST, postUid: HOST });
  assert.equal(await code(getDoc(doc(phone(HOST), 'reposts', `${VIEW}_${POST}`))), 'ok');
  assert.equal(await code(setDoc(doc(phone(VIEW), 'reposts', `${VIEW}_x`), { by: VIEW })), NO);
  assert.equal(await code(deleteDoc(doc(phone(VIEW), 'reposts', `${VIEW}_${POST}`))), NO);
  // annuler : les deux lignes
  const p = phone(VIEW);
  const b = writeBatch(p);
  b.delete(doc(p, 'posts', POST, 'reposts', VIEW));
  b.delete(doc(p, 'users', VIEW, 'reposts', POST));
  assert.equal(await code(b.commit()), 'ok');
  // blocage dans un sens ou dans l'autre
  await db.doc(`users/${HOST}/blocked/${VIEW}`).set({ pseudo: 'v' });
  assert.equal(await code(repost(VIEW)), NO);
  await db.doc(`users/${HOST}/blocked/${VIEW}`).delete();
  await db.doc(`users/${VIEW}/blocked/${HOST}`).set({ pseudo: 'h' });
  assert.equal(await code(repost(VIEW)), NO);
  // vues comptées : fermées aux téléphones
  assert.equal(await code(getDoc(doc(phone(VIEW), 'postViews', `${POST}_${VIEW}`))), NO);
  assert.equal(await code(setDoc(doc(phone(VIEW), 'postViews', `${POST}_${VIEW}`), { day: '2026-12-14' })), NO);
});

test('message privé : carte de partage d’une vidéo ou d’un live, bien formée', async () => {
  const pair = [HOST, VIEW].sort().join('_');
  await db.doc(`users/${HOST}`).set({ prefs: { dm: 'everyone' } }, { merge: true });
  const send = (share, text = '🎬 Une vidéo de @hote') => addDoc(collection(phone(VIEW), 'chats', pair, 'messages'), { from: VIEW, text, createdAt: serverTimestamp(), ...(share === undefined ? {} : { share }) });
  assert.equal(await code(send(undefined)), 'ok', 'message simple');
  assert.equal(await code(send({ type: 'post', id: POST, title: 'Ma vidéo', thumb: 'https://firebasestorage.googleapis.com/t.jpg', by: 'hote' })), 'ok');
  assert.equal(await code(send({ type: 'live', id: ROOM })), 'ok');
  assert.equal(await code(send({ type: 'post', id: POST, thumb: null })), 'ok');
  assert.equal(await code(send({ type: 'post', id: POST }, '')), NO, 'texte obligatoire');
  assert.equal(await code(send({ type: 'game', id: POST })), NO);
  assert.equal(await code(send({ type: 'post' })), NO);
  assert.equal(await code(send({ type: 'post', id: '' })), NO);
  assert.equal(await code(send({ type: 'post', id: 'x'.repeat(129) })), NO);
  assert.equal(await code(send({ type: 'post', id: POST, thumb: 'http://x.fr/a.jpg' })), NO);
  assert.equal(await code(send({ type: 'post', id: POST, thumb: 'javascript:alert(1)' })), NO);
  assert.equal(await code(send({ type: 'post', id: POST, title: 'x'.repeat(121) })), NO);
  assert.equal(await code(send({ type: 'post', id: POST, by: 'x'.repeat(41) })), NO);
  assert.equal(await code(send({ type: 'post', id: POST, url: 'https://x.fr' })), NO);
  assert.equal(await code(send('post')), NO);
});

test('pas intéressé : privé, seulement la date', async () => {
  await makePost();
  const ref = (as, uid = VIEW) => doc(phone(as), 'users', uid, 'notInterested', POST);
  assert.equal(await code(setDoc(ref(VIEW), { createdAt: serverTimestamp() })), 'ok');
  assert.equal(await code(setDoc(ref(HOST), { createdAt: serverTimestamp() })), NO);
  assert.equal(await code(getDoc(ref(VIEW))), 'ok');
  assert.equal(await code(getDoc(ref(HOST))), NO);
  assert.equal(await code(setDoc(doc(phone(VIEW), 'users', VIEW, 'notInterested', 'autrePost123'), { createdAt: serverTimestamp(), why: 'x' })), NO);
  assert.equal(await code(deleteDoc(ref(VIEW))), 'ok');
});
