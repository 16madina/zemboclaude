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
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { AccessToken, TrackSource } = require('livekit-server-sdk');
const { chatGuard, LIVE_FORMATS, parseRoom, isAdult, sessionId, liveCard, stageRights, cleanError } = require('./live');

initializeApp();

const LIVEKIT_API_KEY = defineSecret('LIVEKIT_API_KEY');
const LIVEKIT_API_SECRET = defineSecret('LIVEKIT_API_SECRET');
const LIVEKIT_URL = 'wss://zembo-natif-xkioeu01.livekit.cloud';

exports.livekitToken = onCall({ region: 'europe-west1', secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (req) => {
  const uid = req.auth?.uid;
  const room = String(req.data?.room ?? '');
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(room)) throw new HttpsError('invalid-argument', 'Nom de salle invalide.');
  const name = String(req.data?.name ?? '').slice(0, 40);
  const db = getFirestore();

  // Visiteur sans compte (première ouverture de l'app) : il voit et entend l'aperçu d'un live public du fil,
  // comme sur TikTok, mais il est invisible, ne compte pas, n'envoie rien. Pour entrer dans le live, il se connecte.
  if (!uid) {
    const parsed = parseRoom(room);
    if (!parsed || room.startsWith('meet-')) throw new HttpsError('unauthenticated', 'Connecte-toi pour rejoindre le live.');
    const ip = crypto.createHash('sha256').update(String(req.rawRequest?.ip || '')).digest('hex').slice(0, 20);
    if (!(await withinRate(`ip_${ip}_livekit`, 60, 300))) throw new HttpsError('resource-exhausted', 'Trop de connexions. Réessaie dans quelques minutes.');
    const air = await db.doc(`onAir/${room}`).get();
    if (!air.exists) throw new HttpsError('failed-precondition', 'Ce live est terminé.');
    if (air.data().audience === 'followers') throw new HttpsError('unauthenticated', 'Connecte-toi pour voir ce live.');
    const guest = new AccessToken(LIVEKIT_API_KEY.value(), LIVEKIT_API_SECRET.value(), { identity: `visiteur-${crypto.randomUUID()}`, ttl: '10m' });
    guest.addGrant({ room, roomJoin: true, canSubscribe: true, canPublish: false, canPublishData: false, hidden: true });
    return { url: LIVEKIT_URL, token: await guest.toJwt(), onStage: false, host: false };
  }

  // Zembo Meet : rencontre vidéo de 60 secondes (salle meet-{paire}), seulement pour les deux personnes
  // d'un Hello mutuel, sans blocage entre elles. Les deux envoient caméra et micro ; le code d'accès dure 5 minutes.
  if (room.startsWith('meet-')) {
    const pair = room.slice(5);
    const m = (await db.doc(`worldMatches/${pair}`).get()).data();
    if (!m || !Array.isArray(m.users) || !m.users.includes(uid)) throw new HttpsError('permission-denied', 'Cette rencontre n’est pas pour toi.');
    if (m.state !== 'mutual') throw new HttpsError('failed-precondition', 'Cette rencontre est terminée.');
    const other = m.users.find((u) => u !== uid);
    const [a, b] = await db.getAll(db.doc(`users/${other}/blocked/${uid}`), db.doc(`users/${uid}/blocked/${other}`));
    if (a.exists || b.exists) throw new HttpsError('permission-denied', 'Cette rencontre n’est plus possible.');
    const at = new AccessToken(LIVEKIT_API_KEY.value(), LIVEKIT_API_SECRET.value(), { identity: uid, name, ttl: '5m' });
    at.addGrant({ room, roomJoin: true, canSubscribe: true, canPublish: true, canPublishData: false });
    return { url: LIVEKIT_URL, token: await at.toJwt(), onStage: true, host: false };
  }

  // seulement les salles de Zembo (« format-identifiant de l'hôte ») : personne ne peut en ouvrir d'autres
  const parsed = parseRoom(room);
  if (!parsed) throw new HttpsError('invalid-argument', 'Nom de salle invalide.');
  // au plus 60 accès en 5 minutes par compte (les aperçus du fil et les reconnexions comptent)
  if (!(await withinRate(`${uid}_livekit`, 60, 300))) throw new HttpsError('resource-exhausted', 'Trop de connexions. Réessaie dans quelques minutes.');

  // l'hôte est écrit dans le nom de la salle : un spectateur arrivé avant lui ne peut pas prendre sa place
  const { owner, format } = parsed;
  const host = owner === uid;
  const ref = db.doc(`lives/${room}`);
  const [me, sanction, air] = await db.getAll(db.doc(`users/${uid}`), db.doc(`sanctions/${uid}`), db.doc(`onAir/${room}`));
  const s = sanction.data() || {};
  if (s.banned || me.data()?.banned) throw new HttpsError('permission-denied', 'Ton compte est suspendu.');
  if (!isAdult(me.data()?.naissance)) throw new HttpsError('permission-denied', 'Zembo est réservé aux 18 ans et plus.');
  if (host && s.liveBlockedUntil && s.liveBlockedUntil.toMillis() > Date.now()) {
    throw new HttpsError('permission-denied', 'La modération a arrêté ton live. Tu ne peux pas en relancer un pour le moment.');
  }
  if (!host) {
    // blocage (dans un sens ou dans l'autre), exclusion : pas d'accès au live, même avec le lien
    const [a, b, ban, fan] = await db.getAll(
      db.doc(`users/${owner}/blocked/${uid}`),
      db.doc(`users/${uid}/blocked/${owner}`),
      db.doc(`lives/${room}/bans/${uid}`),
      db.doc(`users/${owner}/followers/${uid}`),
    );
    if (a.exists || b.exists) throw new HttpsError('permission-denied', 'Tu ne peux plus accéder à ce live.');
    if (ban.exists) throw new HttpsError('permission-denied', 'Tu as été exclu(e) de ce live.');
    if (!air.exists) throw new HttpsError('failed-precondition', 'Ce live est terminé.');
    // live réservé aux abonnés de l'hôte (réglage « Audience »)
    if (air.data().audience === 'followers' && !fan.exists) throw new HttpsError('permission-denied', 'Ce live est réservé aux abonnés.');
  }
  const live = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists || !host) return snap.data() || {};
    const created = { host: owner, stage: [], createdAt: FieldValue.serverTimestamp() };
    tx.set(ref, created);
    return created;
  });
  const onStage = host || (Array.isArray(live.stage) && live.stage.includes(uid));

  // le code sert seulement à entrer : 10 minutes suffisent (une fois dans la salle, LiveKit le renouvelle)
  const at = new AccessToken(LIVEKIT_API_KEY.value(), LIVEKIT_API_SECRET.value(), { identity: uid, name, ttl: '10m' });
  at.addGrant({
    room,
    roomJoin: true,
    canSubscribe: true,
    canPublish: onStage,
    canPublishData: true,
    ...(onStage && format === 'live' ? stageRights(host ? '' : uid, live, TrackSource, air.data()?.mode === 'audio') : {}),
  });
  return { url: LIVEKIT_URL, token: await at.toJwt(), onStage, host };
});

// Scène d'un live modifiée (lives/{salle}.stage) : les personnes qu'on fait monter reçoivent tout de suite
// le droit d'envoyer caméra et micro ; celles qui descendent le perdent (sans avoir à se reconnecter).
const { onDocumentUpdated, onDocumentWritten } = require('firebase-functions/v2/firestore');
const { RoomServiceClient } = require('livekit-server-sdk');

exports.liveStageChanged = onDocumentUpdated(
  { document: 'lives/{room}', region: 'europe-west1', secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] },
  async (e) => {
    const room = e.params.room;
    const old = e.data?.before.data() || {};
    const cur = e.data?.after.data() || {};
    const ids = (l) => new Set((Array.isArray(l) ? l : []).filter((x) => typeof x === 'string' && x));
    const before = ids(old.stage);
    const after = ids(cur.stage);
    const mutedBefore = ids(old.muted);
    const muted = ids(cur.muted);
    const camBefore = ids(old.camOff);
    const camOff = ids(cur.camOff);
    const up = [...after].filter((x) => !before.has(x));
    const down = [...before].filter((x) => !after.has(x) && x !== cur.host);
    // micro ou caméra coupés ou rendus par l'hôte à une personne déjà sur scène
    const changed = [...after].filter((x) => before.has(x) && x !== cur.host && (mutedBefore.has(x) !== muted.has(x) || camBefore.has(x) !== camOff.has(x)));
    if (!up.length && !down.length && !changed.length) return;
    const svc = roomService();
    // live normal : le serveur retire vraiment le droit d'ouvrir le micro ou la caméra ; une app modifiée ne peut pas passer outre
    const strict = room.startsWith('live-');
    const audioOnly = strict && (await getFirestore().doc(`onAir/${room}`).get()).data()?.mode === 'audio';
    const set = (identity, canPublish) =>
      svc
        .updateParticipant(room, identity, {
          permission: {
            canPublish,
            canSubscribe: true,
            canPublishData: true,
            ...(strict && canPublish ? stageRights(identity, cur, TrackSource, audioOnly) : {}),
          },
        })
        .catch(() => {}); // pas encore connecté : il recevra le bon droit à sa connexion
    // autres formats : le micro ouvert est coupé par le serveur, et l'app le rouvre quand l'hôte rend la parole
    const silence = async (identity) => {
      const p = await svc.getParticipant(room, identity).catch(() => null);
      const mics = (p?.tracks || []).filter((t) => t.source === TrackSource.MICROPHONE && !t.muted);
      await Promise.all(mics.map((t) => svc.mutePublishedTrack(room, identity, t.sid, true).catch(() => {})));
    };
    await Promise.all([
      ...up.map((x) => set(x, true)),
      ...down.map((x) => set(x, false)),
      ...changed.map((x) => (strict ? set(x, true) : muted.has(x) ? silence(x) : null)),
      up.length ? noteGuests(room, up) : null,
      ...up.map((x) => tellAccepted(room, x, cur).catch((err) => console.warn('acceptée', err.message))),
    ]);
  },
);

// ── Compteurs (j'aime, commentaires, enregistrements, abonnés) ──
// L'app écrit seulement « qui aime quoi » ; le serveur tient les chiffres à jour,
// pour qu'ils ne puissent pas être truqués depuis un téléphone.

const { onDocumentCreated, onDocumentDeleted } = require('firebase-functions/v2/firestore');

const REGION = 'europe-west1'; // la base Firestore est en Europe (eur3)
const on = (path) => ({ document: path, region: REGION });

// ── Filtre automatique des insultes (même liste que l'app : moderation.js) ──
// L'app masque déjà avant l'envoi ; le serveur revérifie (au cas où l'app serait modifiée)
// et compte les messages filtrés : 3 en 24 h → avertissement automatique + signalement pour l'administration.
const moderation = require('./moderation');
let wordsAt = 0;
async function loadWords() {
  if (Date.now() - wordsAt < 5 * 60_000) return;
  wordsAt = Date.now();
  const d = await getFirestore().doc('config/moderation').get().catch(() => null);
  moderation.setExtraWords((d && d.exists && d.data().words) || []);
}

/** Repasse un texte au filtre (et le corrige dans Firestore si besoin) ; renvoie le texte propre. `onFull` : un avertissement vient de partir */
async function filterField(ref, field, data, where, onFull) {
  await loadWords();
  const before = String(data[field] || '');
  const r = moderation.scan(before);
  const hits = r.hits + (Number(data.filtered) || 0);
  if (r.hits) await ref.update({ [field]: r.text, filtered: hits }).catch(() => {});
  if (hits && data.uid) await strike(data.uid, r.text, where, onFull).catch((err) => console.warn('strike', err));
  return r.text;
}

// ── Anti-spam : nombre d'actions par compte dans une fenêtre de temps (rate/{clé}, tenu par le serveur) ──
/** Compte une action ; renvoie faux au-delà de `max` dans les `secs` dernières secondes */
async function withinRate(key, max, secs) {
  const db = getFirestore();
  const ref = db.doc(`rate/${key}`);
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() || {};
    const fresh = d.since && now - d.since < secs * 1000;
    const n = (fresh ? d.n || 0 : 0) + 1;
    tx.set(ref, { n, since: fresh ? d.since : now, expireAt: new Date(now + secs * 1000 + 86_400_000) });
    return n <= max;
  });
}

const STRIKES = 3;
async function strike(uid, sample, where, onFull) {
  const db = getFirestore();
  const ref = db.doc(`modStrikes/${uid}`);
  const now = Date.now();
  const res = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : {};
    const fresh = d.since && now - d.since < 86_400_000;
    const count = (fresh ? d.count || 0 : 0) + 1;
    const samples = [...(fresh ? d.samples || [] : []), `${where} : ${String(sample).slice(0, 120)}`].slice(-5);
    const full = count >= STRIKES;
    tx.set(
      ref,
      { count: full ? 0 : count, since: full || !fresh ? now : d.since, samples: full ? [] : samples, total: FieldValue.increment(1) },
      { merge: true },
    );
    return { full, samples };
  });
  if (!res.full) return;
  await onFull?.();
  await sanction(uid, 'warn', 'Plusieurs messages contenant des insultes (filtre automatique)', { auto: true });
  await sendNotice(
    uid,
    'warning',
    'Attention à ton langage',
    'Plusieurs de tes messages contenaient des insultes et ont été masqués automatiquement. Sur Zembo, on se respecte : en cas de récidive, ton compte pourra être suspendu.',
    'zembo-auto',
  );
  await db.doc(`users/${uid}`).set({ warnings: FieldValue.increment(1) }, { merge: true });
  await db.collection('reports').add({
    by: 'zembo-auto',
    type: 'user',
    targetUid: uid,
    ref: uid,
    text: res.samples.join('\n').slice(0, 500),
    reason: 'language',
    details: `${STRIKES} messages filtrés en moins de 24 h. Avertissement automatique envoyé.`,
    status: 'open',
    createdAt: FieldValue.serverTimestamp(),
  });
}

// ── Sous-titres en direct de Mic d'Or Thérapie ──
// Un passage commence (lives/slam-…/perf) : on appelle l'agent « zembo-subtitles » (LiveKit Cloud) dans la salle.
// Il écoute seulement la personne au mic et renvoie le texte à tout le live. Fin du passage : on le renvoie.
const { AgentDispatchClient } = require('livekit-server-sdk');
const SUBTITLES_AGENT = 'zembo-subtitles';

exports.slamSubtitles = onDocumentUpdated(
  { document: 'lives/{room}', region: 'europe-west1', secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] },
  async (e) => {
    const room = e.params.room;
    if (!room.startsWith('slam-')) return;
    const before = e.data?.before.data()?.perf || null;
    const after = e.data?.after.data()?.perf || null;
    const id = (p) => (p && p.uid ? `${p.uid}:${p.startAt}` : '');
    // changement de musique, de paroles ou du filtre micro : même passage, rien à faire
    if (id(before) === id(after)) return;
    const client = new AgentDispatchClient(LIVEKIT_URL.replace('wss://', 'https://'), LIVEKIT_API_KEY.value(), LIVEKIT_API_SECRET.value());
    if (before) {
      const old = await client.listDispatch(room).catch(() => []);
      await Promise.all(old.filter((d) => d.agentName === SUBTITLES_AGENT).map((d) => client.deleteDispatch(d.id, room).catch(() => {})));
    }
    if (after && after.uid) {
      // décompte + durée du passage + marge : l'agent s'arrête de lui-même au plus tard à ce moment-là
      const wait = Math.max(0, (Number(after.startAt) || Date.now()) - Date.now()) / 1000;
      const maxSeconds = Math.round(wait + (after.duration === 1 ? 60 : 180) + 30);
      await client
        .createDispatch(room, SUBTITLES_AGENT, { metadata: JSON.stringify({ performer: after.uid, language: 'fr', maxSeconds }) })
        .catch((err) => console.warn('subtitles dispatch', err.message));
    }
  },
);

// ── Notifications push (service Expo) : users/{uid}.pushTokens = adresses des téléphones ──

const pseudoOf = async (uid) => {
  const d = await getFirestore().doc(`users/${uid}`).get();
  return (d.exists && d.data().pseudo) || 'Quelqu’un';
};

/** Envoie une alerte à une liste de comptes ; oublie les téléphones qui ont désinstallé l'app */
async function notify(uids, { title, body, data }) {
  const db = getFirestore();
  const list = [...new Set(uids.filter(Boolean))];
  if (!list.length) return { people: 0, phones: 0 };
  // boîte de l'app (users/{uid}/inbox) : l'app ouverte l'affiche en bandeau Zembo, même sans notifications push.
  // Effacée d'elle-même après 2 jours (champ expireAt).
  const expireAt = new Date(Date.now() + 2 * 86_400_000);
  for (let i = 0; i < list.length; i += 400) {
    const b = db.batch();
    for (const u of list.slice(i, i + 400)) {
      b.set(db.collection(`users/${u}/inbox`).doc(), { title, body, data: data || {}, createdAt: FieldValue.serverTimestamp(), expireAt });
    }
    await b.commit().catch((err) => console.warn('inbox', err.message));
  }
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
  return { people: new Set(messages.map((m) => m.uid)).size, phones: messages.length };
}

/** Une ligne dans l'onglet Activité de quelqu'un (users/{uid}/activity) */
async function addActivity(uid, a) {
  if (!uid || uid === a.from) return;
  await getFirestore()
    .collection(`users/${uid}/activity`)
    .add({ ...a, read: false, createdAt: FieldValue.serverTimestamp() })
    .catch((err) => console.warn('activity', err.message));
}

/** La même ligne d'activité pour beaucoup de monde (abonnés prévenus d'un live), par paquets */
async function addActivityMany(uids, a) {
  const db = getFirestore();
  const list = uids.filter((u) => u && u !== a.from);
  for (let i = 0; i < list.length; i += 400) {
    const b = db.batch();
    for (const u of list.slice(i, i + 400)) b.set(db.collection(`users/${u}/activity`).doc(), { ...a, read: false, createdAt: FieldValue.serverTimestamp() });
    await b.commit().catch((err) => console.warn('activity', err.message));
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
    await bumpProfile(snap.data().uid, 'likes', n);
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
  // aimer / ne plus aimer en boucle n'envoie qu'une notification par jour
  if (owner && (await withinRate(`${e.params.uid}_like_${e.params.postId}`, 1, 86_400))) {
    const who = await pseudoOf(e.params.uid);
    await addActivity(owner, { kind: 'like', from: e.params.uid, pseudo: who, postId: e.params.postId });
    await notify([owner], { title: 'Zembo', body: `@${who} a aimé ta publication ❤️`, data: { kind: 'like', postId: e.params.postId, from: e.params.uid } });
  }
});
exports.likeRemoved = onDocumentDeleted(on('posts/{postId}/likes/{uid}'), (e) => bumpPost(e.params.postId, 'likes', -1));
exports.commentAdded = onDocumentCreated(on('posts/{postId}/comments/{cid}'), async (e) => {
  await bumpPost(e.params.postId, 'comments', 1);
  const c = e.data?.data() || {};
  // anti-spam : 10 commentaires par minute au plus
  if (c.uid && !(await withinRate(`${c.uid}_comment`, 10, 60))) {
    await e.data.ref.delete();
    return;
  }
  const clean = await filterField(e.data.ref, 'text', c, 'Commentaire');
  const owner = await ownerOf(e.params.postId, c.uid);
  if (owner) {
    const text = clean.slice(0, 90);
    await addActivity(owner, { kind: 'comment', from: c.uid, pseudo: c.pseudo || '', text, postId: e.params.postId });
    await notify([owner], { title: `@${c.pseudo || 'Quelqu’un'} a commenté`, body: text, data: { kind: 'comment', postId: e.params.postId, from: c.uid || '' } });
  }
});
exports.commentRemoved = onDocumentDeleted(on('posts/{postId}/comments/{cid}'), (e) => bumpPost(e.params.postId, 'comments', -1));
exports.saveAdded = onDocumentCreated(on('users/{uid}/saved/{postId}'), (e) => bumpPost(e.params.postId, 'saves', 1));
exports.saveRemoved = onDocumentDeleted(on('users/{uid}/saved/{postId}'), (e) => bumpPost(e.params.postId, 'saves', -1));

// ── Republier (comme « Repost » sur TikTok) ──
// L'app écrit ensemble posts/{postId}/reposts/{uid} et users/{uid}/reposts/{postId} (onglet « Republiés » du profil).
// Le serveur tient le compteur posts/{postId}.reposts, garde une ligne reposts/{uid}_{postId} (lue par tous,
// écrite seulement ici) et prévient l'auteur, une fois par jour au plus.
exports.repostAdded = onDocumentCreated(on('posts/{postId}/reposts/{uid}'), async (e) => {
  const { postId, uid } = e.params;
  const db = getFirestore();
  const post = await db.doc(`posts/${postId}`).get();
  if (!post.exists) return;
  const owner = post.data().uid || '';
  await bumpPost(postId, 'reposts', 1);
  const line = db.doc(`reposts/${uid}_${postId}`);
  await line.set({ by: uid, postId, postUid: owner, createdAt: FieldValue.serverTimestamp() });
  // republier puis annuler très vite : la ligne ne doit pas rester
  if (!(await e.data.ref.get()).exists) await line.delete().catch(() => {});
  // republier / annuler en boucle n'envoie qu'une notification par jour
  if (owner && owner !== uid && (await withinRate(`${uid}_repost_${postId}`, 1, 86_400))) {
    const who = await pseudoOf(uid);
    await notify([owner], { title: 'Zembo', body: `@${who} a republié ta vidéo 🔁`, data: { kind: 'repost', postId, from: uid } });
  }
});
exports.repostRemoved = onDocumentDeleted(on('posts/{postId}/reposts/{uid}'), async (e) => {
  const { postId, uid } = e.params;
  await bumpPost(postId, 'reposts', -1);
  await getFirestore().doc(`reposts/${uid}_${postId}`).delete().catch(() => {});
});

// ── Partages et vues (comptés par le serveur, sans compte obligatoire) ──
// Qui : le compte connecté, ou à défaut l'adresse internet (jamais gardée en clair : seulement son empreinte).
const share = require('./share');
const crypto = require('crypto');
const viewerKey = (req) => req.auth?.uid || `ip_${crypto.createHash('sha256').update(String(req.rawRequest?.ip || '')).digest('hex').slice(0, 20)}`;

/** Un partage (message privé, WhatsApp, lien copié…) : +1 sur posts/{id}.shares.
 *  Anti-gonflement : une fois par heure pour la même publication et la même façon, 30 par heure au plus. */
exports.postShared = onCall({ region: REGION }, async (req) => {
  const postId = req.data?.postId;
  const how = req.data?.how;
  if (!share.validPostId(postId)) throw new HttpsError('invalid-argument', 'Publication invalide.');
  if (!share.SHARE_HOWS.includes(how)) throw new HttpsError('invalid-argument', 'Façon de partager invalide.');
  const db = getFirestore();
  if (!(await db.doc(`posts/${postId}`).get()).exists) throw new HttpsError('not-found', 'Cette vidéo n’existe plus.');
  const key = viewerKey(req);
  if (!(await withinRate(`${key}_share_${postId}_${how}`, 1, 3600))) return { counted: false };
  if (!(await withinRate(`${key}_share`, 30, 3600))) return { counted: false };
  await bumpPost(postId, 'shares', 1);
  return { counted: true };
});

/** Une vue : +1 sur posts/{id}.views, une seule fois par personne, par publication et par jour (UTC).
 *  postViews/{postId}_{qui} = dernier jour compté (effacé de lui-même après 2 jours). 300 vues comptées par heure au plus. */
exports.postViewed = onCall({ region: REGION }, async (req) => {
  const postId = req.data?.postId;
  if (!share.validPostId(postId)) throw new HttpsError('invalid-argument', 'Publication invalide.');
  const db = getFirestore();
  const key = viewerKey(req);
  const day = share.dayKey();
  const seenRef = db.doc(`postViews/${postId}_${key}`);
  const postRef = db.doc(`posts/${postId}`);
  // déjà comptée aujourd'hui : rien à faire (sans toucher au quota)
  if ((await seenRef.get()).data()?.day === day) return { counted: false };
  if (!(await withinRate(`${key}_view`, 300, 3600))) return { counted: false };
  const counted = await db.runTransaction(async (tx) => {
    const [seen, post] = await tx.getAll(seenRef, postRef);
    if (!post.exists || seen.data()?.day === day) return false;
    tx.set(seenRef, { day, expireAt: new Date(Date.now() + 2 * 86_400_000) });
    tx.update(postRef, { views: FieldValue.increment(1) });
    return true;
  });
  return { counted };
});

/** Page web d'un lien partagé : zembo-claude.web.app/v/{publication} et /live/{salle} (redirigés ici par Hosting).
 *  Aperçu pour WhatsApp, Facebook, X… et boutons pour télécharger l'app. */
const { onRequest } = require('firebase-functions/v2/https');
exports.sharePage = onRequest({ region: REGION, maxInstances: 20, memory: '256MiB' }, async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  if (req.method !== 'GET' && req.method !== 'HEAD') return void res.status(405).send('');
  const m = /^\/(v|live)\/([^/]+)\/?$/.exec(String(req.path || ''));
  let page = share.unknownPage();
  try {
    const db = getFirestore();
    if (m && m[1] === 'v' && share.validPostId(m[2])) {
      const p = await db.doc(`posts/${m[2]}`).get();
      page = share.postPage(m[2], p.exists ? p.data() : null);
    } else if (m && m[1] === 'live' && share.validRoom(m[2])) {
      const a = await db.doc(`onAir/${m[2]}`).get();
      page = share.livePage(m[2], a.exists ? a.data() : null);
    }
  } catch (err) {
    console.warn('sharePage', err.message);
    res.set('Cache-Control', 'no-store');
    return void res.status(503).send(share.renderPage({ title: 'Zembo', heading: 'Réessaie dans un instant', note: 'Zembo est momentanément indisponible.' }));
  }
  res.status(page.status).send(req.method === 'HEAD' ? '' : page.html);
});

/** Abonnement : users/{uid}/followers/{fid} = fid suit uid */
async function bumpFollow(uid, fid, n) {
  await Promise.all([bumpProfile(uid, 'followers', n), bumpProfile(fid, 'following', n)]);
}
/** Compteur d'une fiche publique (une baisse ne recrée pas la fiche d'un compte supprimé) */
function bumpProfile(uid, field, n) {
  const ref = getFirestore().doc(`profiles/${uid}`);
  return n > 0 ? ref.set({ [field]: FieldValue.increment(n) }, { merge: true }) : ref.update({ [field]: FieldValue.increment(n) }).catch(() => {});
}
exports.followAdded = onDocumentCreated(on('users/{uid}/followers/{fid}'), async (e) => {
  await bumpFollow(e.params.uid, e.params.fid, 1);
  // s'abonner / se désabonner en boucle n'envoie qu'une notification par jour
  if (!(await withinRate(`${e.params.fid}_follow_${e.params.uid}`, 1, 86_400))) return;
  const who = await pseudoOf(e.params.fid);
  await addActivity(e.params.uid, { kind: 'follow', from: e.params.fid, pseudo: who });
  // réciproque : la personne ajoutée avait déjà ajouté celle-ci
  const mutual = (await getFirestore().doc(`users/${e.params.fid}/followers/${e.params.uid}`).get()).exists;
  await notify([e.params.uid], {
    title: mutual ? '💛 Vous êtes amis' : '👋 Nouvel ami',
    body: mutual ? `@${who} t’a ajouté en retour : vous êtes maintenant amis` : `@${who} t’a ajouté en ami`,
    data: { kind: 'follow', uid: e.params.fid, from: e.params.fid, pseudo: who },
  });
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
exports.postAdded = onDocumentCreated(on('posts/{postId}'), async (e) => {
  const p = e.data?.data() || {};
  await bumpTags(p.hashtags, 1);
  await filterField(e.data.ref, 'caption', p, 'Légende');
});

/** Publication supprimée : on efface ses j'aime et commentaires, on retire ses j'aime du total de l'auteur
 *  et on décompte ses hashtags */
exports.postRemoved = onDocumentDeleted(on('posts/{postId}'), async (e) => {
  const db = getFirestore();
  const data = e.data?.data();
  await db.recursiveDelete(db.doc(`posts/${e.params.postId}`));
  await bumpTags(data?.hashtags, -1);
  if (data?.uid && data.likes > 0) {
    await bumpProfile(data.uid, 'likes', -data.likes);
  }
  // ses republications : la ligne reposts/{uid}_{id} et l'onglet « Republiés » de chacun
  const reposts = db.collection('reposts').where('postId', '==', e.params.postId).limit(400);
  for (let page = await reposts.get(); page.size; page = await reposts.get()) {
    const b = db.batch();
    for (const d of page.docs) {
      b.delete(d.ref);
      if (d.data().by) b.delete(db.doc(`users/${d.data().by}/reposts/${e.params.postId}`));
    }
    await b.commit();
  }
});

// ── Lives en cours (onAir/{salle}) : nombre de spectateurs, ménage à la fin du live ──

const sleep = (t) => new Promise((r) => setTimeout(r, t));

/**
 * Nombre de spectateurs : on recompte la liste au lieu d'ajouter ou retirer 1. Quand mille personnes arrivent
 * ensemble, une seule opération compte pour tout le groupe : elle se réserve d'abord le compte (claimAt), et les
 * autres s'arrêtent, car un compte réservé après leur arrivée les inclut déjà.
 * liveMeta/{salle} : suivi tenu par le serveur (séance, dernier compte réservé, pic).
 */
async function recountViewers(room, wait = 1200) {
  const db = getFirestore();
  const since = Date.now();
  const metaRef = db.doc(`liveMeta/${room}`);
  const airRef = db.doc(`onAir/${room}`);
  // pas tous à la même milliseconde
  if (wait) await sleep(wait + Math.random() * 600);
  let claimAt = 0;
  for (let i = 0; i < 8 && !claimAt; i++) {
    const meta = await metaRef.get();
    if ((meta.data()?.claimAt || 0) > since) return;
    const at = Math.max(Date.now(), (meta.data()?.claimAt || 0) + 1);
    // refusé si quelqu'un a écrit entre-temps : on relit, et le plus souvent le compte est déjà réservé
    const ok = await (meta.exists ? metaRef.update({ claimAt: at }, { lastUpdateTime: meta.updateTime }) : metaRef.create({ claimAt: at })).then(
      () => true,
      () => false,
    );
    if (ok) claimAt = at;
    else await sleep(50 + Math.random() * 250);
  }
  if (!claimAt) return void console.warn('compteur occupé', room); // rattrapé au ménage des 5 minutes
  const n = (await airRef.collection('viewers').count().get()).data().count;
  await db.runTransaction(async (tx) => {
    const [meta, air] = await tx.getAll(metaRef, airRef);
    const m = meta.data() || {};
    // un compte plus récent est en cours : c'est lui qui écrira le bon chiffre
    if (!air.exists || m.claimAt !== claimAt) return;
    if (air.data().viewers !== n) tx.update(airRef, { viewers: n });
    const peak = Math.max(m.peak || 0, n);
    if (peak === (m.peak || 0)) return;
    tx.set(metaRef, { peak }, { merge: true });
    if (m.sid) tx.set(db.doc(`liveSessions/${m.sid}`), { peakViewers: peak }, { merge: true });
  });
}
const sidOf = async (room) => (await getFirestore().doc(`liveMeta/${room}`).get()).data()?.sid || null;

exports.viewerJoined = onDocumentCreated(on('onAir/{room}/viewers/{uid}'), async (e) => {
  const { room, uid } = e.params;
  const sid = await sidOf(room);
  // qui est passé dans ce live : sert à compter les personnes différentes, effacé à la fin
  if (sid) await getFirestore().doc(`liveSessions/${sid}/seen/${uid}`).set({ at: FieldValue.serverTimestamp() });
  await recountViewers(room);
});
exports.viewerLeft = onDocumentDeleted(on('onAir/{room}/viewers/{uid}'), async (e) => {
  // parti du live : il n'attend plus de monter
  await getFirestore().doc(`lives/${e.params.room}/requests/${e.params.uid}`).delete().catch(() => {});
  await recountViewers(e.params.room);
});

/** Les personnes montées dans le live pendant cette séance */
async function noteGuests(room, uids) {
  const sid = await sidOf(room);
  if (sid) await getFirestore().doc(`liveSessions/${sid}`).set({ guests: FieldValue.arrayUnion(...uids) }, { merge: true });
}

/**
 * feeds/lives : la liste des lives de l'accueil, dans un seul document. Avant, chaque app ouverte relisait chaque
 * live toutes les 15 secondes ; maintenant elle lit un document, et seulement quand quelque chose change.
 */
async function publishLives() {
  const db = getFirestore();
  const ref = db.doc('feeds/lives');
  await db.runTransaction(async (tx) => {
    const [old, air] = [await tx.get(ref), await tx.get(db.collection('onAir').orderBy('aliveAt', 'desc').limit(60))];
    const lives = air.docs.map((d) => liveCard(d.id, d.data())).sort((a, b) => b.startedAt - a.startedAt || a.room.localeCompare(b.room));
    const sig = JSON.stringify(lives);
    if (old.exists && old.data().sig === sig) return; // rien de nouveau : personne ne relit rien
    tx.set(ref, { lives, sig, at: FieldValue.serverTimestamp() });
  });
}

// ── Séances : liveSessions/{salle_date}, l'historique de chaque live, gardé après sa fin ──
// Messages du live gardés pour la modération : seulement si le live a été signalé, tant que config/live.keepChat n'est pas
// activé. La politique de confidentialité promet de les effacer à la fin du live : la mettre à jour et prévenir d'abord.
const LOG_DAYS = 30;
const LOG_DAYS_REPORTED = 180; // si le live a été signalé
const LOG_MAX = 2000;

/** Pourquoi le serveur ferme ce live (modération, hôte disparu) : lu par liveEnded juste après */
const willEnd = (room, endReason) => getFirestore().doc(`liveMeta/${room}`).set({ endReason }, { merge: true });

async function openSession(room, l, createdMs) {
  const db = getFirestore();
  const sid = sessionId(room, createdMs);
  const ref = db.doc(`liveSessions/${sid}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.data()?.endedAt) return; // la fin est arrivée avant le début (live très court) : on ne rouvre pas
    tx.set(
      ref,
      {
        room,
        uid: l.uid,
        pseudo: l.pseudo || '',
        format: l.format || '',
        title: l.title || '',
        category: l.category || '',
        audience: l.audience || 'all',
        startedAt: Timestamp.fromMillis(createdMs),
        endedAt: null,
      },
      { merge: true },
    );
    tx.set(db.doc(`liveMeta/${room}`), { sid, peak: 0, endReason: FieldValue.delete() }, { merge: true });
  });
  return sid;
}

async function closeSession(room, l, createdMs, endedMs) {
  const db = getFirestore();
  const sid = sessionId(room, createdMs);
  const ref = db.doc(`liveSessions/${sid}`);
  const metaRef = db.doc(`liveMeta/${room}`);
  const chat = db.collection(`onAir/${room}/chat`).where('createdAt', '<=', Timestamp.fromMillis(endedMs));
  const ended = Timestamp.fromMillis(endedMs);
  const [ses, meta, messages, seen, last, config, reacts, fans] = await Promise.all([
    ref.get(),
    metaRef.get(),
    chat.count().get(),
    ref.collection('seen').count().get(),
    chat.orderBy('createdAt', 'desc').limit(LOG_MAX).get(),
    db.doc('config/live').get(),
    // likes et partages de chaque personne (effacés à la fin), et abonnements pris pendant ce live
    db.collection(`onAir/${room}/reacts`).where('createdAt', '<=', ended).select('likes', 'shares').get(),
    l.uid ? db.collection(`users/${l.uid}/followers`).where('createdAt', '>=', Timestamp.fromMillis(createdMs)).where('createdAt', '<=', ended).count().get() : null,
  ]);
  const sum = (field) => reacts.docs.reduce((n, d) => n + (Number(d.get(field)) || 0), 0);
  if (ses.data()?.endedAt) return; // déjà fait (le serveur peut recevoir deux fois le même signal)
  const mine = meta.data()?.sid === sid ? meta.data() : {};
  const reported = !!ses.data()?.reported;
  const expireAt = new Date(endedMs + (reported ? LOG_DAYS_REPORTED : LOG_DAYS) * 86_400_000);
  // les derniers messages restent lisibles par la modération, puis s'effacent d'eux-mêmes
  const keep = reported || config.data()?.keepChat === true;
  const w = db.bulkWriter();
  (keep ? last.docs : []).forEach((d) => void w.set(ref.collection('log').doc(d.id), { ...d.data(), expireAt, hold: reported }).catch(() => {}));
  await w.close();
  await ref.set(
    {
      room,
      uid: l.uid || '',
      pseudo: l.pseudo || '',
      format: l.format || '',
      title: l.title || '',
      category: l.category || '',
      audience: l.audience || 'all',
      startedAt: Timestamp.fromMillis(createdMs),
      endedAt: Timestamp.fromMillis(endedMs),
      seconds: Math.max(0, Math.round((endedMs - createdMs) / 1000)),
      endReason: mine.endReason || 'host',
      peakViewers: Math.max(Number(ses.data()?.peakViewers) || 0, mine.peak || 0, seen.data().count ? 1 : 0),
      uniqueViewers: seen.data().count,
      messages: messages.data().count,
      likes: sum('likes'),
      shares: sum('shares'),
      newFollowers: fans ? fans.data().count : 0,
    },
    { merge: true },
  );
  await db.recursiveDelete(ref.collection('seen'));
  await db.runTransaction(async (tx) => {
    if ((await tx.get(metaRef)).data()?.sid === sid) tx.delete(metaRef);
  });
}

const FORMAT_LABEL = { table: 'Zembo Table', slam: 'Mic d’Or Thérapie', openmic: 'Micro Ouvert', lettres: 'Lettres d’Or', motdor: 'Mot d’Or', champions: 'Le Défi des Champions', karaoke: 'Karaoké Live', live: 'Live' };

/** Un live commence : ses abonnés sont prévenus */
exports.liveStarted = onDocumentCreated({ ...on('onAir/{room}'), timeoutSeconds: 300 }, async (e) => {
  const l = e.data?.data() || {};
  if (!l.uid) return;
  l.title = await filterField(e.data.ref, 'title', { ...l, filtered: 0 }, 'Titre de live');
  if (l.description) await filterField(e.data.ref, 'description', { ...l, filtered: 0 }, 'Description de live');
  if (l.rules) await filterField(e.data.ref, 'rules', { ...l, filtered: 0 }, 'Règles de live');
  await openSession(e.params.room, l, e.data.createTime.toMillis());
  await liveMod.liveOn(l.uid, e.params.room, e.data.createTime.toMillis()).catch((err) => console.error('modérateurs', err));
  await publishLives();
  // un live coupé puis relancé ne prévient pas deux fois (une alerte par quart d'heure)
  if (!(await withinRate(`${l.uid}_livepush`, 1, 900))) return;
  const label = l.mode === 'audio' ? 'Live audio' : FORMAT_LABEL[l.format] || 'Live';
  const title = l.title && ![label, 'Live'].includes(l.title) ? `${label} · ${l.title}` : label;
  // tous les abonnés, par paquets de 1000
  const all = getFirestore().collection(`users/${l.uid}/followers`).orderBy('__name__').limit(1000);
  for (let page = await all.get(); page.size; page = page.size === 1000 ? await all.startAfter(page.docs[999]).get() : { size: 0 }) {
    const uids = page.docs.map((d) => d.id);
    await notify(uids, { title: `@${l.pseudo || 'Quelqu’un'} est en live 🔴`, body: title, data: { kind: 'live', room: e.params.room, from: l.uid } });
    await addActivityMany(uids, { kind: 'live', from: l.uid, pseudo: l.pseudo || '', text: title, room: e.params.room });
  }
});

/** Une demande sans réponse est retirée au bout de ce temps (l'app le dit à la personne : src/live/AskPanel.tsx) */
const ASK_MIN = 45;
/** Les demandes en attente, dans l'ordre d'arrivée : tout le live voit combien, et chacun connaît sa position */
async function listAsks(room) {
  const db = getFirestore();
  const control = db.doc(`lives/${room}/control/state`);
  await db.runTransaction(async (tx) => {
    const [air, now] = await tx.getAll(db.doc(`onAir/${room}`), control);
    const list = await tx.get(db.collection(`lives/${room}/requests`).orderBy('createdAt', 'asc').limit(200));
    if (!air.exists) return; // live terminé : cette fiche est effacée (liveEnded)
    const asks = list.docs.map((d) => d.id);
    if (JSON.stringify(now.data()?.asks || []) !== JSON.stringify(asks)) tx.set(control, { asks }, { merge: true });
  });
}
exports.asksChanged = onDocumentWritten(on('lives/{room}/requests/{uid}'), (e) => listAsks(e.params.room));

/** L'hôte a fait monter cette personne : elle est prévenue, même si elle a quitté l'écran du live */
async function tellAccepted(room, uid, live) {
  const { owner, format } = parseRoom(room) || {};
  // elle s'est assise elle-même (Défi des Champions, places ouvertes), ou c'est l'hôte
  if (!owner || uid === owner || (format === 'champions' && live.open === true)) return;
  if (!(await withinRate(`${uid}_accepted_${room}`, 3, 600))) return;
  const host = live.names?.[owner] || 'L’hôte';
  const what = { lettres: 'C’est à toi de jouer à Lettres d’Or', motdor: 'C’est à toi de jouer à Mot d’Or', champions: 'Ta place t’attend au Défi des Champions', table: 'Ta place t’attend à la table', slam: 'C’est ton tour au micro' }[format];
  await notify([uid], { title: `@${host} t’a accepté(e)`, body: what || 'Prépare ton micro et ta caméra pour monter en direct', data: { kind: 'accepted', room, from: owner } });
}

/** Quelqu'un demande à monter sur scène : l'hôte est prévenu (la salle se termine par son identifiant) */
exports.stageRequest = onDocumentCreated(on('lives/{room}/requests/{uid}'), async (e) => {
  const room = e.params.room;
  const host = room.slice(room.indexOf('-') + 1);
  if (!host || host === e.params.uid) return;
  const r = e.data?.data() || {};
  // déjà exclue, déjà sur scène, ou live terminé entre-temps : cette demande n'a pas lieu d'être
  const [air, live, ban] = await getFirestore().getAll(getFirestore().doc(`onAir/${room}`), getFirestore().doc(`lives/${room}`), getFirestore().doc(`lives/${room}/bans/${e.params.uid}`));
  if (!air.exists || ban.exists || (live.data()?.stage || []).includes(e.params.uid)) return void (await e.data.ref.delete());
  // l'hôte l'a invitée lui-même, ou a déjà répondu : pas besoin de le prévenir
  const [call, still] = await getFirestore().getAll(getFirestore().doc(`lives/${room}/calls/${e.params.uid}`), getFirestore().doc(`lives/${room}/requests/${e.params.uid}`));
  if (call.exists || !still.exists) return;
  if (!(await withinRate(`${e.params.uid}_request_${room}`, 3, 600))) return;
  const isTable = room.startsWith('table-');
  await addActivity(host, { kind: 'request', from: e.params.uid, pseudo: r.pseudo || '', text: isTable ? 'veut s’asseoir à ta table' : 'veut monter sur scène', room });
  await notify([host], {
    title: isTable ? 'Demande pour ta table' : 'Demande pour monter sur scène',
    body: `@${r.pseudo || 'Quelqu’un'} veut ${isTable ? 's’asseoir à ta table' : 'monter sur scène'}`,
    data: { kind: 'request', room, from: e.params.uid },
  });
});

/** Le message passe-t-il l'anti-spam ? (chatGuard, dans live.js ; un seul document par personne) */
async function chatCheck(uid, key, free, room, { slow, spam }) {
  const db = getFirestore();
  const ref = db.doc(`rate/${uid}_chat`);
  return db.runTransaction(async (tx) => {
    const now = Date.now();
    const d = (await tx.get(ref)).data() || {};
    // anti-spam arrêté par le créateur : les répétitions passent, mais pas les rafales
    // (le mode lent ne regarde que les messages écrits dans ce live-ci)
    const r = chatGuard(d, spam ? key : `${key}#${now}`, now, free, d.okRoom === room ? slow : 0);
    if (r.slow) return r;
    tx.set(ref, { ...r.next, okRoom: r.ok ? room : d.okRoom || '', expireAt: new Date(now + 2 * 86_400_000) });
    return r;
  });
}
const SILENCE_MIN = 5;
/** Sourdine automatique dans ce live : la personne regarde toujours, mais ne peut plus écrire pendant 5 minutes */
async function autoSilence(room, uid, pseudo, reason) {
  const ref = getFirestore().doc(`lives/${room}/silenced/${uid}`);
  const until = Date.now() + SILENCE_MIN * 60_000;
  // l'hôte l'a déjà mise en sourdine plus longtemps : on n'y touche pas
  if (((await ref.get()).data()?.until?.toMillis() || 0) >= until) return;
  await ref.set({ pseudo: String(pseudo || '').slice(0, 40), reason, until: Timestamp.fromMillis(until), whole: false, auto: true, by: 'zembo', byName: 'Zembo', createdAt: FieldValue.serverTimestamp() });
  const owner = parseRoom(room)?.owner;
  if (owner) await liveMod.note(owner, { room, action: 'mute', by: 'zembo', byName: 'Zembo', uid, pseudo: String(pseudo || ''), reason, minutes: SILENCE_MIN });
}

/** Message dans le chat d'un live : anti-spam, liens, puis filtre d'insultes */
exports.liveChatAdded = onDocumentCreated(on('onAir/{room}/chat/{cid}'), async (e) => {
  const m = e.data?.data() || {};
  const room = e.params.room;
  if (!m.uid) return;
  const owner = parseRoom(room)?.owner;
  const host = owner === m.uid;
  // les réglages du créateur : mode lent, ses mots interdits, anti-spam ; ses modérateurs sont libres de se répéter
  const rules = owner ? await liveMod.chatRules(owner, room, m.uid) : { slow: 0, mod: false, words: [], spam: true };
  const guard = await chatCheck(m.uid, moderation.sameKey(m.text), host || rules.mod, room, rules);
  if (!guard.ok) {
    await e.data.ref.delete();
    if (guard.lock) await autoSilence(room, m.uid, m.pseudo, 'Messages répétés');
    return;
  }
  // les liens des spectateurs sont retirés (l'hôte peut partager les siens)
  let text = host || !rules.spam ? m.text : moderation.dropLinks(m.text).text;
  if (!host) text = moderation.maskWords(text, rules.words);
  if (text !== m.text) {
    m.text = text;
    await e.data.ref.update({ text }).catch(() => {});
  }
  // trois insultes : avertissement, et quelques minutes sans écrire
  await filterField(e.data.ref, 'text', m, 'Chat de live', () => (host ? null : autoSilence(room, m.uid, m.pseudo, 'Insultes')));
  // le commentaire cité dans une réponse passe aussi au filtre
  if (m.reply?.text) {
    const quoted = moderation.scan(moderation.dropLinks(m.reply.text).text);
    if (quoted.text !== m.reply.text) await e.data.ref.update({ 'reply.text': quoted.text }).catch(() => {});
  }
});

/** Un live signalé : le signalement retrouve sa séance, et ses messages sont gardés plus longtemps */
async function keepEvidence(report, room) {
  const db = getFirestore();
  let sid = await sidOf(room);
  if (!sid) {
    // déjà terminé : sa dernière séance
    const past = await db.collection('liveSessions').where('room', '==', room).select('startedAt').get();
    sid = past.docs.sort((a, b) => b.data().startedAt.toMillis() - a.data().startedAt.toMillis())[0]?.id || null;
  }
  if (!sid) return;
  await Promise.all([report.update({ sid }), db.doc(`liveSessions/${sid}`).set({ reported: true }, { merge: true })]);
  const log = await db.collection(`liveSessions/${sid}/log`).where('hold', '==', false).get();
  const expireAt = new Date(Date.now() + LOG_DAYS_REPORTED * 86_400_000);
  const w = db.bulkWriter();
  log.docs.forEach((d) => void w.update(d.ref, { hold: true, expireAt }).catch(() => {}));
  await w.close();
}

/** Signalements : 10 par heure au plus (au-delà, classés comme abus) */
exports.reportAdded = onDocumentCreated(on('reports/{rid}'), async (e) => {
  const r = e.data?.data() || {};
  if (!r.by || r.by === 'zembo-auto') return;
  if (!(await withinRate(`${r.by}_report`, 10, 3600))) {
    await e.data.ref.update({ status: 'spam' });
    return;
  }
  if (r.type === 'live' && parseRoom(r.ref)) await keepEvidence(e.data.ref, r.ref).catch((err) => console.error('preuves', err));
  await tellAdmins(r, e.params.rid);
});

const REPORT_WHAT = { user: 'un compte', post: 'une publication', comment: 'un commentaire', message: 'un message de live', live: 'un live en cours' };
const REPORT_WHY = { harassment: 'harcèlement', hate: 'propos haineux', nudity: 'nudité', violence: 'violence ou menaces', minor: 'mineur en danger', spam: 'spam ou arnaque', other: 'autre motif' };
const adminIds = async () => (await getFirestore().collection('users').where('email', 'in', ADMIN_EMAILS).select().get()).docs.map((d) => d.id);

/** L'administration est prévenue sur son téléphone. « Mineur en danger » : toujours ; sinon une alerte toutes les 10 minutes par compte signalé */
async function tellAdmins(r, rid) {
  const minor = r.reason === 'minor';
  if (!minor && r.targetUid && !(await withinRate(`${r.targetUid}_reportpush`, 1, 600))) return;
  const open = r.targetUid ? (await getFirestore().collection('reports').where('targetUid', '==', r.targetUid).where('status', '==', 'open').count().get()).data().count : 1;
  const who = r.targetUid ? await pseudoOf(r.targetUid) : '';
  await notify(await adminIds(), {
    title: minor ? '🚨 Urgent : mineur en danger' : `🚩 Signalement : ${REPORT_WHY[r.reason] || 'autre motif'}`,
    body: `${who ? `@${who} · ` : ''}${REPORT_WHAT[r.type] || 'un contenu'}${open > 1 ? ` · ${open} signalements en attente` : ''}`,
    data: { kind: 'report', rid },
  });
}

/** Message à l'équipe (Aide et contact) : 5 par heure au plus ; l'administration est prévenue sur son téléphone */
exports.supportAdded = onDocumentCreated(on('support/{sid}'), async (e) => {
  const m = e.data?.data() || {};
  if (m.uid && !(await withinRate(`${m.uid}_support`, 5, 3600))) {
    await e.data.ref.update({ status: 'spam' });
    return;
  }
  // formulaire du site, ou contestation envoyée depuis l'app : même alerte
  await notify(await adminIds(), {
    title: m.topic === 'appeal' ? `⚖️ Contestation · @${m.pseudo || 'quelqu’un'}` : `Aide · @${m.pseudo || 'quelqu’un'}`,
    body: String(m.text || '').slice(0, 120),
    data: { kind: 'support' },
  });
});

/** Formulaire du site (Aide et contact, Supprimer mon compte) : arrive dans Administration → Aide */
// (onRequest et crypto sont chargés plus haut, avec les partages)
exports.contactForm = onRequest({ region: REGION, cors: false, maxInstances: 5 }, async (req, res) => {
  if (req.method !== 'POST') return void res.status(405).json({ error: 'Méthode non autorisée.' });
  const b = req.body || {};
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  // champ piège invisible : rempli seulement par les robots
  if (str(b.website, 100)) return void res.json({ ok: true });
  const kind = b.kind === 'delete' ? 'delete' : 'support';
  const email = str(b.email, 120).toLowerCase();
  const pseudo = str(b.pseudo, 30).replace(/^@/, '').toLowerCase();
  const text = str(b.text, 1500);
  const topic = kind === 'delete' ? 'delete' : ['bug', 'account', 'safety', 'privacy', 'appeal', 'idea', 'other'].includes(b.topic) ? b.topic : 'other';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return void res.status(400).json({ error: 'Adresse email invalide.' });
  if (kind === 'delete' && pseudo.length < 3) return void res.status(400).json({ error: 'Indique ton pseudo Zembo.' });
  if (kind === 'support' && text.length < 5) return void res.status(400).json({ error: 'Écris ton message.' });
  // anti-spam : 5 messages par heure et par adresse
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
  const who = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 24);
  if (!(await withinRate(`web_${who}`, 5, 3600))) return void res.status(429).json({ error: 'Trop de messages. Réessaie dans une heure.' });
  // si le pseudo existe, on retrouve le compte (pour l'administration)
  let uid = '';
  if (pseudo) {
    const u = await getFirestore().doc(`usernames/${pseudo}`).get();
    if (u.exists) uid = u.data().uid || '';
  }
  await getFirestore().collection('support').add({
    uid,
    pseudo,
    email,
    topic,
    text: text || (kind === 'delete' ? 'Demande de suppression du compte (depuis le site).' : ''),
    platform: 'site web',
    source: 'web',
    status: 'open',
    createdAt: FieldValue.serverTimestamp(),
  });
  res.json({ ok: true });
});

/** Lancers sur la Table : 20 par minute au plus */
exports.throwAdded = onDocumentCreated(on('lives/{room}/throws/{id}'), async (e) => {
  const t = e.data?.data() || {};
  if (t.uid && !(await withinRate(`${t.uid}_throw`, 20, 60))) await e.data.ref.delete();
});

/** Nouveau compte : pseudo ou nom injurieux → signalement pour l'administration */
exports.userCreated = onDocumentCreated(on('users/{uid}'), async (e) => {
  const u = e.data?.data() || {};
  await loadWords();
  const bad = [u.pseudo, u.prenom, u.nom].filter((x) => x && moderation.badName(String(x)));
  if (!bad.length) return;
  await getFirestore().collection('reports').add({
    by: 'zembo-auto',
    type: 'user',
    targetUid: e.params.uid,
    ref: e.params.uid,
    text: `@${u.pseudo || ''} · ${u.prenom || ''} ${u.nom || ''}`.slice(0, 500),
    reason: 'name',
    details: 'Pseudo ou nom injurieux repéré par le filtre automatique.',
    status: 'open',
    createdAt: FieldValue.serverTimestamp(),
  });
});

/** Efface les documents d'une liste créés avant ce moment (le live suivant garde les siens) */
async function deleteBefore(col, beforeMs) {
  const old = col.where('createdAt', '<=', Timestamp.fromMillis(beforeMs)).limit(400);
  for (let page = await old.get(); page.size; page = await old.get()) {
    const b = getFirestore().batch();
    page.docs.forEach((d) => b.delete(d.ref));
    await b.commit();
  }
}

/** Live terminé : on efface son chat et sa liste de spectateurs */
// (seulement les sous-collections : si l'hôte relance aussitôt, son nouveau live reste en place)
// Live terminé (l'hôte a fini, ou il a disparu : voir cleanStaleLives) : on ferme aussi la salle vidéo LiveKit,
// ce qui déconnecte tout le monde et arrête la consommation de crédit LiveKit.
// Avant d'effacer, on garde la séance (durée, spectateurs, messages) dans l'historique.
exports.liveEnded = onDocumentDeleted({ ...on('onAir/{room}'), timeoutSeconds: 300, secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (e) => {
  const db = getFirestore();
  const room = e.params.room;
  const endedMs = Date.parse(e.time) || Date.now();
  // l'hôte a déjà relancé un live : sa salle vidéo, ses nouveaux messages et ses spectateurs restent en place
  const again = (await db.doc(`onAir/${room}`).get()).exists;
  // les modérateurs nommés pour ce live seulement perdent leur rôle
  if (!again && parseRoom(room)) await liveMod.liveOver(parseRoom(room).owner, room).catch((err) => console.error('modérateurs', err));
  if (!again) await roomService().deleteRoom(room).catch(() => {}); // salle déjà vide ou fermée
  // live à deux : l'autre créateur continue seul
  if (room.startsWith('live-')) await duo.liveOver(room.slice(5), e.data?.data() || {}).catch((err) => console.error('live à deux', room, err));
  await closeSession(room, e.data?.data() || {}, e.data?.createTime?.toMillis() || endedMs, endedMs).catch((err) => console.error('séance', room, err));
  await publishLives();
  for (const path of [`onAir/${room}/chat`, `onAir/${room}/viewers`, `onAir/${room}/reacts`, `lives/${room}/bans`, `lives/${room}/silenced`, `lives/${room}/requests`, `lives/${room}/hands`, `lives/${room}/calls`]) {
    // les demandes, les exclusions et les sourdines ne valent que pour ce live
    if (!again) await db.recursiveDelete(db.collection(path));
    else await deleteBefore(db.collection(path), endedMs);
  }
});

/** Compte supprimé : on efface aussi sa fiche publique */
exports.userRemoved = onDocumentDeleted(on('users/{uid}'), (e) => getFirestore().doc(`profiles/${e.params.uid}`).delete());

// ── Suppression de compte (exigée par l'App Store et Google Play) ──
// Quand le compte Firebase est supprimé (depuis l'app), toutes ses données partent :
// publications et leurs fichiers, commentaires, j'aime, republications, abonnements dans les deux sens, blocages,
// pseudo, profil Zembo Meet, live en cours. Les signalements sont gardés pour la modération.
const functionsV1 = require('firebase-functions/v1');
const { getStorage } = require('firebase-admin/storage');

async function wipeAccount(uid) {
  const db = getFirestore();
  const del = (ref) => ref.delete().catch(() => {});
  const me = db.doc(`users/${uid}`);
  const user = (await me.get()).data() || {};

  // abonnements dans les deux sens (les compteurs suivent avec followRemoved)
  const [followers, following, likes, blocked, blockedBy, reposts] = await Promise.all(
    ['followers', 'following', 'likes', 'blocked', 'blockedBy', 'reposts'].map((c) => me.collection(c).get()),
  );
  // ses republications (repostRemoved baisse les compteurs et efface les lignes reposts/…),
  // y compris celles dont il ne reste que la ligne reposts/{uid}_{publication}
  const repostLines = await db.collection('reposts').where('by', '==', uid).get().catch((err) => {
    console.warn('reposts', err.message);
    return { docs: [] };
  });
  const reposted = new Set([...reposts.docs.map((d) => d.id), ...repostLines.docs.map((d) => d.data().postId).filter(Boolean)]);
  await Promise.all([
    ...following.docs.map((d) => del(db.doc(`users/${d.id}/followers/${uid}`))),
    ...followers.docs.map((d) => del(db.doc(`users/${d.id}/following/${uid}`))),
    // ses j'aime sur les publications des autres
    ...likes.docs.map((d) => del(db.doc(`posts/${d.id}/likes/${uid}`))),
    ...[...reposted].map((id) => del(db.doc(`posts/${id}/reposts/${uid}`))),
    ...repostLines.docs.map((d) => del(d.ref)),
    // blocages : on retire les deux côtés
    ...blocked.docs.map((d) => del(db.doc(`users/${d.id}/blockedBy/${uid}`))),
    ...blockedBy.docs.map((d) => del(db.doc(`users/${d.id}/blocked/${uid}`))),
  ]);

  // ses commentaires chez les autres
  const comments = await db.collectionGroup('comments').where('uid', '==', uid).get().catch((err) => {
    console.warn('comments', err.message);
    return { docs: [] };
  });
  await Promise.all(comments.docs.map((d) => del(d.ref)));

  // ses publications (postRemoved efface leurs j'aime et commentaires) et leurs fichiers
  const posts = await db.collection('posts').where('uid', '==', uid).get();
  await Promise.all(posts.docs.map((d) => del(d.ref)));
  await getStorage()
    .bucket()
    .deleteFiles({ prefix: `posts/${uid}/` })
    .catch((err) => console.warn('storage', err.message));
  // photos de profil
  await getStorage()
    .bucket()
    .deleteFiles({ prefix: `avatars/${uid}/` })
    .catch((err) => console.warn('storage', err.message));
  // musiques envoyées pour Mic d'Or Thérapie
  await getStorage()
    .bucket()
    .deleteFiles({ prefix: `talk/${uid}/` })
    .catch((err) => console.warn('storage', err.message));

  // photos de Zembo Meet
  await getStorage()
    .bucket()
    .deleteFiles({ prefix: `world/${uid}/` })
    .catch((err) => console.warn('storage', err.message));

  // messages privés : toute la conversation, et sa ligne chez l'autre personne (avant d'effacer sa fiche, qui en a la liste)
  const chats = await me.collection('chats').get();
  for (const d of chats.docs) {
    const other = String(d.id).split('_').find((u) => u !== uid);
    await db.recursiveDelete(db.doc(`chats/${d.id}`)).catch((err) => console.warn('chats', err.message));
    if (other) await del(db.doc(`users/${other}/chats/${d.id}`));
  }
  // Zembo Meet : ses Hellos dans les deux sens, ses rencontres et leurs messages
  const [sent, got, met] = await Promise.all([
    db.collection('worldHellos').where('from', '==', uid).get(),
    db.collection('worldHellos').where('to', '==', uid).get(),
    db.collection('worldMatches').where('users', 'array-contains', uid).get(),
  ]);
  await Promise.all([...sent.docs, ...got.docs].map((d) => del(d.ref)));
  for (const d of met.docs) await db.recursiveDelete(d.ref).catch((err) => console.warn('meet', err.message));
  // ses invitations, et les messages écrits à l'équipe (avec son email)
  const [invFrom, invTo, support] = await Promise.all([
    db.collection('invites').where('from', '==', uid).get(),
    db.collection('invites').where('to', '==', uid).get(),
    db.collection('support').where('uid', '==', uid).get(),
  ]);
  await Promise.all([...invFrom.docs, ...invTo.docs, ...support.docs].map((d) => del(d.ref)));

  // son live en cours
  await Promise.all(Object.keys(FORMAT_LABEL).map((f) => del(db.doc(`onAir/${f}-${uid}`))));

  // pseudo, Zembo Meet, compteurs
  const world = (await db.doc(`worldProfiles/${uid}`).get()).data() || {};
  await Promise.all([
    user.pseudo ? del(db.doc(`usernames/${user.pseudo}`)) : null,
    world.username ? del(db.doc(`worldUsernames/${world.username}`)) : null,
    del(db.doc(`worldProfiles/${uid}`)),
    del(db.doc(`modStrikes/${uid}`)),
    db.recursiveDelete(db.doc(`sanctions/${uid}`)).catch(() => {}),
    liveMod.forget(uid),
  ]);
  // l'historique de ses lives, et ses messages gardés dans ceux des autres (sauf les lives signalés)
  const sessions = await db.collection('liveSessions').where('uid', '==', uid).get();
  for (const d of sessions.docs) if (!d.data().reported) await db.recursiveDelete(d.ref);
  const said = await db.collectionGroup('log').where('uid', '==', uid).get().catch((err) => {
    console.warn('log', err.message);
    return { docs: [] };
  });
  await Promise.all(said.docs.filter((d) => !d.data().hold).map((d) => del(d.ref)));
  // la fiche et tout ce qu'elle contient (j'aime, enregistrements, avis…), puis la fiche publique
  await db.recursiveDelete(me);
  await del(db.doc(`profiles/${uid}`));
}

exports.accountDeleted = functionsV1
  .region(REGION)
  .runWith({ timeoutSeconds: 300, memory: '512MB' })
  .auth.user()
  .onDelete((user) => wipeAccount(user.uid));

// ── Blocage : users/{uid}/blocked/{bid} = uid a bloqué bid ──
// On prévient le compte bloqué en silence (users/{bid}/blockedBy/{uid}) pour que chacun ne voie plus l'autre,
// et on coupe les abonnements dans les deux sens (les compteurs suivent avec followRemoved).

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

// ── Live à deux (voir duo.js) ──
const duo = require('./duo').makeDuo({ svc: () => roomService(), withinRate, changed: () => publishLives() });
exports.liveDuo = onCall({ region: REGION, secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (req) => {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'Connecte-toi.');
  return duo.run(req.auth.uid, req.data);
});

// ── Modération des lives ──
const liveMod = require('./livemod').makeLiveMod({ notify, withinRate, kick: (room, uid) => kickFromRoom(room, uid, roomService()) });

/** Le créateur et ses modérateurs : rôles, permissions, commentaires, sourdines, exclusions, filtres (voir livemod.js) */
exports.liveMod = onCall({ region: REGION, secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Connecte-toi d’abord.');
  return liveMod.run(req.auth.uid, req.data);
});

/** L'hôte exclut quelqu'un de son live (lives/{salle}/bans/{uid}) : sortie immédiate, retour impossible jusqu'à la fin du live */
exports.liveBanned = onDocumentCreated({ ...on('lives/{room}/bans/{uid}'), secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (e) => {
  const at = parseRoom(e.params.room);
  // l'autre créateur d'un live à deux : le live à deux s'arrête aussi
  if (at?.format === 'live') await duo.end(at.owner, e.params.uid);
  await kickFromRoom(e.params.room, e.params.uid, roomService());
});

// ── Administration Zembo ──
// L'administrateur est reconnu à son adresse email (vérifiée : connexion Google ou email confirmé).
const ADMIN_EMAILS = ['lazoneclient@gmail.com'];
const isAdminReq = (req) =>
  !!req.auth && req.auth.token.email_verified === true && ADMIN_EMAILS.includes(String(req.auth.token.email || '').toLowerCase());
function needAdmin(req) {
  if (!isAdminReq(req)) throw new HttpsError('permission-denied', 'Réservé à l’administration Zembo.');
  return req.auth.uid;
}
const logAction = (by, action, extra) =>
  getFirestore().collection('modActions').add({ by, action, ...extra, createdAt: FieldValue.serverTimestamp() });

const SUSPENSION_MAX = 24 * 30;
const when = (ms) => new Date(ms).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });

/**
 * Historique des sanctions d'un compte (sanctions/{uid}/history) : lu par la personne et par l'administration, écrit ici seulement.
 * kind : warn (avertissement), live (interdit de live), ban (compte suspendu), content (contenu retiré), lift (sanction levée)
 */
async function sanction(uid, kind, reason, { until = 0, auto = false } = {}) {
  const ref = await getFirestore()
    .collection(`sanctions/${uid}/history`)
    .add({ kind, reason: String(reason || '').slice(0, 300), until: until ? Timestamp.fromMillis(until) : null, auto, at: FieldValue.serverTimestamp() });
  return ref.id;
}

/** Interdit de live pendant `hours` heures (0 : l'arrêt du live seulement), avec l'explication envoyée à la personne */
async function blockLive(uid, hours, reason, by) {
  const until = hours ? Date.now() + hours * 3_600_000 : 0;
  if (until) await getFirestore().doc(`sanctions/${uid}`).set({ liveBlockedUntil: Timestamp.fromMillis(until), reason }, { merge: true });
  await sanction(uid, 'live', reason, { until });
  await sendNotice(
    uid,
    'warning',
    until ? 'Tu ne peux plus lancer de live pour le moment' : 'Ton live a été arrêté',
    `Motif : ${reason}.${until ? ` Tu pourras de nouveau lancer un live le ${when(until)} (heure de Paris).` : ''} Tu peux contester cette décision dans Paramètres → Statut de mon compte.`,
    by,
  );
}

/** Ferme un live pour tout le monde */
async function endLive(room, by, reason) {
  const db = getFirestore();
  await willEnd(room, 'moderation');
  await db.doc(`lives/${room}`).set({ stopped: FieldValue.serverTimestamp(), stopReason: reason, stoppedBy: by }, { merge: true });
  await roomService().deleteRoom(room).catch(() => {});
  await db.doc(`onAir/${room}`).delete().catch(() => {});
}
/** Tous les lives en cours d'une personne */
async function endLivesOf(uid, by, reason) {
  const rooms = LIVE_FORMATS.map((f) => `${f}-${uid}`);
  const docs = await getFirestore().getAll(...rooms.map((r) => getFirestore().doc(`onAir/${r}`)));
  await Promise.all(docs.filter((d) => d.exists).map((d) => endLive(d.id, by, reason)));
}

/** Le compte peut de nouveau se connecter et lancer des lives */
async function liftAll(uid) {
  const db = getFirestore();
  await getAuth().updateUser(uid, { disabled: false });
  await db.doc(`users/${uid}`).set({ banned: false }, { merge: true });
  await db.doc(`sanctions/${uid}`).set({ banned: false, liveBlockedUntil: FieldValue.delete() }, { merge: true });
}

/** Zembo arrête un live : tout le monde est déconnecté, le live disparaît, l'hôte voit un message */
exports.adminStopLive = onCall({ region: REGION, secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (req) => {
  const uid = needAdmin(req);
  const room = String(req.data?.room ?? '');
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(room)) throw new HttpsError('invalid-argument', 'Nom de salle invalide.');
  const reason = String(req.data?.reason ?? '').slice(0, 200);
  // l'hôte ne peut pas relancer un live tout de suite (1 heure, sauf si l'administration en décide autrement)
  const hours = Math.min(SUSPENSION_MAX, Math.max(0, Number(req.data?.hours ?? 1) || 0));
  const owner = parseRoom(room)?.owner;
  if (owner) await blockLive(owner, hours, reason || 'Live arrêté par la modération', uid);
  await endLive(room, uid, reason);
  await logAction(uid, 'stop_live', { room, reason, hours });
  return { ok: true };
});

const { getAuth } = require('firebase-admin/auth');

/** Tableau de bord : les chiffres de Zembo */
exports.adminOverview = onCall({ region: REGION }, async (req) => {
  needAdmin(req);
  const db = getFirestore();
  const count = async (q) => (await q.count().get()).data().count;
  const week = Date.now() - 7 * 86400_000;
  let accounts = 0;
  let active7 = 0;
  let new7 = 0;
  let disabled = 0;
  let token;
  do {
    const r = await getAuth().listUsers(1000, token);
    for (const u of r.users) {
      accounts += 1;
      if (u.disabled) disabled += 1;
      const last = Date.parse(u.metadata.lastRefreshTime || u.metadata.lastSignInTime || '') || 0;
      if (last > week) active7 += 1;
      if ((Date.parse(u.metadata.creationTime) || 0) > week) new7 += 1;
    }
    token = r.pageToken;
  } while (token);
  const [profiles, posts, openReports, lives] = await Promise.all([
    count(db.collection('users')),
    count(db.collection('posts')),
    count(db.collection('reports').where('status', '==', 'open')),
    count(db.collection('onAir')),
  ]);
  const withPush = (await db.collection('users').select('pushTokens').get()).docs.filter((d) => (d.data().pushTokens || []).length > 0).length;
  return { accounts, active7, new7, disabled, profiles, posts, openReports, lives, withPush };
});

/** Tous les comptes (du plus récent au plus ancien), avec leur fiche Zembo */
exports.adminUsers = onCall({ region: REGION }, async (req) => {
  needAdmin(req);
  const db = getFirestore();
  const all = [];
  let token;
  do {
    const r = await getAuth().listUsers(1000, token);
    all.push(...r.users);
    token = r.pageToken;
  } while (token && all.length < 5000);
  const docs = all.length ? await db.getAll(...all.map((u) => db.doc(`users/${u.uid}`))) : [];
  const fiche = new Map(docs.map((d) => [d.id, d.exists ? d.data() : null]));
  return all
    .map((u) => {
      const f = fiche.get(u.uid) || {};
      return {
        uid: u.uid,
        email: u.email || '',
        pseudo: f.pseudo || '',
        name: [f.prenom, f.nom].filter(Boolean).join(' ') || u.displayName || '',
        pays: f.pays || '',
        telephone: f.telephone || u.phoneNumber || '',
        provider: (u.providerData[0] && u.providerData[0].providerId) || 'password',
        created: Date.parse(u.metadata.creationTime) || 0,
        lastSeen: Date.parse(u.metadata.lastRefreshTime || u.metadata.lastSignInTime || '') || 0,
        disabled: !!u.disabled,
        push: (f.pushTokens || []).length > 0,
        warnings: f.warnings || 0,
      };
    })
    .sort((a, b) => b.created - a.created);
});

/** Un message de Zembo dans l'app (avertissement ou simple message), et une notification */
async function sendNotice(uid, kind, title, text, by) {
  await getFirestore()
    .collection(`users/${uid}/notices`)
    .add({ kind, title, text, read: false, by, createdAt: FieldValue.serverTimestamp() });
  await notify([uid], { title, body: text.slice(0, 140), data: { kind: 'notice' } });
}

/** Un contenu retiré par la modération : la personne sait lequel et pourquoi */
async function removed(uid, what, why, by) {
  const reason = why || 'Contenu contraire aux règles de la communauté';
  await sanction(uid, 'content', `Zembo a retiré ${what}. ${reason}`);
  await sendNotice(uid, 'warning', 'Contenu retiré', `La modération Zembo a retiré ${what}. Motif : ${reason}. Tu peux contester dans Paramètres → Statut de mon compte.`, by);
}

/** Une personne conteste une de ses sanctions, une seule fois par sanction ; la demande arrive dans Administration → Aide */
exports.appealSanction = onCall({ region: REGION }, async (req) => {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connecte-toi d’abord.');
  const id = String(req.data?.id ?? '');
  const text = String(req.data?.text ?? '').trim().slice(0, 1000);
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw new HttpsError('invalid-argument', 'Sanction inconnue.');
  if (text.length < 10) throw new HttpsError('invalid-argument', 'Explique en quelques mots pourquoi tu contestes.');
  const db = getFirestore();
  const ref = db.doc(`sanctions/${uid}/history/${id}`);
  const me = (await db.doc(`users/${uid}`).get()).data() || {};
  await db.runTransaction(async (tx) => {
    const s = (await tx.get(ref)).data();
    if (!s || s.kind === 'lift') throw new HttpsError('not-found', 'Sanction introuvable.');
    if (s.appeal) throw new HttpsError('already-exists', 'Tu as déjà contesté cette décision.');
    tx.update(ref, { appeal: { text, status: 'open', at: FieldValue.serverTimestamp() } });
    tx.set(db.collection('support').doc(), {
      uid,
      pseudo: me.pseudo || '',
      email: me.email || '',
      topic: 'appeal',
      text,
      sanctionId: id,
      sanctionText: s.reason || '',
      platform: 'app',
      source: 'app',
      status: 'open',
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { ok: true };
});

/** Actions de l'administration (avertir, suspendre, supprimer un contenu, annoncer…) */
exports.adminAction = onCall({ region: REGION, secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (req) => {
  const by = needAdmin(req);
  const a = req.data || {};
  const db = getFirestore();
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const uid = str(a.uid, 128);
  const text = str(a.text, 1000);
  const title = str(a.title, 80);
  const needUid = () => {
    if (!uid) throw new HttpsError('invalid-argument', 'Compte manquant.');
  };
  switch (a.action) {
    case 'warn': {
      needUid();
      await sendNotice(uid, 'warning', title || 'Avertissement de la modération', text || 'Ton comportement ne respecte pas les règles de la communauté Zembo.', by);
      await db.doc(`users/${uid}`).set({ warnings: FieldValue.increment(1) }, { merge: true });
      await sanction(uid, 'warn', text || 'Comportement contraire aux règles de la communauté');
      break;
    }
    case 'liveBlock': {
      // interdit de live, avec ou sans live en cours : de 1 heure à 30 jours
      needUid();
      if (uid === by) throw new HttpsError('invalid-argument', 'Tu ne peux pas te suspendre toi-même.');
      const hours = Math.min(SUSPENSION_MAX, Math.max(1, Number(a.hours) || 24));
      const why = text || 'Live contraire aux règles de la communauté';
      await blockLive(uid, hours, why, by);
      await endLivesOf(uid, by, why);
      break;
    }
    case 'liveUnblock': {
      needUid();
      await db.doc(`sanctions/${uid}`).set({ liveBlockedUntil: FieldValue.delete() }, { merge: true });
      await sanction(uid, 'lift', text || 'Tu peux de nouveau lancer des lives');
      await sendNotice(uid, 'message', 'Tu peux de nouveau lancer des lives', text || 'La modération Zembo a levé ta suspension.', by);
      break;
    }
    case 'appeal': {
      // réponse à une contestation : acceptée, la sanction est levée
      needUid();
      const ref = db.doc(`sanctions/${uid}/history/${str(a.sanctionId, 60) || '-'}`);
      const s = (await ref.get()).data();
      if (!s?.appeal) throw new HttpsError('not-found', 'Contestation introuvable.');
      if (s.appeal.status !== 'open') throw new HttpsError('failed-precondition', 'Cette contestation a déjà reçu une réponse.');
      const yes = a.accept === true;
      if (yes && s.kind === 'ban') await liftAll(uid);
      if (yes && s.kind === 'live') await db.doc(`sanctions/${uid}`).set({ liveBlockedUntil: FieldValue.delete() }, { merge: true });
      if (yes && s.kind === 'warn') await db.doc(`users/${uid}`).set({ warnings: FieldValue.increment(-1) }, { merge: true });
      await ref.update({ 'appeal.status': yes ? 'accepted' : 'refused', 'appeal.answer': text, 'appeal.answeredAt': FieldValue.serverTimestamp() });
      await sendNotice(
        uid,
        'message',
        yes ? 'Ta contestation est acceptée' : 'Ta contestation a été examinée',
        text || (yes ? 'Après vérification, la sanction est retirée. Merci pour ta patience.' : 'Après vérification, la décision est maintenue.'),
        by,
      );
      break;
    }
    case 'deleteAccount': {
      // demande de suppression reçue par le site : l'email doit être celui du compte
      needUid();
      const u = await getAuth().getUser(uid).catch(() => null);
      if (!u) throw new HttpsError('not-found', 'Compte introuvable (déjà supprimé ?).');
      const email = str(a.email, 120).toLowerCase();
      if (!email || (u.email || '').toLowerCase() !== email) throw new HttpsError('failed-precondition', 'L’email de la demande ne correspond pas à celui du compte.');
      await getAuth().deleteUser(uid); // accountDeleted efface ensuite toutes ses données
      break;
    }
    case 'message': {
      needUid();
      if (!text) throw new HttpsError('invalid-argument', 'Message vide.');
      await sendNotice(uid, 'message', title || 'Message de Zembo', text, by);
      break;
    }
    case 'push': {
      // notification sur les téléphones : à une personne, à un pays, ou à tout le monde
      if (!text) throw new HttpsError('invalid-argument', 'Message vide.');
      const msg = { title: title || 'Zembo', body: text, data: { kind: 'notice' } };
      let targets;
      if (uid) targets = [uid];
      else {
        const country = str(a.country, 60);
        const q = country ? db.collection('users').where('pays', '==', country) : db.collection('users');
        targets = (await q.select('pushTokens').get()).docs.filter((d) => (d.data().pushTokens || []).length).map((d) => d.id);
      }
      const r = await notify(targets, msg);
      await logAction(by, 'push', { uid, title: msg.title, text: text.slice(0, 200), country: str(a.country, 60), people: r.people, phones: r.phones });
      return { ok: true, people: r.people, phones: r.phones };
    }
    case 'broadcast': {
      // message pour tout le monde : affiché dans l'app (annonces) et, si demandé, en notification
      if (!text) throw new HttpsError('invalid-argument', 'Message vide.');
      await db.collection('announcements').add({ title: title || 'Zembo', text, by, createdAt: FieldValue.serverTimestamp() });
      if (a.push) {
        const all = (await db.collection('users').select('pushTokens').get()).docs.filter((d) => (d.data().pushTokens || []).length).map((d) => d.id);
        await notify(all, { title: title || 'Zembo', body: text.slice(0, 140), data: { kind: 'notice' } });
      }
      break;
    }
    case 'ban': {
      // suspension : le compte ne peut plus se connecter, ses sessions sont coupées, ses lives arrêtés
      needUid();
      if (uid === by) throw new HttpsError('invalid-argument', 'Tu ne peux pas suspendre ton propre compte.');
      await getAuth().updateUser(uid, { disabled: true });
      await getAuth().revokeRefreshTokens(uid);
      // lu par les règles de la base : le compte ne peut plus rien écrire, même avec un accès encore valable
      await db.doc(`sanctions/${uid}`).set({ banned: true, reason: text }, { merge: true });
      await db.doc(`users/${uid}`).set({ banned: true, bannedAt: FieldValue.serverTimestamp(), banReason: text }, { merge: true });
      await sanction(uid, 'ban', text || 'Compte contraire aux règles de la communauté');
      await endLivesOf(uid, by, text);
      break;
    }
    case 'unban': {
      needUid();
      await liftAll(uid);
      await sanction(uid, 'lift', text || 'Ton compte est réactivé');
      break;
    }
    case 'deletePost': {
      const postId = str(a.postId, 200);
      if (!postId) throw new HttpsError('invalid-argument', 'Publication manquante.');
      const owner = (await db.doc(`posts/${postId}`).get()).data()?.uid;
      await db.doc(`posts/${postId}`).delete();
      if (owner) await removed(owner, 'une de tes publications', text, by);
      break;
    }
    case 'deleteComment': {
      const postId = str(a.postId, 200);
      const cid = str(a.cid, 200);
      if (!postId || !cid) throw new HttpsError('invalid-argument', 'Commentaire manquant.');
      const author = (await db.doc(`posts/${postId}/comments/${cid}`).get()).data()?.uid;
      await db.doc(`posts/${postId}/comments/${cid}`).delete();
      if (author) await removed(author, 'un de tes commentaires', text, by);
      break;
    }
    case 'resolve': {
      const id = str(a.reportId, 200);
      if (!id) throw new HttpsError('invalid-argument', 'Signalement manquant.');
      await db.doc(`reports/${id}`).update({ status: 'resolved', decision: str(a.decision, 60) || 'classé', resolvedBy: by, resolvedAt: FieldValue.serverTimestamp() });
      break;
    }
    default:
      throw new HttpsError('invalid-argument', 'Action inconnue.');
  }
  await logAction(by, a.action, { uid, title, text: text.slice(0, 200), postId: a.postId || '', reportId: a.reportId || '' });
  return { ok: true };
});

exports.blockAdded = onDocumentCreated({ ...on('users/{uid}/blocked/{bid}'), secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (e) => {
  const { uid, bid } = e.params;
  const db = getFirestore();
  // chacun sort tout de suite du live de l'autre
  await duo.end(uid, bid);
  // bloqué : il n'est plus modérateur de l'autre
  await Promise.all([liveMod.removeRole(uid, bid), liveMod.removeRole(bid, uid)]);
  await Promise.all([kickFromLives(uid, bid), kickFromLives(bid, uid)]);
  await Promise.all([
    db.doc(`users/${bid}/blockedBy/${uid}`).set({ createdAt: FieldValue.serverTimestamp() }),
    db.doc(`users/${uid}/followers/${bid}`).delete(),
    db.doc(`users/${bid}/following/${uid}`).delete(),
    db.doc(`users/${bid}/followers/${uid}`).delete(),
    db.doc(`users/${uid}/following/${bid}`).delete(),
    // Zembo Meet : plus de Hellos entre eux, la connexion et la conversation se ferment
    db.doc(`worldHellos/${uid}_${bid}`).delete(),
    db.doc(`worldHellos/${bid}_${uid}`).delete(),
    db
      .doc(`worldMatches/${pairOf(uid, bid)}`)
      .update({ state: 'blocked' })
      .catch(() => {}),
  ]);
});
exports.blockRemoved = onDocumentDeleted(on('users/{uid}/blocked/{bid}'), (e) =>
  getFirestore().doc(`users/${e.params.bid}/blockedBy/${e.params.uid}`).delete(),
);

// ── Zembo Meet ──
// Hello → Hello mutuel (worldMatches/{paire}, créé ici) → les deux sont prêts → rencontre vidéo 60 s (livekitToken)
// → chacun décide → connexion (state 'connected') → conversation (worldMatches/{paire}/messages).
// Les téléphones ne peuvent pas créer de Hello mutuel ni changer l'état d'une connexion : c'est le serveur.

const pairOf = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
const meetName = async (uid) => {
  const d = await getFirestore().doc(`worldProfiles/${uid}`).get();
  return (d.exists && d.data().username) || 'quelqu’un';
};
const READY_MS = 90_000;
const msOf = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : 0);

exports.worldHelloAdded = onDocumentCreated(on('worldHellos/{id}'), async (e) => {
  const h = e.data?.data() || {};
  const { from, to } = h;
  if (!from || !to) return;
  const db = getFirestore();
  // anti-spam : 60 Hellos par jour au plus
  if (!(await withinRate(`${from}_hello`, 60, 86400))) {
    await e.data.ref.delete();
    return;
  }
  const reverse = await db.doc(`worldHellos/${to}_${from}`).get();
  const name = await meetName(from);
  if (!reverse.exists) {
    // une seule alerte par personne et par jour pour un même expéditeur
    if (await withinRate(`${from}_${to}_hellonotif`, 1, 86400)) {
      await addActivity(to, { kind: 'hello', from, pseudo: name, text: 't’a envoyé un Hello sur Zembo Meet 👋' });
      await notify([to], { title: '👋 Nouveau Hello', body: `@${name} t’a envoyé un Hello sur Zembo Meet`, data: { kind: 'meet', tab: 'hellos', from } });
    }
    return;
  }
  // Hello mutuel
  const ref = db.doc(`worldMatches/${pairOf(from, to)}`);
  const created = await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false;
    tx.set(ref, { users: [from, to].sort(), state: 'mutual', createdAt: FieldValue.serverTimestamp() });
    return true;
  });
  if (!created) return;
  const other = await meetName(to);
  await Promise.all([
    addActivity(to, { kind: 'hello', from, pseudo: name, text: 'et toi vous êtes dit Hello 🎉 Lancez votre rencontre !' }),
    addActivity(from, { kind: 'hello', from: to, pseudo: other, text: 'et toi vous êtes dit Hello 🎉 Lancez votre rencontre !' }),
    notify([to], { title: '🎉 Hello mutuel !', body: `@${name} et toi vous êtes dit Hello. Lancez votre rencontre de 60 secondes.`, data: { kind: 'meet', tab: 'hellos' } }),
    notify([from], { title: '🎉 Hello mutuel !', body: `@${other} et toi vous êtes dit Hello. Lancez votre rencontre de 60 secondes.`, data: { kind: 'meet', tab: 'hellos' } }),
  ]);
});

exports.worldMatchUpdated = onDocumentUpdated(on('worldMatches/{id}'), async (e) => {
  const before = e.data.before.data() || {};
  const after = e.data.after.data() || {};
  const users = after.users || [];
  if (users.length !== 2 || after.state !== 'mutual') return;
  const ref = e.data.after.ref;

  // les deux ont décidé : connexion si les deux disent Connecter
  const d = after.decisions || {};
  if (d[users[0]] && d[users[1]]) {
    const yes = d[users[0]] === 'connect' && d[users[1]] === 'connect';
    await ref.update({ state: yes ? 'connected' : 'over', ...(yes ? { connectedAt: FieldValue.serverTimestamp() } : {}), ready: FieldValue.delete() });
    if (yes) {
      const [a, b] = await Promise.all(users.map(meetName));
      await Promise.all([
        notify([users[0]], { title: '❤️ Connexion mutuelle', body: `@${b} et toi pouvez maintenant discuter.`, data: { kind: 'meet', tab: 'messages' } }),
        notify([users[1]], { title: '❤️ Connexion mutuelle', body: `@${a} et toi pouvez maintenant discuter.`, data: { kind: 'meet', tab: 'messages' } }),
      ]);
    }
    return;
  }

  // quelqu'un vient d'appuyer sur « Lancer la rencontre » : on prévient l'autre s'il n'est pas déjà là
  const rb = before.ready || {};
  const ra = after.ready || {};
  for (const u of users) {
    const other = users.find((x) => x !== u);
    const fresh = msOf(ra[u]) && !msOf(rb[u]);
    const otherHere = Date.now() - msOf(ra[other]) < READY_MS;
    if (fresh && !otherHere && (await withinRate(`${u}_${other}_meetcall`, 1, 300))) {
      const name = await meetName(u);
      await notify([other], { title: `📸 @${name} t’attend`, body: 'Votre rencontre de 60 secondes peut commencer maintenant.', data: { kind: 'meet', tab: 'hellos' } });
    }
  }
});

exports.worldMessageAdded = onDocumentCreated(on('worldMatches/{id}/messages/{mid}'), async (e) => {
  const m = e.data?.data() || {};
  if (!m.from) return;
  // anti-spam : 30 messages par minute au plus
  if (!(await withinRate(`${m.from}_meetmsg`, 30, 60))) {
    await e.data.ref.delete();
    return;
  }
  const clean = await filterField(e.data.ref, 'text', { ...m, uid: m.from }, 'Message Zembo Meet');
  const ref = getFirestore().doc(`worldMatches/${e.params.id}`);
  const match = (await ref.get()).data() || {};
  await ref.update({ last: { from: m.from, text: clean.slice(0, 120), at: FieldValue.serverTimestamp() } }).catch(() => {});
  const to = (match.users || []).find((u) => u !== m.from);
  if (to) {
    const name = await meetName(m.from);
    await notify([to], { title: `@${name}`, body: clean.slice(0, 120), data: { kind: 'meet', tab: 'messages', from: m.from } });
  }
});

// textes du profil Meet repassés au filtre (au cas où l'app serait modifiée)
exports.worldProfileWritten = onDocumentWritten(on('worldProfiles/{uid}'), async (e) => {
  const after = e.data?.after;
  if (!after || !after.exists) return;
  const d = { ...after.data(), uid: e.params.uid };
  const prev = e.data.before?.exists ? e.data.before.data() : {};
  const FIELDS = ['bio', 'answerSunday', 'answerRedFlag', 'answerEscape', 'city'];
  // simple signe de présence (activeAt) : rien à revérifier
  if (FIELDS.every((f) => prev[f] === d[f])) return;
  for (const f of FIELDS) {
    if (d[f]) d[f] = await filterField(after.ref, f, { ...d, filtered: 0 }, 'Profil Zembo Meet');
  }
});

// profil Meet supprimé (« Quitter Zembo Meet » ou suppression du compte) : Hellos, connexions, messages et photos aussi
exports.worldProfileRemoved = onDocumentDeleted({ ...on('worldProfiles/{uid}'), timeoutSeconds: 300 }, async (e) => {
  const uid = e.params.uid;
  const db = getFirestore();
  const [sent, got, matches] = await Promise.all([
    db.collection('worldHellos').where('from', '==', uid).get(),
    db.collection('worldHellos').where('to', '==', uid).get(),
    db.collection('worldMatches').where('users', 'array-contains', uid).get(),
  ]);
  await Promise.all([...sent.docs, ...got.docs].map((d) => d.ref.delete().catch(() => {})));
  for (const m of matches.docs) await db.recursiveDelete(m.ref).catch((err) => console.warn('match', err.message));
  await db.recursiveDelete(db.collection(`users/${uid}/meetPassed`)).catch(() => {});
  await getStorage()
    .bucket()
    .deleteFiles({ prefix: `world/${uid}/` })
    .catch((err) => console.warn('storage', err.message));
});

// ── Lives abandonnés ──
// L'hôte a quitté sans terminer (app fermée de force, téléphone éteint, plus de réseau) : son live ne donne plus
// signe de vie (aliveAt toutes les 15 s). Au bout de 5 minutes on le retire, ce qui ferme aussi sa salle LiveKit —
// sauf si l'hôte est encore dans sa salle vidéo : il est là, seul son signal s'est perdu.
const { onSchedule } = require('firebase-functions/v2/scheduler');
// un live sans signe de son hôte depuis 5 min (coupure, batterie, app fermée) est terminé pour tout le monde ; vérifié chaque minute
exports.cleanStaleLives = onSchedule(
  { schedule: 'every 1 minutes', region: REGION, timeoutSeconds: 120, secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] },
  async () => {
    const db = getFirestore();
    const limit = Date.now() - 5 * 60_000;
    const airs = await db.collection('onAir').limit(500).get();
    const svc = roomService();
    const sweep = new Date().getMinutes() % 5 === 0;
    let removed = 0;
    let kept = 0;
    await Promise.all(
      airs.docs.map(async (d) => {
        const stale = (d.get('aliveAt')?.toMillis() || 0) < limit;
        if (!stale && !sweep) return;
        const people = await svc.listParticipants(d.id).catch(() => null);
        if (stale) {
          // son signal n'arrive plus, mais l'hôte est encore dans la salle vidéo : il est là, on garde le live
          // (sinon on couperait la vidéo de tout le monde pendant qu'il joue)
          if (people?.some((p) => p.identity === d.get('uid'))) {
            kept += 1;
            await d.ref.update({ aliveAt: FieldValue.serverTimestamp() }).catch(() => {});
          } else {
            removed += 1;
            await willEnd(d.id, 'lost');
            await d.ref.delete().catch(() => {});
            // l'hôte n'a pas pu revenir (batterie, réseau) : il le sait en rouvrant son téléphone
            await notify([d.get('uid')], {
              title: 'Ton live s’est arrêté',
              body: 'Ta connexion a été coupée plus de 5 minutes, alors ton live s’est arrêté. Tu peux en relancer un quand tu veux.',
              data: { kind: 'live-lost' },
            }).catch((err) => console.warn('live perdu', err.message));
            return;
          }
        }
        if (sweep && people) await tidyRoom(d.id, people, svc);
      }),
    );
    await publishLives();
    if (removed || kept) console.info('lives sans signal', { retirés: removed, gardés_hôte_en_vidéo: kept });
  },
);

/** Toutes les 5 minutes : les spectateurs fantômes (app fermée brutalement) ne comptent plus, les exclus ne reviennent pas */
async function tidyRoom(room, people, svc) {
  const db = getFirestore();
  const here = new Set(people.map((p) => p.identity));
  const [viewers, bans, asks] = await Promise.all([
    db.collection(`onAir/${room}/viewers`).get(),
    db.collection(`lives/${room}/bans`).get(),
    db.collection(`lives/${room}/requests`).where('createdAt', '<=', Timestamp.fromMillis(Date.now() - ASK_MIN * 60_000)).limit(200).get(),
  ]);
  const old = Date.now() - 90_000;
  const ghosts = viewers.docs.filter((v) => !here.has(v.id) && (v.get('createdAt')?.toMillis() || 0) < old);
  await Promise.all([
    ...ghosts.map((v) => v.ref.delete().catch(() => {})),
    ...asks.docs.map((a) => a.ref.delete().catch(() => {})), // sans réponse depuis trop longtemps
    ...bans.docs.filter((b) => here.has(b.id)).map((b) => kickFromRoom(room, b.id, svc)),
  ]);
  await recountViewers(room, 0);
}

// ── Erreurs des téléphones ──
// clientErrors/{empreinte} : une ligne par erreur différente, avec le nombre de fois. Ni compte, ni message privé.
exports.clientError = onCall({ region: REGION, maxInstances: 5 }, async (req) => {
  const d = req.data || {};
  const who = req.auth?.uid || `ip_${require('crypto').createHash('sha256').update(String(req.rawRequest?.ip || '')).digest('hex').slice(0, 20)}`;
  if (!(await withinRate(`${who}_error`, 20, 3600))) return { ok: false };
  const where = cleanError(d.where, 60) || 'inconnu';
  const message = cleanError(d.message, 300) || 'Erreur sans message';
  const stack = cleanError(d.stack, 2000);
  const id = require('crypto').createHash('sha1').update(`${where}|${message.replace(/\d+/g, '#')}`).digest('hex').slice(0, 24);
  await getFirestore().doc(`clientErrors/${id}`).set(
    {
      where,
      message,
      stack,
      fatal: d.fatal === true,
      platform: cleanError(d.platform, 40),
      version: cleanError(d.version, 60),
      count: FieldValue.increment(1),
      lastAt: FieldValue.serverTimestamp(),
      expireAt: new Date(Date.now() + 60 * 86_400_000),
    },
    { merge: true },
  );
  return { ok: true };
});

// ── Invitations dans un live ──
// invites/{id} : quelqu'un dans un live invite une personne qu'il suit (« viens t'asseoir à ma table », « viens jouer »).
// On prévient la personne (bandeau dans l'app + notification), puis l'invitation est effacée.
const INVITE_TEXT = {
  table: 'à s’asseoir à sa Zembo Table',
  lettres: 'à jouer à Lettres d’Or',
  motdor: 'à jouer à Mot d’Or',
  champions: 'au Défi des Champions',
  slam: 'à son Mic d’Or Thérapie',
  openmic: 'à son Micro Ouvert',
  karaoke: 'à son Karaoké Live',
  live: 'à son live',
};
const SHARE_TEXT = { table: 'Zembo Table', lettres: 'Lettres d’Or', motdor: 'Mot d’Or', champions: 'Le Défi des Champions', slam: 'Mic d’Or Thérapie', openmic: 'Micro Ouvert', karaoke: 'Karaoké Live', live: 'un live' };
exports.inviteAdded = onDocumentCreated(on('invites/{id}'), async (e) => {
  const v = e.data?.data() || {};
  const ref = e.data?.ref;
  if (!v.from || !v.to || !v.room) return ref?.delete();
  // anti-spam : 20 invitations par heure, et une seule par personne et par live
  const okRate = await withinRate(`${v.from}_invite`, 20, 3600);
  const okPair = await withinRate(`${v.from}_${v.to}_${v.room}_invite`, 1, 3600);
  if (okRate && okPair) {
    const db = getFirestore();
    const [live, blockA, blockB] = await db.getAll(db.doc(`onAir/${v.room}`), db.doc(`users/${v.to}/blocked/${v.from}`), db.doc(`users/${v.from}/blocked/${v.to}`));
    if (live.exists && !blockA.exists && !blockB.exists) {
      const name = await pseudoOf(v.from);
      const format = String(live.data().format || '');
      const host = String(live.data().uid || '');
      // un spectateur partage le live de quelqu'un d'autre (bouton « Partager » du live)
      const shared = host && host !== v.from;
      const hostName = shared ? String(live.data().pseudo || '') || (await pseudoOf(host)) : '';
      await addActivity(v.to, {
        kind: 'invite',
        from: v.from,
        pseudo: name,
        text: shared ? `t’a partagé le live de @${hostName}` : `t’invite ${INVITE_TEXT[format] || 'à son live'}`,
        room: v.room,
      });
      await notify([v.to], {
        title: shared ? `📩 @${name} te partage un live` : `📩 @${name} t’invite`,
        body: shared
          ? `Regarde le live de @${hostName} : ${SHARE_TEXT[format] || 'un live Zembo'}. Touche pour le rejoindre !`
          : `@${name} t’invite ${INVITE_TEXT[format] || 'à son live'}. Touche pour rejoindre !`,
        data: { kind: 'live', room: v.room, from: v.from },
      });
    }
  }
  await ref.delete().catch(() => {});
});

// ── Messages privés ──
// chats/{a_b}/messages/{id} : écrit par l'expéditeur (les règles vérifient qu'il a le droit d'écrire).
// Ici : filtre d'insultes, anti-spam, la liste des conversations des deux personnes (users/{uid}/chats/{a_b}),
// et la notification au destinataire.
// Un message peut porter une carte de partage (champ share : vidéo ou live, vérifiée par les règles) :
// le filtre et l'aperçu de la conversation ne regardent que le texte (« 🎬 Une vidéo de @x » ou le mot ajouté).
exports.chatMessageAdded = onDocumentCreated(on('chats/{cid}/messages/{mid}'), async (e) => {
  const m = e.data?.data() || {};
  const members = String(e.params.cid).split('_');
  if (!m.from || members.length !== 2 || !members.includes(m.from)) return e.data?.ref.delete();
  // anti-spam : 30 messages par minute au plus
  if (!(await withinRate(`${m.from}_dm`, 30, 60))) return e.data.ref.delete();
  const to = members.find((u) => u !== m.from);
  const clean = await filterField(e.data.ref, 'text', { ...m, uid: m.from }, 'Message privé');
  const db = getFirestore();
  const at = FieldValue.serverTimestamp();
  const last = clean.slice(0, 140);
  await Promise.all([
    db.doc(`users/${m.from}/chats/${e.params.cid}`).set({ with: to, last, lastFrom: m.from, at, iWrote: true }, { merge: true }),
    db.doc(`users/${to}/chats/${e.params.cid}`).set({ with: m.from, last, lastFrom: m.from, at, unread: FieldValue.increment(1) }, { merge: true }),
  ]).catch((err) => console.warn('chats', err.message));
  const name = await pseudoOf(m.from);
  await notify([to], { title: `💬 @${name}`, body: last, data: { kind: 'dm', from: m.from } });
});

// ── Recherche de membres (Explorer, loupe de l'accueil) ──
// Pour chaque membre, profiles/{uid}.search contient le début de chaque mot de son prénom, de son nom et de son pseudo
// (sans accents, en minuscules) : taper « yv », « kou » ou « yves_k » le retrouve.
// Calculé ici à partir de la fiche privée users/{uid} : personne ne peut tricher sur ses mots de recherche.
const SEARCH_V = 1;
const normSearch = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
function searchKeys(u) {
  const words = new Set();
  const add = (s) =>
    normSearch(s)
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .forEach((w) => words.add(w));
  add(u.prenom);
  add(u.nom);
  add(u.pseudo);
  const pseudo = normSearch(u.pseudo).replace(/[^a-z0-9._]/g, '');
  if (pseudo) words.add(pseudo);
  // le prénom et le nom collés (« yveskouassi »)
  const full = normSearch(`${u.prenom || ''}${u.nom || ''}`).replace(/[^a-z0-9]/g, '');
  if (full) words.add(full);
  const keys = new Set();
  for (const w of words) for (let i = 1; i <= Math.min(w.length, 20); i++) keys.add(w.slice(0, i));
  return [...keys].slice(0, 300);
}
async function indexMember(uid, u) {
  const db = getFirestore();
  if (!u) {
    const s = await db.doc(`users/${uid}`).get();
    if (!s.exists) return;
    u = s.data();
  }
  const ref = db.doc(`profiles/${uid}`);
  const cur = (await ref.get()).data() || {};
  const name = `${u.prenom || ''} ${u.nom || ''}`.trim().slice(0, 60);
  const keys = u.banned ? [] : searchKeys(u);
  const same = cur.searchV === SEARCH_V && cur.pseudo === (u.pseudo || '') && Array.isArray(cur.search) && cur.search.join(',') === keys.join(',');
  if (same) return;
  await ref.set({ search: keys, searchV: SEARCH_V, pseudo: u.pseudo || '', ...(cur.name ? {} : { name }) }, { merge: true });
}
/** Inscription, changement de prénom / nom : la recherche suit */
exports.userIndexed = onDocumentWritten(on('users/{uid}'), async (e) => {
  const after = e.data?.after?.data();
  if (!after) return;
  const before = e.data?.before?.data() || {};
  if (e.data?.before?.exists && ['prenom', 'nom', 'pseudo', 'banned'].every((k) => before[k] === after[k])) return;
  await indexMember(e.params.uid, after);
});
/** L'app demande à être trouvable (membres inscrits avant la recherche) */
exports.indexMe = onCall({ region: REGION }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Connecte-toi.');
  await indexMember(req.auth.uid);
  return { ok: true };
});
/** Rattrapage chaque nuit : les membres qui ne sont pas encore dans la recherche */
exports.indexMembers = onSchedule({ schedule: 'every day 04:00', timeZone: 'Europe/Paris', region: REGION, timeoutSeconds: 540 }, async () => {
  const db = getFirestore();
  const users = await db.collection('users').select('prenom', 'nom', 'pseudo', 'banned').limit(5000).get();
  for (const d of users.docs) {
    const p = await db.doc(`profiles/${d.id}`).get();
    if (p.data()?.searchV === SEARCH_V) continue;
    await indexMember(d.id, d.data()).catch(() => {});
  }
});

// ── Le Défi des Champions : la voix du narrateur ──
// narrate : transforme une réplique (annonce, question, nom d'un candidat…) en voix naturelle (Azure Speech, voix
// neuronales françaises) et la garde dans Storage (tts/<empreinte>.mp3). Chaque phrase n'est fabriquée qu'une fois :
// tous les téléphones du live téléchargent le même fichier. La clé Azure est un secret Firebase, jamais dans l'app.
const AZURE_SPEECH_KEY = defineSecret('AZURE_SPEECH_KEY');
const AZURE_SPEECH_REGION = 'francecentral';
const NARRATOR_VOICES = {
  // d'abord les voix « HD » d'Azure (les plus humaines), si la région les propose ; sinon les voix « multilingues »,
  // puis Denise / Henri
  deena: ['fr-FR-Vivienne:DragonHDLatestNeural', 'fr-FR-VivienneMultilingualNeural', 'fr-FR-DeniseNeural'],
  yves: ['fr-FR-Remy:DragonHDLatestNeural', 'fr-FR-RemyMultilingualNeural', 'fr-FR-HenriNeural'],
};
/** vitesse de base des phrases du narrateur (annonces, bravos…) : un peu plus vif que la voix d'origine */
const NARRATOR_RATE = 14;
const xmlEscape = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// `trim` : sans le blanc qu'Azure ajoute au début et à la fin (près d'une seconde) : la phrase suivante s'enchaîne,
// et la durée mesurée est celle de la voix. Si la voix refuse ce réglage, on refait sans.
async function azureTts(text, voice, rate = NARRATOR_RATE, trim = true) {
  const r = `${rate >= 0 ? '+' : ''}${rate}%`;
  const silence = trim ? '<mstts:silence type="Leading-exact" value="0ms"/><mstts:silence type="Tailing-exact" value="150ms"/>' : '';
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" xml:lang="fr-FR"><voice name="${voice}">${silence}<prosody rate="${r}">${xmlEscape(text)}</prosody></voice></speak>`;
  const res = await fetch(`https://${AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': AZURE_SPEECH_KEY.value(),
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'zembo-narrator',
    },
    body: ssml,
  });
  if (!res.ok) {
    if (trim && res.status === 400) return azureTts(text, voice, rate, false);
    throw new Error(`Azure ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

exports.narrate = onCall({ region: 'europe-west1', secrets: [AZURE_SPEECH_KEY], memory: '256MiB', concurrency: 40 }, async (req) => {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'Connecte-toi.');
  const text = String(req.data?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  const who = req.data?.voice === 'yves' ? 'yves' : 'deena';
  // lecture d'une question : la voix doit durer autant que le texte qui s'affiche (mots par seconde)
  const wps = Math.min(4, Math.max(1.5, Number(req.data?.wps) || 0)) || 0;
  if (!text) throw new HttpsError('invalid-argument', 'Texte vide.');
  const crypto = require('node:crypto');
  const { randomUUID } = crypto;
  const voices = NARRATOR_VOICES[who];
  const hash = crypto.createHash('sha1').update(`v3|${who}|${wps ? `${wps}|` : ''}${text}`).digest('hex');
  const bucket = getStorage().bucket();
  const file = bucket.file(`tts/${hash}.mp3`);
  const url = (token) =>
    `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(file.name)}?alt=media&token=${token}`;
  // déjà fabriquée : on renvoie l'adresse
  try {
    const [meta] = await file.getMetadata();
    const token = meta.metadata?.firebaseStorageDownloadTokens?.split(',')[0];
    if (token) return { url: url(token), cached: true };
  } catch {
    // pas encore là
  }
  let audio = null;
  let voice = null;
  for (const v of voices) {
    try {
      audio = await azureTts(text, v);
      voice = v;
      break;
    } catch (err) {
      console.warn('narrate', v, err.message);
    }
  }
  if (!audio) throw new HttpsError('unavailable', 'Voix indisponible.');
  console.info('narrate voix', voice);
  // vitesse réglée sur le texte à l'écran : on mesure la durée (MP3 à 48 kb/s) et on refait la voix au bon rythme
  if (wps) {
    const words = text.split(/\s+/).filter(Boolean).length;
    const target = words / wps;
    const dur = (audio.length * 8) / 48000;
    const ratio = dur / target;
    if (target > 0.8 && Math.abs(ratio - 1) > 0.06) {
      const rate = Math.max(-25, Math.min(60, Math.round((1 + NARRATOR_RATE / 100) * ratio * 100 - 100)));
      try {
        audio = await azureTts(text, voice, rate);
      } catch (err) {
        console.warn('narrate rythme', err.message);
      }
    }
  }
  const token = randomUUID();
  await file.save(audio, {
    contentType: 'audio/mpeg',
    resumable: false,
    metadata: { cacheControl: 'public, max-age=31536000', metadata: { firebaseStorageDownloadTokens: token } },
  });
  return { url: url(token), cached: false };
});

// ── Le Défi des Champions : la reconnaissance des réponses dites à voix haute ──
// championsListen : l'hôte lance une partie en live ; l'agent (le même que les sous-titres, en mode « réponse »)
// entre dans la salle, écoute le joueur qui a la parole et renvoie ce qu'il dit. Une seule fois par live.
exports.championsListen = onCall({ region: 'europe-west1', secrets: [LIVEKIT_API_KEY, LIVEKIT_API_SECRET] }, async (req) => {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connecte-toi.');
  const room = `champions-${uid}`;
  // seulement l'hôte, pour son propre live en cours
  const live = await getFirestore().doc(`lives/${room}`).get();
  if (!live.exists) throw new HttpsError('failed-precondition', 'Pas de live en cours.');
  const client = new AgentDispatchClient(LIVEKIT_URL.replace('wss://', 'https://'), LIVEKIT_API_KEY.value(), LIVEKIT_API_SECRET.value());
  const existing = await client.listDispatch(room).catch(() => []);
  const already = existing.some((d) => d.agentName === SUBTITLES_AGENT && String(d.metadata || '').includes('"mode":"answer"'));
  if (already) return { ok: true, already: true };
  // l'agent enverra chaque réponse (quelques secondes de voix) à championsHear, avec ce jeton valable le temps du live
  const token = require('node:crypto').randomBytes(24).toString('hex');
  await getFirestore().doc(`listenTokens/${room}`).set({ token, host: uid, exp: Date.now() + 4 * 3600 * 1000 });
  await client.createDispatch(room, SUBTITLES_AGENT, {
    metadata: JSON.stringify({
      mode: 'answer',
      host: uid,
      language: 'fr',
      maxSeconds: 3 * 3600,
      hear: { url: `https://europe-west1-${process.env.GCLOUD_PROJECT}.cloudfunctions.net/championsHear`, token },
    }),
  });
  return { ok: true };
});

// championsHear : reconnaît une réponse dite à voix haute (quelques secondes de son envoyées par l'agent du live).
// La reconnaissance est celle d'Azure Speech (la même clé que la voix du narrateur). Rien n'est enregistré.
const wavOf = (pcm, rate) => {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
};
// `hints` : les réponses possibles de la question (la bonne et, s'il y en a, les propositions) : la reconnaissance
// les préfère quand ce qu'elle entend y ressemble (« le faon » plutôt que « le fin »). Avec indices on passe par le
// SDK d'Azure (l'envoi simple ne les accepte pas) ; sans indices, ou en cas de panne, par l'envoi simple.
async function azureStt(pcm, hints = [], lang = 'fr-FR') {
  if (hints.length) {
    try {
      return await azureSttHinted(pcm, hints, lang);
    } catch (e) {
      console.warn('championsHear indices', String(e.message || e));
    }
  }
  const r = await fetch(
    `https://${AZURE_SPEECH_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${lang}&format=detailed&profanity=raw`,
    {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': AZURE_SPEECH_KEY.value(),
        'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
        Accept: 'application/json',
      },
      body: wavOf(pcm, 16000),
    },
  );
  if (!r.ok) throw new Error(`Azure ${r.status}`);
  const j = await r.json();
  const best = j.NBest?.[0];
  const text = String(j.DisplayText || best?.Display || '').trim();
  // autres écritures de la même réponse (« 11 » / « onze »), et les autres propositions du service
  const alt = [best?.ITN, best?.Lexical, ...(j.NBest || []).slice(1, 3).map((n) => n.Display)]
    .map((t) => String(t || '').trim())
    .filter((t, i, all) => t && t !== text && all.indexOf(t) === i);
  return { text, alt, status: j.RecognitionStatus };
}
function azureSttHinted(pcm, hints, lang) {
  const sdk = require('microsoft-cognitiveservices-speech-sdk');
  const cfg = sdk.SpeechConfig.fromSubscription(AZURE_SPEECH_KEY.value(), AZURE_SPEECH_REGION);
  cfg.speechRecognitionLanguage = lang;
  cfg.outputFormat = sdk.OutputFormat.Detailed;
  cfg.setProfanity(sdk.ProfanityOption.Raw);
  const push = sdk.AudioInputStream.createPushStream(sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1));
  push.write(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
  push.close();
  const rec = new sdk.SpeechRecognizer(cfg, sdk.AudioConfig.fromStreamInput(push));
  const list = sdk.PhraseListGrammar.fromRecognizer(rec);
  for (const h of hints) list.addPhrase(h);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      rec.close();
      reject(new Error('délai dépassé'));
    }, 8000);
    rec.recognizeOnceAsync(
      (result) => {
        clearTimeout(timer);
        rec.close();
        let j = {};
        try {
          j = JSON.parse(result.json || '{}');
        } catch {
          // réponse illisible : on garde le texte simple
        }
        const best = j.NBest?.[0];
        const text = String(result.text || j.DisplayText || best?.Display || '').trim();
        const alt = [best?.ITN, best?.Lexical, ...(j.NBest || []).slice(1, 3).map((n) => n.Display)]
          .map((t) => String(t || '').trim())
          .filter((t, i, all) => t && t !== text && all.indexOf(t) === i);
        resolve({ text, alt, status: j.RecognitionStatus || (text ? 'Success' : 'NoMatch'), hinted: true });
      },
      (err) => {
        clearTimeout(timer);
        rec.close();
        reject(new Error(String(err)));
      },
    );
  });
}
/** indices envoyés par l'agent (en-tête x-hints, JSON en base64) : quelques courtes phrases au plus */
const hintsOf = (raw) => {
  try {
    const list = JSON.parse(Buffer.from(String(raw || ''), 'base64').toString('utf8'));
    return Array.isArray(list) ? list.filter((t) => typeof t === 'string' && t.trim()).slice(0, 12).map((t) => t.trim().slice(0, 80)) : [];
  } catch {
    return [];
  }
};
exports.championsHear = onRequest({ region: 'europe-west1', secrets: [AZURE_SPEECH_KEY], maxInstances: 10, memory: '256MiB' }, async (req, res) => {
  try {
    if (req.method !== 'POST') return res.status(405).end();
    const room = String(req.get('x-room') || '');
    const token = String(req.get('x-token') || '');
    if (!/^champions-[\w-]{1,128}$/.test(room) || token.length < 24) return res.status(401).json({ error: 'auth' });
    const d = (await getFirestore().doc(`listenTokens/${room}`).get()).data();
    if (!d || d.token !== token || d.exp < Date.now()) return res.status(401).json({ error: 'auth' });
    const pcm = req.rawBody;
    // de 0,1 s à 12 s de son (16 kHz, 16 bits, mono)
    if (!pcm || pcm.length < 3200 || pcm.length > 16000 * 2 * 12) return res.status(400).json({ error: 'audio' });
    return res.json(await azureStt(pcm, hintsOf(req.get('x-hints'))));
  } catch (e) {
    console.warn('championsHear', String(e.message || e));
    return res.status(502).json({ error: 'reconnaissance' });
  }
});
