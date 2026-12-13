// Live à deux (sans battle) : deux créateurs déjà en direct se montrent ensemble, chacun dans son propre live.
// - duoAsks/{de_à} : l'invitation, une minute pour répondre ; un refus bloque une nouvelle demande 5 minutes ;
// - onAir/{salle}.duo = { uid, pseudo, since, hush } : l'autre créateur, écrit seulement par le serveur, des deux côtés ;
// - LiveKit envoie l'image et le son de chacun dans la salle de l'autre (forwardParticipant) : les téléphones des
//   spectateurs restent dans une seule salle. Titre, spectateurs, commentaires et cadeaux restent séparés.

const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const ASK_MS = 60_000;
const NO_MS = 5 * 60_000;
const roomOf = (uid) => `live-${uid}`;
const stop = (text, code = 'failed-precondition') => {
  throw new HttpsError(code, text);
};

/** Pourquoi ces deux lives ne peuvent pas se réunir (null si c'est possible) ; `mine` est le live de la personne qui agit */
function duoProblem(mine, theirs) {
  if (!mine) return 'Tu dois être en direct.';
  if (!theirs) return 'Ce créateur n’est plus en direct.';
  if (mine.mode === 'audio') return 'Le live à deux marche seulement avec un live vidéo.';
  if (theirs.mode === 'audio') return 'Ce créateur est en live audio.';
  if (mine.audience === 'followers') return 'Ton live est réservé à tes abonnés : ouvre-le à tout le monde pour un live à deux.';
  if (theirs.audience === 'followers') return 'Ce live est réservé aux abonnés.';
  if (mine.duo) return 'Tu es déjà en live à deux.';
  if (theirs.duo) return 'Ce créateur est déjà en live à deux.';
  return null;
}

/** `svc` : LiveKit ; `changed` : la liste des lives de l'accueil est à refaire */
function makeDuo({ svc, withinRate, changed }) {
  const air = (uid) => getFirestore().doc(`onAir/${roomOf(uid)}`);
  const askRef = (from, to) => getFirestore().doc(`duoAsks/${from}_${to}`);

  async function check(uid, other) {
    const db = getFirestore();
    const [mine, theirs, b1, b2, ban1, ban2, sanction] = await db.getAll(
      air(uid),
      air(other),
      db.doc(`users/${uid}/blocked/${other}`),
      db.doc(`users/${other}/blocked/${uid}`),
      db.doc(`lives/${roomOf(uid)}/bans/${other}`),
      db.doc(`lives/${roomOf(other)}/bans/${uid}`),
      db.doc(`sanctions/${uid}`),
    );
    const problem = duoProblem(mine.data(), theirs.data());
    if (problem) stop(problem);
    if (sanction.data()?.banned) stop('Ton compte est suspendu.', 'permission-denied');
    // on ne dit pas pourquoi : un blocage reste discret
    if (b1.exists || b2.exists || ban1.exists || ban2.exists) stop('Ce créateur ne peut pas être invité.', 'permission-denied');
    return { mine: mine.data() };
  }

  /** Envoie chacun dans la salle de l'autre, s'il n'y est pas déjà */
  async function link(a, b) {
    const here = async (room) => new Set((await svc().listParticipants(room)).map((p) => p.identity));
    const [inA, inB] = await Promise.all([here(roomOf(a)), here(roomOf(b))]);
    await Promise.all([
      inA.has(a) && !inB.has(a) ? svc().forwardParticipant(roomOf(a), a, roomOf(b)) : null,
      inB.has(b) && !inA.has(b) ? svc().forwardParticipant(roomOf(b), b, roomOf(a)) : null,
    ]);
    return inA.has(a) && inB.has(b);
  }
  const unlink = (a, b) =>
    Promise.all([svc().removeParticipant(roomOf(a), b), svc().removeParticipant(roomOf(b), a)].map((p) => Promise.resolve(p).catch(() => {})));

  /** Fin du live à deux : les deux lives continuent séparément. `only` : seulement si l'autre est bien cette personne */
  async function end(uid, only) {
    const other = await getFirestore().runTransaction(async (tx) => {
      const duo = (await tx.get(air(uid))).data()?.duo;
      if (!duo || (only && duo.uid !== only)) return null;
      const theirs = (await tx.get(air(duo.uid))).data()?.duo;
      tx.update(air(uid), { duo: FieldValue.delete() });
      if (theirs?.uid === uid && theirs.since === duo.since) tx.update(air(duo.uid), { duo: FieldValue.delete() });
      return duo.uid;
    });
    if (!other) return false;
    await unlink(uid, other);
    await changed();
    return true;
  }

  /** Un des deux lives est terminé (`l` : ses dernières informations) : l'autre continue seul */
  async function liveOver(uid, l) {
    const db = getFirestore();
    const asks = await Promise.all(['from', 'to'].map((f) => db.collection('duoAsks').where(f, '==', uid).get()));
    await Promise.all(asks.flatMap((s) => s.docs).map((d) => d.ref.delete()));
    const duo = l.duo;
    if (!duo?.uid) return;
    const cleared = await db.runTransaction(async (tx) => {
      const theirs = (await tx.get(air(duo.uid))).data()?.duo;
      if (theirs?.uid !== uid || theirs.since !== duo.since) return false;
      tx.update(air(duo.uid), { duo: FieldValue.delete() });
      return true;
    });
    if (cleared) await svc().removeParticipant(roomOf(duo.uid), uid).catch(() => {});
  }

  async function join(uid, from) {
    const db = getFirestore();
    await check(uid, from);
    const since = Date.now();
    await db.runTransaction(async (tx) => {
      const stages = [db.doc(`lives/${roomOf(uid)}`), db.doc(`lives/${roomOf(from)}`)];
      const [ask, mine, theirs, ...lives] = await tx.getAll(askRef(from, uid), air(uid), air(from), ...stages);
      const a = ask.data();
      if (!a || a.state !== 'wait' || a.expireAt.toMillis() < Date.now()) stop('Cette invitation n’est plus valable.');
      const problem = duoProblem(mine.data(), theirs.data());
      if (problem) stop(problem);
      const card = (d, id) => ({ uid: id, pseudo: String(d.pseudo || d.name || '').slice(0, 40), since, hush: false });
      tx.update(air(uid), { duo: card(theirs.data(), from) });
      tx.update(air(from), { duo: card(mine.data(), uid) });
      // deux créateurs à l'écran : les invités redescendent (l'app a prévenu avant)
      lives.forEach((s, i) => {
        const on = s.data()?.stage;
        if (Array.isArray(on) && on.some(Boolean)) tx.update(stages[i], { stage: on.map(() => '') });
      });
      tx.delete(askRef(from, uid));
      tx.delete(askRef(uid, from));
    });
    try {
      await link(uid, from);
    } catch (err) {
      console.error('live à deux', err);
      await end(uid, from);
      stop('La liaison n’a pas marché. Réessaie dans un instant.', 'unavailable');
    }
    await changed();
    return { ok: true, joined: true };
  }

  const actions = {
    async invite(uid, { to }) {
      if (!(await withinRate(`${uid}_duo`, 20, 600))) stop('Trop d’invitations. Réessaie dans quelques minutes.', 'resource-exhausted');
      const { mine } = await check(uid, to);
      const [back, old] = await getFirestore().getAll(askRef(to, uid), askRef(uid, to));
      const alive = (s, state) => s.data()?.state === state && s.data().expireAt.toMillis() > Date.now();
      // l'autre m'avait déjà invité(e) : on est d'accord tous les deux
      if (alive(back, 'wait')) return join(uid, to);
      if (alive(old, 'no')) stop('Ce créateur n’est pas disponible pour le moment.');
      const now = Date.now();
      await askRef(uid, to).set({ from: uid, to, pseudo: String(mine.pseudo || mine.name || '').slice(0, 40), state: 'wait', createdAt: FieldValue.serverTimestamp(), expireAt: new Date(now + ASK_MS) });
      return { ok: true };
    },
    async cancel(uid, { to }) {
      await getFirestore().runTransaction(async (tx) => {
        if ((await tx.get(askRef(uid, to))).data()?.state === 'wait') tx.delete(askRef(uid, to));
      });
      return { ok: true };
    },
    accept: (uid, { to }) => join(uid, to),
    async decline(uid, { to }) {
      await getFirestore().runTransaction(async (tx) => {
        const ref = askRef(to, uid);
        if ((await tx.get(ref)).data()?.state === 'wait') tx.update(ref, { state: 'no', expireAt: new Date(Date.now() + NO_MS) });
      });
      return { ok: true };
    },
    stop: async (uid) => ({ ok: await end(uid) }),
    /** Je coupe (ou remets) le son de l'autre créateur, seulement dans mon live */
    async hush(uid, { on }) {
      await getFirestore().runTransaction(async (tx) => {
        if ((await tx.get(air(uid))).data()?.duo) tx.update(air(uid), { 'duo.hush': on === true });
      });
      return { ok: true };
    },
    /** L'autre n'est plus à l'écran (coupure, retour d'appel) : on refait la liaison, ou on termine s'il n'est plus en direct */
    async sync(uid) {
      if (!(await withinRate(`${uid}_duosync`, 40, 300))) return { ok: false };
      const duo = (await air(uid).get()).data()?.duo;
      if (!duo) return { ok: false };
      const theirs = (await air(duo.uid).get()).data()?.duo;
      if (theirs?.uid !== uid || theirs.since !== duo.since) return { ok: !(await end(uid)) };
      return { ok: await link(uid, duo.uid).catch(() => false) };
    },
  };

  async function run(uid, data) {
    const act = String(data?.action ?? '');
    if (!Object.hasOwn(actions, act)) stop('Action inconnue.', 'invalid-argument');
    const to = String(data?.to ?? '');
    if (['invite', 'cancel', 'accept', 'decline'].includes(act) && (!/^[A-Za-z0-9]{6,50}$/.test(to) || to === uid)) stop('Créateur inconnu.', 'invalid-argument');
    return actions[act](uid, { to, on: data?.on });
  }
  return { run, end, liveOver };
}

module.exports = { makeDuo, duoProblem, ASK_MS };
