// La vignette d'un candidat (sa caméra, ou sa photo, ou sa silhouette), son nom et ses points.
// Même composant pour les trois manches : petite en colonne, en ligne (le candidat actif plus grand), ou en duel.

import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { goldGradient } from '../../../theme';
import { Avatar } from '../../../lib/profiles';
import { CameraFeed, type useLiveMedia } from '../../../live/media';
import { GOLD } from '../../Studio';

export type TileProps = {
  refFn?: (v: React.ComponentRef<typeof View> | null) => void;
  width: number;
  height: number;
  name: string;
  uid?: string;
  photo?: number | string;
  track: ReturnType<ReturnType<typeof useLiveMedia>['cameraOf']> | null;
  mirror: boolean;
  score: number;
  /** mise en avant : a la parole (pulse doré), joue sa série, a la main (Face-à-face) */
  highlight?: 'floor' | 'active' | 'hand' | null;
  /** grisé (bloqué sur la question, ou en attente) */
  dim?: boolean;
  crown?: boolean;
  muted?: boolean;
  speaking?: boolean;
  /** couleur du cadre (Face-à-face : bleu à gauche, rouge à droite) */
  frame?: 'gold' | 'blue' | 'red';
  /** petite étiquette au centre (« BUZZ ! », « QUALIFIÉ ») */
  badge?: string | null;
  /** une ligne sous les points (« Bloqué pour cette définition ») */
  note?: string | null;
  /** toucher sa photo : lui envoyer un cadeau, lui lancer quelque chose */
  onPress?: () => void;
};

const FRAME = { gold: GOLD, blue: '#4F8BFF', red: '#FF4D5E' };

export function Tile(p: TileProps) {
  const glow = useRef(new Animated.Value(0)).current;
  const pulsing = p.highlight === 'floor' || p.highlight === 'hand';
  useEffect(() => {
    if (!pulsing) return void glow.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 420, useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0.35, duration: 420, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulsing, glow]);
  const color = FRAME[p.frame ?? 'gold'];
  const big = p.height >= 120;
  const full = !!p.track || !!p.photo;
  return (
    <Animated.View
      ref={p.refFn}
      style={[
        styles.tile,
        { width: p.width, height: p.height, borderColor: color, shadowColor: color, opacity: p.dim ? 0.45 : 1 },
        p.highlight && { borderWidth: 3, shadowOpacity: 1, shadowRadius: 16 },
        { transform: [{ scale: p.highlight === 'floor' ? 1.05 : 1 }] },
      ]}
    >
      <LinearGradient colors={['#1B2160', '#0B0E33']} style={StyleSheet.absoluteFill} />
      {p.track ? (
        <CameraFeed trackRef={p.track} mirror={p.mirror} style={StyleSheet.absoluteFill} />
      ) : p.photo ? (
        <Image source={typeof p.photo === 'string' ? { uri: p.photo } : p.photo} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : null}
      {full && <LinearGradient colors={['transparent', 'rgba(5,6,26,0.92)']} locations={[0.45, 1]} style={StyleSheet.absoluteFill} />}
      <View style={[styles.body, full && { justifyContent: 'flex-end', paddingBottom: big ? 8 : 5 }]}>
        {!full &&
          !(p.badge && big) &&
          (p.uid ? (
            <Avatar uid={p.uid} name={p.name} size={Math.min(big ? 56 : 30, p.height * 0.36)} />
          ) : (
            <Ionicons name="person" size={Math.min(big ? 52 : 28, p.height * 0.34)} color="#C9CEE8" />
          ))}
        <Text style={[styles.name, big && { fontSize: 18 }]} numberOfLines={1}>
          {p.name}
        </Text>
        {/* petite vignette : l'étiquette (BUZZ !, QUALIFIÉ) prend la place des points, pour ne pas cacher le nom */}
        <LinearGradient colors={goldGradient} style={[styles.pts, { maxWidth: p.width - 12 }, big && { paddingHorizontal: 12, paddingVertical: 2 }]}>
          <Text style={[styles.ptsText, big && { fontSize: 14 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {p.badge && !big ? p.badge : `${p.score} ${p.score > 1 ? 'pts' : 'pt'}`}
          </Text>
        </LinearGradient>
        {!!p.note && (
          <Text style={styles.note} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {p.note}
          </Text>
        )}
      </View>
      {p.crown && <MaterialCommunityIcons name="crown" size={big ? 24 : 18} color={GOLD} style={styles.crown} />}
      <View style={styles.mic}>
        {p.muted ? <Ionicons name="mic-off" size={13} color="#F7A49B" /> : <Ionicons name="mic" size={12} color={p.speaking ? '#3BE07A' : '#fff'} />}
      </View>
      {!!p.badge && big && (
        <View style={styles.badgeWrap}>
          <Text style={styles.badge}>{p.badge}</Text>
        </View>
      )}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.glow, { opacity: glow, borderColor: p.frame === 'gold' || !p.frame ? '#FFF3C4' : color }]}
      />
      {p.onPress && <Pressable onPress={p.onPress} style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={`${p.name} : lancer quelque chose, voir le profil`} />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tile: { position: 'absolute', borderRadius: 16, overflow: 'hidden', borderWidth: 2, backgroundColor: '#11143A', shadowOpacity: 0.55, shadowRadius: 8 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1, paddingHorizontal: 8 },
  name: { color: '#fff', fontSize: 14, fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 3 },
  pts: { marginTop: 2, paddingHorizontal: 8, paddingVertical: 1, borderRadius: 9 },
  ptsText: { color: '#1D1405', fontSize: 11, fontWeight: '900' },
  crown: { position: 'absolute', left: 6, top: 4 },
  mic: {
    position: 'absolute',
    right: 5,
    top: 5,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeWrap: { position: 'absolute', left: 0, right: 0, top: 6, alignItems: 'center' },
  badge: {
    color: '#1D1405',
    backgroundColor: GOLD,
    fontWeight: '900',
    fontSize: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  glow: { borderWidth: 3, borderRadius: 15 },
  note: { color: '#FFB4B4', fontSize: 11.5, fontWeight: '900', marginTop: 3, textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 3 },
});
