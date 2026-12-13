import { useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFriendList } from '../../games/GameSetup';
import { usePublicProfile } from '../../lib/profiles';
import { normSearch } from '../../post/discover';
import { DEFAULT_PERMS, MUTES, PERMS, REASONS, type Perm } from './api';
import { Chevron, Chips, Choice, Empty, Glass, Gold, Head, M, Person, Quiet, Row, Toggle, useBusy } from './ui';

// Les étapes de la modération : nommer un modérateur, régler ses permissions, la sourdine, l'exclusion, choisir une personne.

export type Who = { uid: string; name: string };

/** 1. Nomination : pour ce LIVE ou pour tous, avec ses permissions */
export function NameForm({ who, inLive, onDone, onCancel }: { who: Who; /** un live est en cours */ inLive: boolean; onDone: (scope: 'all' | 'live', perms: Perm[]) => Promise<unknown>; onCancel: () => void }) {
  const [scope, setScope] = useState<'all' | 'live'>(inLive ? 'live' : 'all');
  const [perms, setPerms] = useState<Perm[]>(DEFAULT_PERMS);
  const [choosing, setChoosing] = useState(false);
  const { busy, run } = useBusy();
  if (choosing) return <PermsForm who={who} start={perms} save="Valider" onDone={async (p) => (setPerms(p), setChoosing(false))} />;
  return (
    <View style={styles.gap}>
      <Person uid={who.uid} name={who.name} size={72} />
      <Glass>
        <Row icon="shield-check-outline" label="Accorder le rôle de modérateur" sub={`@${who.name} pourra t’aider à gérer ${scope === 'live' ? 'ce LIVE' : 'tes LIVE'}.`} />
      </Glass>
      <Head>Durée du rôle</Head>
      {inLive && <Choice label="Pour ce LIVE uniquement" on={scope === 'live'} onPress={() => setScope('live')} right={<Text style={styles.live}>LIVE</Text>} />}
      <Choice label="Pour tous mes prochains LIVE" on={scope === 'all'} onPress={() => setScope('all')} right={<MaterialCommunityIcons name="calendar-month-outline" size={22} color={M.text} />} />
      <Glass>
        <Row icon="cog-outline" label="Choisir les permissions" sub={`${perms.length} sur ${PERMS.length} autorisées`} right={<Chevron />} onPress={() => setChoosing(true)} />
      </Glass>
      <Gold icon="shield-check-outline" label="Nommer comme modérateur" busy={busy} onPress={() => void run(() => onDone(scope, perms)).catch(() => {})} />
      <Quiet label="Annuler" onPress={onCancel} />
    </View>
  );
}

/** 2. Permissions d'un modérateur */
export function PermsForm({ who, start, save = 'Enregistrer les permissions', onDone }: { who: Who; start: Perm[]; save?: string; onDone: (p: Perm[]) => Promise<unknown> }) {
  const [perms, setPerms] = useState<ReadonlySet<Perm>>(new Set(start));
  const { busy, run } = useBusy();
  const set = (p: Perm, on: boolean) =>
    setPerms((s) => {
      const n = new Set(s);
      if (on) n.add(p);
      else n.delete(p);
      return n;
    });
  return (
    <View style={styles.gap}>
      <Person
        uid={who.uid}
        name={who.name}
        size={52}
        note={
          <View style={styles.role}>
            <MaterialCommunityIcons name="shield-check" size={14} color={M.gold} />
            <Text style={styles.roleText}>Modérateur</Text>
          </View>
        }
      />
      <Text style={styles.text}>Choisis les actions que @{who.name} peut effectuer pendant le LIVE.</Text>
      <Glass>
        {PERMS.map((p, i) => (
          <View key={p.id} style={i > 0 && styles.line}>
            <Row icon={p.icon} label={p.label} sub={p.sub} right={<Toggle value={perms.has(p.id)} onChange={(v) => set(p.id, v)} label={p.label} />} />
          </View>
        ))}
      </Glass>
      <Gold icon="check" label={save} busy={busy} onPress={() => void run(() => onDone(PERMS.map((p) => p.id).filter((p) => perms.has(p)))).catch(() => {})} />
    </View>
  );
}

/** Sourdine des commentaires : la durée et le motif */
export function MuteForm({ who, onDone }: { who: Who; onDone: (minutes: number, reason: string) => Promise<unknown> }) {
  const [minutes, setMinutes] = useState(5);
  const [reason, setReason] = useState('');
  const { busy, run } = useBusy();
  return (
    <View style={styles.gap}>
      <Person uid={who.uid} name={who.name} />
      <Text style={styles.text}>La personne regarde toujours le LIVE, mais ne peut plus écrire. Son micro d’invité n’est pas touché.</Text>
      <Head>Pendant combien de temps ?</Head>
      {MUTES.map((m) => (
        <Choice key={m.minutes} label={m.label} on={m.minutes === minutes} onPress={() => setMinutes(m.minutes)} />
      ))}
      <Head>Motif (facultatif)</Head>
      <Chips list={REASONS} value={reason} onChange={setReason} />
      <Gold icon="comment-off-outline" label="Mettre en sourdine" busy={busy} onPress={() => void run(() => onDone(minutes, reason)).catch(() => {})} />
    </View>
  );
}

/** Exclusion du live : temporaire, jusqu'à la fin */
export function BanForm({ who, onDone }: { who: Who; onDone: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState('');
  const { busy, run } = useBusy();
  return (
    <View style={styles.gap}>
      <Person uid={who.uid} name={who.name} />
      <Text style={styles.text}>
        La personne sort tout de suite et ne peut pas revenir avant la fin de ce LIVE, même en se reconnectant. Le blocage, lui, est définitif et vaut pour tout Zembo.
      </Text>
      <Head>Motif (facultatif)</Head>
      <Chips list={REASONS} value={reason} onChange={setReason} />
      <Gold icon="cancel" label="Exclure du LIVE" red busy={busy} onPress={() => void run(() => onDone(reason)).catch(() => {})} />
    </View>
  );
}

/** Choisir une personne : celles du live d'abord, puis mes amis ; avec une recherche */
export function PickPerson({ here, skip, friends, onPick, empty }: { /** les personnes qui viennent d'écrire */ here: Who[]; skip: ReadonlySet<string>; /** proposer aussi mes amis */ friends: boolean; onPick: (w: Who) => void; empty: string }) {
  const { height } = useWindowDimensions();
  const { list } = useFriendList(friends);
  const [q, setQ] = useState('');
  const people = useMemo(() => {
    const seen = new Set(skip);
    const out: Who[] = [];
    for (const w of [...here, ...list.map((uid) => ({ uid, name: '' }))])
      if (w.uid && !seen.has(w.uid)) {
        seen.add(w.uid);
        out.push(w);
      }
    return out;
  }, [here, list, skip]);
  return (
    <View style={styles.gap}>
      <Search value={q} onChange={setQ} placeholder="Rechercher une personne…" />
      <FlatList
        data={people}
        keyExtractor={(w) => w.uid}
        style={{ maxHeight: height * 0.5 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Empty>{empty}</Empty>}
        renderItem={({ item }) => <Candidate who={item} q={q} onPick={onPick} />}
      />
    </View>
  );
}
function Candidate({ who, q, onPick }: { who: Who; q: string; onPick: (w: Who) => void }) {
  const p = usePublicProfile(who.uid);
  const name = p?.pseudo || who.name;
  if (!name || (q.trim() && !normSearch(`${name} ${p?.name ?? ''}`).includes(normSearch(q)))) return null;
  return <Person uid={who.uid} name={name} size={42} right={<Chevron />} onPress={() => onPick({ uid: who.uid, name })} />;
}

export function Search({ value, onChange, placeholder }: { value: string; onChange: (t: string) => void; placeholder: string }) {
  return (
    <View style={styles.search}>
      <MaterialCommunityIcons name="magnify" size={20} color={M.dim} />
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={M.faint} style={styles.input} autoCapitalize="none" autoCorrect={false} selectionColor={M.gold} />
    </View>
  );
}
/** Le contenu d'un panneau, qui défile s'il est plus haut que l'écran */
export function Scroll({ children }: { children: React.ReactNode }) {
  const { height } = useWindowDimensions();
  return (
    <ScrollView style={{ maxHeight: height * 0.72 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 11 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: M.line },
  live: { color: M.goldLight, fontSize: 11.5, fontWeight: '900', borderWidth: 1, borderColor: M.gold, borderRadius: 7, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden' },
  role: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  roleText: { color: M.gold, fontSize: 13, fontWeight: '700' },
  text: { color: M.dim, fontSize: 13.5, lineHeight: 19 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 9, height: 44, borderRadius: 14, paddingHorizontal: 13, backgroundColor: M.glass, borderWidth: 1, borderColor: M.line },
  input: { flex: 1, color: M.text, fontSize: 14.5, paddingVertical: 0 },
});
