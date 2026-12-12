import type { PlaybackInfo } from '../types';
import { PlaybackClock } from '../session/sync';

// KaraokePlayer : le lecteur du karaoké, indépendant des écrans et des fournisseurs.
// Il sait charger, lire, mettre en pause, reprendre, arrêter, se déplacer, et dit à tout moment où en est
// la musique (c'est cette position que suivent les paroles). Le son lui-même passe par un « adaptateur »
// (AudioBackend) : celui d'Expo aujourd'hui, celui du module natif de mixage demain, un faux dans les tests.
//
// Il ne télécharge ni ne garde aucun fichier : il lit la source que le fournisseur autorise, c'est tout.

export type PlayerState = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'error';

export type PlayerSnapshot = {
  state: PlayerState;
  /** identifiant de la chanson chargée (clé du catalogue) */
  songKey: string | null;
  durationMs: number;
  /** le lecteur attend des données (réseau lent) */
  buffering: boolean;
  /** message d'erreur à montrer quand state = 'error' */
  error: string | null;
  rate: number;
};

export type AudioSourceRef = PlaybackInfo['instrumental'];

export type BackendEvent = { type: 'ended' } | { type: 'buffering'; on: boolean } | { type: 'error'; message: string };

/** Ce que le lecteur demande à la couche audio (un adaptateur par plateforme ou par fournisseur) */
export interface AudioBackend {
  /** charge une source et renvoie sa durée ; rejette si elle ne peut pas être lue */
  load(source: AudioSourceRef): Promise<{ durationMs: number }>;
  play(): void;
  pause(): void;
  seek(positionMs: number): Promise<void>;
  setVolume(volume: number): void;
  setRate(rate: number): void;
  /** position réelle du lecteur, lue à l'instant (ms) */
  position(): number;
  onEvent(cb: (e: BackendEvent) => void): () => void;
  release(): void;
}

export type BackendFactory = () => AudioBackend;

const NETWORK_ERROR = 'La musique n’a pas pu être chargée. Vérifie ta connexion.';
/** Écart toléré entre l'instrumental et la voix guide avant de la recaler */
const GUIDE_DRIFT_MS = 60;

export class KaraokePlayer {
  private main: AudioBackend | null = null;
  private guide: AudioBackend | null = null;
  private offMain: (() => void) | null = null;
  private snap: PlayerSnapshot = { state: 'idle', songKey: null, durationMs: 0, buffering: false, error: null, rate: 1 };
  private listeners = new Set<(s: PlayerSnapshot) => void>();
  private endListeners = new Set<() => void>();
  private clock = new PlaybackClock();
  private lastRaw = -1;
  private loadSeq = 0;
  private info: PlaybackInfo | null = null;
  private volume = 0.8;
  private guideOn = false;
  private guideVolume = 0.5;
  private guideTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly makeBackend: BackendFactory,
    private readonly now: () => number = Date.now,
  ) {}

  get snapshot() {
    return this.snap;
  }

  /** La chanson chargée a-t-elle une voix guide ? */
  get hasGuide() {
    return !!this.guide;
  }

  subscribe(cb: (s: PlayerSnapshot) => void) {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  /** Fin de chanson (la musique est arrivée au bout) */
  onEnded(cb: () => void) {
    this.endListeners.add(cb);
    return () => void this.endListeners.delete(cb);
  }

  private set(patch: Partial<PlayerSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((cb) => cb(this.snap));
  }

  private dropBackends() {
    this.offMain?.();
    this.offMain = null;
    if (this.guideTimer) clearInterval(this.guideTimer);
    this.guideTimer = null;
    try {
      this.main?.release();
      this.guide?.release();
    } catch {
      // déjà libéré
    }
    this.main = null;
    this.guide = null;
  }

  /**
   * Charge une chanson. Si une autre chanson est demandée entre-temps, ce chargement est abandonné
   * (changement de chanson pendant un chargement).
   */
  async load(info: PlaybackInfo): Promise<boolean> {
    const seq = ++this.loadSeq;
    this.dropBackends();
    this.info = info;
    this.lastRaw = -1;
    this.clock.sample(0, this.now(), false, 1);
    this.set({ state: 'loading', songKey: info.ref.key, durationMs: info.ref.durationMs, buffering: false, error: null, rate: 1 });
    const main = this.makeBackend();
    let guide: AudioBackend | null = null;
    try {
      const { durationMs } = await main.load(info.instrumental);
      if (info.guideVocal !== undefined) {
        guide = this.makeBackend();
        // une voix guide qui ne charge pas n'empêche pas de chanter
        await guide.load(info.guideVocal).catch(() => {
          guide?.release();
          guide = null;
        });
      }
      if (seq !== this.loadSeq) {
        main.release();
        guide?.release();
        return false;
      }
      this.main = main;
      this.guide = guide;
      main.setVolume(this.volume);
      guide?.setVolume(this.guideOn ? this.guideVolume : 0);
      this.offMain = main.onEvent((e) => this.onBackend(e));
      this.set({ state: 'ready', durationMs: durationMs > 0 ? durationMs : info.ref.durationMs });
      return true;
    } catch (e) {
      main.release();
      guide?.release();
      if (seq !== this.loadSeq) return false;
      this.set({ state: 'error', error: e instanceof Error && e.message ? e.message : NETWORK_ERROR });
      return false;
    }
  }

  /** Recharge la même chanson après une erreur (réseau revenu) */
  retry(): Promise<boolean> {
    return this.info ? this.load(this.info) : Promise.resolve(false);
  }

  private onBackend(e: BackendEvent) {
    if (e.type === 'buffering') this.set({ buffering: e.on });
    else if (e.type === 'error') {
      this.resample(false);
      this.guide?.pause();
      this.set({ state: 'error', error: e.message || NETWORK_ERROR, buffering: false });
    } else if (e.type === 'ended') {
      if (this.snap.state !== 'playing' && this.snap.state !== 'paused') return;
      this.guide?.pause();
      this.clock.sample(this.snap.durationMs, this.now(), false, 1);
      this.set({ state: 'ended', buffering: false });
      this.endListeners.forEach((cb) => cb());
    }
  }

  private resample(playing: boolean) {
    if (!this.main) return;
    this.lastRaw = this.main.position();
    this.clock.sample(this.lastRaw, this.now(), playing, this.snap.rate);
  }

  play() {
    if (!this.main || (this.snap.state !== 'ready' && this.snap.state !== 'paused')) return;
    this.main.play();
    this.guide?.play();
    this.resample(true);
    this.set({ state: 'playing' });
    if (this.guide && !this.guideTimer) this.guideTimer = setInterval(() => this.alignGuide(), 2000);
  }

  pause() {
    if (!this.main || this.snap.state !== 'playing') return;
    this.main.pause();
    this.guide?.pause();
    this.resample(false);
    this.set({ state: 'paused' });
  }

  /** Reprise après une pause */
  resume() {
    this.play();
  }

  /** Arrêt : la musique s'arrête et revient au début, prête à repartir */
  async stop() {
    if (!this.main || this.snap.state === 'idle' || this.snap.state === 'loading' || this.snap.state === 'error') return;
    this.main.pause();
    this.guide?.pause();
    await Promise.all([this.main.seek(0), this.guide?.seek(0)]).catch(() => {});
    this.lastRaw = 0;
    this.clock.sample(0, this.now(), false, this.snap.rate);
    this.set({ state: 'ready', buffering: false });
  }

  /** Change de position ; les paroles se recalent toutes seules puisqu'elles lisent la position du lecteur */
  async seek(positionMs: number) {
    if (!this.main) return;
    const to = Math.min(Math.max(0, positionMs), this.snap.durationMs || positionMs);
    await Promise.all([this.main.seek(to), this.guide?.seek(to)]).catch(() => {});
    this.lastRaw = to;
    this.clock.sample(to, this.now(), this.snap.state === 'playing', this.snap.rate);
    if (this.snap.state === 'ended') this.set({ state: 'paused' });
  }

  /** Position réelle de la musique (ms) : mesure du lecteur, prolongée entre deux mesures */
  positionMs(): number {
    if (!this.main) return 0;
    if (this.snap.state === 'ended') return this.snap.durationMs;
    const raw = this.main.position();
    if (raw !== this.lastRaw) {
      this.lastRaw = raw;
      this.clock.sample(raw, this.now(), this.snap.state === 'playing' && !this.snap.buffering, this.snap.rate);
    }
    return this.clock.positionAt(this.now(), this.snap.durationMs || undefined);
  }

  setVolume(volume: number) {
    this.volume = Math.min(1, Math.max(0, volume));
    this.main?.setVolume(this.volume);
  }

  /** Voix guide : activée ou non, et son volume (sans effet si la chanson n'en a pas) */
  setGuide(on: boolean, volume: number) {
    this.guideOn = on;
    this.guideVolume = Math.min(1, Math.max(0, volume));
    this.guide?.setVolume(on ? this.guideVolume : 0);
  }

  /** Vitesse de lecture (rattrapage de synchronisation côté spectateur) */
  setRate(rate: number) {
    if (rate === this.snap.rate) return;
    this.resample(this.snap.state === 'playing');
    this.main?.setRate(rate);
    this.guide?.setRate(rate);
    this.snap = { ...this.snap, rate };
    this.clock.sample(this.lastRaw < 0 ? 0 : this.lastRaw, this.now(), this.snap.state === 'playing', rate);
  }

  private alignGuide() {
    if (!this.main || !this.guide || this.snap.state !== 'playing') return;
    const at = this.main.position();
    if (Math.abs(this.guide.position() - at) > GUIDE_DRIFT_MS) void this.guide.seek(at).catch(() => {});
  }

  /** Changement de chanson ou sortie de la salle : tout est libéré */
  unload() {
    this.loadSeq += 1;
    this.dropBackends();
    this.info = null;
    this.set({ state: 'idle', songKey: null, durationMs: 0, buffering: false, error: null, rate: 1 });
  }
}
