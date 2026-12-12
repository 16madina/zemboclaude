import type { SongAvailability, SongRights, SongUse, SongVersion } from '../types';

// Droits musicaux : ce qui n'est pas explicitement autorisé est bloqué.

/** Droits d'une chanson dont on ne sait rien : tout est interdit */
export const NO_RIGHTS = (provider: SongRights['provider']): SongRights => ({
  provider,
  territories: [],
  playback: false,
  publicBroadcast: false,
  lyricsDisplay: false,
  monetization: false,
  recording: false,
  replay: false,
  expiresAt: null,
});

export const USE_LABEL: Record<SongUse, string> = {
  playback: 'la lecture',
  publicBroadcast: 'la diffusion en live',
  lyricsDisplay: 'l’affichage des paroles',
  monetization: 'les cadeaux pendant la chanson',
  recording: 'l’enregistrement',
  replay: 'la rediffusion',
};

export function territoryAllowed(rights: SongRights, territory: string): boolean {
  if (rights.territories.includes('*')) return true;
  // pays inconnu : on ne suppose pas qu'il est autorisé
  if (!territory || territory === '??') return false;
  return rights.territories.map((t) => t.toUpperCase()).includes(territory.toUpperCase());
}

/** Cet usage est-il autorisé, ici et maintenant ? */
export function checkUse(rights: SongRights | null | undefined, use: SongUse, territory: string, nowMs: number): SongAvailability {
  if (!rights) return { available: false, reason: 'not-licensed', message: 'Cette chanson n’a pas d’autorisation enregistrée.' };
  if (rights.expiresAt !== null && nowMs >= rights.expiresAt) return { available: false, reason: 'expired', message: 'Les droits de cette chanson ont expiré.' };
  if (!territoryAllowed(rights, territory)) return { available: false, reason: 'territory', message: 'Cette chanson n’est pas disponible dans ton pays.' };
  if (!rights[use]) return { available: false, reason: 'not-licensed', message: `Cette chanson n’est pas autorisée pour ${USE_LABEL[use]}.` };
  return { available: true };
}

/** Tous ces usages sont-ils autorisés ? Renvoie le premier blocage. */
export function checkUses(rights: SongRights | null | undefined, uses: SongUse[], territory: string, nowMs: number): SongAvailability {
  for (const u of uses) {
    const r = checkUse(rights, u, territory, nowMs);
    if (!r.available) return r;
  }
  return { available: true };
}

/** Ce qu'il faut pour chanter une chanson dans un live public */
export const LIVE_USES: SongUse[] = ['playback', 'publicBroadcast', 'lyricsDisplay'];

/** La meilleure version utilisable (la première autorisée pour tous les usages demandés), sinon la raison du blocage */
export function pickVersion(
  versions: SongVersion[],
  uses: SongUse[],
  territory: string,
  nowMs: number,
  enabled: (v: SongVersion) => boolean = () => true,
): { version: SongVersion; availability: SongAvailability } | { version: null; availability: SongAvailability } {
  let firstBlock: SongAvailability | null = null;
  for (const v of versions) {
    if (!enabled(v)) {
      firstBlock ??= { available: false, reason: 'provider-off', message: 'Ce catalogue n’est pas encore ouvert.' };
      continue;
    }
    const a = checkUses(v.rights, uses, territory, nowMs);
    if (a.available) return { version: v, availability: a };
    firstBlock ??= a;
  }
  return { version: null, availability: firstBlock ?? { available: false, reason: 'unknown-song', message: 'Chanson introuvable.' } };
}
