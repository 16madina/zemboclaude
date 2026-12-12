import { createAudioPlayer, type AudioPlayer, type AudioStatus } from 'expo-audio';
import type { AudioBackend, AudioSourceRef, BackendEvent } from './KaraokePlayer';

// Adaptateur du KaraokePlayer vers le lecteur d'Expo (expo-audio 58).
// Lecture en continu depuis la source donnée par le fournisseur : rien n'est téléchargé d'avance ni gardé
// (`downloadFirst` reste désactivé), conformément à ce que les catalogues sous licence imposent en général.

const LOAD_TIMEOUT_MS = 20_000;

export class ExpoAudioBackend implements AudioBackend {
  private player: AudioPlayer | null = null;
  private sub: { remove(): void } | null = null;
  private listeners = new Set<(e: BackendEvent) => void>();
  private buffering = false;

  private emit(e: BackendEvent) {
    this.listeners.forEach((cb) => cb(e));
  }

  load(source: AudioSourceRef): Promise<{ durationMs: number }> {
    this.release();
    // mesures fréquentes de la position (les paroles la relisent en continu) ; la session audio reste active
    // à la fin de la chanson, sinon l'iPhone couperait aussi le micro du live
    const player = createAudioPlayer(source, { updateInterval: 100, keepAudioSessionActive: true });
    this.player = player;
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('La musique met trop de temps à charger. Vérifie ta connexion.'));
      }, LOAD_TIMEOUT_MS);
      const onStatus = (st: AudioStatus) => {
        if (!settled) {
          if (st.error) {
            settled = true;
            clearTimeout(timer);
            reject(new Error('La musique n’a pas pu être chargée.'));
          } else if (st.isLoaded && st.duration > 0) {
            settled = true;
            clearTimeout(timer);
            resolve({ durationMs: Math.round(st.duration * 1000) });
          }
          return;
        }
        if (st.error) this.emit({ type: 'error', message: 'La lecture s’est interrompue. Vérifie ta connexion.' });
        if (st.isBuffering !== this.buffering) {
          this.buffering = st.isBuffering;
          this.emit({ type: 'buffering', on: st.isBuffering });
        }
        if (st.didJustFinish) this.emit({ type: 'ended' });
      };
      this.sub = player.addListener('playbackStatusUpdate', onStatus);
      // déjà chargé (fichier de l'app) avant que l'écoute soit posée
      if (player.isLoaded && player.duration > 0) {
        settled = true;
        clearTimeout(timer);
        resolve({ durationMs: Math.round(player.duration * 1000) });
      }
    });
  }

  play() {
    try {
      this.player?.play();
    } catch {
      this.emit({ type: 'error', message: 'La lecture n’a pas pu démarrer.' });
    }
  }

  pause() {
    try {
      this.player?.pause();
    } catch {
      // lecteur déjà libéré
    }
  }

  async seek(positionMs: number) {
    // tolérance nulle : on veut la position exacte (iPhone), pas l'image clé la plus proche
    await this.player?.seekTo(positionMs / 1000, 0, 0);
  }

  setVolume(volume: number) {
    if (this.player) this.player.volume = volume;
  }

  setRate(rate: number) {
    try {
      this.player?.setPlaybackRate(rate, 'high');
    } catch {
      // vitesse non prise en charge : on reste à la vitesse normale
    }
  }

  position() {
    try {
      return this.player ? Math.round(this.player.currentTime * 1000) : 0;
    } catch {
      return 0;
    }
  }

  onEvent(cb: (e: BackendEvent) => void) {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  release() {
    this.sub?.remove();
    this.sub = null;
    try {
      this.player?.pause();
      this.player?.remove();
    } catch {
      // déjà libéré
    }
    this.player = null;
    this.buffering = false;
  }
}

export const makeExpoBackend = () => new ExpoAudioBackend();
