import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Avatar } from '../lib/profiles';
import { colors, goldGradient } from '../theme';
import { CameraFeed, type TrackRef } from './media';

// Le live à deux (maquette validée par Madina le 2026-12-12) : les deux créateurs côte à côte, à taille égale,
// séparés par un trait doré ; les commentaires dessous. L'hôte de ce live est toujours à gauche.

export type DuoSide = { uid: string; name: string; me: boolean; cam: TrackRef | null; mirror: boolean; mic: boolean; speaking: boolean; note?: string };

export function DuoStage({
  left,
  right,
  top,
  height,
  hushed,
  onPerson,
  onFollow,
  over,
}: {
  left: DuoSide;
  right: DuoSide;
  top: number;
  height: number;
  /** l'hôte a coupé le son de l'autre dans ce live */
  hushed: boolean;
  onPerson: (uid: string, name: string) => void;
  /** null : déjà suivi, ou c'est mon propre live */
  onFollow: (() => void) | null;
  /** couleurs choisies par l'hôte, sur son image seulement */
  over?: ReactNode;
}) {
  return (
    <View style={[styles.row, { top, height }]}>
      {[left, right].map((p, i) => (
        <Pressable key={i} disabled={p.me} onPress={() => onPerson(p.uid, p.name)} style={styles.side} accessibilityLabel={`${p.name}${p.mic ? '' : ', micro coupé'}`}>
          {p.cam ? (
            <CameraFeed trackRef={p.cam} mirror={p.mirror} style={StyleSheet.absoluteFill} />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.center]}>
              <Avatar uid={p.uid} name={p.name} size={84} />
              {!!p.note && <Text style={styles.note}>{p.note}</Text>}
            </View>
          )}
          {i === 0 && !!p.cam && over}
          {p.speaking && p.mic && <View style={[StyleSheet.absoluteFill, styles.on]} pointerEvents="none" />}
          <LinearGradient colors={['transparent', 'rgba(0,0,0,0.7)']} style={styles.foot} pointerEvents="box-none">
            <Ionicons name={i && hushed ? 'volume-mute' : p.mic ? 'mic' : 'mic-off'} size={13} color={(i && hushed) || !p.mic ? '#FF8A80' : colors.goldLight} />
            <Text style={styles.name} numberOfLines={1}>
              {p.me ? 'Toi' : p.name}
            </Text>
            {i === 1 && !!onFollow && (
              <Pressable onPress={onFollow} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Suivre ${p.name}`}>
                <LinearGradient colors={goldGradient} style={styles.follow}>
                  <Text style={styles.followText}>Suivre</Text>
                </LinearGradient>
              </Pressable>
            )}
          </LinearGradient>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', gap: 2, backgroundColor: colors.gold },
  side: { flex: 1, overflow: 'hidden', backgroundColor: '#1D160A' },
  center: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 10 },
  note: { color: 'rgba(255,255,255,0.8)', fontSize: 12.5, fontWeight: '600', textAlign: 'center' },
  on: { borderWidth: 3, borderColor: colors.goldLight },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 44, flexDirection: 'row', alignItems: 'flex-end', gap: 4, paddingHorizontal: 8, paddingBottom: 8 },
  name: { flex: 1, color: '#fff', fontSize: 13, fontWeight: '800' },
  follow: { height: 26, borderRadius: 13, paddingHorizontal: 11, justifyContent: 'center', marginBottom: -4 },
  followText: { color: '#1D1405', fontSize: 12, fontWeight: '900' },
});
