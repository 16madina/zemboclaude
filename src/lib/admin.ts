import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth } from './firebase';

// Modération Zembo : les comptes qui peuvent arrêter un live à distance.
// (Le serveur vérifie aussi : modifier cette liste dans l'app ne donne aucun pouvoir.)
const ADMINS = ['BgoBWzMg8JMhBeM0p4ovVvYa0PF2'];

export const isAdmin = () => !!auth.currentUser && ADMINS.includes(auth.currentUser.uid);

const functions = getFunctions(app, 'europe-west1');

/** Arrête un live pour tout le monde (réservé à la modération) */
export async function stopLive(room: string, reason: string) {
  await httpsCallable<{ room: string; reason: string }, { ok: boolean }>(functions, 'adminStopLive')({ room, reason });
}
