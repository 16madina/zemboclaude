import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mirrorFloat } from '../../modules/zembo-face';
import { Avatar } from '../lib/profiles';
import { tap } from '../talk/LiveKit';
import { colors } from '../theme';
import { CameraFeed, type TrackRef } from './media';

// L'hôte partage l'écran de son téléphone. Le public voit l'écran en grand, et les personnes du live dessous ;
// l'hôte garde son live entier, avec son écran dans un petit carré (MyScreen).

export type ScreenPerson = { uid: string; name: string; me: boolean; cam: TrackRef | null; mirror: boolean; mic: boolean };
const TILE = 84;

export function ScreenStage({
  track,
  people,
  top,
  height,
  onPerson,
}: {
  track: TrackRef;
  people: ScreenPerson[];
  top: number;
  height: number;
  onPerson: (uid: string, name: string) => void;
}) {
  return (
    <View style={[styles.stage, { top, height }]} pointerEvents="box-none">
      <View style={styles.screen}>
        <CameraFeed trackRef={track} fit="contain" style={StyleSheet.absoluteFill} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 10 }}>
        {people.map((p) => (
          <Pressable key={p.uid || 'hote'} disabled={p.me} onPress={() => onPerson(p.uid, p.name)} style={styles.tile} accessibilityLabel={p.name}>
            {p.cam ? (
              <CameraFeed trackRef={p.cam} mirror={p.mirror} style={StyleSheet.absoluteFill} />
            ) : (
              <View style={[StyleSheet.absoluteFill, styles.center]}>
                <Avatar uid={p.uid} name={p.name} size={40} />
              </View>
            )}
            <View style={styles.foot}>
              {!p.mic && <Ionicons name="mic-off" size={10} color="#FF8A80" />}
              <Text style={styles.name} numberOfLines={1}>
                {p.me ? 'Toi' : p.name}
              </Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * Ma caméra, cachée sous le petit carré : quand je sors de Zembo, l'iPhone l'agrandit en mini lecteur posé sur les autres
 * apps, et le public continue de me voir. Elle revient à sa place quand je rouvre Zembo.
 */
export function FloatCam({ track, top, mirror }: { track: TrackRef; top: number; mirror: boolean }) {
  const sid = track.publication.trackSid;
  useEffect(() => {
    // le mini lecteur est prêt un court instant après son affichage
    const timers = [150, 600, 1500].map((t) => setTimeout(() => void mirrorFloat(mirror).catch(() => {}), t));
    return () => timers.forEach(clearTimeout);
  }, [mirror, sid]);
  return (
    <View style={[styles.my, { top, borderWidth: 0 }]} pointerEvents="none">
      <CameraFeed trackRef={track} mirror={mirror} float style={{ flex: 1 }} />
    </View>
  );
}

/** Côté hôte : un petit carré montre ce que le public voit de son écran */
export function MyScreen({ track, top, onStop }: { track: TrackRef; top: number; onStop: () => void }) {
  return (
    <View style={[styles.my, { top }]}>
      <View style={styles.myHead}>
        <View style={styles.dot} />
        <Text style={styles.myText}>Mon écran</Text>
      </View>
      <CameraFeed trackRef={track} fit="contain" style={{ flex: 1 }} />
      <Pressable onPress={() => (tap(), onStop())} style={styles.myStop} accessibilityRole="button" accessibilityLabel="Arrêter le partage d’écran">
        <Text style={styles.myStopText}>Arrêter</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  my: { position: 'absolute', left: 10, width: 112, height: 250, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000', borderWidth: 1.5, borderColor: colors.gold },
  myHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 22, backgroundColor: 'rgba(29,20,5,0.95)' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FF2D55' },
  myText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  myStop: { height: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FF2D55' },
  myStopText: { color: '#fff', fontSize: 12.5, fontWeight: '900' },
  stage: { position: 'absolute', left: 0, right: 0, gap: 6 },
  screen: { flex: 1, backgroundColor: '#000', borderTopWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(212,175,55,0.5)', overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  tile: { width: TILE - 14, height: TILE, borderRadius: 12, overflow: 'hidden', backgroundColor: '#1A1410', borderWidth: 1, borderColor: 'rgba(212,175,55,0.5)' },
  foot: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 4,
    paddingVertical: 2,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  name: { flex: 1, color: '#fff', fontSize: 10.5, fontWeight: '800' },
});
