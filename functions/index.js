// Fonctions serveur de Zembo (Firebase Cloud Functions).
//
// livekitToken : donne à un membre connecté son code d'accès à la salle vidéo d'un live (LiveKit).
// - L'hôte du live et les joueurs sur scène peuvent envoyer leur caméra et leur micro.
// - Tous les autres sont spectateurs : ils voient et entendent, sans rien envoyer.
// La liste des joueurs sur scène est dans Firestore (lives/{salle}.stage) et seul l'hôte peut la changer.
// Les clés LiveKit sont des secrets Firebase : elles ne sont jamais dans l'app.

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { AccessToken } = require('livekit-server-sdk');

initializeApp();

const LIVEKIT_API_KEY = defineSecret('LIVEKIT_API_KEY');
const LIVEKIT_API_SECRET = defineSecret('LIVEKIT_API_SECRET');
const LIVEKIT_URL = 'wss://zembo-natif-xkioeu01.livekit.cloud';

exports.livekitToken = onCall({ region: 'europe-west1', secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (req) => {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connecte-toi pour rejoindre le live.');

  const room = String(req.data?.room ?? '');
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(room)) throw new HttpsError('invalid-argument', 'Nom de salle invalide.');
  const name = String(req.data?.name ?? '').slice(0, 40);

  // l'hôte est écrit dans le nom de la salle (format-uid) : un spectateur arrivé avant lui
  // ne peut pas prendre sa place
  const db = getFirestore();
  const ref = db.doc(`lives/${room}`);
  const dash = room.indexOf('-');
  const owner = dash > 0 ? room.slice(dash + 1) : uid;
  // blocage (dans un sens ou dans l'autre) : pas d'accès au live, même avec le lien
  if (owner !== uid) {
    const [a, b, ban] = await db.getAll(
      db.doc(`users/${owner}/blocked/${uid}`),
      db.doc(`users/${uid}/blocked/${owner}`),
      db.doc(`lives/${room}/bans/${uid}`),
    );
    if (a.exists || b.exists) throw new HttpsError('permission-denied', 'Tu ne peux plus accéder à ce live.');
    if (ban.exists) throw new HttpsError('permission-denied', 'Tu as été exclu(e) de ce live.');
  }
  const live = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) return snap.data();
    const created = { host: owner, stage: [], createdAt: FieldValue.serverTimestamp() };
    tx.set(ref, created);
    return created;
  });
  const onStage = live.host === uid || (Array.isArray(live.stage) && live.stage.includes(uid));

  const at = new AccessToken(LIVEKIT_API_KEY.value(), LIVEKIT_API_SECRET.value(), { identity: uid, name, ttl: '3h' });
  at.addGrant({ room, roomJoin: true, canSubscribe: true, canPublish: onStage, canPublishData: true });
  return { url: LIVEKIT_URL, token: await at.toJwt(), onStage, host: live.host === uid };
});

// Scène d'un live modifiée (lives/{salle}.stage) : les personnes qu'on fait monter reçoivent tout de suite
// le droit d'envoyer caméra et micro ; celles qui descendent le perdent (sans avoir à se reconnecter).
const { onDocumentUpdated } = require('firebase-functions/v2/firestore');
const { RoomServiceClient } = require('livekit-server-sdk');

exports.liveStageChanged = onDocumentUpdated(
  { document: 'lives/{room}', region: 'europe-west1', secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] },
  async (e) => {
    const ids = (d) => new Set((Array.isArray(d?.stage) ? d.stage : []).filter((x) => typeof x === 'string' && x));
    const before = ids(e.data?.before.data());
    const after = ids(e.data?.after.data());
    const host = e.data?.after.data()?.host;
    const up = [...after].filter((x) => !before.has(x));
    const down = [...before].filter((x) => !after.has(x) && x !== host);
    if (!up.length && !down.length) return;
    const svc = new RoomServiceClient(LIVEKIT_URL.replace('wss://', 'https://'), LIVEKIT_API_KEY.value(), LIVEKIT_API_SECRET.value());
    const set = (identity, canPublish) =>
      svc
        .updateParticipant(e.params.room, identity, { permission: { canPublish, canSubscribe: true, canPublishData: true } })
        .catch(() => {}); // pas encore connecté : il recevra le bon droit à sa connexion
    await Promise.all([...up.map((x) => set(x, true)), ...down.map((x) => set(x, false))]);
  },
);

// ── Compteurs (j'aime, commentaires, enregistrements, abonnés) ──
// L'app écrit seulement « qui aime quoi » ; le serveur tient les chiffres à jour,
// pour qu'ils ne puissent pas être truqués depuis un téléphone.

const { onDocumentCreated, onDocumentDeleted } = require('firebase-functions/v2/firestore');

const REGION = 'europe-west1'; // la base Firestore est en Europe (eur3)
const on = (path) => ({ document: path, region: REGION });

// ── Notifications push (service Expo) : users/{uid}.pushTokens = adresses des téléphones ──

const pseudoOf = async (uid) => {
  const d = await getFirestore().doc(`users/${uid}`).get();
  return (d.exists && d.data().pseudo) || 'Quelqu’un';
};

/** Envoie une alerte à une liste de comptes ; oublie les téléphones qui ont désinstallé l'app */
async function notify(uids, { title, body, data }) {
  const db = getFirestore();
  const list = [...new Set(uids.filter(Boolean))];
  if (!list.length) return;
  const refs = list.map((u) => db.doc(`users/${u}`));
  const docs = await db.getAll(...refs);
  const messages = [];
  for (const d of docs) {
    for (const to of (d.exists && d.data().pushTokens) || []) {
      messages.push({ to, title, body, data, sound: 'default', channelId: 'default', uid: d.id });
    }
  }
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(batch.map(({ uid, ...m }) => m)),
      });
      const json = await res.json();
      (json.data || []).forEach((t, k) => {
        if (t.status === 'error' && t.details && t.details.error === 'DeviceNotRegistered') {
          const m = batch[k];
          db.doc(`users/${m.uid}`).update({ pushTokens: FieldValue.arrayRemove(m.to) }).catch(() => {});
        }
      });
    } catch (err) {
      console.warn('push', err);
    }
  }
}

/** Ajoute n au compteur d'une publication (et au total de j'aime de son auteur) */
async function bumpPost(postId, field, n) {
  const db = getFirestore();
  const ref = db.doc(`posts/${postId}`);
  const snap = await ref.get();
  if (!snap.exists) return;
  await ref.update({ [field]: FieldValue.increment(n) });
  if (field === 'likes') {
    await db.doc(`profiles/${snap.data().uid}`).set({ likes: FieldValue.increment(n) }, { merge: true });
  }
}

/** L'auteur d'une publication (sauf si c'est la personne elle-même) */
async function ownerOf(postId, notMe) {
  const p = await getFirestore().doc(`posts/${postId}`).get();
  const owner = p.exists ? p.data().uid : null;
  return owner && owner !== notMe ? owner : null;
}

exports.likeAdded = onDocumentCreated(on('posts/{postId}/likes/{uid}'), async (e) => {
  await bumpPost(e.params.postId, 'likes', 1);
  const owner = await ownerOf(e.params.postId, e.params.uid);
  if (owner) {
    const who = await pseudoOf(e.params.uid);
    await notify([owner], { title: 'Zembo', body: `@${who} a aimé ta publication ❤️`, data: { kind: 'like', postId: e.params.postId } });
  }
});
exports.likeRemoved = onDocumentDeleted(on('posts/{postId}/likes/{uid}'), (e) => bumpPost(e.params.postId, 'likes', -1));
exports.commentAdded = onDocumentCreated(on('posts/{postId}/comments/{cid}'), async (e) => {
  await bumpPost(e.params.postId, 'comments', 1);
  const c = e.data?.data() || {};
  const owner = await ownerOf(e.params.postId, c.uid);
  if (owner) {
    const text = String(c.text || '').slice(0, 90);
    await notify([owner], { title: `@${c.pseudo || 'Quelqu’un'} a commenté`, body: text, data: { kind: 'comment', postId: e.params.postId } });
  }
});
exports.commentRemoved = onDocumentDeleted(on('posts/{postId}/comments/{cid}'), (e) => bumpPost(e.params.postId, 'comments', -1));
exports.saveAdded = onDocumentCreated(on('users/{uid}/saved/{postId}'), (e) => bumpPost(e.params.postId, 'saves', 1));
exports.saveRemoved = onDocumentDeleted(on('users/{uid}/saved/{postId}'), (e) => bumpPost(e.params.postId, 'saves', -1));

/** Abonnement : users/{uid}/followers/{fid} = fid suit uid */
async function bumpFollow(uid, fid, n) {
  const db = getFirestore();
  await Promise.all([
    db.doc(`profiles/${uid}`).set({ followers: FieldValue.increment(n) }, { merge: true }),
    db.doc(`profiles/${fid}`).set({ following: FieldValue.increment(n) }, { merge: true }),
  ]);
}
exports.followAdded = onDocumentCreated(on('users/{uid}/followers/{fid}'), async (e) => {
  await bumpFollow(e.params.uid, e.params.fid, 1);
  const who = await pseudoOf(e.params.fid);
  await notify([e.params.uid], { title: 'Nouvel abonné', body: `@${who} te suit maintenant`, data: { kind: 'follow', uid: e.params.fid } });
});
exports.followRemoved = onDocumentDeleted(on('users/{uid}/followers/{fid}'), (e) => bumpFollow(e.params.uid, e.params.fid, -1));

// ── Hashtags : hashtags/{tag} = nombre de publications qui l'utilisent ──

const TAG = /^[\p{L}\p{N}_]{1,40}$/u;
async function bumpTags(tags, n) {
  const db = getFirestore();
  const list = [...new Set((Array.isArray(tags) ? tags : []).filter((t) => typeof t === 'string' && TAG.test(t)))].slice(0, 10);
  await Promise.all(
    list.map((t) =>
      db.doc(`hashtags/${t}`).set(
        n > 0 ? { count: FieldValue.increment(n), lastAt: FieldValue.serverTimestamp() } : { count: FieldValue.increment(n) },
        { merge: true },
      ),
    ),
  );
}
exports.postAdded = onDocumentCreated(on('posts/{postId}'), (e) => bumpTags(e.data?.data()?.hashtags, 1));

/** Publication supprimée : on efface ses j'aime et commentaires, on retire ses j'aime du total de l'auteur
 *  et on décompte ses hashtags */
exports.postRemoved = onDocumentDeleted(on('posts/{postId}'), async (e) => {
  const db = getFirestore();
  const data = e.data?.data();
  await db.recursiveDelete(db.doc(`posts/${e.params.postId}`));
  await bumpTags(data?.hashtags, -1);
  if (data?.uid && data.likes > 0) {
    await db.doc(`profiles/${data.uid}`).set({ likes: FieldValue.increment(-data.likes) }, { merge: true });
  }
});

// ── Lives en cours (onAir/{salle}) : nombre de spectateurs, ménage à la fin du live ──

async function bumpViewers(room, n) {
  try {
    await getFirestore().doc(`onAir/${room}`).update({ viewers: FieldValue.increment(n) });
  } catch {
    // le live est déjà terminé
  }
}
exports.viewerJoined = onDocumentCreated(on('onAir/{room}/viewers/{uid}'), (e) => bumpViewers(e.params.room, 1));
exports.viewerLeft = onDocumentDeleted(on('onAir/{room}/viewers/{uid}'), (e) => bumpViewers(e.params.room, -1));

const FORMAT_LABEL = { table: 'Zembo Table', slam: 'Mic d’Or Thérapie', openmic: 'Micro Ouvert', lettres: 'Lettres d’Or', motdor: 'Mot d’Or' };

/** Un live commence : ses abonnés sont prévenus */
exports.liveStarted = onDocumentCreated(on('onAir/{room}'), async (e) => {
  const l = e.data?.data() || {};
  if (!l.uid) return;
  const fans = await getFirestore().collection(`users/${l.uid}/followers`).limit(1000).get();
  const label = FORMAT_LABEL[l.format] || 'Live';
  const title = l.title && l.title !== label ? `${label} · ${l.title}` : label;
  await notify(
    fans.docs.map((d) => d.id),
    { title: `@${l.pseudo || 'Quelqu’un'} est en live 🔴`, body: title, data: { kind: 'live', room: e.params.room } },
  );
});

/** Quelqu'un demande à monter sur scène : l'hôte est prévenu (la salle se termine par son identifiant) */
exports.stageRequest = onDocumentCreated(on('lives/{room}/requests/{uid}'), async (e) => {
  const room = e.params.room;
  const host = room.slice(room.indexOf('-') + 1);
  if (!host || host === e.params.uid) return;
  const r = e.data?.data() || {};
  const isTable = room.startsWith('table-');
  await notify([host], {
    title: isTable ? 'Demande pour ta table' : 'Demande pour monter sur scène',
    body: `@${r.pseudo || 'Quelqu’un'} veut ${isTable ? 's’asseoir à ta table' : 'monter sur scène'}`,
    data: { kind: 'request', room },
  });
});

/** Live terminé : on efface son chat et sa liste de spectateurs */
// (seulement les sous-collections : si l'hôte relance aussitôt, son nouveau live reste en place)
exports.liveEnded = onDocumentDeleted(on('onAir/{room}'), async (e) => {
  const db = getFirestore();
  await db.recursiveDelete(db.collection(`onAir/${e.params.room}/chat`));
  await db.recursiveDelete(db.collection(`onAir/${e.params.room}/viewers`));
  // les exclusions ne valent que pour ce live
  await db.recursiveDelete(db.collection(`lives/${e.params.room}/bans`));
});

/** Compte supprimé : on efface aussi sa fiche publique */
exports.userRemoved = onDocumentDeleted(on('users/{uid}'), (e) => getFirestore().doc(`profiles/${e.params.uid}`).delete());

// ── Blocage : users/{uid}/blocked/{bid} = uid a bloqué bid ──
// On prévient le compte bloqué en silence (users/{bid}/blockedBy/{uid}) pour que chacun ne voie plus l'autre,
// et on coupe les abonnements dans les deux sens (les compteurs suivent avec followRemoved).
const LIVE_FORMATS = ['table', 'slam', 'openmic', 'lettres', 'motdor'];

/** Sort `who` d'un live : coupé du serveur vidéo, retiré des spectateurs, des demandes et de la scène */
async function kickFromRoom(room, who, svc) {
  const db = getFirestore();
  await svc.removeParticipant(room, who).catch(() => {}); // pas dans ce live : rien à faire
  await Promise.all([
    db.doc(`onAir/${room}/viewers/${who}`).delete(),
    db.doc(`lives/${room}/requests/${who}`).delete(),
    db.doc(`lives/${room}/hands/${who}`).delete(),
  ]).catch(() => {});
  // sa place sur scène redevient libre
  const ref = db.doc(`lives/${room}`);
  await db
    .runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const stage = snap.exists ? snap.data().stage : null;
      if (Array.isArray(stage) && stage.includes(who)) tx.update(ref, { stage: stage.map((x) => (x === who ? '' : x)) });
    })
    .catch(() => {});
}
const roomService = () => new RoomServiceClient(LIVEKIT_URL.replace('wss://', 'https://'), LIVEKIT_API_KEY.value(), LIVEKIT_API_SECRET.value());

/** Sort `who` de tous les lives de `owner` */
async function kickFromLives(owner, who) {
  const svc = roomService();
  await Promise.all(LIVE_FORMATS.map((f) => kickFromRoom(`${f}-${owner}`, who, svc)));
}

// ── Modération des lives ──

/** L'hôte exclut quelqu'un de son live (lives/{salle}/bans/{uid}) : sortie immédiate, retour impossible jusqu'à la fin du live */
exports.liveBanned = onDocumentCreated({ ...on('lives/{room}/bans/{uid}'), secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, (e) =>
  kickFromRoom(e.params.room, e.params.uid, roomService()),
);

// Modérateurs Zembo (peuvent arrêter un live à distance). Plus tard : une liste gérée depuis la console de modération.
const ADMINS = ['BgoBWzMg8JMhBeM0p4ovVvYa0PF2'];

/** Zembo arrête un live : tout le monde est déconnecté, le live disparaît, l'hôte voit un message */
exports.adminStopLive = onCall({ region: REGION, secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (req) => {
  const uid = req.auth?.uid;
  if (!uid || !ADMINS.includes(uid)) throw new HttpsError('permission-denied', 'Réservé à la modération Zembo.');
  const room = String(req.data?.room ?? '');
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(room)) throw new HttpsError('invalid-argument', 'Nom de salle invalide.');
  const reason = String(req.data?.reason ?? '').slice(0, 200);
  const db = getFirestore();
  await db.doc(`lives/${room}`).set({ stopped: FieldValue.serverTimestamp(), stopReason: reason, stoppedBy: uid }, { merge: true });
  await roomService().deleteRoom(room).catch(() => {});
  await db.doc(`onAir/${room}`).delete().catch(() => {});
  await db.collection('modActions').add({ by: uid, action: 'stop_live', room, reason, createdAt: FieldValue.serverTimestamp() });
  return { ok: true };
});

exports.blockAdded = onDocumentCreated({ ...on('users/{uid}/blocked/{bid}'), secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (e) => {
  const { uid, bid } = e.params;
  const db = getFirestore();
  // chacun sort tout de suite du live de l'autre
  await Promise.all([kickFromLives(uid, bid), kickFromLives(bid, uid)]);
  await Promise.all([
    db.doc(`users/${bid}/blockedBy/${uid}`).set({ createdAt: FieldValue.serverTimestamp() }),
    db.doc(`users/${uid}/followers/${bid}`).delete(),
    db.doc(`users/${bid}/following/${uid}`).delete(),
    db.doc(`users/${bid}/followers/${uid}`).delete(),
    db.doc(`users/${uid}/following/${bid}`).delete(),
  ]);
});
exports.blockRemoved = onDocumentDeleted(on('users/{uid}/blocked/{bid}'), (e) =>
  getFirestore().doc(`users/${e.params.bid}/blockedBy/${e.params.uid}`).delete(),
);
