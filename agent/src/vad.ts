// Découper la voix d'un joueur en « prises de parole » (Le Défi des Champions).
// On reçoit le son par petits morceaux (10 ms). Une prise de parole commence quand la voix dépasse le bruit de fond
// pendant un instant, et se termine après un silence. Elle est alors envoyée à la reconnaissance (une réponse courte).
// Rien n'est gardé : seulement la prise de parole en cours, puis elle est effacée.

export type Utterance = { pcm: Int16Array; ms: number; peak: number };

export class Segmenter {
  /** niveau (0 à 1) au-dessus duquel un morceau compte comme de la voix */
  private readonly level: number;
  private readonly rate: number;
  /** les derniers instants avant la voix (pour ne pas couper la première syllabe) */
  private pre: Int16Array[] = [];
  private preMs = 0;
  private buf: Int16Array[] = [];
  private bufMs = 0;
  private voicedMs = 0;
  private run = 0;
  private silenceMs = 0;
  private speaking = false;
  private peak = 0;

  constructor(opts: { rate?: number; level?: number; pre?: Int16Array[] } = {}) {
    this.rate = opts.rate ?? 16000;
    this.level = opts.level ?? 0.012;
    for (const f of opts.pre ?? []) this.keep(f);
  }

  get active() {
    return this.speaking;
  }

  private keep(f: Int16Array) {
    this.pre.push(f);
    this.preMs += (f.length / this.rate) * 1000;
    while (this.pre.length > 1 && this.preMs - (this.pre[0].length / this.rate) * 1000 >= 500) {
      this.preMs -= (this.pre[0].length / this.rate) * 1000;
      this.pre.shift();
    }
  }

  /** Un morceau de son arrive. Renvoie 'start' quand la voix commence, une prise de parole quand elle est finie. */
  push(frame: Int16Array): 'start' | Utterance | null {
    const ms = (frame.length / this.rate) * 1000;
    let sum = 0;
    let pk = 0;
    for (let i = 0; i < frame.length; i++) {
      const v = frame[i] / 32768;
      sum += v * v;
      if (Math.abs(v) > pk) pk = Math.abs(v);
    }
    const voiced = Math.sqrt(sum / Math.max(1, frame.length)) > this.level;
    if (!this.speaking) {
      this.keep(frame);
      this.run = voiced ? this.run + ms : Math.max(0, this.run - ms);
      if (this.run < 50) return null;
      // la voix commence : on reprend les derniers instants gardés
      this.speaking = true;
      this.buf = this.pre;
      this.bufMs = this.preMs;
      this.pre = [];
      this.preMs = 0;
      this.voicedMs = this.run;
      this.silenceMs = 0;
      this.run = 0;
      this.peak = pk;
      return 'start';
    }
    this.buf.push(frame);
    this.bufMs += ms;
    if (pk > this.peak) this.peak = pk;
    if (voiced) {
      this.voicedMs += ms;
      this.silenceMs = 0;
    } else this.silenceMs += ms;
    // fin : 0,6 s de silence, ou 8 s de parole au plus
    if (this.silenceMs < 600 && this.bufMs < 8000) return null;
    const out = this.take();
    // trop court pour être un mot (claquement, souffle)
    return out.ms - this.lastSilence >= 150 && this.lastVoiced >= 120 ? out : null;
  }

  private lastSilence = 0;
  private lastVoiced = 0;
  private take(): Utterance {
    const n = this.buf.reduce((a, f) => a + f.length, 0);
    const pcm = new Int16Array(n);
    let o = 0;
    for (const f of this.buf) {
      pcm.set(f, o);
      o += f.length;
    }
    const out = { pcm, ms: this.bufMs, peak: this.peak };
    this.lastSilence = this.silenceMs;
    this.lastVoiced = this.voicedMs;
    this.buf = [];
    this.bufMs = 0;
    this.voicedMs = 0;
    this.silenceMs = 0;
    this.speaking = false;
    this.peak = 0;
    return out;
  }
}

/** « euh », « ben »… : pas une réponse */
export const isFiller = (text: string) =>
  /^(euh+|heu+|hum+|hm+|ben|bah|alors|attends?)?$/.test(
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim(),
  );
