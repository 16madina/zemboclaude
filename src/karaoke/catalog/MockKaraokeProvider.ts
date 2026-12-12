import type { AudioTrackKind, KaraokeGenre, KaraokeSong, PlaybackInfo, SongAvailability, SongRights, SyncedLyrics } from '../types';
import { normalizeLyrics } from '../lyrics/LyricsSynchronizationEngine';
import { KaraokeCatalogError, matches, songKey, type ArtistHit, type KaraokeProvider, type PlaybackContext, type ProviderStatus, type SearchQuery } from './KaraokeProvider';
import { checkUses } from './rights';
import data from './demoSongs.json';

// Fournisseur de démonstration : quelques chansons inventées pour Zembo (musiques générées par
// scripts/karaoke-demo-tracks.py, paroles écrites pour l'occasion). Il sert à construire et à tester tout le
// karaoké avant l'arrivée des vrais catalogues ; il passe par la même interface que les autres fournisseurs.

type DemoSong = (typeof data.songs)[number];

/** Les fichiers audio de l'app, par identifiant de chanson (donnés par demoAssets.ts ; faux fichiers dans les tests) */
export type DemoAssets = Record<string, { instrumental: number; guide?: number }>;

const DEMO_RIGHTS: SongRights = {
  provider: 'mock',
  territories: ['*'],
  playback: true,
  publicBroadcast: true,
  lyricsDisplay: true,
  monetization: true,
  // comme pour un vrai catalogue : ni enregistrement ni rediffusion par défaut
  recording: false,
  replay: false,
  expiresAt: null,
};

/** Durée d'une piste de démonstration, comme la calcule le script (mesures entières après la dernière ligne) */
export function demoDurationMs(s: Pick<DemoSong, 'bpm' | 'lines'>): number {
  const last = Math.max(...s.lines.map((l) => l.beat + l.beats));
  const beats = Math.ceil((last + 5) / 4) * 4;
  return Math.round((beats * 60000) / s.bpm);
}

export class MockKaraokeProvider implements KaraokeProvider {
  readonly id = 'mock' as const;
  readonly label = 'Démonstration';
  private readonly songs: DemoSong[];

  constructor(
    private readonly assets: DemoAssets,
    /** délai artificiel (ms) pour ressembler à un vrai service et voir les états de chargement */
    private readonly latencyMs = 0,
  ) {
    this.songs = data.songs.filter((s) => !!assets[s.id]);
  }

  private wait<T>(v: T): Promise<T> {
    return this.latencyMs ? new Promise((r) => setTimeout(() => r(v), this.latencyMs)) : Promise.resolve(v);
  }

  private toSong(s: DemoSong): KaraokeSong {
    const a = this.assets[s.id];
    return {
      key: songKey(s.title, s.artist),
      title: s.title,
      artist: s.artist,
      genres: s.genres as KaraokeGenre[],
      language: s.language,
      coverUrl: null,
      year: s.year,
      popularity: s.popularity,
      versions: [
        {
          provider: 'mock',
          providerSongId: s.id,
          label: 'Piste de démonstration',
          durationMs: demoDurationMs(s),
          tracks: a?.guide !== undefined ? ['instrumental', 'guide-vocal'] : ['instrumental'],
          hasSyncedLyrics: true,
          rights: DEMO_RIGHTS,
        },
      ],
    };
  }

  private find(id: string) {
    return this.songs.find((s) => s.id === id) ?? null;
  }

  status(): Promise<ProviderStatus> {
    return Promise.resolve({ ready: true });
  }

  searchSongs(q: SearchQuery): Promise<KaraokeSong[]> {
    const all = this.songs.map((s) => this.toSong(s)).filter((s) => matches(s, q));
    return this.wait(q.limit ? all.slice(0, q.limit) : all);
  }

  async searchArtists(text: string): Promise<ArtistHit[]> {
    const songs = await this.searchSongs({ artist: text });
    const by = new Map<string, number>();
    songs.forEach((s) => by.set(s.artist, (by.get(s.artist) ?? 0) + 1));
    return [...by].map(([name, n]) => ({ name, songs: n, providers: ['mock'] }));
  }

  getSong(id: string): Promise<KaraokeSong | null> {
    const s = this.find(id);
    return this.wait(s ? this.toSong(s) : null);
  }

  getAvailability(id: string, territory: string): Promise<SongAvailability> {
    if (!this.find(id)) return Promise.resolve({ available: false, reason: 'unknown-song', message: 'Chanson introuvable.' });
    return Promise.resolve(checkUses(DEMO_RIGHTS, ['playback'], territory, Date.now()));
  }

  async getPlaybackInfo(id: string, ctx: PlaybackContext): Promise<PlaybackInfo> {
    const s = this.find(id);
    const a = this.assets[id];
    if (!s || !a) throw new KaraokeCatalogError('unknown-song', 'Chanson introuvable.');
    const ok = checkUses(DEMO_RIGHTS, ctx.uses, ctx.territory, Date.now());
    if (!ok.available) throw new KaraokeCatalogError(ok.reason === 'unknown-song' ? 'unknown-song' : ok.reason, ok.message);
    return this.wait({
      ref: { key: songKey(s.title, s.artist), provider: 'mock', providerSongId: s.id, title: s.title, artist: s.artist, durationMs: demoDurationMs(s) },
      instrumental: a.instrumental,
      guideVocal: a.guide,
      expiresAt: null,
      // les pistes de démonstration sont dans l'app : rien à télécharger, rien à garder
      preloadAllowed: true,
      cacheAllowed: false,
    });
  }

  getSyncedLyrics(id: string): Promise<SyncedLyrics | null> {
    const s = this.find(id);
    if (!s) return Promise.resolve(null);
    return this.wait({ ...normalizeLyrics({ format: 'beats', bpm: s.bpm, lines: s.lines, durationMs: demoDurationMs(s) }), language: s.language });
  }

  getAudioTracks(id: string): Promise<AudioTrackKind[]> {
    const a = this.assets[id];
    return Promise.resolve(!a ? [] : a.guide !== undefined ? ['instrumental', 'guide-vocal'] : ['instrumental']);
  }

  getRights(id: string): Promise<SongRights | null> {
    return Promise.resolve(this.find(id) ? DEMO_RIGHTS : null);
  }
}
