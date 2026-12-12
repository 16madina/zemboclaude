import type { AudioTrackKind, KaraokeGenre, KaraokeSong, PlaybackInfo, ProviderId, SongAvailability, SongRights, SongUse, SyncedLyrics } from '../types';

// L'interface commune à tous les fournisseurs de karaoké (KaraFun, Stingray, Zembo Originals, démonstration).
// Le reste de l'app ne parle qu'à cette interface, par le MusicCatalogService : ajouter ou retirer un
// fournisseur ne change rien aux écrans.
//
// Les méthodes et les formats seront ajustés aux documentations officielles de KaraFun et de Stingray
// quand les accès seront ouverts ; chaque fournisseur a son adaptateur, qui traduit vers ces formes.

export type SearchQuery = {
  /** texte libre : titre ou artiste */
  text?: string;
  artist?: string;
  genre?: KaraokeGenre;
  /** langue des paroles (code ISO) */
  language?: string;
  limit?: number;
};

export type ArtistHit = { name: string; songs: number; providers: ProviderId[] };

export type ProviderStatus =
  | { ready: true }
  | { ready: false; reason: 'disabled' | 'no-access' | 'error'; message: string };

/** Pourquoi on demande la lecture : décide des droits à vérifier */
export type PlaybackContext = {
  /** pays du live (code ISO), « ?? » si inconnu */
  territory: string;
  uses: SongUse[];
  /** salle et performance, pour le suivi d'utilisation côté fournisseur */
  room?: string;
  performanceId?: string;
};

export interface KaraokeProvider {
  readonly id: ProviderId;
  /** nom affiché (ex. « KaraFun ») */
  readonly label: string;
  /** le fournisseur est-il utilisable maintenant (accès configurés, service joignable) */
  status(): Promise<ProviderStatus>;
  /** rechercher une chanson (titre, artiste, genre, langue) */
  searchSongs(query: SearchQuery): Promise<KaraokeSong[]>;
  /** rechercher un artiste */
  searchArtists(text: string): Promise<ArtistHit[]>;
  /** métadonnées d'une chanson */
  getSong(providerSongId: string): Promise<KaraokeSong | null>;
  /** disponibilité selon le territoire */
  getAvailability(providerSongId: string, territory: string): Promise<SongAvailability>;
  /** informations de lecture (source audio autorisée, durée de validité) */
  getPlaybackInfo(providerSongId: string, ctx: PlaybackContext): Promise<PlaybackInfo>;
  /** paroles synchronisées, déjà normalisées par l'adaptateur du fournisseur */
  getSyncedLyrics(providerSongId: string): Promise<SyncedLyrics | null>;
  /** pistes audio disponibles (instrumental, voix guide) */
  getAudioTracks(providerSongId: string): Promise<AudioTrackKind[]>;
  /** autorisations de diffusion */
  getRights(providerSongId: string): Promise<SongRights | null>;
}

/** Erreur « ce n'est pas autorisé / pas disponible », avec un message à montrer tel quel */
export class KaraokeCatalogError extends Error {
  constructor(
    readonly code: 'territory' | 'expired' | 'not-licensed' | 'provider-off' | 'no-access' | 'unknown-song' | 'network',
    message: string,
  ) {
    super(message);
    this.name = 'KaraokeCatalogError';
  }
}

/** Texte comparable : minuscules, sans accents ni ponctuation */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Clé d'une chanson dans le catalogue unifié : la même chanson chez deux fournisseurs a la même clé,
 * ce qui permet de fusionner les doublons en gardant chaque version.
 * On retire les mentions entre parenthèses (« (Karaoke Version) », « (feat. …) ») qui varient d'un catalogue à l'autre.
 */
export function songKey(title: string, artist: string): string {
  const strip = (s: string) => s.replace(/[([{][^)\]}]*[)\]}]/g, ' ').replace(/\b(feat|ft|featuring)\b.*$/i, ' ');
  return `${fold(strip(title))}|${fold(strip(artist))}`;
}

/** Une recherche correspond-elle à cette chanson */
export function matches(song: KaraokeSong, q: SearchQuery): boolean {
  if (q.genre && !song.genres.includes(q.genre)) return false;
  if (q.language && song.language !== q.language) return false;
  if (q.artist && !fold(song.artist).includes(fold(q.artist))) return false;
  if (q.text) {
    const hay = `${fold(song.title)} ${fold(song.artist)}`;
    // tous les mots tapés doivent s'y trouver, dans n'importe quel ordre
    if (!fold(q.text).split(' ').filter(Boolean).every((w) => hay.includes(w))) return false;
  }
  return true;
}
