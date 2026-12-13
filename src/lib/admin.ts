import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth } from './firebase';

// Administration Zembo : le compte administrateur est reconnu à son adresse email (vérifiée).
// Le serveur et les règles Firebase vérifient aussi : modifier l'app ne donne aucun pouvoir.
const ADMIN_EMAILS = ['lazoneclient@gmail.com'];

export const isAdmin = () => {
  const u = auth.currentUser;
  return !!u && u.emailVerified && ADMIN_EMAILS.includes((u.email ?? '').toLowerCase());
};

const functions = getFunctions(app, 'europe-west1');
const call = <I, O>(name: string) => httpsCallable<I, O>(functions, name);

/** Arrête un live pour tout le monde ; `hours` : l'hôte ne peut pas en relancer un pendant ce temps */
export async function stopLive(room: string, reason: string, hours: number) {
  await call<{ room: string; reason: string; hours: number }, { ok: boolean }>('adminStopLive')({ room, reason, hours });
}

export type Overview = {
  accounts: number;
  active7: number;
  new7: number;
  disabled: number;
  profiles: number;
  posts: number;
  openReports: number;
  lives: number;
  withPush: number;
};
export async function getOverview() {
  return (await call<object, Overview>('adminOverview')({})).data;
}

export type AdminUser = {
  uid: string;
  email: string;
  pseudo: string;
  name: string;
  pays: string;
  telephone: string;
  provider: string;
  created: number;
  lastSeen: number;
  disabled: boolean;
  push: boolean;
  warnings: number;
};
export async function getUsers() {
  return (await call<object, AdminUser[]>('adminUsers')({})).data;
}

export type AdminActionInput =
  | { action: 'warn' | 'message'; uid: string; title?: string; text?: string }
  | { action: 'push'; uid?: string; country?: string; title?: string; text: string }
  | { action: 'broadcast'; title?: string; text: string; push: boolean }
  | { action: 'ban'; uid: string; text?: string }
  | { action: 'unban'; uid: string }
  | { action: 'deleteAccount'; uid: string; email: string }
  | { action: 'liveBlock'; uid: string; hours: number; text?: string }
  | { action: 'liveUnblock'; uid: string; text?: string }
  | { action: 'appeal'; uid: string; sanctionId: string; accept: boolean; text?: string }
  | { action: 'deletePost'; postId: string; text?: string }
  | { action: 'deleteComment'; postId: string; cid: string; text?: string }
  | { action: 'resolve'; reportId: string; decision?: string };

/** Notification push : renvoie combien de personnes (et de téléphones) l'ont reçue */
export async function sendPush(input: { uid?: string; country?: string; title: string; text: string }) {
  const r = await call<AdminActionInput, { ok: boolean; people: number; phones: number }>('adminAction')({ action: 'push', ...input });
  return r.data;
}

export async function adminAction(input: AdminActionInput) {
  await call<AdminActionInput, { ok: boolean }>('adminAction')(input);
}
