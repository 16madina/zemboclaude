import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { showMenu } from '../../lib/safety';
import { tap } from '../../talk/LiveKit';
import { useOnAirLive } from '../onair';
import { SLOWS, type MciName, type Mod, type Perm } from './api';
import { useAsks, useFilters, useHeld, useMods, usePresent, type Control, type Held } from './data';
import { Chips, Empty, Glass, Gold, Head, M, Person, Row, Tabs, Toggle } from './ui';
import { leftText, whenText } from './words';

// 4. Le panneau de modération, pendant le live : modérateurs, sourdines, exclus, filtres (et les demandes pour monter,
// pour un modérateur qui peut y répondre). Chacun ne voit que ce qu'il a le droit de faire.

export type PanelTab = 'mods' | 'muted' | 'banned' | 'filters' | 'asks';
export type Acts = {
  addMod: () => void;
  editMod: (m: Mod) => void;
  removeMod: (m: Mod) => void;
  unmute: (uid: string) => void;
  unban: (uid: string, pseudo: string) => void;
  pickMute: () => void;
  pickBan: () => void;
  pickPin: () => void;
  unpin: () => void;
  slow: (secs: number) => void;
  word: (word: string, off?: boolean) => Promise<unknown>;
  spam: (on: boolean) => void;
  comments: (mode: 'all' | 'followers' | 'none') => void;
  answer: (uid: string, yes: boolean) => void;
};
const COMMENTS = { 'Tout le monde': 'all', Abonnés: 'followers', Fermés: 'none' } as const;

export function Panel({ room, isHost, perms, control, tab, onTab, acts }: { room: string; isHost: boolean; perms: ReadonlySet<Perm>; control: Control; tab: PanelTab; onTab: (t: PanelTab) => void; acts: Acts }) {
  const muted = useHeld(room, 'silenced', perms.has('mute'));
  const banned = useHeld(room, 'bans', perms.has('ban'));
  const asks = useAsks(room, !isHost && perms.has('guests'));
  const now = useNow();
  const quiet = muted.filter((m) => m.until > now);
  const tabs: { id: PanelTab; label: string; n?: number }[] = [
    { id: 'mods', label: 'Modérateurs' },
    ...(!isHost && perms.has('guests') ? [{ id: 'asks' as const, label: 'Demandes', n: asks.length }] : []),
    ...(perms.has('mute') ? [{ id: 'muted' as const, label: 'Sourdine', n: quiet.length }] : []),
    ...(perms.has('ban') ? [{ id: 'banned' as const, label: 'Exclus', n: banned.length }] : []),
    ...(perms.has('filter') || perms.has('slow') ? [{ id: 'filters' as const, label: 'Filtres' }] : []),
  ];
  // une permission vient d'être retirée : on revient au premier onglet
  const at = tabs.some((t) => t.id === tab) ? tab : 'mods';
  const quick: { icon: MciName; label: string; perm: Perm; go: () => void; on?: boolean }[] = [
    { icon: 'comment-off-outline', label: 'Sourdine', perm: 'mute', go: acts.pickMute },
    { icon: 'cancel', label: 'Exclure', perm: 'ban', go: acts.pickBan },
    { icon: control.pin ? 'pin-off-outline' : 'pin-outline', label: control.pin ? 'Désépingler' : 'Épingler', perm: 'pin', go: control.pin ? acts.unpin : acts.pickPin, on: !!control.pin },
    { icon: 'timer-outline', label: control.slow ? `Lent ${control.slow} s` : 'Mode lent', perm: 'slow', go: () => onTab('filters'), on: !!control.slow },
  ];
  const shown = quick.filter((x) => perms.has(x.perm));
  return (
    <View style={{ gap: 12 }}>
      <Tabs tabs={tabs} value={at} onChange={onTab} />
      {at === 'mods' && (isHost ? <MyTeam room={room} acts={acts} /> : <Team room={room} uids={[...control.mods]} />)}
      {at === 'asks' && (
        <Glass>
          {asks.map((a) => (
            <Person
              key={a.uid}
              uid={a.uid}
              name={a.pseudo}
              note="veut monter"
              right={
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Small label="Refuser" onPress={() => acts.answer(a.uid, false)} />
                  <Small label="Accepter" gold onPress={() => acts.answer(a.uid, true)} />
                </View>
              }
            />
          ))}
          {!asks.length && <Empty>Personne ne demande à monter pour le moment.</Empty>}
        </Glass>
      )}
      {at === 'muted' && (
        <HeldList list={quiet} empty="Personne n’est en sourdine." note={(h) => `${leftText(h.until, h.whole, now)}${because(h)}`} button="Annuler" onPress={(h) => acts.unmute(h.uid)} />
      )}
      {at === 'banned' && (
        <HeldList
          list={banned}
          empty="Personne n’est exclu de ce LIVE."
          note={(h) => `Exclu ${whenText(h.at, now)}${because(h)}`}
          // seul le créateur peut faire revenir quelqu'un
          button={isHost ? 'Réintégrer' : undefined}
          onPress={(h) => acts.unban(h.uid, h.pseudo)}
        />
      )}
      {at === 'filters' && <Filters room={room} perms={perms} slow={control.slow} acts={acts} />}

      {!!shown.length && at !== 'filters' && (
        <View style={styles.quick}>
          {shown.map((x) => (
            <Pressable key={x.label} onPress={() => (tap(), x.go())} style={[styles.tile, x.on && { borderColor: M.gold }]} accessibilityRole="button">
              <MaterialCommunityIcons name={x.icon} size={24} color={M.gold} />
              <Text style={styles.tileText} numberOfLines={1} adjustsFontSizeToFit>
                {x.label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {isHost && at === 'mods' && <Gold icon="account-plus-outline" label="Ajouter un modérateur" onPress={acts.addMod} />}
    </View>
  );
}

const because = (h: Held) => `${h.reason ? ` · ${h.reason}` : ''}${h.byName ? ` · par ${h.byName}` : ''}`;

/** L'heure, une fois par seconde (durées restantes) */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function Small({ label, gold, onPress }: { label: string; gold?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} style={[styles.small, gold && { backgroundColor: M.gold, borderColor: M.gold }]} accessibilityRole="button" hitSlop={4}>
      <Text style={[styles.smallText, gold && { color: M.ink }]}>{label}</Text>
    </Pressable>
  );
}

/** Présence dans ce live : le vert veut dire « en ligne » */
export function Presence({ room, uid, more }: { room: string; uid: string; more?: string }) {
  const here = usePresent(room, uid);
  return (
    <View style={{ gap: 1 }}>
      <View style={styles.here}>
        <View style={[styles.dot, { backgroundColor: here ? M.green : M.faint }]} />
        <Text style={[styles.hereText, here && { color: M.green }]}>{here === null ? '…' : here ? 'Dans le LIVE' : 'Hors du LIVE'}</Text>
      </View>
      {!!more && <Text style={styles.hereText}>{more}</Text>}
    </View>
  );
}

/** Côté créateur : ses modérateurs dans ce live, leurs actions, et le menu de chacun */
function MyTeam({ room, acts }: { room: string; acts: Acts }) {
  const all = useMods();
  const list = useMemo(() => (all ?? []).filter((m) => m.scope === 'all' || m.room === room), [all, room]);
  return (
    <Glass>
      {list.map((m) => (
        <Person
          key={m.uid}
          uid={m.uid}
          name={m.pseudo}
          note={<Presence room={room} uid={m.uid} more={`${m.today} action${m.today > 1 ? 's' : ''} aujourd’hui`} />}
          right={<Dots onPress={() => modMenu(m, acts.editMod, acts.removeMod)} label={`Gérer ${m.pseudo}`} />}
        />
      ))}
      {!list.length && <Empty>{all ? 'Tu n’as pas encore de modérateur. Nomme une personne de confiance pour t’aider.' : '…'}</Empty>}
    </Glass>
  );
}
export const modMenu = (m: Mod, edit: (m: Mod) => void, remove: (m: Mod) => void) =>
  showMenu(`@${m.pseudo}`, [
    { label: 'Modifier ses permissions', onPress: () => edit(m) },
    { label: 'Retirer des modérateurs', destructive: true, onPress: () => remove(m) },
  ]);
export function Dots({ onPress, label }: { onPress: () => void; label: string }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} hitSlop={12} accessibilityRole="button" accessibilityLabel={label}>
      <MaterialCommunityIcons name="dots-vertical" size={24} color={M.text} />
    </Pressable>
  );
}
/** Côté modérateur : l'équipe, sans rien pouvoir y changer */
function Team({ room, uids }: { room: string; uids: string[] }) {
  return (
    <Glass>
      {uids.map((uid) => (
        <Person key={uid} uid={uid} name="" note={<Presence room={room} uid={uid} />} />
      ))}
      {!uids.length && <Empty>Aucun modérateur dans ce LIVE.</Empty>}
    </Glass>
  );
}

function HeldList({ list, empty, note, button, onPress }: { list: Held[]; empty: string; note: (h: Held) => string; button?: string; onPress: (h: Held) => void }) {
  return (
    <Glass>
      {list.map((h) => (
        <Person key={h.uid} uid={h.uid} name={h.pseudo} note={note(h)} right={button ? <Small label={button} onPress={() => onPress(h)} /> : undefined} />
      ))}
      {!list.length && <Empty>{empty}</Empty>}
    </Glass>
  );
}

function Filters({ room, perms, slow, acts }: { room: string; perms: ReadonlySet<Perm>; slow: number; acts: Acts }) {
  const can = perms.has('filter');
  const f = useFilters(room, can);
  const air = useOnAirLive(room);
  const [word, setWord] = useState('');
  const add = () => {
    if (word.trim().length < 2) return;
    void acts
      .word(word)
      .then(() => setWord(''))
      .catch(() => {});
  };
  const mode = Object.entries(COMMENTS).find(([, v]) => v === (air?.comments ?? 'all'))?.[0] ?? '';
  return (
    <View style={{ gap: 11 }}>
      {perms.has('slow') && (
        <>
          <Head>Mode lent : temps entre deux messages</Head>
          <Chips list={SLOWS.map(slowLabel)} value={slowLabel(slow)} onChange={(v) => acts.slow(SLOWS.find((s) => slowLabel(s) === v) ?? 0)} />
        </>
      )}
      {can && (
        <>
          <Head>Qui peut commenter ?</Head>
          <Chips list={Object.keys(COMMENTS)} value={mode} onChange={(v) => v && acts.comments(COMMENTS[v as keyof typeof COMMENTS])} />
          <Glass>
            <Row icon="shield-bug-outline" label="Filtre anti-spam" sub="Retire les liens et les messages répétés" right={<Toggle value={f.spam} onChange={acts.spam} label="Filtre anti-spam" />} />
          </Glass>
          <Head>Mots interdits dans tes LIVE</Head>
          <View style={styles.add}>
            <TextInput value={word} onChangeText={setWord} onSubmitEditing={add} placeholder="Ajouter un mot…" placeholderTextColor={M.faint} maxLength={40} autoCapitalize="none" autoCorrect={false} returnKeyType="done" style={styles.input} selectionColor={M.gold} />
            <Small label="Ajouter" gold onPress={add} />
          </View>
          <View style={styles.words}>
            {f.words.map((w) => (
              <Pressable key={w} onPress={() => (tap(), void acts.word(w, true).catch(() => {}))} style={styles.word} accessibilityRole="button" accessibilityLabel={`Retirer ${w}`}>
                <Text style={styles.wordText}>{w}</Text>
                <MaterialCommunityIcons name="close" size={14} color={M.dim} />
              </Pressable>
            ))}
            {!f.words.length && <Text style={styles.hereText}>Aucun mot ajouté. Les insultes sont déjà masquées par Zembo.</Text>}
          </View>
        </>
      )}
    </View>
  );
}
const slowLabel = (s: number) => (s ? `${s} s` : 'Arrêté');

const styles = StyleSheet.create({
  quick: { flexDirection: 'row', gap: 9 },
  tile: { flex: 1, height: 66, borderRadius: 15, alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 5, backgroundColor: M.glass, borderWidth: 1, borderColor: M.line },
  tileText: { color: M.text, fontSize: 12, fontWeight: '700' },
  small: { height: 32, paddingHorizontal: 13, borderRadius: 11, justifyContent: 'center', borderWidth: 1, borderColor: M.goldLine },
  smallText: { color: M.goldLight, fontSize: 12.5, fontWeight: '800' },
  here: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  hereText: { color: M.dim, fontSize: 12.5 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, borderRadius: 14, paddingLeft: 13, paddingRight: 7, backgroundColor: M.glass, borderWidth: 1, borderColor: M.line },
  input: { flex: 1, color: M.text, fontSize: 14.5, paddingVertical: 0 },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  word: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 11, borderRadius: 10, backgroundColor: M.glass, borderWidth: 1, borderColor: M.line },
  wordText: { color: M.text, fontSize: 13, fontWeight: '600' },
});
