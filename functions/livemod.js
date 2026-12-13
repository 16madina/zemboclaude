// Modération d'un live par son créateur et ses modérateurs, la même dans tous les formats de Zembo.
// Toutes les actions passent ici : le serveur vérifie qui demande, ce que cette personne a le droit de faire, l'applique,
// et l'écrit dans l'historique du créateur.
//
// - liveMods/{créateur}              : ses réglages gardés d'un live à l'autre (words : ses mots interdits ; spam : anti-spam) ;
// - liveMods/{créateur}/mods/{uid}   : un modérateur (perms, scope « all » ou « live » + room, nombre d'actions) ;
// - liveMods/{créateur}/log/{id}     : l'historique (qui, sur qui, motif, durée, heure ; jamais le texte d'un message), effacé après 90 jours ;
// - lives/{salle}/control/state      : ce que tout le live voit en direct (mods, mode lent, commentaire épinglé) ;
// - lives/{salle}/silenced/{uid}     : sourdine des commentaires ; lives/{salle}/bans/{uid} : exclusion. Effacées à la fin du live.
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { parseRoom } = require('./live');

const PERMS = ['delete', 'mute', 'ban', 'pin', 'guests', 'slow', 'filter'];
/** Accordées d'office à la nomination (maquette : tout, sauf le mode lent) */
const DEFAULT_PERMS = PERMS.filter((p) => p !== 'slow');
const MAX_MODS = 10;
const MINUTES = [0.5, 1, 5, 10, 0]; // 0 : jusqu'à la fin du live
const SLOW = [0, 5, 10, 30, 60];
const MAX_WORDS = 100;
const LOG_DAYS = 90;
/** Formats où un modérateur peut faire monter quelqu'un (dans les jeux, c'est la partie de l'hôte qui place les joueurs) */
const SEATED = ['live', 'openmic', 'table'];

const stop = (message, code = 'failed-precondition') => {
  throw new HttpsError(code, message);
};
const clean = (v, n) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
const isUid = (v) => /^[A-Za-z0-9]{6,50}$/.test(String(v || ''));
/** Le jour à Paris, pour « 12 actions aujourd'hui » */
const dayOf = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
const valid = (m, room) => !!m && (m.scope === 'all' || m.room === room);

function makeLiveMod({ notify, withinRate, kick }) {
  const db = () => getFirestore();
  const box = (host) => db().doc(`liveMods/${host}`);
  const modRef = (host, uid) => db().doc(`liveMods/${host}/mods/${uid}`);
  const control = (room) => db().doc(`lives/${room}/control/state`);

  const nameOf = async (uid) => (await db().doc(`users/${uid}`).get()).data()?.pseudo || 'membre';

  /** L'historique du créateur, et le compteur du modérateur */
  async function note(host, e) {
    const now = Date.now();
    await db()
      .collection(`liveMods/${host}/log`)
      .add({ room: '', uid: '', pseudo: '', reason: '', minutes: null, ...e, at: FieldValue.serverTimestamp(), expireAt: new Date(now + LOG_DAYS * 86_400_000) });
    if (e.by === host || e.by === 'zembo') return;
    const day = dayOf(now);
    await db().runTransaction(async (tx) => {
      const ref = modRef(host, e.by);
      const m = (await tx.get(ref)).data();
      if (m) tx.update(ref, { actions: (m.actions || 0) + 1, today: { day, n: (m.today?.day === day ? m.today.n : 0) + 1 } });
    });
  }

  /** Les modérateurs valables dans cette salle, recopiés là où tout le live les voit */
  async function sync(host, room) {
    const all = await db().collection(`liveMods/${host}/mods`).get();
    await control(room).set({ mods: all.docs.filter((d) => valid(d.data(), room)).map((d) => d.id) }, { merge: true });
  }
  /** Dans tous les lives en cours de ce créateur */
  async function syncAll(host) {
    const air = await db().collection('onAir').where('uid', '==', host).get();
    await Promise.all(air.docs.map((d) => sync(host, d.id)));
  }

  /** Ce que cette personne peut faire dans ce live */
  async function rights(uid, room) {
    const at = parseRoom(room);
    if (!at) stop('Live inconnu.', 'invalid-argument');
    const [me, air, mod, sanction, ban] = await db().getAll(
      db().doc(`users/${uid}`),
      db().doc(`onAir/${room}`),
      modRef(at.owner, uid),
      db().doc(`sanctions/${uid}`),
      db().doc(`lives/${room}/bans/${uid}`),
    );
    if (sanction.data()?.banned) stop('Ton compte est suspendu.', 'permission-denied');
    if (!air.exists) stop('Ce live est terminé.');
    const host = at.owner === uid;
    const perms = host ? PERMS : valid(mod.data(), room) && !ban.exists ? mod.data().perms || [] : [];
    const need = (p) => {
      if (!perms.includes(p)) stop(mod.exists || host ? 'Le créateur ne t’a pas donné cette permission.' : 'Tu n’es pas modérateur de ce live.', 'permission-denied');
    };
    return { host, owner: at.owner, format: at.format, name: me.data()?.pseudo || 'membre', need };
  }
  /** Ni le créateur, ni un autre modérateur, ni soi-même */
  async function target(r, uid, room, me) {
    if (!isUid(uid)) stop('Personne inconnue.', 'invalid-argument');
    if (uid === me) stop('Tu ne peux pas faire ça sur toi-même.', 'invalid-argument');
    if (uid === r.owner) stop('Tu ne peux pas agir sur le créateur du live.', 'permission-denied');
    if (!r.host && valid((await modRef(r.owner, uid).get()).data(), room)) stop('Tu ne peux pas agir sur un autre modérateur.', 'permission-denied');
  }

  // ── Les rôles : seulement le créateur, pour lui-même ──
  const perms = (list) => (Array.isArray(list) ? PERMS.filter((p) => list.includes(p)) : DEFAULT_PERMS);
  async function removeRole(host, uid) {
    await modRef(host, uid).delete();
    await syncAll(host);
  }
  const roles = {
    async name(me, d) {
      const uid = String(d.uid || '');
      if (!isUid(uid) || uid === me) stop('Personne inconnue.', 'invalid-argument');
      const room = String(d.room || '');
      const forLive = d.scope !== 'all';
      if (forLive && (parseRoom(room)?.owner !== me || !(await db().doc(`onAir/${room}`).get()).exists)) stop('« Pour ce LIVE uniquement » demande un live en cours.');
      const [who, old, b1, b2] = await db().getAll(db().doc(`users/${uid}`), modRef(me, uid), db().doc(`users/${me}/blocked/${uid}`), db().doc(`users/${uid}/blocked/${me}`));
      if (!who.exists) stop('Ce compte n’existe plus.', 'not-found');
      if (b1.exists || b2.exists) stop('Cette personne est bloquée.');
      if (forLive && (await db().doc(`lives/${room}/bans/${uid}`).get()).exists) stop('Cette personne est exclue de ce live.');
      if (!old.exists && (await db().collection(`liveMods/${me}/mods`).count().get()).data().count >= MAX_MODS) stop(`Tu as déjà ${MAX_MODS} modérateurs : retires-en un d’abord.`, 'resource-exhausted');
      const pseudo = who.data().pseudo || 'membre';
      await modRef(me, uid).set({
        uid,
        pseudo,
        perms: perms(d.perms),
        scope: forLive ? 'live' : 'all',
        room: forLive ? room : '',
        actions: old.data()?.actions || 0,
        today: old.data()?.today || null,
        createdAt: old.data()?.createdAt || FieldValue.serverTimestamp(),
        since: FieldValue.serverTimestamp(),
      });
      await syncAll(me);
      const mine = await nameOf(me);
      await note(me, { by: me, byName: mine, action: 'name', uid, pseudo, room: forLive ? room : '' });
      if (!old.exists) await notify([uid], { title: `@${mine} te nomme modérateur`, body: forLive ? 'Pour son live en cours' : 'Pour tous ses lives', data: forLive ? { kind: 'live', room, from: me } : { kind: 'follow', uid: me, from: me, pseudo: mine } });
    },
    async perms(me, d) {
      const ref = modRef(me, String(d.uid || '-'));
      const m = (await ref.get()).data();
      if (!m) stop('Cette personne n’est plus modérateur.', 'not-found');
      await ref.update({ perms: perms(d.perms) });
      await note(me, { by: me, byName: await nameOf(me), action: 'perms', uid: m.uid, pseudo: m.pseudo });
    },
    async unname(me, d) {
      const uid = String(d.uid || '-');
      const m = (await modRef(me, uid).get()).data();
      if (!m) return;
      await removeRole(me, uid);
      await note(me, { by: me, byName: await nameOf(me), action: 'unname', uid, pseudo: m.pseudo });
    },
  };
  async function setWords(host, d) {
    const word = clean(d.word, 40).toLowerCase();
    if (word.length < 2) stop('Écris un mot d’au moins 2 lettres.', 'invalid-argument');
    await db().runTransaction(async (tx) => {
      const list = (await tx.get(box(host))).data()?.words || [];
      const next = d.off === true ? list.filter((w) => w !== word) : [...new Set([...list, word])];
      if (next.length > MAX_WORDS) stop(`${MAX_WORDS} mots au plus.`, 'resource-exhausted');
      tx.set(box(host), { words: next }, { merge: true });
    });
  }

  // ── Les actions dans un live ; `need` : la permission d'un modérateur (le créateur les a toutes) ──
  async function unpin(room, test) {
    await db().runTransaction(async (tx) => {
      const pin = (await tx.get(control(room))).data()?.pin;
      if (pin && test(pin)) tx.update(control(room), { pin: null });
    });
  }
  const live = {
    delete: {
      need: 'delete',
      async run({ r, me, room, d }) {
        const ref = db().doc(`onAir/${room}/chat/${clean(d.id, 60) || '-'}`);
        const m = (await ref.get()).data();
        if (!m) return null; // déjà supprimé
        if (m.uid !== me) await target(r, m.uid, room, me);
        await ref.delete();
        await unpin(room, (p) => p.id === ref.id);
        return { uid: m.uid, pseudo: m.pseudo };
      },
    },
    mute: {
      need: 'mute',
      async run({ r, me, room, d }) {
        await target(r, d.uid, room, me);
        const minutes = Number(d.minutes);
        if (!MINUTES.includes(minutes)) stop('Durée inconnue.', 'invalid-argument');
        const pseudo = await nameOf(d.uid);
        const reason = clean(d.reason, 80);
        await db()
          .doc(`lives/${room}/silenced/${d.uid}`)
          .set({ pseudo, reason, until: Timestamp.fromMillis(Date.now() + (minutes || 24 * 60) * 60_000), whole: !minutes, by: me, byName: r.name, createdAt: FieldValue.serverTimestamp() });
        return { uid: d.uid, pseudo, reason, minutes };
      },
    },
    unmute: {
      need: 'mute',
      async run({ room, d }) {
        const ref = db().doc(`lives/${room}/silenced/${isUid(d.uid) ? d.uid : '-'}`);
        const s = (await ref.get()).data();
        await ref.delete();
        return s ? { uid: d.uid, pseudo: s.pseudo } : null;
      },
    },
    ban: {
      need: 'ban',
      async run({ r, me, room, d }) {
        await target(r, d.uid, room, me);
        const pseudo = await nameOf(d.uid);
        const reason = clean(d.reason, 80);
        await db().doc(`lives/${room}/bans/${d.uid}`).set({ pseudo, reason, by: me, byName: r.name, createdAt: FieldValue.serverTimestamp() });
        // le créateur exclut un de ses modérateurs : il perd aussi son rôle
        if (r.host && (await modRef(r.owner, d.uid).get()).exists) await removeRole(r.owner, d.uid);
        await Promise.all([kick(room, d.uid), unpin(room, (p) => p.uid === d.uid)]);
        return { uid: d.uid, pseudo, reason };
      },
    },
    unban: {
      need: 'host',
      async run({ room, d }) {
        const ref = db().doc(`lives/${room}/bans/${isUid(d.uid) ? d.uid : '-'}`);
        const b = (await ref.get()).data();
        await ref.delete();
        return b ? { uid: d.uid, pseudo: b.pseudo } : null;
      },
    },
    pin: {
      need: 'pin',
      async run({ room, d }) {
        const id = clean(d.id, 60) || '-';
        const m = (await db().doc(`onAir/${room}/chat/${id}`).get()).data();
        if (!m) stop('Ce commentaire n’existe plus.', 'not-found');
        await control(room).set({ pin: { id, uid: m.uid, pseudo: m.pseudo || '', text: m.text || '' } }, { merge: true });
        return { uid: m.uid, pseudo: m.pseudo };
      },
    },
    unpin: {
      need: 'pin',
      async run({ room }) {
        await control(room).set({ pin: null }, { merge: true });
        return {};
      },
    },
    slow: {
      need: 'slow',
      async run({ room, d }) {
        if (!SLOW.includes(Number(d.secs))) stop('Durée inconnue.', 'invalid-argument');
        await control(room).set({ slow: Number(d.secs) }, { merge: true });
        return { reason: Number(d.secs) ? `${d.secs} secondes` : 'arrêté' };
      },
    },
    words: {
      need: 'filter',
      async run({ r, d }) {
        await setWords(r.owner, d);
        return { reason: d.off === true ? 'mot retiré' : 'mot ajouté' };
      },
    },
    spam: {
      need: 'filter',
      async run({ r, d }) {
        await box(r.owner).set({ spam: d.on === true }, { merge: true });
        return { reason: d.on === true ? 'activé' : 'arrêté' };
      },
    },
    comments: {
      need: 'filter',
      async run({ room, d }) {
        if (!['all', 'followers', 'none'].includes(d.mode)) stop('Réglage inconnu.', 'invalid-argument');
        await db().doc(`onAir/${room}`).update({ comments: d.mode });
        return { reason: { all: 'tout le monde', followers: 'abonnés', none: 'fermés' }[d.mode] };
      },
    },
    accept: {
      need: 'guests',
      async run({ r, room, d }) {
        const ask = db().doc(`lives/${room}/requests/${isUid(d.uid) ? d.uid : '-'}`);
        const ref = db().doc(`lives/${room}`);
        return db().runTransaction(async (tx) => {
          const [q, l, ban] = await tx.getAll(ask, ref, db().doc(`lives/${room}/bans/${d.uid}`));
          if (!q.exists || !l.exists || ban.exists) stop('Cette demande n’existe plus.', 'not-found');
          const pseudo = String(q.data().pseudo || '').slice(0, 40);
          if (r.format === 'slam') {
            // Mic d'Or Thérapie : la personne entre dans la file d'attente
            const queue = l.data().queue || [];
            if (q.data().slot && !queue.some((x) => x.uid === d.uid)) tx.update(ref, { queue: [...queue, { uid: d.uid, pseudo, ...q.data().slot }] });
          } else {
            if (!SEATED.includes(r.format)) stop('Dans ce jeu, c’est l’hôte qui place les joueurs.');
            const stage = [...(l.data().stage || [])];
            const i = stage.indexOf('');
            if (!stage.includes(d.uid)) {
              if (i < 0) stop('Toutes les places sont prises.');
              stage[i] = d.uid;
              tx.update(ref, { stage, [`names.${d.uid}`]: pseudo });
            }
          }
          tx.delete(ask);
          return { uid: d.uid, pseudo };
        });
      },
    },
    decline: {
      need: 'guests',
      async run({ room, d }) {
        const ask = db().doc(`lives/${room}/requests/${isUid(d.uid) ? d.uid : '-'}`);
        const q = (await ask.get()).data();
        await ask.delete();
        return q ? { uid: d.uid, pseudo: q.pseudo } : null;
      },
    },
  };

  async function run(me, d = {}) {
    if (!(await withinRate(`${me}_mod`, 60, 60))) stop('Trop d’actions d’un coup. Attends un instant.', 'resource-exhausted');
    const action = String(d.action || '');
    if (Object.hasOwn(roles, action)) {
      await roles[action](me, d);
      return { ok: true };
    }
    if (!Object.hasOwn(live, action)) stop('Action inconnue.', 'invalid-argument');
    const room = String(d.room || '');
    const r = await rights(me, room);
    const { need } = live[action];
    if (need === 'host') {
      if (!r.host) stop('Seul le créateur du live peut le faire.', 'permission-denied');
    } else r.need(need);
    const done = await live[action].run({ r, me, room, d });
    if (done) await note(r.owner, { room, action, by: me, byName: r.name, uid: done.uid || '', pseudo: done.pseudo || '', reason: done.reason || '', minutes: done.minutes ?? null });
    return { ok: true };
  }

  return {
    run,
    note,
    removeRole,
    /** Le live commence : mode lent et épingle remis à zéro, modérateurs habituels en place */
    async liveOn(host, room, startedMs) {
      // rôles donnés pour le live d'avant, quand on relance aussitôt
      const past = await db().collection(`liveMods/${host}/mods`).where('room', '==', room).get();
      await Promise.all(past.docs.filter((x) => (x.data().since?.toMillis() || 0) < startedMs).map((x) => x.ref.delete()));
      await control(room).set({ mods: [], slow: 0, pin: null });
      await sync(host, room);
    },
    /** Le live est fini : les rôles « pour ce LIVE uniquement » s'arrêtent */
    async liveOver(host, room) {
      const only = await db().collection(`liveMods/${host}/mods`).where('room', '==', room).get();
      await Promise.all([control(room).delete(), ...only.docs.map((x) => x.ref.delete())]);
    },
    /** Ce que le chat doit respecter : mode lent, mots du créateur, anti-spam, et si l'auteur est modérateur */
    async chatRules(host, room, uid) {
      const [c, b] = await db().getAll(control(room), box(host));
      return { slow: c.data()?.slow || 0, mod: (c.data()?.mods || []).includes(uid), words: b.data()?.words || [], spam: b.data()?.spam !== false };
    },
    /** Compte supprimé : ses réglages, et ses rôles chez les autres */
    async forget(uid) {
      await db().recursiveDelete(box(uid)).catch(() => {});
      const held = await db().collectionGroup('mods').where('uid', '==', uid).get().catch(() => ({ docs: [] }));
      await Promise.all(held.docs.map((x) => x.ref.delete().catch(() => {})));
    },
  };
}

module.exports = { makeLiveMod, PERMS, DEFAULT_PERMS };
