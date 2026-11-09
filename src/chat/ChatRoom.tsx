import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { auth } from '../lib/firebase';
import { Avatar, usePublicProfile } from '../lib/profiles';
import { showMenu, useSafety } from '../lib/safety';
import { EmojiSheet, dropLast } from '../live/EmojiSheet';
import { chatIdOf, markChatRead, openChatWith, sendChatMessage, useChatMessages, type ChatMsg } from './chat';

// Une conversation privée avec un membre : ses messages et les miens, le champ en bas
// (😊 à gauche, envoi à droite), signaler ou bloquer dans « ••• ».

export type ChatWith = { uid: string; pseudo?: string };

export function ChatRoom({
  other,
  onClose,
  onOpenProfile,
}: {
  other: ChatWith | null;
  onClose: () => void;
  onOpenProfile?: (uid: string, pseudo: string) => void;
}) {
  return (
    <Modal visible={!!other} animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <SafeAreaProvider>{other && <Room other={other} onClose={onClose} onOpenProfile={onOpenProfile} />}</SafeAreaProvider>
    </Modal>
  );
}

const hhmm = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const dayLabel = (t: number) => {
  const d = new Date(t);
  const today = new Date();
  const y = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Aujourd’hui';
  if (d.toDateString() === y.toDateString()) return 'Hier';
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
};

function Room({ other, onClose, onOpenProfile }: { other: ChatWith; onClose: () => void; onOpenProfile?: (uid: string, pseudo: string) => void }) {
  const insets = useSafeAreaInsets();
  const me = auth.currentUser?.uid ?? '';
  const cid = me ? chatIdOf(me, other.uid) : null;
  const msgs = useChatMessages(cid);
  const p = usePublicProfile(other.uid);
  const pseudo = p?.pseudo || other.pseudo || 'membre';
  const name = p?.name || pseudo;
  const safety = useSafety();
  const [draft, setDraft] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    openChatWith.uid = other.uid;
    return () => {
      if (openChatWith.uid === other.uid) openChatWith.uid = null;
    };
  }, [other.uid]);

  // la conversation est ouverte : ses messages sont lus
  const lastId = msgs?.[msgs.length - 1]?.id;
  useEffect(() => {
    if (me && cid && lastId) void markChatRead(me, cid);
  }, [me, cid, lastId]);

  const send = () => {
    const t = draft.trim();
    if (!t || !cid || sending) return;
    setSending(true);
    setDraft('');
    sendChatMessage(cid, me, t)
      .catch((e: unknown) => {
        setDraft(t);
        const denied = e instanceof Error && /permission/i.test(e.message);
        Alert.alert(
          'Message non envoyé',
          denied
            ? `@${pseudo} ne reçoit pas tes messages pour l’instant : ses réglages de confidentialité ne le permettent pas, ou l’un de vous a bloqué l’autre.`
            : 'Vérifie ta connexion et réessaie.',
        );
      })
      .finally(() => setSending(false));
  };

  const more = () =>
    showMenu(`@${pseudo}`, [
      ...(onOpenProfile ? [{ label: 'Voir le profil', onPress: () => onOpenProfile(other.uid, pseudo) }] : []),
      { label: 'Signaler', onPress: () => safety.report({ type: 'user', ref: other.uid, uid: other.uid, pseudo }) },
      { label: `Bloquer @${pseudo}`, destructive: true, onPress: () => safety.block(other.uid, pseudo) },
    ]);

  // du plus récent au plus ancien (liste inversée : le dernier message reste en bas)
  const rows = useMemo(() => {
    const list = msgs ?? [];
    const out: ({ kind: 'msg'; m: ChatMsg; first: boolean } | { kind: 'day'; id: string; label: string })[] = [];
    list.forEach((m, i) => {
      const prev = list[i - 1];
      if (!prev || new Date(prev.at).toDateString() !== new Date(m.at).toDateString()) out.push({ kind: 'day', id: `d-${m.id}`, label: dayLabel(m.at) });
      out.push({ kind: 'msg', m, first: !prev || prev.from !== m.from });
    });
    return out.reverse();
  }, [msgs]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.headBtn} accessibilityLabel="Retour">
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>
        <Pressable style={styles.who} onPress={() => onOpenProfile?.(other.uid, pseudo)} disabled={!onOpenProfile}>
          <Avatar uid={other.uid} name={name} size={38} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            <Text style={styles.handle} numberOfLines={1}>
              @{pseudo}
            </Text>
          </View>
        </Pressable>
        <Pressable onPress={more} hitSlop={10} style={styles.headBtn} accessibilityLabel="Plus d’options">
          <Ionicons name="ellipsis-horizontal" size={22} color={colors.text} />
        </Pressable>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          data={rows}
          inverted
          keyExtractor={(r) => (r.kind === 'day' ? r.id : r.m.id)}
          contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 12, flexGrow: 1 }}
          ListEmptyComponent={
            msgs ? (
              <View style={[styles.empty, { transform: [{ scaleY: -1 }] }]}>
                <Avatar uid={other.uid} name={name} size={72} />
                <Text style={styles.emptyTitle}>Dis bonjour à @{pseudo} 👋</Text>
                <Text style={styles.emptyText}>Vos messages restent entre vous deux.</Text>
              </View>
            ) : undefined
          }
          renderItem={({ item: r }) =>
            r.kind === 'day' ? (
              <Text style={styles.day}>{r.label}</Text>
            ) : r.m.from === me ? (
              <View style={[styles.line, styles.lineMine, r.first && { marginTop: 8 }]}>
                <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.bubble, styles.mine]}>
                  <Text style={styles.mineText}>{r.m.text}</Text>
                  <Text style={styles.mineTime}>{r.m.pending ? 'Envoi…' : hhmm(r.m.at)}</Text>
                </LinearGradient>
              </View>
            ) : (
              <View style={[styles.line, r.first && { marginTop: 8 }]}>
                <View style={[styles.bubble, styles.theirs]}>
                  <Text style={styles.theirsText}>{r.m.text}</Text>
                  <Text style={styles.theirsTime}>{hhmm(r.m.at)}</Text>
                </View>
              </View>
            )
          }
        />

        {/* 😊 à gauche, le texte, puis l'envoi à droite */}
        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <View style={styles.input}>
            <Pressable
              onPress={() => {
                inputRef.current?.blur();
                setEmojiOpen(true);
              }}
              hitSlop={6}
              accessibilityLabel="Émojis"
            >
              <Ionicons name="happy-outline" size={22} color={colors.textDim} />
            </Pressable>
            <TextInput
              ref={inputRef}
              value={draft}
              onChangeText={setDraft}
              placeholder="Écris un message…"
              placeholderTextColor={colors.textFaint}
              style={styles.inputText}
              selectionColor={colors.gold}
              multiline
              maxLength={1000}
            />
            {!!draft.trim() && (
              <Pressable onPress={send} disabled={sending} hitSlop={6} accessibilityLabel="Envoyer">
                <LinearGradient colors={goldGradient} style={[styles.send, sending && { opacity: 0.6 }]}>
                  <Ionicons name="send" size={15} color="#1D1405" />
                </LinearGradient>
              </Pressable>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      <EmojiSheet
        open={emojiOpen}
        draft={draft}
        gold={colors.gold}
        onClose={() => setEmojiOpen(false)}
        onPick={(e) => setDraft((d) => (d + e).slice(0, 1000))}
        onBack={() => setDraft((d) => dropLast(d))}
        onSend={() => {
          send();
          setEmojiOpen(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { color: colors.text, fontSize: 16, fontWeight: '900' },
  handle: { color: colors.textDim, fontSize: 12.5, fontWeight: '600' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 60, gap: 8 },
  emptyTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginTop: 8 },
  emptyText: { color: colors.textDim, fontSize: 13.5 },
  day: { alignSelf: 'center', color: colors.textDim, fontSize: 12, fontWeight: '700', marginVertical: 10 },
  line: { flexDirection: 'row', marginTop: 3 },
  lineMine: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '78%', paddingHorizontal: 13, paddingTop: 8, paddingBottom: 6, borderRadius: 18 },
  mine: { borderBottomRightRadius: 6 },
  theirs: { backgroundColor: colors.surface2, borderBottomLeftRadius: 6 },
  mineText: { color: '#1D1405', fontSize: 15.5, fontWeight: '600' },
  theirsText: { color: colors.text, fontSize: 15.5 },
  mineTime: { color: 'rgba(29,20,5,0.6)', fontSize: 10.5, fontWeight: '700', alignSelf: 'flex-end', marginTop: 2 },
  theirsTime: { color: colors.textDim, fontSize: 10.5, fontWeight: '700', alignSelf: 'flex-end', marginTop: 2 },
  bar: { paddingHorizontal: 12, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.bg },
  input: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 4,
    borderRadius: 23,
    backgroundColor: colors.surface2,
  },
  inputText: { flex: 1, color: colors.text, fontSize: 15.5, maxHeight: 110, paddingVertical: 6 },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
