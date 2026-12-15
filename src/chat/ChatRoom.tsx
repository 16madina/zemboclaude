import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { doc, getDoc } from 'firebase/firestore';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { auth, db } from '../lib/firebase';
import { Avatar, usePublicProfile } from '../lib/profiles';
import { showMenu, useSafety } from '../lib/safety';
import { EmojiSheet, dropLast } from '../live/EmojiSheet';
import { chatIdOf, markChatRead, openChatWith, sendChatMessage, useChatMessages, type ChatMsg, type ShareCard } from './chat';
import { toPost } from '../post/posts';
import type { Post } from '../data/feed';
import { useOnAirLives, type OnAirLive } from '../live/onair';

// Une conversation privée avec un membre : ses messages et les miens, le champ en bas
// (😊 à gauche, envoi à droite), signaler ou bloquer dans « ••• ».
// Une vidéo ou un live envoyé depuis « Envoyer à » s'affiche en carte : la toucher ouvre la vidéo, ou le live s'il est encore en direct.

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

/** La vidéo ouverte depuis une carte (chargée à ce moment : évite une boucle d'imports avec le lecteur et les profils) */
function PostFromChat({ posts, onClose }: { posts: Post[]; onClose: () => void }) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { VideoViewer } = require('../components/VideoViewer') as typeof import('../components/VideoViewer');
  return <VideoViewer posts={posts} start={0} onClose={onClose} />;
}
/** Le live ouvert depuis une carte */
function LiveFromChat({ live, onClose }: { live: OnAirLive; onClose: () => void }) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { LiveSwiper } = require('../live/LiveSwiper') as typeof import('../live/LiveSwiper');
  return <LiveSwiper lives={[live]} start={0} onClose={onClose} />;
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
  // cartes : la vidéo ouverte, le live rejoint, et un petit message quand ce n'est plus possible
  const [viewer, setViewer] = useState<Post[] | null>(null);
  const [watch, setWatch] = useState<OnAirLive | null>(null);
  const lives = useOnAirLives();
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = (t: string) => {
    setToast(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  };
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);
  const openCard = async (c: ShareCard) => {
    if (c.type === 'post') {
      const snap = await getDoc(doc(db, 'posts', c.id)).catch(() => null);
      if (!snap) return flash('Vérifie ta connexion et réessaie');
      if (!snap.exists()) return flash('Cette vidéo n’existe plus');
      return setViewer([toPost(snap.id, snap.data())]);
    }
    const live = lives.find((l) => l.room === c.id);
    if (!live) return flash('Ce live est terminé');
    if (live.uid === me) return flash('C’est ton live 🙂');
    setWatch(live);
  };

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
            ) : (
              <>
                {r.m.share && (
                  <View style={[styles.line, r.m.from === me && styles.lineMine, r.first && { marginTop: 8 }]}>
                    <ShareCardView card={r.m.share} onOpen={() => void openCard(r.m.share!)} />
                  </View>
                )}
                {r.m.from === me ? (
                  <View style={[styles.line, styles.lineMine, r.first && !r.m.share && { marginTop: 8 }]}>
                    <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.bubble, styles.mine]}>
                      <Text style={styles.mineText}>{r.m.text}</Text>
                      <Text style={styles.mineTime}>{r.m.pending ? 'Envoi…' : hhmm(r.m.at)}</Text>
                    </LinearGradient>
                  </View>
                ) : (
                  <View style={[styles.line, r.first && !r.m.share && { marginTop: 8 }]}>
                    <View style={[styles.bubble, styles.theirs]}>
                      <Text style={styles.theirsText}>{r.m.text}</Text>
                      <Text style={styles.theirsTime}>{hhmm(r.m.at)}</Text>
                    </View>
                  </View>
                )}
              </>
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

      {toast && (
        <View style={[styles.toast, { top: insets.top + 64 }]} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}
      {viewer && <PostFromChat posts={viewer} onClose={() => setViewer(null)} />}
      {watch && <LiveFromChat live={watch} onClose={() => setWatch(null)} />}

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

/** Carte d'une vidéo ou d'un live envoyé en message : miniature, titre, @auteur, et l'action */
function ShareCardView({ card, onOpen }: { card: ShareCard; onOpen: () => void }) {
  const live = card.type === 'live';
  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={live ? `Rejoindre le live de ${card.by ?? 'ce membre'}` : `Voir la vidéo de ${card.by ?? 'ce membre'}`}
    >
      <View style={styles.cardThumb}>
        {card.thumb ? (
          <Image source={card.thumb} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
        ) : (
          <LinearGradient colors={['#3A2E18', '#0A0806']} style={StyleSheet.absoluteFill} />
        )}
        {live ? (
          <View style={styles.cardLive}>
            <Text style={styles.cardLiveText}>LIVE</Text>
          </View>
        ) : (
          <View style={styles.cardPlay}>
            <Ionicons name="play" size={26} color="rgba(255,255,255,0.92)" />
          </View>
        )}
      </View>
      <View style={styles.cardBody}>
        {!!card.title && (
          <Text style={styles.cardTitle} numberOfLines={2}>
            {card.title}
          </Text>
        )}
        {!!card.by && (
          <Text style={styles.cardBy} numberOfLines={1}>
            @{card.by}
          </Text>
        )}
        <View style={styles.cardCta}>
          <Text style={styles.cardCtaText}>{live ? 'Rejoindre le live' : 'Voir la vidéo'}</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.goldLight} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  card: { width: 200, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
  cardThumb: { width: '100%', height: 230, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  cardPlay: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)', paddingLeft: 3 },
  cardLive: { position: 'absolute', top: 8, left: 8, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, backgroundColor: '#FF2D55' },
  cardLiveText: { color: '#fff', fontSize: 11, fontWeight: '900', letterSpacing: 0.5 },
  cardBody: { paddingHorizontal: 11, paddingVertical: 9, gap: 3 },
  cardTitle: { color: colors.text, fontSize: 13.5, fontWeight: '700', lineHeight: 18 },
  cardBy: { color: colors.textDim, fontSize: 12, fontWeight: '700' },
  cardCta: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 3 },
  cardCtaText: { color: colors.goldLight, fontSize: 13, fontWeight: '900' },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(20,16,10,0.95)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.4)',
  },
  toastText: { color: colors.text, fontSize: 13, fontWeight: '700' },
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
