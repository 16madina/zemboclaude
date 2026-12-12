import type { AudioTrackKind, KaraokeGenre, KaraokeSong, PlaybackInfo, SongAvailability, SongRights, SyncedLyrics } from '../types';
import { normalizeLyrics } from '../lyrics/LyricsSynchronizationEngine';
import { KaraokeCatalogError, matches, songKey, type ArtistHit, type KaraokeProvider, type PlaybackContext, type ProviderStatus, type SearchQuery } from './KaraokeProvider';
import { checkUses } from './rights';

// Zembo Originals : le catalogue de Zembo, pour les artistes partenaires qui confient leurs instrumentaux.
// Les chansons sont ajoutées depuis l'espace d'administration (titre, artiste, pochette, instrumental autorisé,
// voix guide facultative, paroles synchronisées, pays, droits, date de fin, activée ou non) et passent par le
// même moteur que les autres fournisseurs.

/** Une chanson Zembo Originals, telle qu'elle est enregistrée par l'administration */
export type OriginalSong = {
  id: string;
  title: string;
  artist: string;
  genres: KaraokeGenre[];
  language: string;
  coverUrl: string | null;
  year?: number;
  durationMs: number;
  /** adresses des fichiers dans le stockage de Zembo */
  instrumentalUrl: string;
  guideVocalUrl: string | null;
  /** paroles synchronisées importées au format LRC (avec ou sans repères de mots) */
  lyricsLrc: string | null;
  rights: Omit<SongRights, 'provider'>;
  active: boolean;
};

/** D'où viennent les chansons (la base de Zembo dans l'app, une simple liste dans les tests) */
export interface OriginalsSource {
  list(): Promise<OriginalSong[]>;
}

export class ZemboOriginalsProvider implements KaraokeProvider {
  readonly id = 'zembo-originals' as const;
  readonly label = 'Zembo Originals';
  private cache: { at: number; songs: OriginalSong[] } | null = null;

  constructor(
    private readonly source: OriginalsSource,
    /** durée pendant laquelle la liste est gardée en mémoire (ms) */
    private readonly ttlMs = 60_000,
  ) {}

  private async all(): Promise<OriginalSong[]> {
    if (this.cache && Date.now() - this.cache.at < this.ttlMs) return this.cache.songs;
    const songs = (await this.source.list()).filter((s) => s.active);
    this.cache = { at: Date.now(), songs };
    return songs;
  }

  private rightsOf(s: OriginalSong): SongRights {
    return { ...s.rights, provider: 'zembo-originals' };
  }

  private toSong(s: OriginalSong): KaraokeSong {
    return {
      key: songKey(s.title, s.artist),
      title: s.title,
      artist: s.artist,
      genres: s.genres,
      language: s.language,
      coverUrl: s.coverUrl,
      year: s.year,
      versions: [
        {
          provider: 'zembo-originals',
          providerSongId: s.id,
          label: 'Zembo Originals',
          durationMs: s.durationMs,
          tracks: s.guideVocalUrl ? ['instrumental', 'guide-vocal'] : ['instrumental'],
          hasSyncedLyrics: !!s.lyricsLrc,
          rights: this.rightsOf(s),
        },
      ],
    };
  }

  private async find(id: string) {
    return (await this.all()).find((s) => s.id === id) ?? null;
  }

  async status(): Promise<ProviderStatus> {
    try {
      await this.all();
      return { ready: true };
    } catch {
      return { ready: false, reason: 'error', message: 'Le catalogue Zembo Originals ne répond pas.' };
    }
  }

  async searchSongs(q: SearchQuery): Promise<KaraokeSong[]> {
    const all = (await this.all()).map((s) => this.toSong(s)).filter((s) => matches(s, q));
    return q.limit ? all.slice(0, q.limit) : all;
  }

  async searchArtists(text: string): Promise<ArtistHit[]> {
    const by = new Map<string, number>();
    (await this.searchSongs({ artist: text })).forEach((s) => by.set(s.artist, (by.get(s.artist) ?? 0) + 1));
    return [...by].map(([name, n]) => ({ name, songs: n, providers: ['zembo-originals'] }));
  }

  async getSong(id: string): Promise<KaraokeSong | null> {
    const s = await this.find(id);
    return s ? this.toSong(s) : null;
  }

  async getAvailability(id: string, territory: string): Promise<SongAvailability> {
    const s = await this.find(id);
    if (!s) return { available: false, reason: 'unknown-song', message: 'Chanson introuvable.' };
    return checkUses(this.rightsOf(s), ['playback'], territory, Date.now());
  }

  async getPlaybackInfo(id: string, ctx: PlaybackContext): Promise<PlaybackInfo> {
    const s = await this.find(id);
    if (!s) throw new KaraokeCatalogError('unknown-song', 'Chanson introuvable.');
    const ok = checkUses(this.rightsOf(s), ctx.uses, ctx.territory, Date.now());
    if (!ok.available) throw new KaraokeCatalogError(ok.reason, ok.message);
    return {
      ref: { key: songKey(s.title, s.artist), provider: 'zembo-originals', providerSongId: s.id, title: s.title, artist: s.artist, durationMs: s.durationMs },
      instrumental: { uri: s.instrumentalUrl },
      guideVocal: s.guideVocalUrl ? { uri: s.guideVocalUrl } : undefined,
      expiresAt: null,
      preloadAllowed: true,
      // même pour les chansons de Zembo : lecture en continu, pas de copie gardée sur le téléphone
      cacheAllowed: false,
    };
  }

  async getSyncedLyrics(id: string): Promise<SyncedLyrics | null> {
    const s = await this.find(id);
    if (!s?.lyricsLrc) return null;
    return { ...normalizeLyrics({ format: 'lrc', text: s.lyricsLrc, durationMs: s.durationMs }), language: s.language };
  }

  async getAudioTracks(id: string): Promise<AudioTrackKind[]> {
    const s = await this.find(id);
    return !s ? [] : s.guideVocalUrl ? ['instrumental', 'guide-vocal'] : ['instrumental'];
  }

  async getRights(id: string): Promise<SongRights | null> {
    const s = await this.find(id);
    return s ? this.rightsOf(s) : null;
  }
}
