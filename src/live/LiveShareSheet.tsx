import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { Linking, Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { Avatar, usePublicProfile } from '../lib/profiles';
import { useSafety } from '../lib/safety';
import { useChatList } from '../chat/chat';
import { useFriendList } from '../games/GameSetup';
import { colors } from '../theme';

// Le bouton « Partager » d'un live (flèche dans la barre du bas), comme sur TikTok :
// 1. « Envoyer à » : la photo de mes amis, d'abord ceux à qui je parle d'habitude ; un toucher leur envoie le live (notification + bandeau dans l'app)
// 2. le partage du téléphone (toutes ses applis), puis des raccourcis : WhatsApp, Facebook, Messenger, SMS
// 3. en bas, une ligne de petits boutons : signaler le live, bloquer l'hôte (pas dans mon propre live)

const LINK = 'https://zembo-claude.web.app';

export function LiveShareSheet({
  open,
  onClose,
  room,
  hostUid,
  hostPseudo,
  title,
  gold,
  onShared,
  onModerate,
}: {
  open: boolean;
  onClose: () => void;
  /** salle du live en cours (null : pas encore en direct, on ne peut pas encore l'envoyer à un ami) */
  room: string | null;
  hostUid: string;
  hostPseudo: string;
  /** nom du jeu ou du live (« Lettres d'Or ») */
  title: string;
  gold: string;
  /** un partage est parti (compté dans le bilan de l'hôte) */
  onShared?: () => void;
  /** ouvre la modération du live (créateur et modérateurs) */
  onModerate?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const me = auth.currentUser?.uid ?? null;
  const mine = hostUid === me;
  const { list: friends, loading } = useFriendList(open);
  const chats = useChatList(open ? me : null);
  // mes conversations récentes en tête, puis mes autres amis
  const list = useMemo(() => [...new Set([...(chats ?? []).map((c) => c.with), ...friends])].filter((u) => u !== me && u !== hostUid), [chats, friends, me, hostUid]);
  const safety = useSafety();
  const [sent, setSent] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (open) setSent(new Set());
  }, [open, room]);

  const message = mine
    ? `Je suis en live sur Zembo : ${title} 🎥 Viens me voir ! ${LINK}`
    : `Viens voir le live de @${hostPseudo || 'Zembo'} sur Zembo : ${title} 🎥 ${LINK}`;

  const sendTo = (uid: string) => {
    if (!room || !me || sent.has(uid)) return;
    setSent((s) => new Set(s).add(uid));
    onShared?.();
    addDoc(collection(db, 'invites'), { from: me, to: uid, room, createdAt: serverTimestamp() }).catch(() =>
      setSent((s) => {
        const n = new Set(s);
        n.delete(uid);
        return n;
      }),
    );
  };
  const more = () =>
    void Share.share({ message })
      .then((r) => r.action === Share.sharedAction && onShared?.())
      .catch(() => {});
  const openApp = (url: string) =>
    void Linking.openURL(url)
      .then(() => onShared?.())
      .catch(more);

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.grabber} />
          <View style={styles.head}>
            <Text style={styles.title}>Partager le live</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityLabel="Fermer">
              <Ionicons name="close" size={20} color={colors.text} />
            </Pressable>
          </View>

          {/* 1. mes amis */}
          <Text style={styles.label}>Envoyer à</Text>
          {loading ? (
            <Text style={styles.empty}>…</Text>
          ) : list.length === 0 ? (
            <Text style={styles.empty}>Tes amis apparaîtront ici dès que tu leur auras écrit ou que tu les suivras.</Text>
          ) : !room ? (
            <Text style={styles.empty}>Tu pourras l’envoyer à tes amis dès que le live sera en direct.</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingVertical: 4, paddingRight: 8 }}>
              {list.slice(0, 40).map((uid) => (
                <Friend key={uid} uid={uid} sent={sent.has(uid)} gold={gold} onPress={() => sendTo(uid)} />
              ))}
            </ScrollView>
          )}

          {/* 2. le partage du téléphone, et les raccourcis */}
          <View style={styles.sep} />
          <Pressable onPress={more} style={({ pressed }) => [styles.native, { backgroundColor: gold }, pressed && { opacity: 0.8 }]} accessibilityRole="button">
            <Ionicons name="share-outline" size={20} color="#1a1300" />
            <Text style={styles.nativeText}>Partager avec mon téléphone</Text>
          </Pressable>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 8 }}>
            <Option icon="logo-facebook" tint="#1877F2" label="Facebook" onPress={() => openApp(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(LINK)}&quote=${encodeURIComponent(message)}`)} />
            <Option icon="logo-whatsapp" tint="#25D366" label="WhatsApp" onPress={() => openApp(`whatsapp://send?text=${encodeURIComponent(message)}`)} />
            <Option icon="chatbubbles" tint="#A033FF" label="Messenger" onPress={() => openApp(`fb-messenger://share?link=${encodeURIComponent(LINK)}`)} />
            <Option icon="chatbubble-ellipses" tint="#34C759" label="SMS" onPress={() => openApp(`sms:&body=${encodeURIComponent(message)}`)} />
          </ScrollView>

          {/* 3. petits boutons : la modération (créateur, modérateurs) ; signaler ou bloquer */}
          {!!onModerate && !!room && (
            <>
              <View style={styles.sep} />
              <View style={styles.smallRow}>
                <Small
                  icon="shield-checkmark-outline"
                  label="Modération"
                  onPress={() => {
                    onClose();
                    setTimeout(onModerate, 350);
                  }}
                />
                <Small
                  icon="ban-outline"
                  label="Bloqués"
                  onPress={() => {
                    onClose();
                    setTimeout(safety.openBlockedList, 350);
                  }}
                />
              </View>
            </>
          )}
          {!mine && !!hostUid && (
            <>
              <View style={styles.sep} />
              <View style={styles.smallRow}>
                <Small
                  icon="flag-outline"
                  label="Signaler"
                  onPress={() => {
                    onClose();
                    setTimeout(() => safety.report({ type: 'live', ref: room ?? `live-${hostUid}`, uid: hostUid, pseudo: hostPseudo }), 350);
                  }}
                />
                <Small
                  icon="ban-outline"
                  label="Bloquer"
                  onPress={() => {
                    onClose();
                    setTimeout(() => safety.block(hostUid, hostPseudo || 'ce membre'), 350);
                  }}
                />
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

function Friend({ uid, sent, gold, onPress }: { uid: string; sent: boolean; gold: string; onPress: () => void }) {
  const p = usePublicProfile(uid);
  const name = p?.pseudo || p?.name || 'Membre';
  return (
    <Pressable onPress={onPress} style={{ width: 66, alignItems: 'center' }} accessibilityLabel={`Envoyer à ${name}`}>
      <View style={[styles.face, sent && { borderColor: gold }]}>
        <Avatar uid={uid} name={name} size={56} />
        {sent && (
          <View style={[styles.check, { backgroundColor: gold }]}>
            <Ionicons name="checkmark" size={13} color="#1a1300" />
          </View>
        )}
      </View>
      <Text style={styles.friendName} numberOfLines={1}>
        {sent ? 'Envoyé' : name}
      </Text>
    </Pressable>
  );
}

function Small({ icon, label, onPress }: { icon: ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ width: 84, alignItems: 'center' }, pressed && { opacity: 0.6 }]}>
      <View style={styles.smallIcon}>
        <Ionicons name={icon} size={20} color={colors.text} />
      </View>
      <Text style={styles.smallText}>{label}</Text>
    </Pressable>
  );
}

function Option({ icon, tint, label, onPress }: { icon: ComponentProps<typeof Ionicons>['name']; tint: string; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.option, pressed && { opacity: 0.6 }]}>
      <View style={[styles.optionIcon, { backgroundColor: tint }]}>
        <Ionicons name={icon} size={24} color="#fff" />
      </View>
      <Text style={styles.optionText} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: 1, borderColor: colors.border, paddingHorizontal: 16 },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginTop: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 10, marginBottom: 4 },
  title: { color: colors.text, fontSize: 16, fontWeight: '900' },
  close: { position: 'absolute', right: 0, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  label: { color: colors.textDim, fontSize: 12.5, fontWeight: '800', marginTop: 10, marginBottom: 8 },
  empty: { color: colors.textDim, fontSize: 13, marginVertical: 10 },
  face: { width: 60, height: 60, borderRadius: 30, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  check: { position: 'absolute', right: -2, bottom: -2, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  friendName: { color: colors.text, fontSize: 11.5, fontWeight: '700', marginTop: 5 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 12 },
  native: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 24, marginBottom: 14 },
  nativeText: { color: '#1a1300', fontSize: 15, fontWeight: '900' },
  option: { width: 74, alignItems: 'center' },
  smallRow: { flexDirection: 'row', gap: 12 },
  smallIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  smallText: { color: colors.textDim, fontSize: 11, fontWeight: '700', marginTop: 5 },
  optionIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  optionText: { color: colors.text, fontSize: 11.5, fontWeight: '700', marginTop: 6 },
});
