import { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { auth } from '../lib/firebase';
import { Avatar } from '../lib/profiles';
import { normSearch } from '../post/discover';
import { Sheet, liveStyles as L, tap } from '../talk/LiveKit';
import { colors, goldGradient } from '../theme';
import { formatCount } from '../utils/format';
import { duoAct, duoError } from './duo';
import { duoCreators, type DuoAsk } from './duoRules';
import { findPerson } from '../games/botFaces';
import { LivePhoto } from './LivePhoto';
import { STORE } from '../lib/edition';
import { labelOf, useOnAirLives } from './onair';
import { SideDrawer } from './SideDrawer';

// Live à deux : la liste des créateurs en direct à inviter, et l'invitation reçue.

// Exemples (demande de Madina, décembre 2026) : des personnes et des photos fictives, pour voir le tiroir tant que Zembo
// a peu de lives. Toujours signalées « Exemple », jamais invitées pour de vrai. Absents de la version des magasins.
const SHOW_EXAMPLES = !STORE;
const EXAMPLES = [
  { id: 'awa', viewers: 1240, face: '0%' },
  { id: 'moussa', viewers: 862, face: '75%' },
  { id: 'elena', viewers: 415, face: '12%' },
  { id: 'kenji', viewers: 238, face: '0%' },
  { id: 'chloe', viewers: 96, face: '30%' },
] as const;

const down = (n: number) => (n > 1 ? `Tes ${n} invités vont redescendre` : 'Ton invité va redescendre');

type InviteProps = { open: boolean; onClose: () => void; guests: number; waiting: string[]; refused: string[]; say: (t: string) => void };
export function DuoInviteSheet(p: InviteProps) {
  return (
    <SideDrawer open={p.open} onClose={p.onClose} title="Live à deux" subtitle="Les personnes en live maintenant">
      <Creators {...p} />
    </SideDrawer>
  );
}

function Creators({ onClose, guests, waiting, refused, say }: InviteProps) {
  const me = auth.currentUser?.uid ?? '';
  const lives = useOnAirLives();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const list = duoCreators(lives, me, q, normSearch);
  const act = (uid: string, action: 'invite' | 'cancel') => {
    if (busy) return;
    setBusy(uid);
    duoAct(action, { to: uid })
      // il m'avait déjà invité : le live à deux commence
      .then((r) => r.joined && onClose())
      .catch((e) => say(duoError(e)))
      .finally(() => setBusy(''));
  };
  const invite = (uid: string, name: string) => {
    tap();
    if (!guests) return act(uid, 'invite');
    Alert.alert(`Inviter ${name} ?`, `${down(guests)} si ${name} accepte : le live à deux se fait entre créateurs seulement.`, [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Inviter', onPress: () => act(uid, 'invite') },
    ]);
  };
  return (
    <>
      <View style={styles.search}>
        <Ionicons name="search" size={16} color={colors.textDim} />
        <TextInput value={q} onChangeText={setQ} placeholder="Chercher un créateur" placeholderTextColor={colors.textFaint} style={styles.input} autoCapitalize="none" />
      </View>
      <FlatList
        data={list}
        keyExtractor={(l) => l.room}
        style={{ flex: 1 }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={[styles.empty, !q.trim() && SHOW_EXAMPLES && { marginVertical: 14 }]}>
            {q.trim() ? 'Personne en live à ce nom.' : 'Personne d’autre n’est en live pour le moment.'}
          </Text>
        }
        ListFooterComponent={SHOW_EXAMPLES && !q.trim() && list.length < 5 ? <Examples say={say} /> : undefined}
        renderItem={({ item: l }) => {
          const name = l.name || l.pseudo;
          return (
            <View style={styles.row}>
              <LivePhoto uid={l.uid} name={name} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {name}
                </Text>
                <Text style={L.sub} numberOfLines={1}>
                  {l.busy
                    ? 'Déjà en live à deux'
                    : `${l.can ? 'En direct' : l.audience === 'followers' ? 'Réservé aux abonnés' : labelOf(l)} · ${formatCount(l.viewers)} spectateur${l.viewers > 1 ? 's' : ''}`}
                </Text>
              </View>
              {l.busy ? (
                <Text style={styles.off}>Occupé</Text>
              ) : !l.can ? null : refused.includes(l.uid) ? (
                <Text style={styles.off}>Pas disponible</Text>
              ) : waiting.includes(l.uid) ? (
                <Pressable onPress={() => (tap(), act(l.uid, 'cancel'))} style={[L.smallBtn, styles.sent]} accessibilityLabel={`Annuler l’invitation de ${name}`}>
                  <Text style={[L.smallDimText, { color: colors.goldLight }]}>Envoyée</Text>
                </Pressable>
              ) : (
                <Pressable onPress={() => invite(l.uid, name)} disabled={!!busy} style={busy === l.uid && { opacity: 0.5 }} accessibilityLabel={`Inviter ${name}`}>
                  <LinearGradient colors={goldGradient} style={L.smallBtn}>
                    <Text style={L.smallGoldText}>Inviter</Text>
                  </LinearGradient>
                </Pressable>
              )}
            </View>
          );
        }}
      />
    </>
  );
}

function Examples({ say }: { say: (t: string) => void }) {
  return (
    <View>
      <Text style={styles.section}>Exemples</Text>
      {EXAMPLES.map((e) => {
        const { name, photo } = findPerson(e.id);
        return (
          <View key={e.id} style={styles.row}>
            <LivePhoto uid="" name={name} photo={photo} face={e.face} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>
                {name}
              </Text>
              <Text style={L.sub} numberOfLines={1}>{`${formatCount(e.viewers)} spectateurs`}</Text>
            </View>
            <Pressable onPress={() => (tap(), say(`${name} est un exemple : personne n’est invité`))} accessibilityLabel={`Inviter ${name} (exemple)`}>
              <LinearGradient colors={goldGradient} style={L.smallBtn}>
                <Text style={L.smallGoldText}>Inviter</Text>
              </LinearGradient>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

/** Un créateur m'invite : j'accepte ou je refuse ; sans réponse, l'invitation disparaît au bout d'une minute */
export function DuoAskSheet({ ask, left, guests, say }: { ask: DuoAsk | null; left: number; guests: number; say: (t: string) => void }) {
  const [busy, setBusy] = useState(false);
  // gardée pendant que la fenêtre se referme
  const [last, setLast] = useState<DuoAsk | null>(null);
  if (ask && ask.from !== last?.from) setLast(ask);
  const reply = (action: 'accept' | 'decline') => {
    if (!ask || busy) return;
    tap();
    setBusy(true);
    duoAct(action, { to: ask.from })
      .catch((e) => say(duoError(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Sheet open={!!ask} onClose={() => {}}>
      {!!last && (
        <View style={{ alignItems: 'center', gap: 6 }}>
          <View style={styles.ring}>
            <Avatar uid={last.from} name={last.pseudo} size={76} />
          </View>
          <Text style={styles.title}>{`@${last.pseudo} t’invite en live à deux`}</Text>
          <Text style={styles.text}>Vous serez côte à côte dans vos deux lives. Chacun garde son titre{STORE ? ' et ses commentaires' : ', ses commentaires et ses cadeaux'}.</Text>
          {guests > 0 && <Text style={[styles.text, { color: colors.goldLight }]}>{`${down(guests)} si tu acceptes.`}</Text>}
          <View style={styles.answers}>
            <Pressable onPress={() => reply('decline')} disabled={busy} style={[styles.answer, styles.no]} accessibilityRole="button">
              <Text style={styles.noText}>Refuser</Text>
            </Pressable>
            <Pressable onPress={() => reply('accept')} disabled={busy} style={{ flex: 1 }} accessibilityRole="button">
              <LinearGradient colors={goldGradient} style={[styles.answer, busy && { opacity: 0.6 }]}>
                <Text style={styles.yesText}>{busy ? 'Un instant…' : 'Accepter'}</Text>
              </LinearGradient>
            </Pressable>
          </View>
          <Text style={L.sub}>{`Encore ${left} s pour répondre`}</Text>
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 42, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', marginBottom: 8 },
  input: { flex: 1, color: colors.text, fontSize: 14.5 },
  empty: { color: colors.textDim, fontSize: 13.5, textAlign: 'center', marginVertical: 26, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 9, paddingLeft: 6 },
  name: { color: colors.text, fontSize: 16, fontWeight: '800' },
  section: { color: colors.goldLight, fontSize: 12.5, fontWeight: '900', marginTop: 8, marginBottom: 2 },
  off: { color: colors.textDim, fontSize: 12.5, fontWeight: '700' },
  sent: { backgroundColor: 'rgba(212,175,55,0.14)' },
  ring: { borderRadius: 44, borderWidth: 2, borderColor: colors.gold, padding: 3, marginTop: 6 },
  title: { color: colors.text, fontSize: 18, fontWeight: '900', textAlign: 'center', marginTop: 4 },
  text: { color: colors.textDim, fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  answers: { flexDirection: 'row', gap: 10, marginTop: 12, marginBottom: 2, alignSelf: 'stretch' },
  answer: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  no: { flex: 1, backgroundColor: 'rgba(255,255,255,0.1)' },
  noText: { color: colors.text, fontSize: 15.5, fontWeight: '800' },
  yesText: { color: '#1D1405', fontSize: 15.5, fontWeight: '900' },
});
