// Zembo Karaoke : les formes de données communes à tout le module.
// Rien ici ne dépend d'un fournisseur précis (KaraFun, Stingray, Zembo Originals, démonstration).

// ───────── Catalogue ─────────

export type ProviderId = 'mock' | 'zembo-originals' | 'karafun' | 'stingray';

export type KaraokeGenre =
  | 'afrobeats'
  | 'rnb'
  | 'chanson-francaise'
  | 'musique-africaine'
  | 'classiques'
  | 'gospel'
  | 'rap'
  | 'pop';

/** Ce qu'on a le droit de faire avec une chanson (point 17 du cahier des charges). Tout est interdit par défaut. */
export type SongRights = {
  provider: ProviderId;
  /** codes pays ISO (ex. « FR », « CI ») ; « * » = monde entier */
  territories: string[];
  /** lecture pour soi (répétition) */
  playback: boolean;
  /** diffusion publique dans un live */
  publicBroadcast: boolean;
  /** affichage des paroles */
  lyricsDisplay: boolean;
  /** cadeaux et revenus pendant la performance */
  monetization: boolean;
  /** enregistrement de la performance */
  recording: boolean;
  /** rediffusion après le live */
  replay: boolean;
  /** fin des droits (ms depuis 1970) ; null = pas de date de fin */
  expiresAt: number | null;
};

export type SongUse = 'playback' | 'publicBroadcast' | 'lyricsDisplay' | 'monetization' | 'recording' | 'replay';

/** Pistes audio qu'un fournisseur propose pour une chanson */
export type AudioTrackKind = 'instrumental' | 'guide-vocal';

/** Une version d'une chanson chez un fournisseur (la même chanson peut exister chez plusieurs) */
export type SongVersion = {
  provider: ProviderId;
  /** identifiant de la chanson chez ce fournisseur */
  providerSongId: string;
  /** précision affichée (ex. « Version courte », « Tonalité d'origine ») */
  label?: string;
  durationMs: number;
  tracks: AudioTrackKind[];
  hasSyncedLyrics: boolean;
  rights: SongRights;
};

/** Une chanson du catalogue unifié : une fiche, une ou plusieurs versions */
export type KaraokeSong = {
  /** clé stable du catalogue unifié : titre + artiste normalisés */
  key: string;
  title: string;
  artist: string;
  genres: KaraokeGenre[];
  /** langue des paroles (code ISO, ex. « fr ») */
  language: string;
  /** pochette : adresse d'image, ou null (l'app dessine alors une pochette aux couleurs de la chanson) */
  coverUrl: string | null;
  /** année de sortie, pour « Nouveautés » et « Grands classiques » */
  year?: number;
  /** popularité entre 0 et 100, pour « Tendances du moment » */
  popularity?: number;
  versions: SongVersion[];
};

/** Référence d'une chanson dans la base : jamais le fichier ni les paroles, seulement de quoi la retrouver */
export type SongRef = {
  key: string;
  provider: ProviderId;
  providerSongId: string;
  title: string;
  artist: string;
  durationMs: number;
};

export type SongAvailability =
  | { available: true }
  | { available: false; reason: 'territory' | 'expired' | 'not-licensed' | 'provider-off' | 'no-access' | 'unknown-song'; message: string };

/** De quoi lire une chanson. Le fournisseur décide de la forme ; l'app ne garde jamais le fichier. */
export type PlaybackInfo = {
  ref: SongRef;
  /** source du lecteur : fichier de l'app (démonstration) ou adresse de lecture sécurisée du fournisseur */
  instrumental: number | { uri: string; headers?: Record<string, string> };
  guideVocal?: number | { uri: string; headers?: Record<string, string> };
  /** l'adresse de lecture expire à cette heure (ms) ; null = n'expire pas */
  expiresAt: number | null;
  /** le fournisseur autorise à préparer la chanson en avance */
  preloadAllowed: boolean;
  /** le fournisseur autorise à garder le fichier sur le téléphone (jamais supposé : faux par défaut) */
  cacheAllowed: boolean;
};

// ───────── Paroles ─────────

export type LyricWord = { text: string; startTimeMs: number; endTimeMs: number };
export type LyricLine = { lineId: number; text: string; startTimeMs: number; endTimeMs: number; words: LyricWord[] };
/** Paroles normalisées : la seule forme que connaît l'affichage */
export type SyncedLyrics = { lines: LyricLine[]; durationMs: number; language?: string };

// ───────── Salle, session, performance ─────────

export type KaraokeMode = 'solo' | 'party' | 'battle' | 'duo';

/** Qui peut demander à chanter : tout le monde, les abonnés de l'hôte, ou seulement les personnes invitées par l'hôte */
export type JoinPolicy = 'all' | 'followers' | 'invite';

export type KaraokeRoomConfig = {
  title: string;
  mode: KaraokeMode;
  /** image de couverture (facultative) */
  coverUrl: string | null;
  join: JoinPolicy;
  /** première chanson de l'hôte, ou null pour démarrer sans chanson */
  firstSong: SongRef | null;
  comments: 'all' | 'followers' | 'none';
};

export type PerformanceStatus = 'WAITING' | 'LOADING' | 'READY' | 'COUNTDOWN' | 'PLAYING' | 'PAUSED' | 'COMPLETED' | 'CANCELLED' | 'ERROR';

export type Singer = { uid: string; pseudo: string };

/** Comment la musique arrive aux spectateurs */
export type AudioDelivery =
  /** chaque téléphone joue l'instrumental, calé sur la voix reçue (ce que permet le SDK actuel) */
  | 'local-sync'
  /** l'instrumental est mélangé à la voix du chanteur dans le flux du live (module natif, à venir) : les spectateurs ne jouent rien eux-mêmes */
  | 'singer-mix';

/** Repère de synchronisation : « la musique était à cette position à cette heure » */
export type SyncPoint = {
  /** position dans la chanson (ms) */
  positionMs: number;
  /** heure du téléphone du chanteur au moment de la mesure (ms) */
  atMs: number;
  /** numéro qui augmente à chaque repère : un repère plus ancien est ignoré */
  seq: number;
  /** vitesse de lecture (1 = normale) */
  rate: number;
  playing: boolean;
};

export type SyncInfo = {
  delivery: AudioDelivery;
  /** retard de ce que le chanteur entend par rapport à son lecteur (écouteurs Bluetooth…), en ms */
  singerOutputLatencyMs: number;
  /** retard moyen de la voix reçue par rapport aux repères reçus (encodage, réseau, tampon), en ms */
  voiceLagMs: number;
  last: SyncPoint | null;
};

export type Performance = {
  /** identifiant de la performance (unique dans la salle) */
  id: string;
  singer: Singer;
  /** deuxième voix : réservé au Duo, toujours null tant que le Duo n'est pas activé */
  partner: Singer | null;
  song: SongRef;
  status: PerformanceStatus;
  /** fin du décompte de 3 secondes = début de la chanson (heure de l'hôte, ms) ; 0 tant que le décompte n'est pas lancé */
  startAtMs: number;
  /** message affiché quand status = ERROR */
  error?: string | null;
  /** applaudissements et cadeaux reçus pendant la performance */
  applause: number;
  gifts: number;
  /** durée réellement jouée (ms), pour le journal d'utilisation */
  playedMs: number;
};

/**
 * requested : demande en attente de l'hôte · accepted : dans la file · invited : invité par l'hôte, n'a pas encore
 * choisi sa chanson · next : c'est son tour, on attend qu'il dise « prêt » · ready : prêt à monter
 */
export type QueueStatus = 'requested' | 'accepted' | 'invited' | 'next' | 'ready';

export type QueueEntry = {
  uid: string;
  pseudo: string;
  /** null tant qu'une personne invitée par l'hôte n'a pas choisi sa chanson */
  song: SongRef | null;
  status: QueueStatus;
  /** heure de la demande (ms) */
  at: number;
};

export type BattlePhase = 'setup' | 'first' | 'second' | 'voting' | 'result';

export type BattleState = {
  id: string;
  phase: BattlePhase;
  /** les deux chanteurs, dans l'ordre de passage */
  singers: [Singer, Singer];
  songs: [SongRef | null, SongRef | null];
  /** fin du vote (heure de l'hôte, ms) */
  voteEndsAtMs: number;
  /** voix comptées par l'hôte, par chanteur */
  tally: [number, number];
  /** 0 ou 1 : le gagnant ; 'tie' : égalité ; null : pas encore de résultat */
  winner: 0 | 1 | 'tie' | null;
};

/** L'état de la salle, publié par le téléphone de l'hôte et suivi par tout le monde (point 10) */
export type KaraokeSessionState = {
  /** version de la forme des données */
  v: 1;
  room: string;
  mode: KaraokeMode;
  hostUid: string;
  join: JoinPolicy;
  performance: Performance | null;
  queue: QueueEntry[];
  battle: BattleState | null;
  sync: SyncInfo;
  /** dernière performance terminée, pour l'écran de fin */
  last: Performance | null;
  /** chansons déjà chantées dans cette salle (les plus récentes d'abord) */
  history: SongRef[];
};

// ───────── Réglages audio du chanteur ─────────

export type SingerAudioSettings = {
  /** entre 0 et 1 */
  instrumentalVolume: number;
  micVolume: number;
  guideVocalOn: boolean;
  guideVocalVolume: number;
  reverb: number;
  /** réduction du bruit pensée pour le chant (ne coupe pas les notes tenues) */
  noiseReduction: boolean;
  /** demi-tons, entre -6 et +6 */
  keyShift: number;
  /** vitesse, entre 0.8 et 1.2 */
  tempo: number;
  /** décalage réglé par le chanteur pour ses écouteurs (ms) */
  outputLatencyMs: number;
};

export const DEFAULT_AUDIO_SETTINGS: SingerAudioSettings = {
  instrumentalVolume: 0.8,
  micVolume: 1,
  guideVocalOn: false,
  guideVocalVolume: 0.5,
  reverb: 0,
  noiseReduction: false,
  keyShift: 0,
  tempo: 1,
  outputLatencyMs: 0,
};

// ───────── Journal d'utilisation (rapports de redevances) ─────────

export type UsageLogEntry = {
  song: SongRef;
  provider: ProviderId;
  room: string;
  performanceId: string;
  singerUid: string;
  /** début de la lecture (ms depuis 1970) */
  startedAtMs: number;
  playedMs: number;
  /** pays du live (code ISO) ou « ?? » si inconnu */
  territory: string;
  /** nombre de spectateurs au plus fort de la performance */
  peakViewers: number;
  mode: KaraokeMode;
  completed: boolean;
};
