import type { HostId } from './protocol';

// La voix de l'animateur : elle est jouée dans le navigateur du plateau, et
// - part dans le live (piste audio LiveKit) avec l'image, pour que voix et lèvres restent synchronisées ;
// - donne son volume à chaque instant, et la forme de bouche (visème) quand Azure la fournit ;
// - peut être coupée NET quand un candidat buzze (on mesure le délai).
//
// La voix vient du serveur du plateau (/tts, voir vite.config.ts) : Azure Speech (voix fr-FR + visèmes),
// ou la voix de secours de macOS.

type Viseme = { t: number; id: number };

export class Voice {
  readonly ctx = new AudioContext();
  private analyser = this.ctx.createAnalyser();
  /** ce que le live entend */
  readonly out = this.ctx.createMediaStreamDestination();
  private current: { src: AudioBufferSourceNode; done: (r: 'done' | 'stopped') => void; start: number; visemes: Viseme[] } | null = null;
  private buf = new Float32Array(1024);
  lastStopMs = 0;
  /** d'où vient la voix (pour le diagnostic) */
  source: 'azure' | 'mac' | null = null;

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
    let bytes: ArrayBuffer;
    let visemes: Viseme[] = [];
    if ((res.headers.get('content-type') ?? '').includes('json')) {
      const j = (await res.json()) as { audio: string; visemes: Viseme[] };
      bytes = Uint8Array.from(atob(j.audio), (c) => c.charCodeAt(0)).buffer;
      visemes = j.visemes ?? [];
      this.source = 'azure';
    } else {
      bytes = await res.arrayBuffer();
      this.source = 'mac';
    }
    const audio = await this.ctx.decodeAudioData(bytes);
    this.stop();
    const src = this.ctx.createBufferSource();
    src.buffer = audio;
    src.connect(this.analyser);
    return new Promise((resolve) => {
      const entry = { src, done: resolve, start: this.ctx.currentTime, visemes };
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

  /** la forme de bouche à cet instant (0 à 21, format Microsoft), ou null si Azure ne l'a pas fournie */
  viseme(): number | null {
    const c = this.current;
    if (!c || !c.visemes.length) return null;
    const ms = (this.ctx.currentTime - c.start) * 1000;
    let id = 0;
    for (const v of c.visemes) {
      if (v.t > ms) break;
      id = v.id;
    }
    return id;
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
