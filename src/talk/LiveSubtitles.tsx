import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { filterText } from '../lib/moderation';

// Sous-titres en direct de Mic d'Or Thérapie : ce que dit la personne au mic, reconnu par l'agent
// « zembo-subtitles » (serveur, Deepgram) et reçu par tout le live sur le canal de données (sujet « zembo-subs »).
// - mots provisoires en blanc, phrase confirmée en doré ;
// - deux lignes au plus ; on voit toujours la fin de la phrase ;
// - le texte s'efface après quelques secondes de silence ;
// - les insultes sont masquées avant affichage, comme dans le chat.

const TOPIC = 'zembo-subs';
const QUIET_MS = 4500;

type SubsMedia = { subscribeData: (topic: string, cb: (data: unknown, from: string) => void) => () => void };
export type Subtitles = { done: string; now: string };

/** Le texte reconnu pour la personne au mic, pendant son passage */
export function useLiveSubtitles(media: SubsMedia, performer: string | null, active: boolean): Subtitles {
  const [subs, setSubs] = useState<Subtitles>({ done: '', now: '' });
  const lastAt = useRef(0);
  // la fonction d'écoute change à chaque affichage : on garde la dernière sans se réabonner
  const subscribe = useRef(media.subscribeData);
  subscribe.current = media.subscribeData;
  useEffect(() => {
    setSubs({ done: '', now: '' });
    if (!active || !performer) return;
    const stop = subscribe.current(TOPIC, (data, from) => {
      // seulement l'agent Zembo (identité posée par LiveKit, impossible à prendre pour un membre)
      if (!from.startsWith('agent-')) return;
      const d = data as { u?: string; t?: string; f?: boolean };
      if (d.u !== performer || typeof d.t !== 'string') return;
      const text = filterText(d.t.slice(0, 300));
      lastAt.current = Date.now();
      setSubs((s) => (d.f ? { done: text, now: '' } : { done: s.done, now: text }));
    });
    // silence : on efface doucement
    const t = setInterval(() => {
      if (lastAt.current && Date.now() - lastAt.current > QUIET_MS) {
        lastAt.current = 0;
        setSubs({ done: '', now: '' });
      }
    }, 1000);
    return () => {
      stop();
      clearInterval(t);
    };
  }, [performer, active]);
  return subs;
}

/** Bandeau de deux lignes au-dessus des commentaires */
export function LiveSubtitles({ subs, visible }: { subs: Subtitles; visible: boolean }) {
  const has = visible && !!(subs.done || subs.now);
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: has ? 1 : 0, duration: has ? 180 : 500, useNativeDriver: true }).start();
  }, [has, fade]);
  // deux lignes : la phrase confirmée (dorée) puis les mots en cours (blancs) ; sans mots en cours, la dernière phrase seule
  const lines = subs.now ? [subs.done, subs.now] : [subs.done];
  return (
    <Animated.View style={[styles.wrap, { opacity: fade }]} pointerEvents="none">
      {has &&
        lines.map((l, i) =>
          l ? (
            <Text key={i} style={[styles.line, i === lines.length - 1 && subs.now ? styles.now : styles.done]} numberOfLines={1} ellipsizeMode="head">
              {l}
            </Text>
          ) : null,
        )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'stretch',
    marginHorizontal: 12,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.55)',
    minHeight: 0,
  },
  line: { fontSize: 18, fontWeight: '800', lineHeight: 25, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 4 },
  done: { color: '#F3D27A' },
  now: { color: '#FFFFFF' },
});
