import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { FilterLayer, type FilterId } from '../post/edit';

// L'apparence du live choisie par l'hôte : filtre de couleur, éclairage, effet animé.
// Rien n'est gravé dans la vidéo : chaque téléphone du live dessine les mêmes calques par-dessus la caméra de l'hôte,
// qui envoie ses réglages à toute la salle (sujet LOOK_TOPIC).

export type LightId = 'none' | 'doux' | 'fort' | 'chaud';
export type EffectId = 'none' | 'coeurs' | 'etoiles' | 'paillettes' | 'fete';
export type Look = { filter: FilterId; light: LightId; effect: EffectId };

export const NO_LOOK: Look = { filter: 'none', light: 'none', effect: 'none' };
export const LOOK_TOPIC = 'zembo-look';

export const LIGHTS: { id: LightId; name: string; color: string; opacity: number; blend: ViewStyle['mixBlendMode'] }[] = [
  { id: 'none', name: 'Naturel', color: 'transparent', opacity: 0, blend: 'normal' },
  { id: 'doux', name: 'Doux', color: '#FFFFFF', opacity: 0.28, blend: 'soft-light' },
  { id: 'fort', name: 'Lumineux', color: '#FFFFFF', opacity: 0.55, blend: 'soft-light' },
  { id: 'chaud', name: 'Lampe dorée', color: '#FFD08A', opacity: 0.5, blend: 'soft-light' },
];

export const EFFECTS: { id: EffectId; name: string; pieces: string[] }[] = [
  { id: 'none', name: 'Aucun', pieces: ['🚫'] },
  { id: 'coeurs', name: 'Cœurs', pieces: ['❤️', '💛', '💖'] },
  { id: 'etoiles', name: 'Étoiles', pieces: ['⭐', '✨', '🌟'] },
  { id: 'paillettes', name: 'Paillettes', pieces: ['✨'] },
  { id: 'fete', name: 'Fête', pieces: ['🎉', '🎊', '🎈'] },
];

/** Réglages reçus d'un autre téléphone : on n'accepte que ce qu'on connaît */
export function readLook(data: unknown, filters: readonly { id: FilterId }[]): Look | null {
  const d = data as Partial<Look> | null;
  if (!d || typeof d !== 'object') return null;
  return {
    filter: filters.some((f) => f.id === d.filter) ? (d.filter as FilterId) : 'none',
    light: LIGHTS.some((l) => l.id === d.light) ? (d.light as LightId) : 'none',
    effect: EFFECTS.some((e) => e.id === d.effect) ? (d.effect as EffectId) : 'none',
  };
}

/** Filtre et éclairage, à poser juste au-dessus de la caméra de l'hôte (grand écran ou petite case) */
export function LookColors({ look }: { look: Look }) {
  const light = LIGHTS.find((l) => l.id === look.light);
  return (
    <>
      {/* frères directs de la caméra : c'est avec elle que leurs couleurs se mélangent */}
      <FilterLayer id={look.filter} />
      {light && light.id !== 'none' && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: light.color, opacity: light.opacity, mixBlendMode: light.blend }]} />}
    </>
  );
}
/** L'effet animé, sur tout l'écran */
export function LookEffect({ look }: { look: Look }) {
  return look.effect === 'none' ? null : <Falling key={look.effect} pieces={EFFECTS.find((e) => e.id === look.effect)!.pieces} />;
}

const COUNT = 14;
/** Des petits dessins qui tombent doucement, en boucle */
function Falling({ pieces }: { pieces: string[] }) {
  const { width, height } = useWindowDimensions();
  const [v] = useState(() => Array.from({ length: COUNT }, () => new Animated.Value(0)));
  const items = useMemo(
    () => Array.from({ length: COUNT }, (_, i) => ({ emoji: pieces[i % pieces.length], x: ((i * 37) % 100) / 100, size: 15 + ((i * 7) % 14), time: 5200 + ((i * 613) % 3800), wait: (i * 530) % 4200 })),
    [pieces],
  );
  useEffect(() => {
    // chaque dessin part à son heure puis tourne sans fin (un délai DANS la boucle l'arrêterait après un passage)
    const loops = v.map((a, i) => Animated.loop(Animated.timing(a, { toValue: 1, duration: items[i].time, easing: Easing.linear, useNativeDriver: true })));
    const waits = loops.map((l, i) => setTimeout(() => (v[i].setValue(0), l.start()), items[i].wait));
    return () => {
      waits.forEach(clearTimeout);
      loops.forEach((l) => l.stop());
    };
  }, [v, items]);
  return (
    <>
      {items.map((p, i) => (
        <Animated.View
          key={i}
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: -40,
            left: p.x * (width - 30),
            opacity: v[i].interpolate({ inputRange: [0, 0.08, 0.8, 1], outputRange: [0, 0.95, 0.95, 0] }),
            transform: [
              { translateY: v[i].interpolate({ inputRange: [0, 1], outputRange: [0, height * 0.8] }) },
              { translateX: v[i].interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, i % 2 ? 18 : -18, 0] }) },
            ],
          }}
        >
          <Text style={{ fontSize: p.size }}>{p.emoji}</Text>
        </Animated.View>
      ))}
    </>
  );
}
