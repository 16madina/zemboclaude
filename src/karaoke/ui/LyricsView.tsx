import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme';
import { LyricsSynchronizationEngine, type LyricsFrame } from '../lyrics/LyricsSynchronizationEngine';
import type { SyncedLyrics } from '../types';

// Zone karaoké : titre, artiste, deux ou trois lignes de paroles (précédente atténuée, ligne en cours,
// suivante), mots qui se colorent en doré au rythme de la musique, barre de progression et temps.
// La position est relue en continu auprès du lecteur (`position`) : jamais de minuteur à part.

const GOLD = '#F3D27A';
const DIM = 'rgba(255,255,255,0.62)';

export const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Mélange du blanc atténué vers le doré : le mot en cours se colore progressivement */
function blend(t: number) {
  const k = Math.min(1, Math.max(0, t));
  const mix = (a: number, b: number) => Math.round(a + (b - a) * k);
  return `rgba(${mix(255, 243)},${mix(255, 210)},${mix(255, 122)},${(0.62 + 0.38 * k).toFixed(2)})`;
}

/** Relit la position de la musique ~20 fois par seconde et rend ce qu'il faut afficher */
export function useLyricsFrame(lyrics: SyncedLyrics | null, position: () => number, active: boolean) {
  const engine = useMemo(() => new LyricsSynchronizationEngine(), []);
  const [frame, setFrame] = useState<LyricsFrame>(() => engine.update(0));
  const [pos, setPos] = useState(0);
  // nouvelle chanson : le moteur repart de zéro (l'affichage suit au prochain relevé de position)
  useEffect(() => {
    engine.load(lyrics);
  }, [engine, lyrics]);
  useEffect(() => {
    if (!active) return;
    let last = '';
    let lastSec = -99;
    const t = setInterval(() => {
      const p = position();
      const f = engine.update(p);
      // on ne redessine que si quelque chose de visible a changé
      // (le compte « dans N s » avant une ligne en fait partie)
      const sig = `${f.phase}|${f.lineIndex}|${f.wordIndex}|${Math.round(f.wordProgress * 12)}|${Math.ceil(f.msToLine / 1000)}`;
      if (sig !== last) {
        last = sig;
        setFrame(f);
      }
      const sec = Math.floor(p / 500);
      if (sec !== lastSec) {
        lastSec = sec;
        setPos(p);
      }
    }, 50);
    return () => clearInterval(t);
  }, [engine, position, active]);
  return { frame, positionMs: pos };
}

export function LyricsView({
  title,
  artist,
  frame,
  positionMs,
  durationMs,
  hasLyrics,
  note,
}: {
  title: string;
  artist: string;
  frame: LyricsFrame;
  positionMs: number;
  durationMs: number;
  hasLyrics: boolean;
  /** message à la place des paroles (chargement, chanson sans paroles, connexion perdue) */
  note?: string | null;
}) {
  // petit glissement à chaque nouvelle ligne
  const slide = useMemo(() => new Animated.Value(1), []);
  useEffect(() => {
    slide.setValue(0);
    Animated.timing(slide, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [frame.lineIndex, slide]);

  const line = frame.current;
  const played = Math.min(Math.max(0, positionMs), durationMs || 0);
  const soon = frame.phase === 'intro' || frame.phase === 'between' ? Math.ceil(frame.msToLine / 1000) : 0;
  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.title} numberOfLines={1}>
          🎵 {title}
        </Text>
        <Text style={styles.artist} numberOfLines={1}>
          {artist}
        </Text>
      </View>
      {note ? (
        <Text style={styles.note}>{note}</Text>
      ) : hasLyrics && line ? (
        <Animated.View style={{ opacity: slide, transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}>
          <Text style={styles.prev} numberOfLines={1}>
            {frame.previous?.text ?? ' '}
          </Text>
          <Text style={styles.current}>
            {line.words.map((w, i) => (
              <Text key={i} style={{ color: i < frame.wordIndex ? GOLD : i === frame.wordIndex ? blend(0.25 + 0.75 * frame.wordProgress) : DIM }}>
                {w.text}
                {i < line.words.length - 1 ? ' ' : ''}
              </Text>
            ))}
          </Text>
          <Text style={styles.next} numberOfLines={1}>
            {soon > 2 ? `♪ dans ${soon} s` : (frame.next?.text ?? ' ')}
          </Text>
        </Animated.View>
      ) : (
        <Text style={styles.note}>Cette chanson se chante sans paroles à l’écran.</Text>
      )}
      <View style={styles.progressRow}>
        <Text style={styles.time}>{fmtTime(played)}</Text>
        <View style={styles.bar}>
          <View style={[styles.fill, { width: `${durationMs ? (played / durationMs) * 100 : 0}%` }]} />
        </View>
        <Text style={styles.time}>{fmtTime(durationMs)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: 10,
    paddingHorizontal: 14,
    paddingTop: 9,
    paddingBottom: 10,
    borderRadius: 18,
    backgroundColor: 'rgba(8,6,3,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(243,210,122,0.28)',
  },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 4 },
  title: { flexShrink: 1, color: colors.text, fontSize: 13, fontWeight: '900' },
  artist: { flexShrink: 1, color: colors.textDim, fontSize: 12, fontWeight: '700' },
  prev: { color: 'rgba(255,255,255,0.34)', fontSize: 13, fontWeight: '700', marginBottom: 2 },
  current: { fontSize: 21, lineHeight: 27, fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 5 },
  next: { color: 'rgba(255,255,255,0.5)', fontSize: 14, fontWeight: '700', marginTop: 3 },
  note: { color: colors.textDim, fontSize: 13.5, fontWeight: '700', paddingVertical: 14, textAlign: 'center' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  time: { color: 'rgba(255,255,255,0.7)', fontSize: 10.5, fontWeight: '800', fontVariant: ['tabular-nums'], minWidth: 30, textAlign: 'center' },
  bar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  fill: { height: 3, backgroundColor: GOLD },
});
