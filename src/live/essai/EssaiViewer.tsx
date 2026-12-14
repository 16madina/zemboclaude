import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LettresGhost } from '../../games/LettresDor';
import { MotDorGhost } from '../../games/MotDor';
import { ChampionsGhost } from '../../champions/ChampionsShow';
import { colors } from '../../theme';
import { essai } from '../db';
import { LiveSwiper } from '../LiveSwiper';
import { FORMAT_LABEL, type OnAirLive } from '../onair';
import { GhostContext } from './ghost';
import { SCRIPTED } from './crowd';
import { HOST } from './people';

// Répétition en spectateur : j'entre dans un live fictif déjà commencé, par le vrai écran spectateur.
// Dans un jeu, l'animateur fictif fait tourner la vraie partie à côté, hors de l'écran ; à la Table et dans un live normal,
// il est joué par le public fictif (crowd.ts).

export type EssaiFormat = 'table' | 'live' | 'lettres' | 'motdor' | 'champions';
/** Les cartes du menu « + » qui ont leur version fictive */
export const ESSAI_FORMATS = { table: 'table', live: 'live', game: 'lettres', motdor: 'motdor', champions: 'champions' } as const;
const GHOSTS: Partial<Record<EssaiFormat, () => React.ReactElement>> = { lettres: LettresGhost, motdor: MotDorGhost, champions: ChampionsGhost };

export function EssaiViewer({ format, onClose }: { format: EssaiFormat | null; onClose: () => void }) {
  return format ? <Show key={format} format={format} onClose={onClose} /> : null;
}

function Show({ format, onClose }: { format: EssaiFormat; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const room = `${format}-${HOST.uid}`;
  const [live, setLive] = useState<OnAirLive | null>(null);
  const Ghost = GHOSTS[format];
  useEffect(() => {
    if (!Ghost) essai.open(format);
    // on entre quand la partie a commencé
    const t = setInterval(() => {
      if (!essai.ready(room)) return;
      clearInterval(t);
      const now = Date.now();
      setLive({ room, uid: HOST.uid, format, title: SCRIPTED[format]?.title ?? FORMAT_LABEL[format], pseudo: HOST.pseudo, name: HOST.pseudo, viewers: 0, startedAt: now, aliveAt: now, description: '', rules: '', comments: 'all', audience: 'all', category: '', mode: 'video' });
    }, 300);
    return () => {
      clearInterval(t);
      essai.close();
    };
  }, [Ghost, format, room]);
  return (
    <>
      {Ghost && (
        <View style={[styles.ghost, { width, height, left: -width * 3 }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <GhostContext.Provider value={HOST}>
            <Ghost />
          </GhostContext.Provider>
        </View>
      )}
      {live ? (
        <LiveSwiper lives={[live]} start={0} onClose={onClose} />
      ) : (
        // un simple voile, pas une fenêtre : sur iPhone, une fenêtre qui se ferme pendant que le live s'ouvre bloque l'écran
          <View style={styles.wait}>
            <ActivityIndicator color={colors.gold} size="large" />
            <Text style={styles.text}>{Ghost ? 'Une partie fictive se prépare…' : 'Un live fictif se prépare…'}</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
              <Text style={styles.cancel}>Annuler</Text>
            </Pressable>
          </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  ghost: { position: 'absolute', top: 0, overflow: 'hidden', opacity: 0 },
  wait: { ...StyleSheet.absoluteFill, zIndex: 100, alignItems: 'center', justifyContent: 'center', gap: 16, backgroundColor: 'rgba(8,6,4,0.94)' },
  text: { color: colors.text, fontSize: 16, fontWeight: '700' },
  cancel: { color: colors.textDim, fontSize: 14, fontWeight: '700', padding: 6 },
});
