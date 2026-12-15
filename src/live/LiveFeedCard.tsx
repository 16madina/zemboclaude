import { memo, useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, goldGradient, textShadow } from '../theme';
import { formatCount } from '../utils/format';
import { auth } from '../lib/firebase';
import { CameraFeed, mediaAvailable, useLiveMedia } from './media';
import { Initial } from './LiveViewer';
import { DemoPreview } from './DemoLive';
import { FORMAT_LABEL, labelOf, useOnAirLive, type OnAirLive } from './onair';
import { LettresDor } from '../games/LettresDor';
import { MotDor } from '../games/MotDor';
import { Avatar } from '../lib/profiles';

const noop = () => {};

// Un live en cours dans le fil de l'accueil. Quand la carte est à l'écran, on voit déjà ce qui s'y passe
// (la caméra et le son de l'hôte ; pour un live d'exemple, sa démonstration) ; on touche pour entrer.

const ICON: Record<OnAirLive['format'], keyof typeof Ionicons.glyphMap> = {
  table: 'people',
  slam: 'mic',
  openmic: 'musical-notes',
  lettres: 'text',
  motdor: 'chatbubble-ellipses',
  champions: 'trophy', karaoke: 'mic-circle', live: 'radio' };

export const LiveFeedCard = memo(function LiveFeedCard({
  live,
  height,
  isActive,
  near,
  muted,
  onOpen,
}: {
  live: OnAirLive;
  height: number;
  isActive: boolean;
  /** la carte est juste avant ou après celle à l'écran : on prépare déjà le live (sans le son) */
  near?: boolean;
  /** on revient d'un live : la carte reste muette jusqu'au prochain glissement */
  muted?: boolean;
  onOpen: (l: OnAirLive) => void;
}) {
  // le live s'est terminé pendant qu'on était ailleurs : la carte le dit, et ne le rouvre plus
  const air = useOnAirLive(live.demo || !isActive ? null : live.room);
  const over = !live.demo && isActive && air === null;
  // aperçu de la caméra quand la carte est à l'écran, même sans compte (comme sur TikTok) : on se connecte pour entrer
  const preview = !over && isActive && mediaAvailable && !live.demo;
  // une partie (Lettres d'Or, Mot d'Or) : on montre le jeu lui-même, pas seulement la caméra de l'hôte
  const game = live.format === 'lettres' || live.format === 'motdor' || live.format === 'champions';
  // (le Défi des Champions n'a pas d'aperçu du jeu : on montre la caméra de l'hôte)
  const played = live.format === 'lettres' || live.format === 'motdor';
  // (le jeu lui-même seulement pour les membres connectés ; un visiteur voit la caméra de l'hôte)
  const gamePreview = !over && isActive && !!auth.currentUser && !live.demo && played;
  // le son du live aussi, comme sur TikTok
  const media = useLiveMedia(preview && !gamePreview ? live.room : null, { publish: false, mic: false, audio: !muted });
  const cams = media.cameras();
  const main = cams.find((c) => c.id === live.uid) ?? cams[0] ?? null;

  // le rond autour de l'hôte « respire », comme un live qui bat
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!isActive) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isActive, pulse]);
  const ring = { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.2] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.25] }) }] };
  const who = live.pseudo || live.name;

  return (
    <Pressable style={[styles.container, { height }]} onPress={() => !over && onOpen(live)}>
      {over ? (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <LinearGradient colors={['#2A2418', '#120D06', '#0A0806']} style={StyleSheet.absoluteFill} />
          {live.face ? <Image source={live.face} style={styles.face} /> : <Avatar uid={live.uid} name={who} size={104} />}
          <Text style={styles.centerName}>Live terminé</Text>
          <Text style={[styles.centerSub, { textAlign: 'center', paddingHorizontal: 30 }]}>@{live.pseudo || who} a terminé son live. Glisse pour voir la suite.</Text>
        </View>
      ) : gamePreview ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {live.format === 'lettres' ? (
            <LettresDor open instant follow={live} quiet muted={muted} onClose={noop} />
          ) : (
            <MotDor open instant follow={live} quiet muted={muted} onClose={noop} />
          )}
        </View>
      ) : main ? (
        <CameraFeed trackRef={main.track} style={StyleSheet.absoluteFill} />
      ) : live.demo && (isActive || near) ? (
        // live d'exemple : on voit ce qui s'y passe, en direct (préparé dès la carte voisine, sans l'image d'attente)
        <DemoPreview live={live} muted={!isActive || muted} />
      ) : live.cover ? (
        // live d'exemple pas encore à l'écran : son illustration
        <Image source={live.cover} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <LinearGradient colors={['#3A2B10', '#120D06', '#0A0806']} style={StyleSheet.absoluteFill} />
          <View style={styles.avatarWrap}>
            <Animated.View style={[styles.ring, ring]} />
            <Avatar uid={live.uid} name={who} size={104} />
          </View>
          <Text style={styles.centerName}>{who}</Text>
          <Text style={styles.centerSub}>est en direct</Text>
        </View>
      )}
      <LinearGradient colors={['rgba(0,0,0,0.45)', 'transparent']} style={styles.topShade} pointerEvents="none" />
      {/* bas de la carte assombri : le chat du live s'efface derrière les infos (comme sur TikTok) */}
      <LinearGradient
        colors={live.demo ? ['transparent', 'rgba(0,0,0,0.88)', '#000'] : ['transparent', 'rgba(0,0,0,0.7)']}
        locations={live.demo ? [0, 0.45, 1] : undefined}
        style={styles.bottomShade}
        pointerEvents="none"
      />

      {!over && (
      <View style={styles.info} pointerEvents="none">
        <View style={styles.row}>
          <LinearGradient colors={goldGradient} style={styles.liveTag}>
            <Text style={styles.liveTagText}>LIVE</Text>
          </LinearGradient>
          <View style={styles.format}>
            <Ionicons name={live.mode === 'audio' ? 'mic' : ICON[live.format]} size={12} color={colors.goldLight} />
            <Text style={styles.formatText}>{labelOf(live)}</Text>
          </View>
          <View style={styles.format}>
            <Ionicons name="eye" size={12} color={colors.goldLight} />
            <Text style={styles.formatText}>{formatCount(live.viewers)}</Text>
          </View>
        </View>
        <View style={styles.hostRow}>
          <View>
            <Animated.View style={[styles.ringSmall, ring]} />
            {live.face ? <Image source={live.face} style={styles.face} /> : <Avatar uid={live.uid} name={who} size={38} />}
          </View>
          <Text style={styles.host}>@{live.pseudo}</Text>
        </View>
        {!!live.title && live.title !== FORMAT_LABEL[live.format] && (
          <Text style={styles.title} numberOfLines={2}>
            {live.title}
          </Text>
        )}
        <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
          <Ionicons name="radio" size={16} color={colors.bg} />
          <Text style={styles.ctaText}>{game ? 'Rejoindre la partie' : 'Regarder le live'}</Text>
        </LinearGradient>
      </View>
      )}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  container: { width: '100%', backgroundColor: '#000', overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  avatarWrap: { width: 140, height: 140, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 124, height: 124, borderRadius: 62, borderWidth: 3, borderColor: colors.gold },
  centerName: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 6 },
  centerSub: { color: colors.goldLight, fontSize: 14, fontWeight: '700', marginTop: 2 },
  topShade: { position: 'absolute', top: 0, left: 0, right: 0, height: 160 },
  bottomShade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 320 },
  info: { position: 'absolute', left: 12, right: 24, bottom: 22 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveTag: { borderRadius: 5, paddingHorizontal: 7, paddingVertical: 2 },
  liveTagText: { color: colors.bg, fontWeight: '900', fontSize: 11, letterSpacing: 0.5 },
  format: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  formatText: { color: colors.goldLight, fontSize: 12, fontWeight: '700' },
  host: { color: colors.white, fontSize: 16, fontWeight: '800', ...textShadow },
  hostRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  face: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: colors.gold },
  ringSmall: { position: 'absolute', left: -4, top: -4, width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: colors.gold },
  title: { color: colors.white, fontSize: 14, marginTop: 4, lineHeight: 19, ...textShadow },
  cta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 44, borderRadius: 22, marginTop: 14, alignSelf: 'flex-start', paddingHorizontal: 22 },
  ctaText: { color: colors.bg, fontWeight: '900', fontSize: 15 },
});
