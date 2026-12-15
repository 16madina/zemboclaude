// Que faire quand la salle vidéo se coupe ? Règles seules, sans téléphone ni réseau (vérifiées par des tests).

/** Pourquoi LiveKit a coupé (DisconnectReason) : les cas où revenir tout seul n'a pas de sens */
const FINAL: Record<number, string> = {
  1: 'sorti', // CLIENT_INITIATED : c'est nous qui avons raccroché
  2: 'ailleurs', // DUPLICATE_IDENTITY : le même compte est entré depuis un autre téléphone
  4: 'retiré', // PARTICIPANT_REMOVED : exclu par l'hôte ou la modération
};
export const finalReason = (reason: number | undefined): string | null => (reason === undefined ? null : (FINAL[reason] ?? null));

/** Refus du serveur qu'il ne sert à rien de redemander (exclu, suspendu, live terminé, trop de demandes) */
const REFUSED = ['permission-denied', 'failed-precondition', 'unauthenticated', 'invalid-argument', 'resource-exhausted'];
export function refused(e: unknown): boolean {
  const code = String((e as { code?: unknown } | null)?.code ?? '').replace('functions/', '');
  return REFUSED.includes(code);
}

/** Attente avant l'essai n° `attempt` (0, 1, 2…) : 1 s, 2 s, 4 s, 8 s puis 15 s ; null après environ 5 minutes (le temps que le live attend son hôte) */
export const MAX_TRIES = 23;
export function retryDelay(attempt: number, random = Math.random()): number | null {
  if (attempt >= MAX_TRIES) return null;
  // un peu de hasard : après une panne, tout le monde ne revient pas à la même seconde
  return Math.round(Math.min(15_000, 1000 * 2 ** attempt) * (0.8 + random * 0.4));
}

// ── « la vidéo est revenue » : la présence dans le live se signale de nouveau (voir useWatching) ──
const back = new Set<() => void>();
export function onMediaBack(cb: () => void) {
  back.add(cb);
  return () => void back.delete(cb);
}
export const mediaIsBack = () => back.forEach((f) => f());
