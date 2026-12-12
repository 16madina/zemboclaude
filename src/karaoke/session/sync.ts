import type { SyncInfo, SyncPoint } from '../types';

// Synchronisation chanteur → spectateurs.
//
// Le téléphone du chanteur est l'horloge de la chanson. Il envoie régulièrement un repère :
// « la musique est à telle position » (négative pendant le décompte : -3000 ms = « 3 »).
// Chaque spectateur date le repère À SA RÉCEPTION, avec sa propre horloge : les horloges de deux téléphones
// ne sont donc jamais comparées. Il en déduit la position de ce qu'il ENTEND :
//
//   position entendue = position du repère + temps écoulé depuis sa réception
//                       − retard de la voix par rapport aux repères (encodage, réseau, tampon audio)
//                       − retard des écouteurs du chanteur (il chante sur ce qu'il entend)
//
// C'est sur cette position que le spectateur cale son instrumental (mode « local-sync ») et ses paroles.

/** Retard moyen de la voix par rapport aux repères, tant qu'il n'a pas été mesuré sur de vrais téléphones */
export const DEFAULT_VOICE_LAG_MS = 180;
/** Cadence des repères envoyés par le chanteur */
export const BEACON_EVERY_MS = 1000;
/** Sans repère depuis ce temps, on considère le chanteur injoignable (coupure réseau) */
export const BEACON_LOST_MS = 4500;

export const DEFAULT_SYNC: SyncInfo = { delivery: 'local-sync', singerOutputLatencyMs: 0, voiceLagMs: DEFAULT_VOICE_LAG_MS, last: null };

export function beacon(positionMs: number, playing: boolean, rate: number, seq: number, atMs: number): SyncPoint {
  return { positionMs: Math.round(positionMs), atMs, seq, rate, playing };
}

/** Position entendue par le spectateur maintenant (peut être négative pendant le décompte) */
export function heardPosition(
  point: SyncPoint,
  receivedAtMs: number,
  nowMs: number,
  lag: Pick<SyncInfo, 'voiceLagMs' | 'singerOutputLatencyMs'>,
  durationMs?: number,
): number {
  const elapsed = point.playing ? Math.max(0, nowMs - receivedAtMs) * point.rate : 0;
  const pos = point.positionMs + elapsed - lag.voiceLagMs - lag.singerOutputLatencyMs;
  return durationMs !== undefined ? Math.min(pos, durationMs) : pos;
}

export type Correction =
  /** rien à faire */
  | { kind: 'hold' }
  /** petit écart : on accélère ou on ralentit un peu, sans coupure audible */
  | { kind: 'rate'; rate: number }
  /** gros écart (arrivée en cours, reconnexion, saut) : on saute à la bonne position */
  | { kind: 'seek'; toMs: number };

export type CorrectionOptions = {
  /** en dessous, l'écart est inaudible : on ne touche à rien */
  okMs: number;
  /** au-dessus, on saute au lieu de rattraper */
  seekMs: number;
  /** rattrapage : ±4 % de vitesse */
  nudge: number;
  /** une fois le rattrapage lancé, on continue jusqu'à cet écart */
  settleMs: number;
};
export const CORRECTION: CorrectionOptions = { okMs: 45, seekMs: 350, nudge: 0.04, settleMs: 15 };

/**
 * Que faire pour ramener le lecteur du spectateur sur la position entendue ?
 * `driftMs` = position du lecteur local − position voulue (positif : le lecteur est en avance).
 * `nudging` = un rattrapage par la vitesse est déjà en cours.
 */
export function correctionFor(driftMs: number, targetMs: number, nudging: boolean, o: CorrectionOptions = CORRECTION): Correction {
  const abs = Math.abs(driftMs);
  if (abs > o.seekMs) return { kind: 'seek', toMs: Math.max(0, targetMs) };
  if (abs > o.okMs || (nudging && abs > o.settleMs)) return { kind: 'rate', rate: driftMs > 0 ? 1 - o.nudge : 1 + o.nudge };
  return nudging ? { kind: 'rate', rate: 1 } : { kind: 'hold' };
}

/** Suivi des écarts (pour l'écran de contrôle et les mesures sur téléphones réels) */
export class DriftMonitor {
  private sum = 0;
  private n = 0;
  lastMs = 0;
  maxMs = 0;
  seeks = 0;
  nudges = 0;

  push(driftMs: number) {
    this.lastMs = driftMs;
    this.sum += Math.abs(driftMs);
    this.n += 1;
    this.maxMs = Math.max(this.maxMs, Math.abs(driftMs));
  }

  count(c: Correction) {
    if (c.kind === 'seek') this.seeks += 1;
    else if (c.kind === 'rate' && c.rate !== 1) this.nudges += 1;
  }

  get averageMs() {
    return this.n ? this.sum / this.n : 0;
  }

  get samples() {
    return this.n;
  }

  reset() {
    this.sum = 0;
    this.n = 0;
    this.lastMs = 0;
    this.maxMs = 0;
    this.seeks = 0;
    this.nudges = 0;
  }
}

/**
 * Côté spectateur : garde le dernier repère reçu et répond à « où en est la musique que j'entends ? ».
 * Gère l'arrivée en cours de chanson (le premier repère suffit), les repères reçus dans le désordre
 * (un repère plus ancien est ignoré) et les coupures (plus de repère : la position est figée, puis reprise).
 */
export class FollowerClock {
  private point: SyncPoint | null = null;
  private receivedAt = 0;
  private songId: string | null = null;

  /** Nouvelle performance : les repères de la précédente ne comptent plus */
  reset(songId: string | null) {
    this.songId = songId;
    this.point = null;
    this.receivedAt = 0;
  }

  get song() {
    return this.songId;
  }

  /** Reçoit un repère ; renvoie faux s'il est ignoré (plus ancien que celui qu'on a déjà) */
  accept(point: SyncPoint, receivedAtMs: number): boolean {
    if (this.point && point.seq <= this.point.seq) return false;
    this.point = point;
    this.receivedAt = receivedAtMs;
    return true;
  }

  get hasPoint() {
    return !!this.point;
  }

  /** Le chanteur est-il en train de jouer, d'après le dernier repère ? */
  get playing() {
    return !!this.point?.playing;
  }

  get rate() {
    return this.point?.rate ?? 1;
  }

  /** Plus de nouvelles du chanteur depuis trop longtemps (coupure réseau d'un côté ou de l'autre) */
  lost(nowMs: number) {
    return !!this.point && this.point.playing && nowMs - this.receivedAt > BEACON_LOST_MS;
  }

  /** Position entendue maintenant ; null tant qu'aucun repère n'est arrivé */
  position(nowMs: number, lag: Pick<SyncInfo, 'voiceLagMs' | 'singerOutputLatencyMs'>, durationMs?: number): number | null {
    if (!this.point) return null;
    // pendant une coupure, on n'invente pas la suite : la position s'arrête au dernier moment sûr
    const now = this.lost(nowMs) ? this.receivedAt + BEACON_LOST_MS : nowMs;
    return heardPosition(this.point, this.receivedAt, now, lag, durationMs);
  }
}

/**
 * Horloge du lecteur local : entre deux mesures de la position réelle du lecteur, on avance à la vitesse
 * de lecture. Les paroles lisent cette horloge ; elle est recalée à chaque mesure du lecteur.
 */
export class PlaybackClock {
  private pos = 0;
  private at = 0;
  private playing = false;
  private rate = 1;
  private shown = 0;

  /** Mesure venue du lecteur audio : position réelle (ms), à l'instant `atMs` */
  sample(positionMs: number, atMs: number, playing: boolean, rate = 1) {
    this.pos = positionMs;
    this.at = atMs;
    this.playing = playing;
    this.rate = rate;
  }

  /** Position estimée maintenant */
  positionAt(nowMs: number, durationMs?: number): number {
    let p = this.playing ? this.pos + Math.max(0, nowMs - this.at) * this.rate : this.pos;
    if (durationMs !== undefined) p = Math.min(p, durationMs);
    // une mesure légèrement en retard ne fait pas reculer l'affichage (tremblement) ; un vrai saut en arrière, si
    if (p < this.shown && this.shown - p < 80 && this.playing) p = this.shown;
    this.shown = p;
    return p;
  }
}
