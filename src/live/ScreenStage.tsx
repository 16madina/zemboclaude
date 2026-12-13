import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Avatar } from '../lib/profiles';
import { tap } from '../talk/LiveKit';
import { colors, goldGradient } from '../theme';
import { CameraFeed, type TrackRef } from './media';

// L'hôte partage l'écran de son téléphone : l'écran en grand, les personnes du live en petites cases dessous.

export type ScreenPerson = { uid: string; name: string; me: boolean; cam: TrackRef | null; mirror: boolean; mic: boolean };
const TILE = 84;

export function ScreenStage({
  track,
  mine,
  people,
  top,
  height,
  onPerson,
  onStop,
}: {
  track: TrackRef;
  /** c'est mon écran : on ne l'affiche pas (il se verrait lui-même à l'infini) */ mine: boolean;
  people: ScreenPerson[];
  top: number;
  height: number;
  onPerson: (uid: string, name: string) => void;
  onStop: () => void;
}) {
  return (
    <View style={[styles.stage, { top, height }]} pointerEvents="box-none">
      <View style={styles.screen}>
        {mine ? (
          <View style={styles.mine}>
            <MaterialCommunityIcons name="monitor-share" size={44} color={colors.goldLight} />
            <Text style={styles.title}>Ton écran est en direct</Text>
            <Text style={styles.text}>Ouvre l’app que tu veux montrer : tes spectateurs la voient et t’entendent. Cache tes messages et tes mots de passe.</Text>
            <Pressable onPress={() => (tap(), onStop())} accessibilityRole="button">
              <LinearGradient colors={goldGradient} style={styles.stop}>
                <Text style={styles.stopText}>Arrêter le partage</Text>
              </LinearGradient>
            </Pressable>
          </View>
        ) : (
          <CameraFeed trackRef={track} fit="contain" style={StyleSheet.absoluteFill} />
        )}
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

const styles = StyleSheet.create({
  stage: { position: 'absolute', left: 0, right: 0, gap: 6 },
  screen: { flex: 1, backgroundColor: '#000', borderTopWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(212,175,55,0.5)', overflow: 'hidden' },
  mine: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 34 },
  title: { color: '#fff', fontSize: 19, fontWeight: '900' },
  text: { color: 'rgba(255,255,255,0.75)', fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  stop: { height: 42, borderRadius: 21, paddingHorizontal: 22, justifyContent: 'center', marginTop: 8 },
  stopText: { color: '#1D1405', fontSize: 14.5, fontWeight: '900' },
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
