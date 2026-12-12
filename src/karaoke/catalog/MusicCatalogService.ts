import type { KaraokeGenre, KaraokeSong, PlaybackInfo, ProviderId, SongAvailability, SongRef, SongRights, SongUse, SongVersion, SyncedLyrics } from '../types';
import { KaraokeCatalogError, fold, type ArtistHit, type KaraokeProvider, type ProviderStatus, type SearchQuery } from './KaraokeProvider';
import { LIVE_USES, checkUses, pickVersion } from './rights';

// Le catalogue musical unifié de Zembo Karaoke.
// Il interroge tous les fournisseurs allumés, fusionne les doublons (en gardant chaque version), range les
// chansons par sections, vérifie les droits avant toute lecture, et tient les favoris et les dernières chansons.

/** Interrupteurs par fournisseur (réglables à distance plus tard) : un catalogue sans contrat reste éteint */
export type ProviderFlags = Partial<Record<ProviderId, boolean>>;
export const DEFAULT_FLAGS: ProviderFlags = { mock: true, 'zembo-originals': true, karafun: false, stingray: false };

export type SectionId = 'trending' | 'new' | 'french' | 'afrobeats' | 'rnb' | 'african' | 'classics' | 'gospel' | 'rap' | 'favorites' | 'recent';

export const SECTIONS: { id: SectionId; label: string; emoji: string }[] = [
  { id: 'trending', label: 'Tendances du moment', emoji: '🔥' },
  { id: 'new', label: 'Nouveautés', emoji: '✨' },
  { id: 'french', label: 'Hits français', emoji: '🇫🇷' },
  { id: 'afrobeats', label: 'Afrobeats', emoji: '🥁' },
  { id: 'rnb', label: 'R&B et Afrolove', emoji: '💛' },
  { id: 'african', label: 'Musique africaine', emoji: '🌍' },
  { id: 'classics', label: 'Grands classiques', emoji: '🎙️' },
  { id: 'gospel', label: 'Gospel', emoji: '🙌' },
  { id: 'rap', label: 'Rap', emoji: '🎧' },
  { id: 'favorites', label: 'Favoris', emoji: '⭐' },
  { id: 'recent', label: 'Dernières chansons chantées', emoji: '🕘' },
];

const GENRE_OF: Partial<Record<SectionId, KaraokeGenre>> = { afrobeats: 'afrobeats', rnb: 'rnb', african: 'musique-africaine', gospel: 'gospel', rap: 'rap' };

/** Petit rangement sur le téléphone (AsyncStorage dans l'app, une simple table dans les tests) */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export type SongRequest = { title: string; artist: string };

export type PreparedSong = {
  ref: SongRef;
  playback: PlaybackInfo;
  /** null si la chanson n'a pas de paroles synchronisées ou si leur affichage n'est pas autorisé */
  lyrics: SyncedLyrics | null;
  rights: SongRights;
};

export type CatalogOptions = {
  providers: KaraokeProvider[];
  flags?: ProviderFlags;
  /** pays de l'utilisateur (code ISO), « ?? » si inconnu */
  territory: string;
  store?: KeyValueStore;
  /** identifiant du membre, pour ranger ses favoris à part */
  userKey?: string;
  /** où part une demande de chanson (la base de Zembo dans l'app) */
  onSongRequest?: (r: SongRequest) => Promise<void>;
  now?: () => number;
};

const RECENT_MAX = 20;

/** Pays du téléphone d'après sa langue régionale (« fr-CI » → « CI ») ; « ?? » si on ne sait pas */
export function deviceTerritory(): string {
  try {
    const loc = Intl.DateTimeFormat().resolvedOptions().locale;
    const m = /[-_]([A-Za-z]{2})\b/.exec(loc);
    return m ? m[1].toUpperCase() : '??';
  } catch {
    return '??';
  }
}

/** Fusionne les fiches d'une même chanson venues de plusieurs fournisseurs, en gardant toutes les versions */
export function mergeSongs(lists: KaraokeSong[][]): KaraokeSong[] {
  const by = new Map<string, KaraokeSong>();
  for (const list of lists) {
    for (const s of list) {
      const had = by.get(s.key);
      if (!had) {
        by.set(s.key, { ...s, genres: [...s.genres], versions: [...s.versions] });
        continue;
      }
      for (const v of s.versions) {
        if (!had.versions.some((x) => x.provider === v.provider && x.providerSongId === v.providerSongId)) had.versions.push(v);
      }
      had.genres = [...new Set([...had.genres, ...s.genres])];
      had.coverUrl ??= s.coverUrl;
      had.year ??= s.year;
      had.popularity = Math.max(had.popularity ?? 0, s.popularity ?? 0) || undefined;
    }
  }
  return [...by.values()];
}

export const refOf = (song: KaraokeSong, v: SongVersion): SongRef => ({
  key: song.key,
  provider: v.provider,
  providerSongId: v.providerSongId,
  title: song.title,
  artist: song.artist,
  durationMs: v.durationMs,
});

export class MusicCatalogService {
  private readonly providers: KaraokeProvider[];
  private flags: ProviderFlags;
  private readonly territory: string;
  private readonly store?: KeyValueStore;
  private readonly userKey: string;
  private readonly onSongRequest?: (r: SongRequest) => Promise<void>;
  private readonly now: () => number;
  private browseCache: { at: number; songs: KaraokeSong[] } | null = null;

  constructor(o: CatalogOptions) {
    this.providers = o.providers;
    this.flags = { ...DEFAULT_FLAGS, ...o.flags };
    this.territory = o.territory;
    this.store = o.store;
    this.userKey = o.userKey ?? 'anon';
    this.onSongRequest = o.onSongRequest;
    this.now = o.now ?? Date.now;
  }

  setFlags(flags: ProviderFlags) {
    this.flags = { ...this.flags, ...flags };
    this.browseCache = null;
  }

  isEnabled(id: ProviderId) {
    return this.flags[id] === true;
  }

  private enabled(): KaraokeProvider[] {
    return this.providers.filter((p) => this.isEnabled(p.id));
  }

  private provider(id: ProviderId): KaraokeProvider {
    const p = this.providers.find((x) => x.id === id);
    if (!p || !this.isEnabled(id)) throw new KaraokeCatalogError('provider-off', 'Ce catalogue n’est pas encore ouvert sur Zembo.');
    return p;
  }

  /** État de chaque fournisseur (pour l'écran d'administration et le diagnostic) */
  async providerStatuses(): Promise<{ id: ProviderId; label: string; enabled: boolean; status: ProviderStatus }[]> {
    return Promise.all(
      this.providers.map(async (p) => ({
        id: p.id,
        label: p.label,
        enabled: this.isEnabled(p.id),
        status: this.isEnabled(p.id) ? await p.status() : ({ ready: false, reason: 'disabled', message: 'Catalogue éteint.' } as ProviderStatus),
      })),
    );
  }

  /** Recherche sur tous les fournisseurs allumés ; un fournisseur en panne n'empêche pas les autres de répondre */
  async search(query: SearchQuery): Promise<KaraokeSong[]> {
    const lists = await Promise.all(this.enabled().map((p) => p.searchSongs(query).catch(() => [] as KaraokeSong[])));
    const merged = mergeSongs(lists);
    const text = query.text ? fold(query.text) : '';
    const score = (s: KaraokeSong) => {
      let n = s.popularity ?? 0;
      if (text) {
        const title = fold(s.title);
        if (title === text) n += 1000;
        else if (title.startsWith(text)) n += 500;
        if (fold(s.artist) === text) n += 800;
      }
      // une chanson qu'on peut chanter ici passe avant une chanson bloquée
      if (this.availability(s).available) n += 2000;
      return n;
    };
    merged.sort((a, b) => score(b) - score(a) || a.title.localeCompare(b.title));
    return query.limit ? merged.slice(0, query.limit) : merged;
  }

  async searchArtists(text: string): Promise<ArtistHit[]> {
    const lists = await Promise.all(this.enabled().map((p) => p.searchArtists(text).catch(() => [] as ArtistHit[])));
    const by = new Map<string, ArtistHit>();
    for (const h of lists.flat()) {
      const k = fold(h.name);
      const had = by.get(k);
      if (!had) by.set(k, { ...h, providers: [...h.providers] });
      else {
        had.songs += h.songs;
        had.providers = [...new Set([...had.providers, ...h.providers])];
      }
    }
    return [...by.values()].sort((a, b) => b.songs - a.songs);
  }

  /** Tout le catalogue ouvert (gardé une minute en mémoire) */
  async browse(): Promise<KaraokeSong[]> {
    if (this.browseCache && this.now() - this.browseCache.at < 60_000) return this.browseCache.songs;
    const songs = await this.search({});
    this.browseCache = { at: this.now(), songs };
    return songs;
  }

  async section(id: SectionId, limit = 20): Promise<KaraokeSong[]> {
    if (id === 'favorites') return this.favorites();
    if (id === 'recent') return this.recents();
    const all = await this.browse();
    const year = new Date(this.now()).getFullYear();
    const byPop = (a: KaraokeSong, b: KaraokeSong) => (b.popularity ?? 0) - (a.popularity ?? 0);
    let out: KaraokeSong[];
    if (id === 'trending') out = [...all].sort(byPop);
    else if (id === 'new') out = all.filter((s) => (s.year ?? 0) >= year - 1).sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || byPop(a, b));
    else if (id === 'french') out = all.filter((s) => s.language === 'fr' && (s.genres.includes('chanson-francaise') || s.genres.includes('pop') || s.genres.includes('rap') || s.genres.includes('rnb'))).sort(byPop);
    else if (id === 'classics') out = all.filter((s) => s.genres.includes('classiques') || (!!s.year && s.year <= year - 15)).sort(byPop);
    else out = all.filter((s) => s.genres.includes(GENRE_OF[id]!)).sort(byPop);
    return out.slice(0, limit);
  }

  /** Peut-on chanter cette chanson en live, ici et maintenant ? */
  availability(song: KaraokeSong, uses: SongUse[] = LIVE_USES): SongAvailability {
    return pickVersion(song.versions, uses, this.territory, this.now(), (v) => this.isEnabled(v.provider)).availability;
  }

  /** La version à utiliser pour cette chanson (la première autorisée), ou null */
  bestVersion(song: KaraokeSong, uses: SongUse[] = LIVE_USES): SongVersion | null {
    return pickVersion(song.versions, uses, this.territory, this.now(), (v) => this.isEnabled(v.provider)).version;
  }

  /** Référence prête à être partagée dans la salle ; lève une erreur lisible si la chanson est bloquée */
  select(song: KaraokeSong, uses: SongUse[] = LIVE_USES): SongRef {
    const r = pickVersion(song.versions, uses, this.territory, this.now(), (v) => this.isEnabled(v.provider));
    if (!r.version) throw new KaraokeCatalogError(r.availability.available ? 'unknown-song' : r.availability.reason, r.availability.available ? 'Chanson introuvable.' : r.availability.message);
    return refOf(song, r.version);
  }

  /**
   * Prépare une chanson pour la lecture : droits vérifiés AVANT de demander quoi que ce soit au fournisseur,
   * puis source audio et paroles. Un usage non autorisé est bloqué ici, pour tout le monde.
   */
  async prepare(ref: SongRef, opts: { uses?: SongUse[]; room?: string; performanceId?: string } = {}): Promise<PreparedSong> {
    const uses = opts.uses ?? LIVE_USES;
    const p = this.provider(ref.provider);
    const rights = await p.getRights(ref.providerSongId);
    const ok = checkUses(rights, uses.filter((u) => u !== 'lyricsDisplay'), this.territory, this.now());
    if (!ok.available || !rights) throw new KaraokeCatalogError(ok.available ? 'not-licensed' : ok.reason, ok.available ? 'Cette chanson n’a pas d’autorisation enregistrée.' : ok.message);
    const playback = await p.getPlaybackInfo(ref.providerSongId, { territory: this.territory, uses: uses.filter((u) => u !== 'lyricsDisplay'), room: opts.room, performanceId: opts.performanceId });
    // les paroles ne s'affichent que si le fournisseur l'autorise ; sinon la chanson se joue sans paroles
    const lyrics = checkUses(rights, ['lyricsDisplay'], this.territory, this.now()).available ? await p.getSyncedLyrics(ref.providerSongId).catch(() => null) : null;
    return { ref, playback, lyrics, rights };
  }

  // ── favoris et dernières chansons (gardés sur le téléphone) ──

  private key(kind: 'fav' | 'recent') {
    return `zembo.karaoke.${kind}.${this.userKey}`;
  }

  private async readList(kind: 'fav' | 'recent'): Promise<KaraokeSong[]> {
    if (!this.store) return [];
    try {
      const raw = await this.store.getItem(this.key(kind));
      const list = raw ? (JSON.parse(raw) as KaraokeSong[]) : [];
      return Array.isArray(list) ? list.filter((s) => s && typeof s.key === 'string' && Array.isArray(s.versions)) : [];
    } catch {
      return [];
    }
  }

  private async writeList(kind: 'fav' | 'recent', list: KaraokeSong[]) {
    await this.store?.setItem(this.key(kind), JSON.stringify(list)).catch(() => {});
  }

  favorites(): Promise<KaraokeSong[]> {
    return this.readList('fav');
  }

  async isFavorite(key: string): Promise<boolean> {
    return (await this.favorites()).some((s) => s.key === key);
  }

  /** Ajoute ou retire des favoris ; renvoie le nouvel état */
  async toggleFavorite(song: KaraokeSong): Promise<boolean> {
    const list = await this.favorites();
    const had = list.some((s) => s.key === song.key);
    await this.writeList('fav', had ? list.filter((s) => s.key !== song.key) : [song, ...list]);
    return !had;
  }

  recents(): Promise<KaraokeSong[]> {
    return this.readList('recent');
  }

  /** À appeler quand une chanson a été chantée */
  async addRecent(song: KaraokeSong) {
    const list = await this.recents();
    await this.writeList('recent', [song, ...list.filter((s) => s.key !== song.key)].slice(0, RECENT_MAX));
  }

  /** Retrouve la fiche d'une chanson à partir de sa référence */
  async songOf(ref: SongRef): Promise<KaraokeSong | null> {
    try {
      return await this.provider(ref.provider).getSong(ref.providerSongId);
    } catch {
      return null;
    }
  }

  /** « Demander une chanson » : un titre absent du catalogue, transmis à l'équipe Zembo */
  async requestSong(r: SongRequest): Promise<void> {
    const title = r.title.trim().slice(0, 120);
    const artist = r.artist.trim().slice(0, 120);
    if (!title) throw new KaraokeCatalogError('unknown-song', 'Écris le titre de la chanson.');
    if (!this.onSongRequest) throw new KaraokeCatalogError('no-access', 'Les demandes de chansons ne sont pas encore ouvertes.');
    await this.onSongRequest({ title, artist });
  }
}
