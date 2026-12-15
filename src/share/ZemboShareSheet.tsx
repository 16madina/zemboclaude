import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import type { Post } from '../data/feed';
import { db } from '../lib/firebase';
import { addDoc, collection, serverTimestamp } from '../live/db';
import { useSession } from '../lib/session';
import { useHidden, useSafety } from '../lib/safety';
import { Avatar, usePublicProfile } from '../lib/profiles';
import { chatIdOf, sendChatMessage, useChatList, type ShareCard } from '../chat/chat';
import { useFriendList } from '../games/GameSetup';
import { normSearch } from '../post/discover';
import { usePostActions } from '../post/sounds';
import { setNotInterested, setRepost, setSaved, useReposted, useSaved } from '../post/social';
import { deletePost } from '../post/posts';
import { useEssai } from '../live/essai/mode';
import { fakeRoom, isFake } from '../live/essai/people';
import { appUrl, linkOf, postShared, textOf, type ShareHow, type ShareTarget } from './links';

export type { ShareTarget } from './links';

// « Envoyer à » : le panneau de partage de Zembo, pour une vidéo comme pour un live (inspiré de TikTok, aux couleurs de Zembo).
// Il monte du bas, la vidéo reste visible derrière ; on le ferme avec la croix, en touchant à côté, ou en le tirant vers le bas.
// 1. mes amis (conversations récentes d'abord) : je coche une ou plusieurs personnes, j'ajoute un mot si je veux, « Envoyer »
//    → un message privé avec la carte de la vidéo ou du live ;
// 2. republier (vidéos), puis les autres applis : WhatsApp, Facebook, Messenger, Telegram, SMS, « Plus d'options » ;
// 3. selon ce qu'on partage : signaler, pas intéressé(e), enregistrer, Duo, utiliser ce son, bloquer
//    — ou pour un live : inviter des amis, modération, signaler, bloquer.
// Les partages réussis sont comptés par le serveur (postShared) ; pour un live, par `onShared` (bilan de l'hôte).

type Props = {
  open: boolean;
  onClose: () => void;
  target: ShareTarget | null;
  /** live : un partage est parti (une fois par personne, ou par appli) */
  onShared?: () => void;
  /** live : ouvre la modération (créateur et modérateurs) */
  onModerate?: () => void;
  /** live : ouvre « Inviter des amis » */
  onInvite?: () => void;
};

export function ZemboShareSheet({ open, onClose, target, onShared, onModerate, onInvite }: Props) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // la cible reste affichée pendant que le panneau redescend
  const [kept, setKept] = useState<ShareTarget | null>(target);
  const [shown, setShown] = useState(open);
  const [toast, setToast] = useState<string | null>(null);
  if (open && !shown) {
    setShown(true);
    setToast(null);
  }
  if (target && target !== kept && (open || shown)) setKept(target);
  const [v] = useState(() => new Animated.Value(0));
  const [drag] = useState(() => new Animated.Value(0));
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = useCallback((t: string) => {
    setToast(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    if (open) drag.setValue(0);
    else Keyboard.dismiss();
    Animated.timing(v, { toValue: open ? 1 : 0, duration: open ? 280 : 210, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
      if (finished && !open) {
        drag.setValue(0);
        setShown(false);
      }
    });
  }, [open, v, drag]);

  // tirer le panneau vers le bas pour le fermer
  const closeNow = useRef(onClose);
  useEffect(() => {
    closeNow.current = onClose;
  });
  // (la référence n'est lue que pendant le geste, jamais à l'affichage)
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.4,
      onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 110 || g.vy > 0.9) closeNow.current();
        else Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
      },
      onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start(),
    }),
  );

  if (!shown || !kept) return null;
  const translateY = Animated.add(v.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }), drag);
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: v }]}>
          <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Fermer" />
        </Animated.View>
        <Animated.View style={[styles.sheet, { paddingBottom: insets.bottom + 10, transform: [{ translateY }] }]} {...pan.panHandlers}>
          <Body target={kept} open={open} onClose={onClose} onShared={onShared} onModerate={onModerate} onInvite={onInvite} flash={flash} />
          {toast && (
            <View style={styles.toast} pointerEvents="none">
              <Text style={styles.toastText}>{toast}</Text>
            </View>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** La carte envoyée en message, et le texte par défaut si on n'écrit rien */
function cardOf(t: ShareTarget): { card: ShareCard; text: string } {
  if (t.kind === 'post') {
    const p = t.post;
    return {
      card: { type: 'post', id: p.id, title: p.caption || undefined, thumb: p.thumb ?? (p.kind === 'photo' ? p.image : undefined), by: p.user.handle },
      text: `${p.kind === 'photo' ? '📸 Une photo' : '🎬 Une vidéo'} de @${p.user.handle}`,
    };
  }
  return { card: { type: 'live', id: t.room ?? '', title: t.title || undefined, thumb: t.thumb, by: t.hostPseudo }, text: `🔴 Le live de @${t.hostPseudo || 'Zembo'}` };
}

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

function Body({
  target,
  open,
  onClose,
  onShared,
  onModerate,
  onInvite,
  flash,
}: {
  target: ShareTarget;
  open: boolean;
  onClose: () => void;
  onShared?: () => void;
  onModerate?: () => void;
  onInvite?: () => void;
  flash: (t: string) => void;
}) {
  const { user, guest, requireAuth } = useSession();
  const me = user?.uid ?? null;
  const post = target.kind === 'post' ? target.post : null;
  const real = target.kind === 'post' ? !!target.post.uid : !!target.room;
  // répétition : mon live (ou celui d'un animateur fictif) n'existe que sur le téléphone, rien ne part chez mes amis
  const essaiOn = useEssai();
  const essai = essaiOn && target.kind === 'live' && !!target.room && (target.room.endsWith(`-${me}`) || fakeRoom(target.room));

  // ── 1. mes amis ──
  const { list: friends, loading } = useFriendList(open && !!me);
  const chats = useChatList(open ? me : null);
  const hidden = useHidden();
  const host = target.kind === 'live' ? target.hostUid : '';
  const people = useMemo(
    () => [...new Set([...(chats ?? []).map((c) => c.with), ...friends])].filter((u) => !!u && u !== me && u !== host && !hidden.has(u) && !isFake(u)),
    [chats, friends, me, host, hidden],
  );
  const [picked, setPicked] = useState<string[]>([]);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [note, setNote] = useState('');
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const names = useRef(new Map<string, string>());
  const onName = useCallback((uid: string, pseudo: string) => void names.current.set(uid, pseudo), []);
  // nouvelle ouverture, ou autre vidéo : on repart de zéro
  const key = target.kind === 'post' ? `p-${target.post.id}` : `l-${target.room ?? ''}`;
  const [lastKey, setLastKey] = useState(key);
  const [wasOpen, setWasOpen] = useState(open);
  if (key !== lastKey || (open && !wasOpen)) {
    setLastKey(key);
    setPicked([]);
    setSent(new Set());
    setNote('');
    setSearching(false);
    setQ('');
    setTyping(false);
  }
  if (open !== wasOpen) setWasOpen(open);

  const toggle = (uid: string) => {
    if (sent.has(uid)) return;
    Haptics.selectionAsync().catch(() => {});
    setPicked((p) => (p.includes(uid) ? p.filter((x) => x !== uid) : [...p, uid]));
  };

  const send = async () => {
    if (!me || busy || !picked.length) return;
    const { card, text } = cardOf(target);
    const msg = (note.trim() || text).slice(0, 1000);
    const room = target.kind === 'live' ? target.room : null;
    const ids = picked;
    setBusy(true);
    Keyboard.dismiss();
    const res = await Promise.all(
      ids.map(async (uid): Promise<'ok' | 'denied' | 'fail'> => {
        try {
          await sendChatMessage(chatIdOf(me, uid), me, msg, card);
          return 'ok';
        } catch (e) {
          const err = e as { code?: string; message?: string };
          const denied = /permission/i.test(`${err?.code ?? ''} ${err?.message ?? ''}`);
          // live : la personne n'accepte pas les messages, elle reçoit quand même l'invitation (notification)
          if (denied && room) {
            const ok = await addDoc(collection(db, 'invites'), { from: me, to: uid, room, createdAt: serverTimestamp() }).then(
              () => true,
              () => false,
            );
            if (ok) return 'ok';
          }
          return denied ? 'denied' : 'fail';
        }
      }),
    );
    setBusy(false);
    const ok = ids.filter((_, i) => res[i] === 'ok');
    const denied = ids.filter((_, i) => res[i] === 'denied');
    const failed = ids.filter((_, i) => res[i] === 'fail');
    setSent((s) => new Set([...s, ...ok]));
    setPicked(failed);
    if (ok.length) setNote('');
    // compté une fois par envoi pour une vidéo, une fois par personne pour un live (comme avant)
    if (ok.length) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (target.kind === 'post') postShared(target.post.id, 'dm');
      else ok.forEach(() => onShared?.());
    }
    const parts: string[] = [];
    if (ok.length) parts.push(`Envoyé à ${ok.length} ${plural(ok.length, 'personne', 'personnes')}`);
    if (denied.length) {
      const ns = denied.map((u) => names.current.get(u)).filter((n): n is string => !!n);
      if (denied.length === 1) parts.push(`${ns[0] ? `@${ns[0]}` : 'Cette personne'} n’accepte pas les messages`);
      else if (denied.length === 2 && ns.length === 2) parts.push(`@${ns[0]} et @${ns[1]} n’acceptent pas les messages`);
      else parts.push(`${denied.length} personnes n’acceptent pas les messages`);
    }
    if (failed.length) parts.push(ok.length || denied.length ? `${failed.length} envoi${failed.length > 1 ? 's' : ''} impossible${failed.length > 1 ? 's' : ''}, réessaie` : 'Envoi impossible, vérifie ta connexion');
    flash(parts.join(' · '));
  };

  // ── 2. les autres applis ──
  const link = linkOf(target);
  const text = textOf(target, me);
  /** compte un partage réussi */
  const counted = (how: ShareHow) => {
    if (target.kind === 'post') {
      if (target.post.uid) postShared(target.post.id, how);
    } else onShared?.();
  };
  const more = () =>
    void Share.share(Platform.OS === 'ios' ? { message: text, url: link } : { message: `${text} ${link}` })
      .then((r) => {
        if (r.action !== Share.sharedAction) return;
        counted(r.activityType && /copy/i.test(r.activityType) ? 'copy' : 'native');
        onClose();
      })
      .catch(() => {});
  const openApp = (how: keyof typeof appUrl) =>
    void Linking.openURL(appUrl[how](text, link))
      .then(() => {
        counted(how);
        onClose();
      })
      .catch(more);

  /** compte nécessaire : la page de connexion s'ouvre une fois le panneau fermé */
  const needAccount = (what: string) => {
    if (me) return false;
    if (guest) Alert.alert('Crée ton compte', `En mode test sans compte, tu ne peux pas ${what}.`);
    else {
      onClose();
      setTimeout(() => requireAuth(`Connecte-toi pour ${what}.`), 400);
    }
    return true;
  };
  /** ferme le panneau, puis fait l'action (une fenêtre à la fois) */
  const after = (f: () => void) => {
    onClose();
    setTimeout(f, 380);
  };

  const showPeople = target.kind === 'live' || real;
  // clavier ouvert (recherche, message) : seulement les amis et l'envoi, le panneau reste petit
  const hideRows = typing;

  return (
    <View>
      <View style={styles.grabber} />
      {/* loupe · « Envoyer à » · croix */}
      <View style={styles.head}>
        {showPeople && !!me ? (
          <Pressable
            onPress={() => {
              setSearching((s) => !s);
              setQ('');
            }}
            hitSlop={10}
            style={styles.headBtn}
            accessibilityLabel="Rechercher un ami"
          >
            <Ionicons name={searching ? 'search' : 'search-outline'} size={20} color={searching ? colors.goldLight : colors.text} />
          </Pressable>
        ) : (
          <View style={styles.headBtn} />
        )}
        <Text style={styles.title}>Envoyer à</Text>
        <Pressable onPress={onClose} hitSlop={10} style={[styles.headBtn, styles.close]} accessibilityLabel="Fermer">
          <Ionicons name="close" size={20} color={colors.text} />
        </Pressable>
      </View>

      {searching && (
        <View style={styles.search}>
          <Ionicons name="search" size={16} color={colors.textDim} />
          <TextInput
            value={q}
            onChangeText={setQ}
            autoFocus
            placeholder="Rechercher un ami"
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
            selectionColor={colors.gold}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
          />
          {!!q && (
            <Pressable onPress={() => setQ('')} hitSlop={8} accessibilityLabel="Effacer">
              <Ionicons name="close-circle" size={17} color={colors.textDim} />
            </Pressable>
          )}
        </View>
      )}

      {/* 1. mes amis */}
      {showPeople &&
        (!me ? (
          <Pressable onPress={() => needAccount('envoyer à tes amis')}>
            <Text style={styles.empty}>Connecte-toi pour envoyer à tes amis.</Text>
          </Pressable>
        ) : target.kind === 'live' && !target.room ? (
          <Text style={styles.empty}>Tu pourras l’envoyer à tes amis dès que le live sera en direct.</Text>
        ) : essai ? (
          <Text style={styles.empty}>Répétition : rien n’est envoyé à tes amis. Dans un vrai live, ils reçoivent ton message.</Text>
        ) : loading && !people.length ? (
          <Text style={styles.empty}>…</Text>
        ) : people.length === 0 ? (
          <Text style={styles.empty}>Tes amis apparaîtront ici dès que tu leur auras écrit ou que tu les suivras.</Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.peopleRow}>
            {(q.trim() ? people : people.slice(0, 40)).map((uid) => (
              <Recipient key={uid} uid={uid} filter={q} picked={picked.includes(uid)} sent={sent.has(uid)} onPress={() => toggle(uid)} onName={onName} />
            ))}
          </ScrollView>
        ))}

      {/* le mot qui accompagne, puis « Envoyer » */}
      {picked.length > 0 && (
        <View style={styles.sendBar}>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Ajoute un message…"
            placeholderTextColor={colors.textFaint}
            style={styles.noteInput}
            selectionColor={colors.gold}
            maxLength={1000}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
          />
          <Pressable onPress={() => void send()} disabled={busy} accessibilityRole="button" accessibilityLabel="Envoyer">
            <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.sendBtn, busy && { opacity: 0.6 }]}>
              <Text style={styles.sendText}>{busy ? 'Envoi…' : picked.length > 1 ? `Envoyer (${picked.length})` : 'Envoyer'}</Text>
            </LinearGradient>
          </Pressable>
        </View>
      )}

      {!hideRows && (
        <>
          <View style={styles.sep} />
          {/* 2. republier, puis les autres applis */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {post && post.uid && post.uid !== me && <RepostButton post={post} me={me} needAccount={needAccount} flash={flash} />}
            <AppButton label="WhatsApp" bg="#25D366" icon={<Ionicons name="logo-whatsapp" size={27} color="#fff" />} onPress={() => openApp('whatsapp')} />
            <AppButton label="Facebook" bg="#1877F2" icon={<Ionicons name="logo-facebook" size={27} color="#fff" />} onPress={() => openApp('facebook')} />
            <AppButton
              label="Messenger"
              gradient={['#0099FF', '#A033FF', '#FF5280']}
              icon={<MaterialCommunityIcons name="facebook-messenger" size={27} color="#fff" />}
              onPress={() => openApp('messenger')}
            />
            <AppButton label="Telegram" bg="#29A9EB" icon={<Ionicons name="paper-plane" size={23} color="#fff" />} onPress={() => openApp('telegram')} />
            <AppButton label="SMS" bg="#34C759" icon={<MaterialCommunityIcons name="message-text" size={24} color="#fff" />} onPress={() => openApp('sms')} />
            <AppButton label="Plus d’options" bg={colors.surface2} border icon={<MaterialCommunityIcons name="dots-horizontal" size={27} color={colors.text} />} onPress={more} />
          </ScrollView>

          {/* 3. selon ce qu'on partage */}
          <View style={styles.sep} />
          {post ? (
            <PostActions post={post} me={me} needAccount={needAccount} after={after} flash={flash} onClose={onClose} />
          ) : (
            target.kind === 'live' && <LiveActions target={target} me={me} after={after} onModerate={onModerate} onInvite={onInvite} />
          )}
        </>
      )}
    </View>
  );
}

/** Un ami dans la rangée « Envoyer à » : coché quand on l'a choisi, « Envoyé » une fois parti */
function Recipient({
  uid,
  filter,
  picked,
  sent,
  onPress,
  onName,
}: {
  uid: string;
  filter: string;
  picked: boolean;
  sent: boolean;
  onPress: () => void;
  onName: (uid: string, pseudo: string) => void;
}) {
  const p = usePublicProfile(uid);
  const pseudo = p?.pseudo || '';
  const name = p?.name || pseudo || 'Membre';
  useEffect(() => {
    if (pseudo) onName(uid, pseudo);
  }, [uid, pseudo, onName]);
  const f = normSearch(filter.trim());
  if (f && !normSearch(`${pseudo} ${name}`).includes(f)) return null;
  const on = picked || sent;
  return (
    <Pressable onPress={onPress} style={styles.person} accessibilityLabel={sent ? `Déjà envoyé à ${name}` : `Choisir ${name}`} accessibilityState={{ selected: picked }}>
      <View style={[styles.face, on && { borderColor: colors.gold }]}>
        <Avatar uid={uid} name={name} size={56} />
        {on && (
          <LinearGradient colors={goldGradient} style={styles.check}>
            <Ionicons name="checkmark" size={13} color={colors.bg} />
          </LinearGradient>
        )}
      </View>
      <Text style={[styles.personName, sent && { color: colors.goldLight }]} numberOfLines={1}>
        {sent ? 'Envoyé' : name}
      </Text>
    </Pressable>
  );
}

/** Un rond de couleur (appli ou action) et son nom dessous */
function AppButton({
  label,
  icon,
  bg,
  gradient,
  border,
  gold,
  onPress,
}: {
  label: string;
  icon: ReactNode;
  bg?: string;
  gradient?: readonly [string, string, ...string[]];
  border?: boolean;
  gold?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.cell, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={label}>
      {gradient ? (
        <LinearGradient colors={gradient} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={styles.circle}>
          {icon}
        </LinearGradient>
      ) : (
        <View style={[styles.circle, { backgroundColor: bg ?? colors.surface2 }, border && styles.circleBorder, gold && styles.circleGold]}>{icon}</View>
      )}
      <Text style={styles.cellLabel} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

/** « Republier » / « Republié » : la vidéo apparaît dans le fil « Suivis » de mes abonnés et sur mon profil */
function RepostButton({ post, me, needAccount, flash }: { post: Post; me: string | null; needAccount: (what: string) => boolean; flash: (t: string) => void }) {
  const server = useReposted(me, post);
  // le changement s'affiche tout de suite, le serveur suit
  const [mine, setMine] = useState<boolean | null>(null);
  const [seen, setSeen] = useState(server);
  if (seen !== server) {
    setSeen(server);
    setMine(null);
  }
  const on = mine ?? server;
  const press = () => {
    if (needAccount('republier')) return;
    const next = !on;
    setMine(next);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setRepost(me!, post.id, next).then(
      () => {
        if (next) postShared(post.id, 'repost');
        flash(next ? 'Republié : tes abonnés la verront dans « Suivis »' : 'Republication retirée');
      },
      () => {
        setMine(null);
        flash('Impossible pour le moment, réessaie');
      },
    );
  };
  return (
    <AppButton
      label={on ? 'Republié' : 'Republier'}
      bg={on ? colors.gold : colors.surface2}
      border={!on}
      gold={on}
      icon={<MaterialCommunityIcons name="repeat" size={27} color={on ? colors.bg : colors.goldLight} />}
      onPress={press}
    />
  );
}

/** Rangée 3 d'une vidéo : signaler, pas intéressé(e), enregistrer, Duo, utiliser ce son, bloquer */
function PostActions({
  post,
  me,
  needAccount,
  after,
  flash,
  onClose,
}: {
  post: Post;
  me: string | null;
  needAccount: (what: string) => boolean;
  after: (f: () => void) => void;
  flash: (t: string) => void;
  onClose: () => void;
}) {
  const safety = useSafety();
  const { startDuo, openSound } = usePostActions();
  const real = !!post.uid;
  const mineP = real && post.uid === me;
  const isVideo = post.kind === 'video';
  const server = useSaved(me, post);
  const [saved, setSavedNow] = useState<boolean | null>(null);
  const [seen, setSeen] = useState(server);
  if (seen !== server) {
    setSeen(server);
    setSavedNow(null);
  }
  const on = saved ?? server;

  const save = () => {
    if (!real || needAccount('enregistrer les publications')) return;
    const next = !on;
    setSavedNow(next);
    setSaved(me!, post.id, next).then(
      () => flash(next ? 'Enregistrée : retrouve-la sur ton profil' : 'Retirée de tes enregistrements'),
      () => {
        setSavedNow(null);
        flash('Impossible pour le moment, réessaie');
      },
    );
  };
  // ma publication : je peux la supprimer (fiche et fichiers), après confirmation
  const remove = () =>
    Alert.alert('Supprimer cette vidéo ?', 'Elle disparaîtra de l’accueil, de ton profil et des republications. C’est définitif.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: () =>
          deletePost(post).then(
            () => {
              flash('Vidéo supprimée');
              setTimeout(onClose, 900);
            },
            () => flash('Suppression impossible, réessaie'),
          ),
      },
    ]);
  const notInterested = () => {
    if (!real || needAccount('choisir ce que tu vois')) return;
    setNotInterested(me!, post.id).then(
      () => {
        flash('Compris : on te montrera moins de vidéos comme celle-ci');
        setTimeout(onClose, 1300);
      },
      () => flash('Impossible pour le moment, réessaie'),
    );
  };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {real && !mineP && (
        <Small icon="flag-outline" label="Signaler" onPress={() => after(() => safety.report({ type: 'post', ref: post.id, uid: post.uid, pseudo: post.user.handle, text: post.caption }))} />
      )}
      {real && !mineP && <Small icon="heart-dislike-outline" label="Pas intéressé(e)" onPress={notInterested} />}
      {real && <Small icon={on ? 'bookmark' : 'bookmark-outline'} label={on ? 'Enregistré' : 'Enregistrer'} gold={on} onPress={save} />}
      {isVideo && <Small icon="copy-outline" label="Duo" onPress={() => after(() => startDuo(post))} />}
      {isVideo && <Small icon="musical-notes-outline" label="Utiliser ce son" onPress={() => after(() => openSound(post))} />}
      {real && !mineP && <Small icon="ban-outline" label="Bloquer" onPress={() => after(() => safety.block(post.uid!, post.user.handle))} />}
      {mineP && <Small icon="trash-outline" label="Supprimer" danger onPress={remove} />}
    </ScrollView>
  );
}

/** Rangée 3 d'un live : inviter, modération (créateur et modérateurs), signaler et bloquer (spectateurs) */
function LiveActions({
  target,
  me,
  after,
  onModerate,
  onInvite,
}: {
  target: Extract<ShareTarget, { kind: 'live' }>;
  me: string | null;
  after: (f: () => void) => void;
  onModerate?: () => void;
  onInvite?: () => void;
}) {
  const safety = useSafety();
  const mine = !!target.hostUid && target.hostUid === me;
  const { room, hostUid, hostPseudo } = target;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {!!onInvite && !!room && <Small icon="person-add-outline" label="Inviter des amis" onPress={() => after(onInvite)} />}
      {!!onModerate && !!room && <Small icon="shield-checkmark-outline" label="Modération" onPress={() => after(onModerate)} />}
      {!!onModerate && !!room && <Small icon="people-circle-outline" label="Bloqués" onPress={() => after(safety.openBlockedList)} />}
      {!mine && !!hostUid && (
        <Small icon="flag-outline" label="Signaler" onPress={() => after(() => safety.report({ type: 'live', ref: room ?? `live-${hostUid}`, uid: hostUid, pseudo: hostPseudo }))} />
      )}
      {!mine && !!hostUid && <Small icon="ban-outline" label="Bloquer" onPress={() => after(() => safety.block(hostUid, hostPseudo || 'ce membre'))} />}
    </ScrollView>
  );
}

function Small({ icon, label, gold, danger, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; gold?: boolean; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.cell, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={label}>
      <View style={[styles.small, gold && styles.circleGold]}>
        <Ionicons name={icon} size={22} color={danger ? '#F07167' : gold ? colors.gold : colors.text} />
      </View>
      <Text style={[styles.cellLabel, danger && { color: '#F07167' }]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  grabber: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginTop: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, marginTop: 6, marginBottom: 6 },
  headBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  close: { backgroundColor: 'rgba(255,255,255,0.08)' },
  title: { color: colors.text, fontSize: 16, fontWeight: '900' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginBottom: 6,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 14.5 },
  empty: { color: colors.textDim, fontSize: 13, lineHeight: 18, marginHorizontal: 16, marginVertical: 14 },
  peopleRow: { gap: 12, paddingHorizontal: 14, paddingVertical: 6 },
  person: { width: 66, alignItems: 'center' },
  face: { width: 62, height: 62, borderRadius: 31, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  check: { position: 'absolute', right: -2, bottom: -2, width: 21, height: 21, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.surface },
  personName: { color: colors.text, fontSize: 11.5, fontWeight: '700', marginTop: 5 },
  sendBar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, marginTop: 6, marginBottom: 2 },
  noteInput: { flex: 1, height: 42, borderRadius: 21, paddingHorizontal: 14, color: colors.text, fontSize: 14.5, backgroundColor: colors.surface2 },
  sendBtn: { height: 42, paddingHorizontal: 18, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  sendText: { color: colors.bg, fontSize: 14.5, fontWeight: '900' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginHorizontal: 14, marginVertical: 8 },
  row: { paddingHorizontal: 8, paddingVertical: 4 },
  cell: { width: 74, alignItems: 'center' },
  circle: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  circleBorder: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  circleGold: { borderWidth: 1.5, borderColor: colors.gold },
  small: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  cellLabel: { color: colors.textDim, fontSize: 11.5, fontWeight: '600', marginTop: 6, textAlign: 'center' },
  toast: {
    position: 'absolute',
    top: -54,
    alignSelf: 'center',
    maxWidth: '92%',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(20,16,10,0.95)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.4)',
  },
  toastText: { color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'center' },
});
