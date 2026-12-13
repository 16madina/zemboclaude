import { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { auth } from '../../lib/firebase';
import { usePublicProfile } from '../../lib/profiles';
import { normSearch } from '../../post/discover';
import { Toast, useToast } from '../../talk/LiveKit';
import { useOnAirLives } from '../onair';
import { liveMod, modError, type LogEntry, type Mod } from './api';
import { useModLog, useMods } from './data';
import { NameForm, PermsForm, PickPerson, Search, type Who } from './forms';
import { Dots, Presence, modMenu } from './Panel';
import { Empty, Glass, Gold, M, Person, Tabs } from './ui';
import { logText, whenText } from './words';

// 3. « Mes modérateurs » (Paramètres, et Centre LIVE avant de lancer) : l'équipe, ce qu'elle a fait, et l'historique.

type Step = { k: 'list' } | { k: 'pick' } | { k: 'name'; who: Who } | { k: 'perms'; m: Mod };
type Tab = 'mods' | 'today' | 'log';
const TITLE: Record<Step['k'], string> = { list: 'Mes modérateurs', pick: 'Ajouter un modérateur', name: 'Nommer un modérateur', perms: 'Permissions du modérateur' };

export function MyMods({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>{open && <Body onClose={onClose} />}</SafeAreaProvider>
    </Modal>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const mods = useMods();
  const [step, setStep] = useState<Step>({ k: 'list' });
  const [tab, setTab] = useState<Tab>('mods');
  const back = () => (step.k === 'list' ? onClose() : setStep({ k: 'list' }));
  const taken = useMemo(() => new Set([auth.currentUser?.uid ?? '', ...(mods ?? []).map((m) => m.uid)]), [mods]);
  const ask = async (q: Parameters<typeof liveMod>[0], done: string) => {
    try {
      await liveMod(q);
      toast.show(done);
    } catch (e) {
      toast.show(modError(e));
      throw e;
    }
  };
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <Pressable onPress={back} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Retour">
          <MaterialCommunityIcons name="chevron-left" size={32} color={M.text} />
        </Pressable>
        <Image source={require('../../../assets/brand/zembo-logo.png')} style={{ width: 108, height: 34 }} contentFit="contain" />
      </View>
      <Text style={styles.title}>{TITLE[step.k]}</Text>
      {step.k === 'list' ? (
        <List mods={mods} tab={tab} onTab={setTab} onAdd={() => setStep({ k: 'pick' })} onEdit={(m) => setStep({ k: 'perms', m })} onRemove={(m) => void ask({ action: 'unname', uid: m.uid }, `@${m.pseudo} n’est plus modérateur`).catch(() => {})} />
      ) : step.k === 'pick' ? (
        <View style={styles.pad}>
          <PickPerson here={[]} skip={taken} friends onPick={(who) => setStep({ k: 'name', who })} empty="Suis des personnes de confiance : elles apparaîtront ici. Pendant un LIVE, tu peux aussi nommer quelqu’un du public." />
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.pad, { paddingBottom: insets.bottom + 30 }]}>
          {step.k === 'name' ? (
            <NameForm
              who={step.who}
              inLive={false}
              onCancel={back}
              onDone={async (scope, perms) => {
                await ask({ action: 'name', uid: step.who.uid, scope, perms }, `@${step.who.name} est modérateur`);
                setStep({ k: 'list' });
              }}
            />
          ) : (
            <PermsForm
              who={{ uid: step.m.uid, name: step.m.pseudo }}
              start={step.m.perms}
              onDone={async (perms) => {
                await ask({ action: 'perms', uid: step.m.uid, perms }, 'Permissions enregistrées');
                setStep({ k: 'list' });
              }}
            />
          )}
        </ScrollView>
      )}
      <Toast text={toast.text} top={insets.top + 92} />
    </View>
  );
}

function List({ mods, tab, onTab, onAdd, onEdit, onRemove }: { mods: Mod[] | null; tab: Tab; onTab: (t: Tab) => void; onAdd: () => void; onEdit: (m: Mod) => void; onRemove: (m: Mod) => void }) {
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const log = useModLog(tab !== 'mods');
  const [now] = useState(() => Date.now());
  // mon live en cours (depuis un autre appareil, par exemple) : on voit qui y est
  const me = auth.currentUser?.uid;
  const room = useOnAirLives().find((l) => l.uid === me)?.room ?? null;
  const shown = (log ?? []).filter((e) => tab === 'log' || new Date(e.at).toDateString() === new Date(now).toDateString());
  return (
    <>
      <View style={[styles.pad, { paddingTop: 4, gap: 10 }]}>
        <Tabs
          tabs={[
            { id: 'mods', label: 'Modérateurs', n: mods?.length },
            { id: 'today', label: 'Actions' },
            { id: 'log', label: 'Historique' },
          ]}
          value={tab}
          onChange={onTab}
        />
        {tab === 'mods' && !!mods?.length && <Search value={q} onChange={setQ} placeholder="Rechercher un modérateur…" />}
      </View>
      <ScrollView contentContainerStyle={[styles.pad, { gap: 10, paddingTop: 10, paddingBottom: 20 }]} keyboardShouldPersistTaps="handled">
        {tab === 'mods' ? (
          !mods ? (
            <ActivityIndicator color={M.gold} style={{ marginTop: 40 }} />
          ) : (
            <>
              {mods.map((m) => (
                <Card key={m.uid} m={m} q={q} room={room} onMenu={() => modMenu(m, onEdit, onRemove)} />
              ))}
              {!mods.length && <Empty>Tu n’as pas encore de modérateur. Nomme une personne de confiance : elle t’aidera dans tes LIVE.</Empty>}
            </>
          )
        ) : !log ? (
          <ActivityIndicator color={M.gold} style={{ marginTop: 40 }} />
        ) : shown.length ? (
          <Glass>
            {shown.map((e, i) => (
              <Line key={e.id} e={e} now={now} first={!i} />
            ))}
          </Glass>
        ) : (
          <Empty>{tab === 'today' ? 'Aucune action aujourd’hui.' : 'Les actions de modération de tes LIVE apparaîtront ici, pendant 90 jours.'}</Empty>
        )}
      </ScrollView>
      {tab === 'mods' && (
        <View style={[styles.pad, { gap: 12, paddingBottom: insets.bottom + 12 }]}>
          <Gold icon="account-plus-outline" label="Ajouter un modérateur" outline onPress={onAdd} />
          <View style={styles.info}>
            <MaterialCommunityIcons name="information-outline" size={18} color={M.dim} />
            <Text style={styles.infoText}>Tu peux changer les permissions ou retirer un modérateur à tout moment.</Text>
          </View>
        </View>
      )}
    </>
  );
}

function Card({ m, q, room, onMenu }: { m: Mod; q: string; room: string | null; onMenu: () => void }) {
  const p = usePublicProfile(m.uid);
  if (q.trim() && !normSearch(`${m.pseudo} ${p?.name ?? ''}`).includes(normSearch(q))) return null;
  const did = `${m.today} action${m.today > 1 ? 's' : ''} aujourd’hui · ${m.actions} en tout`;
  return (
    <Glass>
      <Person
        uid={m.uid}
        name={m.pseudo}
        size={56}
        note={
          room && (m.scope === 'all' || m.room === room) ? (
            <Presence room={room} uid={m.uid} more={did} />
          ) : (
            `${m.scope === 'all' ? 'Pour tous tes LIVE' : 'Pour ton LIVE en cours'}\n${did}`
          )
        }
        right={<Dots onPress={onMenu} label={`Gérer ${m.pseudo}`} />}
      />
    </Glass>
  );
}

function Line({ e, now, first }: { e: LogEntry; now: number; first: boolean }) {
  const { text, detail } = logText(e);
  return (
    <View style={[styles.entry, !first && styles.line]}>
      <Text style={styles.entryText}>
        <Text style={{ color: M.goldLight, fontWeight: '800' }}>{e.by === 'zembo' ? 'Zembo (automatique)' : e.by === auth.currentUser?.uid ? 'Toi' : e.byName}</Text> {text}
      </Text>
      {!!detail && <Text style={styles.infoText}>{detail}</Text>}
      <Text style={styles.infoText}>{whenText(e.at, now)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: M.bg },
  top: { height: 46, alignItems: 'center', justifyContent: 'center' },
  back: { position: 'absolute', left: 10, top: 6 },
  title: { color: M.text, fontSize: 19, fontWeight: '800', textAlign: 'center', marginTop: 6, marginBottom: 12 },
  pad: { paddingHorizontal: 16 },
  info: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  infoText: { flexShrink: 1, color: M.dim, fontSize: 12.5, lineHeight: 17 },
  entry: { paddingHorizontal: 14, paddingVertical: 11, gap: 2 },
  entryText: { color: M.text, fontSize: 14, lineHeight: 19 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: M.line },
});
