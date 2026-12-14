import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { CAPACITIES, DEFAULT_TITLE, type TableConfig } from './data';
import { FriendMultiPicker } from '../games/GameSetup';
import { Avatar } from '../lib/profiles';
import { useEssai } from '../live/essai/mode';

type Props = { visible: boolean; onClose: () => void; onStart: (c: TableConfig) => void };

// Avant de lancer : titre du jour + nombre de places autour de la table
export function TableSetupSheet({ visible, onClose, onStart }: Props) {
  const essai = useEssai();
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState(DEFAULT_TITLE);
  const [capacity, setCapacity] = useState<TableConfig['capacity']>(6);
  // qui s'assoit : tout le monde (demandes acceptées par l'hôte) ou seulement mes amis invités
  const [friends, setFriends] = useState(false);
  const [invited, setInvited] = useState<{ uid: string; pseudo: string }[]>([]);
  const [picking, setPicking] = useState(false);
  const shownInvited = invited.slice(0, capacity - 1);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.grabber} />
          <Text style={styles.title}>Ta Zembo Table</Text>
          <Text style={styles.sub}>Un live autour d'une table, jusqu'à 8 personnes.</Text>

          <Text style={styles.label}>TITRE DU JOUR</Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="De quoi parle-t-on ce soir ?"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
            multiline
            maxLength={90}
          />
          <Text style={styles.counter}>{title.length}/90 · affiché au milieu de la table</Text>

          <Text style={styles.label}>NOMBRE DE PLACES</Text>
          <View style={styles.row}>
            <View style={styles.choices}>
              {CAPACITIES.map((c) => {
                const active = c === capacity;
                return (
                  <Pressable key={c} onPress={() => setCapacity(c)} style={[styles.choice, active && styles.choiceActive]}>
                    {active && <LinearGradient colors={goldGradient} style={StyleSheet.absoluteFill} />}
                    <Text style={[styles.choiceNum, active && { color: colors.bg }]}>{c}</Text>
                    <Text style={[styles.choiceTxt, active && { color: colors.bg }]}>places</Text>
                  </Pressable>
                );
              })}
            </View>
            <MiniTable capacity={capacity} />
          </View>

          <Text style={styles.label}>QUI S’ASSOIT</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[
              { v: false, t: '🌍 Ouverte', d: 'Les spectateurs demandent une place, tu acceptes' },
              { v: true, t: '💛 Entre amis', d: 'Seuls tes amis invités s’assoient' },
            ].map((o) => {
              const on = friends === o.v;
              return (
                <Pressable key={String(o.v)} onPress={() => setFriends(o.v)} style={[styles.mode, on && styles.choiceActive]}>
                  {on && <LinearGradient colors={goldGradient} style={StyleSheet.absoluteFill} />}
                  <Text style={[styles.modeT, on && { color: colors.bg }]}>{o.t}</Text>
                  <Text style={[styles.modeD, on && { color: colors.bg }]}>{o.d}</Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable onPress={() => setPicking(true)} style={styles.friendsRow}>
            {shownInvited.length ? (
              <View style={{ flexDirection: 'row' }}>
                {shownInvited.slice(0, 5).map((f, i) => (
                  <View key={f.uid} style={{ marginLeft: i ? -10 : 0 }}>
                    <Avatar uid={f.uid} name={f.pseudo} size={30} />
                  </View>
                ))}
              </View>
            ) : (
              <Ionicons name="person-add" size={18} color={colors.goldLight} />
            )}
            <Text style={styles.friendsText} numberOfLines={1}>
              {shownInvited.length
                ? `${shownInvited.length} ami${shownInvited.length > 1 ? 's' : ''} invité${shownInvited.length > 1 ? 's' : ''}`
                : friends
                  ? 'Choisis tes amis'
                  : 'Inviter des amis (facultatif)'}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.textDim} />
          </Pressable>
          {friends && !shownInvited.length && <Text style={styles.counter}>Invite au moins un ami, ou ajoute-les pendant le live avec le bouton 👤+.</Text>}

          <Pressable
            disabled={!title.trim()}
            onPress={() => onStart({ title: title.trim(), capacity, friends, invited: shownInvited })}
            style={{ opacity: title.trim() ? 1 : 0.4 }}
          >
            <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
              <Ionicons name="radio" size={18} color={colors.bg} />
              <Text style={styles.ctaText}>{essai ? 'Commencer la répétition' : 'Lancer le live'}</Text>
            </LinearGradient>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
      <FriendMultiPicker
        open={picking}
        max={capacity - 1}
        picked={shownInvited}
        gold={colors.gold}
        onClose={() => setPicking(false)}
        onDone={(p) => {
          setInvited(p);
          setPicking(false);
        }}
      />
    </Modal>
  );
}

// Aperçu : table ovale vue de dessus avec les places
function MiniTable({ capacity }: { capacity: number }) {
  const W = 84;
  const H = 118;
  const seats = miniSeats(capacity, W, H);
  return (
    <View style={{ width: W + 30, height: H + 30, alignItems: 'center', justifyContent: 'center' }}>
      <View style={[styles.miniTable, { width: W, height: H, borderRadius: W / 2 }]}>
        <View style={[styles.miniFelt, { borderRadius: (W - 14) / 2 }]} />
      </View>
      {seats.map((p, i) => (
        <View key={i} style={[styles.miniSeat, { left: p.x + 15 - 7, top: p.y + 15 - 7 }, i === 0 && styles.miniSeatHost]} />
      ))}
    </View>
  );
}

function miniSeats(c: number, W: number, H: number) {
  const top = { x: W / 2, y: -9 };
  const bottom = { x: W / 2, y: H + 9 };
  const side = (s: 1 | -1, f: number) => ({ x: s > 0 ? W + 10 : -10, y: H / 2 + f * H * 0.3 });
  if (c === 2) return [side(1, 0), side(-1, 0)];
  if (c === 4) return [top, side(1, 0), bottom, side(-1, 0)];
  if (c === 6) return [top, side(1, -0.55), side(1, 0.55), bottom, side(-1, 0.55), side(-1, -0.55)];
  return [top, side(1, -1), side(1, 0), side(1, 1), bottom, side(-1, 1), side(-1, 0), side(-1, -1)];
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 18,
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginTop: 8 },
  title: { color: colors.text, fontSize: 19, fontWeight: '900', marginTop: 14 },
  sub: { color: colors.textDim, fontSize: 13, marginTop: 2 },
  label: { color: colors.gold, fontSize: 11, fontWeight: '800', letterSpacing: 1.6, marginTop: 18, marginBottom: 8 },
  input: {
    minHeight: 64,
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
    backgroundColor: colors.surface2,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
  },
  counter: { color: colors.textFaint, fontSize: 11, marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, width: 200 },
  choice: {
    width: 92,
    height: 54,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  choiceActive: { borderColor: colors.goldLight },
  choiceNum: { color: colors.goldLight, fontSize: 20, fontWeight: '900' },
  choiceTxt: { color: colors.textDim, fontSize: 10.5, fontWeight: '700', marginTop: -2 },
  miniTable: { backgroundColor: '#4a2c16', borderWidth: 2, borderColor: '#2a180c', alignItems: 'center', justifyContent: 'center' },
  miniFelt: { position: 'absolute', top: 6, bottom: 6, left: 6, right: 6, backgroundColor: '#14110c', borderWidth: 1, borderColor: 'rgba(212,175,55,0.7)' },
  miniSeat: { position: 'absolute', width: 14, height: 14, borderRadius: 7, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.gold },
  miniSeatHost: { backgroundColor: colors.gold },
  mode: { flex: 1, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(212,175,55,0.35)', backgroundColor: colors.surface2, overflow: 'hidden' },
  modeT: { color: colors.goldLight, fontSize: 14, fontWeight: '900' },
  modeD: { color: colors.textDim, fontSize: 11, fontWeight: '700', marginTop: 3, lineHeight: 14 },
  friendsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(212,175,55,0.35)', backgroundColor: colors.surface2 },
  friendsText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800' },
  cta: { marginTop: 22, height: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ctaText: { color: colors.bg, fontSize: 16, fontWeight: '900' },
});
