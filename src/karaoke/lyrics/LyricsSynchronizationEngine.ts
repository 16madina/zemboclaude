import type { LyricLine, LyricWord, SyncedLyrics } from '../types';

// Moteur des paroles synchronisées.
// 1. `normalizeLyrics` accepte plusieurs formats (celui de Zembo, LRC, LRC « mot à mot », grille de temps
//    des pistes de démonstration, texte simple) et rend toujours la même forme : lignes → mots, en millisecondes.
// 2. `LyricsSynchronizationEngine` dit, pour une position de la musique, quelle ligne et quel mot sont en cours.
//    La position vient TOUJOURS du lecteur audio (ou du flux reçu), jamais d'un minuteur à part : après une pause,
//    une reprise, un saut ou une coupure, il suffit de redonner la position et l'affichage se recale tout seul.

export type LyricsInput =
  /** forme interne de Zembo (celle du cahier des charges) */
  | { format: 'zembo'; lines: { lineId?: number; text: string; startTimeMs: number; endTimeMs?: number; words?: LyricWord[] }[]; durationMs?: number }
  /** LRC : « [mm:ss.xx] texte », avec ou sans repères de mots « <mm:ss.xx> » */
  | { format: 'lrc'; text: string; durationMs?: number }
  /** grille musicale : chaque ligne commence au temps `beat` et dure `beats` temps */
  | { format: 'beats'; bpm: number; lines: { beat: number; beats: number; text: string }[]; offsetMs?: number; durationMs?: number }
  /** texte sans repères : réparti sur la durée (dernier recours, moins précis) */
  | { format: 'plain'; text: string; durationMs: number; startMs?: number };

/** Durée d'une dernière ligne dont on ne connaît pas la fin */
const LAST_LINE_MS = 4000;
/** Une ligne ne reste pas « en cours » plus longtemps que ça quand la suivante est loin */
const MAX_LINE_MS = 12000;

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Répartit les mots d'une ligne entre deux instants, au prorata de leur longueur (un mot long dure plus longtemps) */
export function spreadWords(text: string, startMs: number, endMs: number): LyricWord[] {
  const parts = clean(text).split(' ').filter(Boolean);
  if (!parts.length) return [];
  const weights = parts.map((w) => Math.max(1, w.replace(/[^\p{L}\p{N}]/gu, '').length));
  const total = weights.reduce((a, b) => a + b, 0);
  const span = Math.max(0, endMs - startMs);
  let acc = 0;
  return parts.map((w, i) => {
    const s = startMs + (span * acc) / total;
    acc += weights[i];
    const e = startMs + (span * acc) / total;
    return { text: w, startTimeMs: Math.round(s), endTimeMs: Math.round(e) };
  });
}

/** Répartit les mots à intervalles égaux (pistes de démonstration : un mot par subdivision du temps) */
function evenWords(text: string, startMs: number, endMs: number): LyricWord[] {
  const parts = clean(text).split(' ').filter(Boolean);
  const step = (endMs - startMs) / Math.max(1, parts.length);
  return parts.map((w, i) => ({ text: w, startTimeMs: Math.round(startMs + i * step), endTimeMs: Math.round(startMs + (i + 1) * step) }));
}

/** « 01:23.45 », « 1:23 », « 01:23.456 » → millisecondes (null si illisible) */
export function parseTimestamp(t: string): number | null {
  const m = /^(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?$/.exec(t.trim());
  if (!m) return null;
  const frac = m[3] ? Number(m[3].padEnd(3, '0')) : 0;
  return Number(m[1]) * 60000 + Number(m[2]) * 1000 + frac;
}

function fromLrc(text: string, durationMs?: number): SyncedLyrics {
  type Raw = { start: number; text: string; marks: { at: number; text: string }[] };
  const raw: Raw[] = [];
  let offset = 0;
  for (const row of text.split(/\r?\n/)) {
    const line = row.trim();
    if (!line) continue;
    const off = /^\[offset:\s*([+-]?\d+)\s*\]$/i.exec(line);
    if (off) {
      // LRC : un décalage positif avance les paroles
      offset = -Number(off[1]);
      continue;
    }
    // une ligne peut porter plusieurs repères (« [00:10.00][00:40.00] refrain »)
    const stamps: number[] = [];
    let rest = line;
    for (;;) {
      const m = /^\[([^\]]+)\]/.exec(rest);
      if (!m) break;
      const t = parseTimestamp(m[1]);
      if (t === null) break; // balise d'information ([ar:…], [ti:…]) : ignorée
      stamps.push(t);
      rest = rest.slice(m[0].length);
    }
    if (!stamps.length) continue;
    // repères de mots : « <00:12.30>Ce <00:12.60>soir »
    const marks: { at: number; text: string }[] = [];
    const re = /<([^>]+)>([^<]*)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(rest))) {
      const t = parseTimestamp(m[1]);
      const w = clean(m[2]);
      if (t !== null && w) marks.push({ at: t, text: w });
    }
    const plain = clean(rest.replace(/<[^>]+>/g, ' '));
    for (const s of stamps) raw.push({ start: s, text: plain, marks });
  }
  raw.sort((a, b) => a.start - b.start);
  const lines: LyricLine[] = [];
  raw.forEach((r, i) => {
    // une ligne vide marque la fin de la ligne précédente (silence) : elle n'est pas affichée
    if (!r.text) return;
    const nextStart = raw[i + 1]?.start;
    const end = Math.min(nextStart ?? r.start + LAST_LINE_MS, r.start + MAX_LINE_MS);
    let words: LyricWord[];
    if (r.marks.length) {
      words = r.marks.map((mk, k) => ({ text: mk.text, startTimeMs: mk.at + offset, endTimeMs: (r.marks[k + 1]?.at ?? end) + offset }));
    } else words = spreadWords(r.text, r.start + offset, end + offset);
    lines.push({ lineId: lines.length + 1, text: r.text, startTimeMs: r.start + offset, endTimeMs: end + offset, words });
  });
  return finish(lines, durationMs);
}

/** Remet tout en ordre : lignes triées, temps positifs, mots dans leur ligne, fin ≥ début */
function finish(lines: LyricLine[], durationMs?: number): SyncedLyrics {
  const sorted = [...lines].filter((l) => clean(l.text)).sort((a, b) => a.startTimeMs - b.startTimeMs);
  const out: LyricLine[] = sorted.map((l, i) => {
    const start = Math.max(0, Math.round(l.startTimeMs));
    const next = sorted[i + 1]?.startTimeMs;
    let end = Math.round(l.endTimeMs);
    if (!(end > start)) end = Math.min(next ?? start + LAST_LINE_MS, start + MAX_LINE_MS);
    // deux lignes ne se chevauchent pas
    if (next !== undefined && end > next) end = Math.max(start, Math.round(next));
    let words = (l.words ?? [])
      .filter((w) => clean(w.text))
      .map((w) => ({ text: clean(w.text), startTimeMs: Math.round(w.startTimeMs), endTimeMs: Math.round(w.endTimeMs) }))
      .sort((a, b) => a.startTimeMs - b.startTimeMs);
    if (!words.length) words = spreadWords(l.text, start, end);
    words = words.map((w, k) => {
      const s = Math.min(Math.max(w.startTimeMs, start), end);
      const limit = words[k + 1] ? Math.min(Math.max(words[k + 1].startTimeMs, s), end) : end;
      const e = w.endTimeMs > s ? Math.min(w.endTimeMs, limit) : limit;
      return { text: w.text, startTimeMs: s, endTimeMs: Math.max(s, e) };
    });
    return { lineId: i + 1, text: clean(l.text), startTimeMs: start, endTimeMs: end, words };
  });
  const last = out[out.length - 1]?.endTimeMs ?? 0;
  return { lines: out, durationMs: Math.max(durationMs ?? 0, last) };
}

/** Accepte les paroles sous n'importe quel format pris en charge et rend la forme interne */
export function normalizeLyrics(input: LyricsInput): SyncedLyrics {
  switch (input.format) {
    case 'zembo':
      return finish(
        input.lines.map((l, i) => ({ lineId: l.lineId ?? i + 1, text: l.text, startTimeMs: l.startTimeMs, endTimeMs: l.endTimeMs ?? 0, words: l.words ?? [] })),
        input.durationMs,
      );
    case 'lrc':
      return fromLrc(input.text, input.durationMs);
    case 'beats': {
      const beat = 60000 / input.bpm;
      const off = input.offsetMs ?? 0;
      return finish(
        input.lines.map((l, i) => {
          const s = off + l.beat * beat;
          const e = off + (l.beat + l.beats) * beat;
          return { lineId: i + 1, text: l.text, startTimeMs: s, endTimeMs: e, words: evenWords(l.text, s, e) };
        }),
        input.durationMs,
      );
    }
    case 'plain': {
      const rows = input.text.split(/\r?\n/).map(clean).filter(Boolean);
      const start = input.startMs ?? 0;
      const span = Math.max(0, input.durationMs - start);
      const weights = rows.map((r) => Math.max(1, r.length));
      const total = weights.reduce((a, b) => a + b, 0) || 1;
      let acc = 0;
      return finish(
        rows.map((text, i) => {
          const s = start + (span * acc) / total;
          acc += weights[i];
          const e = start + (span * acc) / total;
          return { lineId: i + 1, text, startTimeMs: s, endTimeMs: e, words: spreadWords(text, s, e) };
        }),
        input.durationMs,
      );
    }
  }
}

export type LyricsPhase =
  /** avant la première ligne */
  | 'intro'
  /** une ligne est en train d'être chantée */
  | 'singing'
  /** entre deux lignes : la suivante est affichée, pas encore colorée */
  | 'between'
  /** après la dernière ligne */
  | 'outro'
  /** pas de paroles */
  | 'empty';

/** Ce qu'il faut afficher à un instant donné */
export type LyricsFrame = {
  positionMs: number;
  phase: LyricsPhase;
  /** ligne mise en avant (en cours, ou la prochaine pendant un silence) ; -1 s'il n'y en a pas */
  lineIndex: number;
  current: LyricLine | null;
  previous: LyricLine | null;
  next: LyricLine | null;
  /** mot en cours dans la ligne : -1 = aucun mot commencé ; = nombre de mots quand la ligne est finie */
  wordIndex: number;
  /** avancement dans le mot en cours, de 0 à 1 (pour colorer progressivement) */
  wordProgress: number;
  /** avancement dans la ligne, de 0 à 1 */
  lineProgress: number;
  /** temps avant le début de la ligne mise en avant (ms) ; 0 si elle a commencé */
  msToLine: number;
};

const EMPTY_FRAME: LyricsFrame = {
  positionMs: 0,
  phase: 'empty',
  lineIndex: -1,
  current: null,
  previous: null,
  next: null,
  wordIndex: -1,
  wordProgress: 0,
  lineProgress: 0,
  msToLine: 0,
};

const ratio = (pos: number, a: number, b: number) => (b <= a ? (pos >= b ? 1 : 0) : Math.min(1, Math.max(0, (pos - a) / (b - a))));

/** Dernière ligne commencée à cette position (-1 si aucune), par recherche dichotomique */
export function lineIndexAt(lines: LyricLine[], positionMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].startTimeMs <= positionMs) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Calcul sans mémoire : la même position donne toujours le même affichage */
export function frameAt(lyrics: SyncedLyrics | null | undefined, positionMs: number): LyricsFrame {
  const lines = lyrics?.lines ?? [];
  if (!lines.length) return { ...EMPTY_FRAME, positionMs };
  const started = lineIndexAt(lines, positionMs);
  // avant la première ligne
  if (started < 0) {
    return {
      positionMs,
      phase: 'intro',
      lineIndex: 0,
      current: lines[0],
      previous: null,
      next: lines[1] ?? null,
      wordIndex: -1,
      wordProgress: 0,
      lineProgress: 0,
      msToLine: lines[0].startTimeMs - positionMs,
    };
  }
  const line = lines[started];
  if (positionMs <= line.endTimeMs) {
    // mot en cours : le dernier mot commencé
    let w = -1;
    for (let i = 0; i < line.words.length; i++) {
      if (line.words[i].startTimeMs <= positionMs) w = i;
      else break;
    }
    const word = w >= 0 ? line.words[w] : null;
    return {
      positionMs,
      phase: 'singing',
      lineIndex: started,
      current: line,
      previous: lines[started - 1] ?? null,
      next: lines[started + 1] ?? null,
      wordIndex: w,
      wordProgress: word ? ratio(positionMs, word.startTimeMs, word.endTimeMs) : 0,
      lineProgress: ratio(positionMs, line.startTimeMs, line.endTimeMs),
      msToLine: 0,
    };
  }
  const upcoming = lines[started + 1];
  // après la dernière ligne
  if (!upcoming) {
    return {
      positionMs,
      phase: 'outro',
      lineIndex: started,
      current: line,
      previous: lines[started - 1] ?? null,
      next: null,
      wordIndex: line.words.length,
      wordProgress: 1,
      lineProgress: 1,
      msToLine: 0,
    };
  }
  // silence entre deux lignes : on montre déjà la suivante, la ligne finie passe au-dessus (atténuée)
  return {
    positionMs,
    phase: 'between',
    lineIndex: started + 1,
    current: upcoming,
    previous: line,
    next: lines[started + 2] ?? null,
    wordIndex: -1,
    wordProgress: 0,
    lineProgress: 0,
    msToLine: upcoming.startTimeMs - positionMs,
  };
}

export type LyricsEvent = { type: 'line'; lineIndex: number } | { type: 'recalibrated'; fromMs: number; toMs: number } | { type: 'song' };

/**
 * Suit une chanson dans le temps. À chaque `update(position)` :
 * - rend ce qu'il faut afficher ;
 * - signale un changement de ligne (pour faire défiler) ;
 * - signale un recalage quand la position saute (reprise après coupure, saut, retour en arrière).
 */
export class LyricsSynchronizationEngine {
  private lyrics: SyncedLyrics | null = null;
  private lastPos: number | null = null;
  private lastLine = -1;
  private listeners = new Set<(e: LyricsEvent) => void>();
  /** saut de position (ms) au-delà duquel on parle de recalage plutôt que d'avance normale */
  private readonly jumpMs: number;

  constructor(opts: { jumpMs?: number } = {}) {
    this.jumpMs = opts.jumpMs ?? 1500;
  }

  /** Nouvelle chanson (ou plus de chanson) : tout repart de zéro */
  load(lyrics: SyncedLyrics | null) {
    this.lyrics = lyrics;
    this.lastPos = null;
    this.lastLine = -1;
    this.emit({ type: 'song' });
  }

  get loaded() {
    return !!this.lyrics?.lines.length;
  }

  get durationMs() {
    return this.lyrics?.durationMs ?? 0;
  }

  on(cb: (e: LyricsEvent) => void) {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  private emit(e: LyricsEvent) {
    this.listeners.forEach((cb) => cb(e));
  }

  /** Position réelle de la musique (ms) → affichage */
  update(positionMs: number): LyricsFrame {
    const frame = frameAt(this.lyrics, positionMs);
    if (this.lastPos !== null) {
      const delta = positionMs - this.lastPos;
      if (delta < -250 || delta > this.jumpMs) this.emit({ type: 'recalibrated', fromMs: this.lastPos, toMs: positionMs });
    }
    this.lastPos = positionMs;
    if (frame.lineIndex !== this.lastLine) {
      this.lastLine = frame.lineIndex;
      if (frame.lineIndex >= 0) this.emit({ type: 'line', lineIndex: frame.lineIndex });
    }
    return frame;
  }
}
