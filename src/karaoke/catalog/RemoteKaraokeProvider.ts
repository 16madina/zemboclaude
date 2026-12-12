import type { AudioTrackKind, KaraokeSong, PlaybackInfo, ProviderId, SongAvailability, SongRights, SyncedLyrics } from '../types';
import { KaraokeCatalogError, type ArtistHit, type KaraokeProvider, type PlaybackContext, type ProviderStatus, type SearchQuery } from './KaraokeProvider';

// Base commune des fournisseurs sous contrat (KaraFun, Stingray).
//
// RÈGLE : l'app ne parle jamais directement à un fournisseur et ne contient aucune clé. Elle passe par une
// « passerelle » : le serveur Zembo, qui garde les clés, s'authentifie, renouvelle les jetons, limite le nombre
// de requêtes, applique les restrictions de pays et compte l'utilisation. Tant que cette passerelle n'existe pas
// (pas d'accès, pas de contrat), le fournisseur répond « pas encore ouvert » partout : rien n'est simulé.
//
// Les opérations ci-dessous sont celles dont Zembo a besoin ; leur traduction vers les vraies routes de chaque
// fournisseur se fera côté serveur, d'après leurs documentations officielles, à la réception des accès.

export type GatewayOperation = 'status' | 'searchSongs' | 'searchArtists' | 'getSong' | 'getAvailability' | 'getPlaybackInfo' | 'getSyncedLyrics' | 'getAudioTracks' | 'getRights';

/** Le serveur Zembo, vu de l'app. Les réponses sont déjà traduites dans les formes de Zembo (types.ts). */
export interface ProviderGateway {
  call<T>(provider: ProviderId, operation: GatewayOperation, params: Record<string, unknown>): Promise<T>;
}

export abstract class RemoteKaraokeProvider implements KaraokeProvider {
  abstract readonly id: ProviderId;
  abstract readonly label: string;

  /** `gateway` absent = accès pas encore ouverts */
  constructor(protected readonly gateway: ProviderGateway | null = null) {}

  protected closed(): KaraokeCatalogError {
    return new KaraokeCatalogError('no-access', `Le catalogue ${this.label} n’est pas encore ouvert sur Zembo.`);
  }

  private async ask<T>(operation: GatewayOperation, params: Record<string, unknown>, fallback: T): Promise<T> {
    if (!this.gateway) return fallback;
    try {
      return await this.gateway.call<T>(this.id, operation, params);
    } catch (e) {
      if (e instanceof KaraokeCatalogError) throw e;
      throw new KaraokeCatalogError('network', `Le catalogue ${this.label} ne répond pas. Réessaie dans un instant.`);
    }
  }

  async status(): Promise<ProviderStatus> {
    if (!this.gateway) return { ready: false, reason: 'no-access', message: `Le catalogue ${this.label} n’est pas encore ouvert sur Zembo.` };
    try {
      return await this.gateway.call<ProviderStatus>(this.id, 'status', {});
    } catch {
      return { ready: false, reason: 'error', message: `Le catalogue ${this.label} ne répond pas.` };
    }
  }

  searchSongs(query: SearchQuery): Promise<KaraokeSong[]> {
    return this.ask('searchSongs', { ...query }, [] as KaraokeSong[]);
  }

  searchArtists(text: string): Promise<ArtistHit[]> {
    return this.ask('searchArtists', { text }, [] as ArtistHit[]);
  }

  getSong(providerSongId: string): Promise<KaraokeSong | null> {
    return this.ask<KaraokeSong | null>('getSong', { providerSongId }, null);
  }

  getAvailability(providerSongId: string, territory: string): Promise<SongAvailability> {
    return this.ask<SongAvailability>(
      'getAvailability',
      { providerSongId, territory },
      { available: false, reason: 'no-access', message: `Le catalogue ${this.label} n’est pas encore ouvert sur Zembo.` },
    );
  }

  async getPlaybackInfo(providerSongId: string, ctx: PlaybackContext): Promise<PlaybackInfo> {
    // pas de lecture sans passerelle : aucune adresse de lecture n'est fabriquée par l'app
    if (!this.gateway) throw this.closed();
    return this.ask<PlaybackInfo>('getPlaybackInfo', { providerSongId, ...ctx }, null as never);
  }

  getSyncedLyrics(providerSongId: string): Promise<SyncedLyrics | null> {
    return this.ask<SyncedLyrics | null>('getSyncedLyrics', { providerSongId }, null);
  }

  getAudioTracks(providerSongId: string): Promise<AudioTrackKind[]> {
    return this.ask('getAudioTracks', { providerSongId }, [] as AudioTrackKind[]);
  }

  getRights(providerSongId: string): Promise<SongRights | null> {
    return this.ask<SongRights | null>('getRights', { providerSongId }, null);
  }
}
