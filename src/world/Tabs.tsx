import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { EmojiSheet, dropLast } from '../live/EmojiSheet';
import { showMenu, useSafety } from '../lib/safety';
import { isFresh, shortTime, timeAgo, unreadOf } from './data';
import { tap, useMeetThread, useWorld } from './store';
import { usePersonMenu } from './Discover';
import type { HelloStep } from './HelloFlow';
import { worldBg } from './ui';

function Head({ title, sub }: { title: string; sub: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 18, paddingBottom: 6, paddingRight: 56 }}>
      <Text style={styles.h1}>{title}</Text>
      <Text style={styles.hSub}>{sub}</Text>
    </View>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <View style={styles.seg}>
      {options.map(([k, label]) => {
        const on = k === value;
        return (
          <Pressable
            key={k}
            style={{ flex: 1 }}
            onPress={() => {
              tap();
              onChange(k);
            }}
          >
            {on ? (
              <LinearGradient colors={goldGradient} style={styles.segItem}>
                <Text style={styles.segOn}>{label}</Text>
              </LinearGradient>
            ) : (
              <View style={styles.segItem}>
                <Text style={styles.segOff}>{label}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Nombre de Hellos mutuels qui attendent une action de ma part */
export function useMutualTodo() {
  const w = useWorld();
  return w.mutual.filter((m) => !m.match.decisionMe).length;
}

// Onglet Hellos : rencontres à faire, Hellos reçus / envoyés
export function WorldHellos({ onOpen }: { onOpen: (id: string, step: HelloStep) => void }) {
  const w = useWorld();
  const [tab, setTab] = useState<'recus' | 'envoyes'>('recus');
  // l'affichage « t'attend » dépend de l'heure : on le rafraîchit
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 15_000);
    return () => clearInterval(t);
  }, []);
  return (
    <View style={styles.root}>
      <Head title="Hellos" sub="Un Hello ne crée pas de conversation : il faut un Hello mutuel." />
      <ScrollView contentContainerStyle={{ paddingBottom: 30 }}>
        {w.mutual.length > 0 && (
          <View style={{ paddingHorizontal: 16, paddingTop: 10, gap: 10 }}>
            <Text style={styles.sectionLabel}>🎉 HELLOS MUTUELS · RENCONTRE À FAIRE</Text>
            {w.mutual.map(({ match: m, person: p }) => {
              const theyWait = isFresh(m.readyOther) && !m.decisionMe;
              const status = m.decisionMe
                ? `⏳ En attente de la décision de @${p.name}`
                : theyWait
                  ? `📸 @${p.name} t'attend en ce moment !`
                  : 'Lancez votre rencontre vidéo de 60 secondes';
              return (
                <View key={m.id} style={[styles.helloCard, theyWait && { borderColor: colors.gold }]}>
                  <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                    <Image source={p.photo} style={styles.helloAvatar} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.helloTitle}>@{p.name} et toi vous êtes dit Hello</Text>
                      <Text style={[styles.helloMeta, theyWait && { color: colors.gold, fontWeight: '800' }]}>{status}</Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                    {m.decisionMe ? (
                      <SmallBtn label="Voir" onPress={() => onOpen(p.id, 'decision')} />
                    ) : (
                      <SmallBtn label={theyWait ? '📸 Rejoindre' : '📸 Lancer la rencontre'} gold onPress={() => onOpen(p.id, 'wait')} />
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            ['recus', `Reçus${w.pending.length ? ` (${w.pending.length})` : ''}`],
            ['envoyes', `Envoyés${w.sent.length ? ` (${w.sent.length})` : ''}`],
          ]}
        />
        <View style={{ padding: 16, gap: 10 }}>
          {tab === 'recus' ? (
            <>
              {w.pending.length === 0 && <Text style={styles.empty}>Aucun Hello en attente pour l'instant.</Text>}
              {w.pending.map(({ person: p, at }) => (
                <View key={p.id} style={styles.helloCard}>
                  <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                    <Image source={p.photo} style={styles.helloAvatar} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.helloTitle}>
                        👋 @{p.name} t'a envoyé un Hello{p.country ? ` depuis ${p.country}` : ''}
                      </Text>
                      <Text style={styles.helloMeta}>
                        {p.flag} {p.city || p.country}
                        {p.age !== null ? ` · ${p.age} ans` : ''} · {timeAgo(at)}
                      </Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                    <SmallBtn label="Voir" onPress={() => onOpen(p.id, 'card')} />
                    <SmallBtn
                      label="👋 Répondre"
                      gold
                      onPress={() => {
                        w.sendHello(p.id).catch(() => w.showToast('Le Hello n’est pas parti. Réessaie.'));
                      }}
                    />
                    <SmallBtn
                      label="Ignorer"
                      dim
                      onPress={() => {
                        void w.ignoreHello(p.id).catch(() => {});
                        w.showToast('Hello ignoré');
                      }}
                    />
                  </View>
                </View>
              ))}
            </>
          ) : (
            <>
              {w.sent.length === 0 && <Text style={styles.empty}>Tu n'as envoyé aucun Hello pour l'instant.</Text>}
              {w.sent.map(({ person: p, at }) => (
                <View key={p.id} style={[styles.helloCard, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
                  <Image source={p.photo} style={styles.sentAvatar} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.helloTitle}>
                      @{p.name} {p.flag}
                    </Text>
                    <Text style={styles.helloMeta}>⏳ En attente de sa réponse · {timeAgo(at)}</Text>
                  </View>
                  <SmallBtn
                    label="Annuler"
                    dim
                    onPress={() => {
                      void w.cancelHello(p.id).catch(() => {});
                      w.showToast('Hello annulé');
                    }}
                  />
                </View>
              ))}
            </>
          )}
          <Text style={styles.rule}>👋 Hello mutuel → rencontre 60 s → connexion mutuelle.</Text>
        </View>
      </ScrollView>
    </View>
  );
}

function SmallBtn({ label, onPress, gold, dim }: { label: string; onPress: () => void; gold?: boolean; dim?: boolean }) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={{ flex: dim ? 0 : 1 }}
    >
      {gold ? (
        <LinearGradient colors={goldGradient} style={styles.small}>
          <Text style={styles.smallGold}>{label}</Text>
        </LinearGradient>
      ) : (
        <View style={[styles.small, dim ? styles.smallDim : styles.smallLine]}>
          <Text style={dim ? styles.smallDimText : styles.smallLineText}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

// Onglet Messages : seulement les connexions mutuelles
export function WorldMessages({ onThread, onHellos }: { onThread: (id: string) => void; onHellos: () => void }) {
  const w = useWorld();
  const me = w.me ?? '';
  const waiting = w.pending.length + w.mutual.length;
  return (
    <View style={styles.root}>
      <Head title="Messages Zembo Meet" sub="🌍 Tes connexions Zembo Meet : messagerie distincte de Zembo." />
      <ScrollView contentContainerStyle={{ paddingVertical: 8 }}>
        {w.connections.length === 0 && (
          <Text style={[styles.empty, { margin: 16 }]}>
            Tes connexions mutuelles apparaîtront ici.{'\n'}Hello mutuel → rencontre 60 secondes → connexion mutuelle.
          </Text>
        )}
        {w.connections.map(({ match: m, person: c }) => {
          const unread = unreadOf(m, me);
          return (
            <Pressable
              key={m.id}
              style={styles.convo}
              onPress={() => {
                tap();
                onThread(c.id);
              }}
            >
              <View>
                <Image source={c.photo} style={styles.convoAvatar} />
                <View style={styles.flag}>
                  <Text style={{ fontSize: 12 }}>{c.flag}</Text>
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.convoName}>@{c.name}</Text>
                <Text style={[styles.convoLast, unread && { color: colors.text, fontWeight: '700' }]} numberOfLines={1}>
                  {m.last ? `${m.last.from === me ? 'Toi : ' : ''}${m.last.text}` : 'Conversation ouverte, à toi de jouer.'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 5 }}>
                <Text style={styles.convoTime}>{shortTime(m.last?.at || m.createdAt)}</Text>
                {unread ? <View style={styles.dotUnread} /> : <Ionicons name="chatbubble-outline" size={14} color={colors.textFaint} />}
              </View>
            </Pressable>
          );
        })}
        {waiting > 0 && (
          <Pressable
            onPress={() => {
              tap();
              onHellos();
            }}
            style={styles.pendingLink}
          >
            <Text style={styles.pendingText}>
              👋 {waiting} Hello{waiting > 1 ? 's' : ''} en attente
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.gold} />
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

// Conversation débloquée après une connexion mutuelle
export function WorldThread({ id, onBack }: { id: string; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const w = useWorld();
  const safety = useSafety();
  const menu = usePersonMenu();
  const p = w.persons[id];
  const match = w.matchWith(id);
  const { msgs, ready } = useMeetThread(match?.id ?? null);
  const [draft, setDraft] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const open = match?.state === 'connected';
  const markRead = w.markRead;
  const lastId = msgs[0]?.id;
  // conversation ouverte : tout est lu (y compris les nouveaux messages qui arrivent)
  useEffect(() => {
    if (match?.id && open) markRead(match.id);
  }, [match?.id, open, lastId, markRead]);

  if (!p || !match)
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center' }]}>
        {p === null ? <Text style={styles.empty}>Cette conversation n’est plus disponible.</Text> : <ActivityIndicator color={colors.gold} />}
        <Pressable onPress={onBack} style={{ marginTop: 16 }} hitSlop={10}>
          <Text style={{ color: colors.gold, fontWeight: '800' }}>Retour</Text>
        </Pressable>
      </View>
    );

  const send = async () => {
    const t = draft.trim();
    if (!t || sending) return;
    tap();
    setSending(true);
    setDraft('');
    const ok = await w.sendMessage(match.id, t);
    setSending(false);
    if (!ok) {
      setDraft(t);
      w.showToast('Le message n’est pas parti. Réessaie.');
    }
  };
  return (
    <KeyboardAvoidingView style={[styles.root, { paddingTop: insets.top }]} behavior="padding">
      <View style={styles.threadHead}>
        <Pressable onPress={onBack} hitSlop={10}>
          <Ionicons name="chevron-back" size={26} color={colors.gold} />
        </Pressable>
        <Image source={p.photo} style={styles.threadAvatar} />
        <View style={{ flex: 1 }}>
          <Text style={styles.threadName}>@{p.name}</Text>
          <Text style={styles.threadSub}>
            {p.flag} {p.city || p.country} · Connexion mutuelle
          </Text>
        </View>
        <Pressable onPress={() => menu(p, onBack)} hitSlop={10} style={{ padding: 6 }}>
          <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
        </Pressable>
      </View>
      <FlatList
        inverted
        data={msgs}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 14, gap: 6 }}
        keyboardDismissMode="interactive"
        ListEmptyComponent={!ready ? <ActivityIndicator color={colors.gold} style={{ marginTop: 20 }} /> : undefined}
        ListFooterComponent={
          <Text style={styles.banner}>
            🎉 Vous vous êtes dit Hello, vous vous êtes rencontrés 60 secondes et vous avez choisi de vous connecter. À vous de jouer.
          </Text>
        }
        renderItem={({ item }) =>
          item.me ? (
            <View style={{ alignItems: 'flex-end' }}>
              <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.bubble, styles.mine]}>
                <Text style={styles.mineText}>{item.text}</Text>
              </LinearGradient>
            </View>
          ) : (
            <Pressable
              style={{ alignItems: 'flex-start' }}
              onLongPress={() =>
                showMenu(`@${p.name}`, [
                  {
                    label: 'Signaler ce message',
                    onPress: () => safety.report({ type: 'message', ref: `meet:${match.id}/${item.id}`, uid: p.id, pseudo: p.name, text: item.text }),
                  },
                  { label: `Bloquer @${p.name}`, destructive: true, onPress: () => safety.block(p.id, p.name) },
                ])
              }
            >
              <View style={[styles.bubble, styles.theirs]}>
                <Text style={styles.theirsText}>{item.text}</Text>
              </View>
            </Pressable>
          )
        }
      />
      {open ? (
        <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          {/* 😊 à gauche, le texte, puis l'envoi à droite */}
          <View style={styles.input}>
            <Pressable onPress={() => setEmojiOpen(true)} hitSlop={6} style={{ marginRight: 8 }} accessibilityLabel="Émojis">
              <Ionicons name="happy-outline" size={21} color={colors.textDim} />
            </Pressable>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Écris un message…"
              placeholderTextColor={colors.textFaint}
              style={styles.inputText}
              selectionColor={colors.gold}
              onSubmitEditing={() => void send()}
              returnKeyType="send"
              maxLength={1000}
            />
          </View>
          <EmojiSheet
            open={emojiOpen}
            draft={draft}
            gold={colors.gold}
            onClose={() => setEmojiOpen(false)}
            onPick={(e) => setDraft((d) => (d + e).slice(0, 1000))}
            onBack={() => setDraft((d) => dropLast(d))}
            onSend={() => {
              void send();
              setEmojiOpen(false);
            }}
          />
          <Pressable onPress={() => void send()}>
            <LinearGradient colors={goldGradient} style={[styles.send, sending && { opacity: 0.6 }]}>
              <Ionicons name="send" size={16} color="#1D1405" />
            </LinearGradient>
          </Pressable>
        </View>
      ) : (
        <Text style={[styles.empty, { textAlign: 'center', padding: 16, paddingBottom: insets.bottom + 16 }]}>Cette conversation est fermée.</Text>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: worldBg },
  h1: { color: colors.text, fontSize: 26, fontWeight: '900' },
  hSub: { color: colors.textDim, fontSize: 13, marginTop: 4 },
  seg: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    marginHorizontal: 16,
    marginTop: 10,
    borderRadius: 14,
    backgroundColor: '#17120B',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  segItem: { height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segOn: { color: '#1D1405', fontSize: 12.5, fontWeight: '900' },
  segOff: { color: 'rgba(247,241,225,0.65)', fontSize: 12.5, fontWeight: '600' },
  empty: { color: colors.textDim, fontSize: 13.5, lineHeight: 20 },
  helloCard: { padding: 14, borderRadius: 18, backgroundColor: '#15100A', borderWidth: 1, borderColor: 'rgba(212,175,55,0.25)' },
  helloAvatar: { width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: colors.gold },
  sentAvatar: { width: 46, height: 46, borderRadius: 23 },
  helloTitle: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  helloMeta: { color: colors.textDim, fontSize: 12.5, marginTop: 3 },
  small: { height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  smallGold: { color: '#1D1405', fontSize: 13, fontWeight: '900' },
  smallLine: { borderWidth: 1, borderColor: 'rgba(212,175,55,0.45)' },
  smallLineText: { color: colors.gold, fontSize: 13, fontWeight: '800' },
  smallDim: { backgroundColor: 'rgba(255,255,255,0.06)' },
  smallDimText: { color: colors.textDim, fontSize: 13, fontWeight: '700' },
  sectionLabel: { color: colors.gold, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8 },
  dotUnread: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.gold },
  rule: { color: colors.textFaint, fontSize: 12, textAlign: 'center', marginTop: 14 },
  demo: { color: colors.textFaint, fontSize: 12, fontWeight: '700' },
  convo: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  convoAvatar: { width: 54, height: 54, borderRadius: 27 },
  flag: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: worldBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  convoName: { color: colors.text, fontSize: 15.5, fontWeight: '800' },
  convoLast: { color: colors.textDim, fontSize: 13, marginTop: 2 },
  convoTime: { color: colors.textFaint, fontSize: 11.5 },
  badge: { minWidth: 19, height: 19, borderRadius: 10, paddingHorizontal: 5, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#1D1405', fontSize: 10.5, fontWeight: '900' },
  pendingLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    margin: 16,
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.35)',
    backgroundColor: 'rgba(212,175,55,0.08)',
  },
  pendingText: { color: colors.gold, fontSize: 14, fontWeight: '800' },
  threadHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(212,175,55,0.3)',
  },
  threadAvatar: { width: 38, height: 38, borderRadius: 19 },
  threadName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  threadSub: { color: colors.gold, fontSize: 11.5, fontWeight: '600' },
  banner: {
    color: colors.textDim,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    padding: 12,
    marginBottom: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(212,175,55,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.2)',
  },
  bubble: { maxWidth: '76%', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 18 },
  mine: { borderBottomRightRadius: 5 },
  theirs: { borderBottomLeftRadius: 5, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  mineText: { color: '#1D1405', fontSize: 15, fontWeight: '600' },
  theirsText: { color: colors.text, fontSize: 15 },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(212,175,55,0.25)',
  },
  input: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.2)',
  },
  inputText: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: 0 },
  send: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});
