import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, type Timestamp } from 'firebase/firestore';
import { colors } from '../theme';
import { db } from '../lib/firebase';
import { useSession } from '../lib/session';
import { useHidden } from '../lib/safety';
import { Avatar } from '../lib/profiles';
import type { PushData } from '../lib/push';
import { openChatWith } from '../chat/chat';
import { watchingNow } from '../live/onair';

// Bandeau Zembo en haut de l'écran quand l'app est ouverte (comme sur TikTok) :
// « @x t'a ajouté en ami », « @x t'invite à sa Zembo Table », « 👋 Nouveau Hello »…
// Il lit la boîte de l'app (users/{moi}/inbox, écrite par le serveur à chaque notification) : il marche donc
// même si la personne a refusé les notifications push. Toucher le bandeau ouvre le bon écran.

type Item = { id: string; title: string; body: string; data: PushData & { from?: string } };
const SHOW_MS = 4500;

export function InAppBanner({ onOpen }: { onOpen: (d: PushData) => void }) {
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const me = user?.uid ?? null;
  const hidden = useHidden();
  const [queue, setQueue] = useState<Item[]>([]);
  const cur = queue[0] ?? null;
  const y = useRef(new Animated.Value(-160)).current;

  // nouvelles notifications (pas celles d'avant l'ouverture de l'app)
  useEffect(() => {
    if (!me) return setQueue([]);
    const since = Date.now() - 10_000;
    const seen = new Set<string>();
    return onSnapshot(
      query(collection(db, 'users', me, 'inbox'), orderBy('createdAt', 'desc'), limit(10)),
      (snap) => {
        const fresh: Item[] = [];
        for (const c of snap.docChanges()) {
          if (c.type !== 'added' || seen.has(c.doc.id)) continue;
          seen.add(c.doc.id);
          const d = c.doc.data();
          const at = (d.createdAt as Timestamp | null)?.toMillis?.() ?? Date.now();
          if (at < since) continue;
          fresh.push({ id: c.doc.id, title: String(d.title ?? ''), body: String(d.body ?? ''), data: (d.data ?? {}) as Item['data'] });
        }
        if (fresh.length) setQueue((q) => [...q, ...fresh.reverse()].slice(-5));
      },
      () => {},
    );
  }, [me]);

  // une à la fois : elle descend, reste quelques secondes, remonte ; puis on l'efface de la boîte
  useEffect(() => {
    if (!cur || !me) return;
    // quelqu'un de bloqué (dans un sens ou dans l'autre) : on ne montre rien
    // ou un message de la personne dont la conversation est déjà ouverte
    if ((cur.data.from && hidden.has(cur.data.from)) || (cur.data.kind === 'dm' && cur.data.from && cur.data.from === openChatWith.uid) || (cur.data.kind === 'accepted' && cur.data.room === watchingNow.room)) {
      if (cur.data.kind === 'dm' || cur.data.kind === 'accepted') void deleteDoc(doc(db, 'users', me, 'inbox', cur.id)).catch(() => {});
      setQueue((q) => q.slice(1));
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    y.setValue(-160);
    Animated.spring(y, { toValue: 0, useNativeDriver: true, speed: 14, bounciness: 6 }).start();
    const t = setTimeout(() => hide(), SHOW_MS);
    void deleteDoc(doc(db, 'users', me, 'inbox', cur.id)).catch(() => {});
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id]);

  const hide = () =>
    Animated.timing(y, { toValue: -160, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => setQueue((q) => q.slice(1)));

  // glisser vers le haut pour la fermer
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy < -6,
      onPanResponderMove: (_, g) => g.dy < 0 && y.setValue(g.dy),
      onPanResponderRelease: (_, g) => (g.dy < -30 ? hide() : Animated.spring(y, { toValue: 0, useNativeDriver: true }).start()),
    }),
  ).current;

  if (!cur) return null;
  return (
    <Animated.View {...pan.panHandlers} style={[styles.wrap, { top: insets.top + 6, transform: [{ translateY: y }] }]}>
      <Pressable
        style={styles.card}
        onPress={() => {
          hide();
          onOpen(cur.data);
        }}
      >
        {cur.data.from ? (
          <View style={styles.face}>
            <Avatar uid={cur.data.from} name={(cur.body.match(/@([a-z0-9._]+)/i)?.[1] ?? cur.title).replace(/^[^a-z0-9]+/i, '')} size={42} />
          </View>
        ) : (
          <View style={[styles.face, styles.zembo]}>
            <Text style={styles.z}>Z</Text>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>
            {cur.title}
          </Text>
          {!!cur.body && (
            <Text style={styles.body} numberOfLines={2}>
              {cur.body}
            </Text>
          )}
        </View>
        <Pressable onPress={hide} hitSlop={10} style={styles.close}>
          <Ionicons name="close" size={16} color={colors.textDim} />
        </Pressable>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 10, right: 10, zIndex: 1000, elevation: 30 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 11,
    borderRadius: 18,
    backgroundColor: 'rgba(18,14,8,0.97)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.6)',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  face: { width: 42, height: 42, borderRadius: 21, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  zembo: { backgroundColor: colors.gold },
  z: { color: colors.bg, fontSize: 20, fontWeight: '900' },
  title: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  body: { color: colors.textDim, fontSize: 13, marginTop: 2, lineHeight: 17 },
  close: { padding: 4 },
});
