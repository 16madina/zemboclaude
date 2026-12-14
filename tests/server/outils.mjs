// Outils des tests serveur : une fausse base Firestore sur ce Mac (émulateur), jamais la vraie.
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, setLogLevel } from 'firebase/firestore';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('À lancer avec « npm run test:serveur » (émulateur).');
export const PROJECT = process.env.GCLOUD_PROJECT || 'demo-zembo';
if (!PROJECT.startsWith('demo-')) throw new Error('Ces tests ne tournent que sur un projet « demo- ».');
process.env.LIVEKIT_API_KEY = 'cle-de-test';
process.env.LIVEKIT_API_SECRET = 'secret-de-test-assez-long-pour-signer';
process.env.AZURE_SPEECH_KEY = 'rien';
setLogLevel('silent');

const require = createRequire(new URL('../../functions/index.js', import.meta.url));
// LiveKit est remplacé : on note ce que le serveur lui demande, rien ne part sur Internet
export const calls = [];
export const livekit = { participants: {}, down: false };
const { RoomServiceClient } = require('livekit-server-sdk');
for (const name of ['deleteRoom', 'removeParticipant', 'updateParticipant', 'mutePublishedTrack', 'forwardParticipant']) {
  RoomServiceClient.prototype[name] = async (...a) => {
    calls.push([name, ...a]);
    if (livekit.refuse === name) throw new Error('LiveKit refuse');
  };
}
RoomServiceClient.prototype.listParticipants = async (room) => {
  if (livekit.down) throw new Error('LiveKit injoignable');
  return (livekit.participants[room] || []).map((identity) => ({ identity }));
};
RoomServiceClient.prototype.getParticipant = async (_room, identity) => ({ identity, tracks: [{ sid: 'TR_micro', source: 2, muted: false }] });
// le stockage des fichiers est remplacé : on note les dossiers effacés
process.env.FIREBASE_CONFIG ||= JSON.stringify({ projectId: PROJECT, storageBucket: `${PROJECT}.appspot.com` });
export const erased = [];
require('@google-cloud/storage').Bucket.prototype.deleteFiles = async ({ prefix }) => void erased.push(prefix);
// aucune notification réelle
export const pushes = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, o) => {
  if (String(url).includes('exp.host')) {
    pushes.push(...JSON.parse(o.body));
    return { json: async () => ({ data: [] }) };
  }
  return realFetch(url, o);
};

export const fns = require('./index.js');
export const admin = require('firebase-admin/firestore');
export const db = admin.getFirestore();

const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
const apps = [];
/** La base vue par un téléphone connecté (ou sans compte) : les règles de sécurité s'appliquent */
export function phone(uid, token = {}) {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'x' }, randomUUID());
  apps.push(app);
  const store = getFirestore(app);
  connectFirestoreEmulator(store, host, Number(port), uid ? { mockUserToken: { sub: uid, user_id: uid, ...token } } : undefined);
  return store;
}
export const closeAll = () => Promise.all(apps.map((a) => deleteApp(a)));

export async function wipe() {
  calls.length = 0;
  pushes.length = 0;
  erased.length = 0;
  livekit.participants = {};
  livekit.down = false;
  livekit.refuse = null;
  await realFetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
}
/** Un membre adulte, avec sa fiche et son pseudo */
export async function member(uid, more = {}) {
  await db.doc(`users/${uid}`).set({ pseudo: uid.toLowerCase().slice(0, 12), nom: 'N', prenom: 'P', email: `${uid}@test.fr`, naissance: '1990-05-01', ...more });
}
export const code = async (p) => {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return String(e.code || e.message).replace('functions/', '');
  }
};
export const call = (name, uid, data = {}, token = {}) => fns[name].run({ data, auth: uid ? { uid, token } : undefined, rawRequest: { ip: '1.2.3.4' } });
/** Rejoue un signal de la base, comme le ferait Firebase */
export const fire = (name, params, data, time = new Date().toISOString()) => fns[name].run({ params, data, time, id: randomUUID() });
export const jwt = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());
export const later = (t) => new Promise((r) => setTimeout(r, t));
