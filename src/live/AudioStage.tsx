import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../lib/profiles';
import { colors } from '../theme';

// Le salon LIVE audio (maquette validée par Madina le 2026-12-12) : l'hôte en grand rond, huit places autour,
// un anneau doré sur la personne qui parle, une main levée, et les places vides à toucher pour demander.

/** Places à côté de l'hôte */
export const AUDIO_SEATS = 8;
export type AudioPerson = { uid: string; me: boolean; name: string; mic: boolean; speaking: boolean };

export function AudioStage({
  host,
  people,
  hands,
  empty,
  emptyLabel,
  waiting,
  compact,
  onPerson,
  onEmpty,
  onHeight,
  top,
}: {
  host: AudioPerson;
  people: AudioPerson[];
  hands: string[];
  empty: number;
  emptyLabel: string;
  /** ma demande est envoyée : la première place vide le dit */
  waiting: boolean;
  /** petit téléphone */
  compact: boolean;
  onPerson: (p: AudioPerson) => void;
  onEmpty: (first: boolean) => void;
  onHeight: (h: number) => void;
  top: number;
}) {
  const seat = compact ? 48 : 60;
  return (
    <View style={[styles.stage, { top }]} pointerEvents="box-none" onLayout={(e) => onHeight(e.nativeEvent.layout.height)}>
      <Pressable disabled={host.me} onPress={() => onPerson(host)} style={styles.host} accessibilityLabel={label(host, false)}>
        <Round p={host} size={compact ? 76 : 100} />
        <Text style={styles.hostName} numberOfLines={1}>
          {host.me ? 'Toi' : host.name}
        </Text>
        <View style={styles.line}>
          <Ionicons name={host.mic ? 'mic' : 'mic-off'} size={12} color={host.mic ? colors.goldLight : '#FF8A80'} />
          <Text style={styles.hostSub}>{host.mic ? (host.speaking ? 'Parle en ce moment' : 'Hôte') : 'Micro coupé'}</Text>
        </View>
      </Pressable>
      <View style={styles.seats}>
        {people.map((p) => {
          const hand = hands.includes(p.uid);
          return (
            <Pressable key={p.uid} disabled={p.me} onPress={() => onPerson(p)} style={styles.seat} accessibilityLabel={label(p, hand)}>
              <View>
                <Round p={p} size={seat} />
                {hand && (
                  <View style={styles.hand}>
                    <Text style={{ fontSize: 14 }}>✋</Text>
                  </View>
                )}
              </View>
              <View style={styles.line}>
                {!p.mic && <Ionicons name="mic-off" size={11} color="#FF8A80" />}
                <Text style={styles.name} numberOfLines={1}>
                  {p.me ? 'Toi' : p.name}
                </Text>
              </View>
            </Pressable>
          );
        })}
        {Array.from({ length: empty }, (_, i) => {
          const mine = waiting && i === 0;
          return (
            <Pressable
              key={`vide-${i}`}
              onPress={() => onEmpty(i === 0)}
              style={styles.seat}
              accessibilityRole="button"
              accessibilityLabel={mine ? 'Ta main est levée, toucher pour la baisser' : `Place vide : ${emptyLabel.toLowerCase()}`}
            >
              <View style={[styles.empty, { width: seat + 8, height: seat + 8, borderRadius: seat }]}>
                <Ionicons name={mine ? 'hand-left' : 'add'} size={22} color={colors.goldLight} />
              </View>
              <Text style={[styles.name, { color: 'rgba(255,255,255,0.65)' }]} numberOfLines={1}>
                {mine ? 'Main levée' : emptyLabel}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const label = (p: AudioPerson, hand: boolean) => `${p.name}${p.mic ? (p.speaking ? ', parle' : '') : ', micro coupé'}${hand ? ', main levée' : ''}`;

function Round({ p, size }: { p: AudioPerson; size: number }) {
  return (
    <View style={[styles.ring, { borderRadius: size }, p.speaking && p.mic && styles.ringOn]}>
      <Avatar uid={p.uid} name={p.name} size={size} />
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { position: 'absolute', left: 10, right: 10 },
  host: { alignItems: 'center', alignSelf: 'center', paddingTop: 4 },
  hostName: { color: '#fff', fontSize: 16, fontWeight: '900', marginTop: 6, maxWidth: 220 },
  hostSub: { color: colors.goldLight, fontSize: 12, fontWeight: '700' },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  seats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, marginTop: 14, paddingBottom: 12 },
  seat: { width: '25%', alignItems: 'center', gap: 3 },
  name: { color: '#fff', fontSize: 12, fontWeight: '700', maxWidth: 82 },
  ring: { padding: 2, borderWidth: 2, borderColor: 'rgba(243,210,122,0.3)' },
  ringOn: { borderColor: colors.goldLight, borderWidth: 4, padding: 0, backgroundColor: 'rgba(212,175,55,0.35)' },
  empty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(243,210,122,0.55)' },
  hand: {
    position: 'absolute',
    right: -4,
    top: -4,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1D1405',
    borderWidth: 1.5,
    borderColor: colors.gold,
  },
});
