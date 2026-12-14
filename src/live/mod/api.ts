import type { ComponentProps } from 'react';
import type { MaterialCommunityIcons } from '@expo/vector-icons';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../../lib/firebase';
import { essai } from '../db';
import { essaiOn } from '../essai/mode';

// Modération d'un live, commune à tous les formats : ce que l'app demande à la fonction liveMod (functions/livemod.js).
// Le serveur vérifie les droits, applique, et écrit l'historique ; l'app ne fait que demander et afficher.

export type MciName = ComponentProps<typeof MaterialCommunityIcons>['name'];
export type Perm = 'delete' | 'mute' | 'ban' | 'pin' | 'guests' | 'slow' | 'filter';
export const PERMS: { id: Perm; label: string; sub?: string; icon: MciName }[] = [
  { id: 'delete', label: 'Supprimer les commentaires', icon: 'trash-can-outline' },
  { id: 'mute', label: 'Mettre un spectateur en sourdine', icon: 'comment-off-outline' },
  { id: 'ban', label: 'Exclure un spectateur du LIVE', icon: 'cancel' },
  { id: 'pin', label: 'Épingler un commentaire', icon: 'pin-outline' },
  { id: 'guests', label: 'Gérer les demandes pour monter', sub: '(en invité)', icon: 'account-plus-outline' },
  { id: 'slow', label: 'Activer le mode lent', sub: '(espacer les commentaires)', icon: 'clock-outline' },
  { id: 'filter', label: 'Filtrer les commentaires', sub: '(mots interdits)', icon: 'filter-outline' },
];
/** Comme sur le serveur : tout, sauf le mode lent */
export const DEFAULT_PERMS: Perm[] = PERMS.map((p) => p.id).filter((p) => p !== 'slow');

export const MUTES: { minutes: number; label: string }[] = [
  { minutes: 0.5, label: '30 secondes' },
  { minutes: 1, label: '1 minute' },
  { minutes: 5, label: '5 minutes' },
  { minutes: 10, label: '10 minutes' },
  { minutes: 0, label: 'Jusqu’à la fin du LIVE' },
];
export const SLOWS = [0, 5, 10, 30, 60];
export const REASONS = ['Insultes', 'Spam', 'Harcèlement', 'Hors sujet', 'Autre'];

export type Mod = { uid: string; pseudo: string; perms: Perm[]; scope: 'all' | 'live'; room: string; actions: number; today: number };
export type LogEntry = { id: string; action: string; by: string; byName: string; uid: string; pseudo: string; reason: string; minutes: number | null; at: number };

type Ask =
  | { action: 'name'; uid: string; scope: 'all' | 'live'; room?: string; perms: Perm[] }
  | { action: 'perms'; uid: string; perms: Perm[] }
  | { action: 'unname'; uid: string }
  | { action: 'delete' | 'pin'; room: string; id: string }
  | { action: 'unpin'; room: string }
  | { action: 'mute'; room: string; uid: string; minutes: number; reason: string }
  | { action: 'ban'; room: string; uid: string; reason: string }
  | { action: 'unmute' | 'unban' | 'accept' | 'decline'; room: string; uid: string }
  | { action: 'slow'; room: string; secs: number }
  | { action: 'words'; room: string; word: string; off?: boolean }
  | { action: 'spam'; room: string; on: boolean }
  | { action: 'comments'; room: string; mode: 'all' | 'followers' | 'none' };

export async function liveMod(ask: Ask) {
  // répétition : le public est fictif, rien ne part sur le serveur
  if (essaiOn() && essai.room()) return void (await essai.mod(ask));
  await httpsCallable<Ask, { ok: boolean }>(getFunctions(app, 'europe-west1'), 'liveMod')(ask);
}
/** Le refus du serveur, en clair ; sinon une panne */
export function modError(e: unknown) {
  const { code = '', message = '' } = (e ?? {}) as { code?: string; message?: string };
  return /^functions\/(failed-precondition|permission-denied|invalid-argument|not-found|resource-exhausted)$/.test(code) && message ? message : 'Action impossible pour le moment. Réessaie.';
}
