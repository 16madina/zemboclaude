import type { HostId } from './protocol';

// La voix de l'animateur : elle est jouée dans le navigateur du plateau, et
// - part dans le live (piste audio LiveKit) avec l'image, pour que voix et lèvres restent synchronisées ;
// - donne son volume à chaque instant (pour faire bouger la bouche) ;
// - peut être coupée NET quand un candidat buzze (on mesure le délai).
//
// PROTOTYPE : la voix vient de macOS (`say`, voir vite.config.ts). En production : Azure Speech (voix fr-FR
// + visèmes pour des lèvres exactes) ou ElevenLabs / Cartesia, appelés par l'agent LiveKit côté serveur.

export class Voice {
  readonly ctx = new AudioContext();
  private analyser = this.ctx.createAnalyser();
  /** ce que le live entend */
  readonly out = this.ctx.createMediaStreamDestination();
  private current: { src: AudioBufferSourceNode; done: (r: 'done' | 'stopped') => void } | null = null;
  private buf = new Float32Array(1024);
  lastStopMs = 0;

  constructor(private host: HostId) {
    this.analyser.fftSize = 1024;
    this.analyser.connect(this.ctx.destination);
    this.analyser.connect(this.out);
  }

  async resume() {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  /** dit un texte ; « stopped » s'il a été coupé (buzz) */
  async say(text: string): Promise<'done' | 'stopped'> {
    const res = await fetch(`/tts?host=${this.host}&text=${encodeURIComponent(text)}`);
    if (!res.ok) return 'done';
    const audio = await this.ctx.decodeAudioData(await res.arrayBuffer());
    this.stop();
    const src = this.ctx.createBufferSource();
    src.buffer = audio;
    src.connect(this.analyser);
    return new Promise((resolve) => {
      const entry = { src, done: resolve };
      this.current = entry;
      src.onended = () => {
        if (this.current === entry) this.current = null;
        resolve('done');
      };
      src.start();
    });
  }

  get speaking() {
    return !!this.current;
  }

  /** coupe la voix tout de suite ; renvoie le temps mis (ms), ou -1 s'il ne parlait pas */
  stop() {
    const c = this.current;
    if (!c) return -1;
    const t0 = performance.now();
    this.current = null;
    try {
      c.src.onended = null;
      c.src.stop();
      c.src.disconnect();
    } catch {
      // déjà arrêtée
    }
    c.done('stopped');
    this.lastStopMs = performance.now() - t0;
    return this.lastStopMs;
  }

  /** volume de la voix en ce moment, de 0 à 1 */
  level() {
    if (!this.current) return 0;
    this.analyser.getFloatTimeDomainData(this.buf);
    let s = 0;
    for (const v of this.buf) s += v * v;
    return Math.min(1, Math.sqrt(s / this.buf.length) * 4);
  }
}
