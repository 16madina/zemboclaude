import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { colors, goldGradient } from '../theme';
import { db } from './firebase';
import { useSession } from './session';
import { deleteLiveMessage, silence, unsilence, useSilenced, WHOLE_LIVE } from '../live/hostTools';

// Sécurité de la communauté (exigé par l'App Store et Google Play) :
// - Signaler un profil, une publication, un commentaire, un message ou un live → reports/{id}, lu par la modération ;
// - Bloquer quelqu'un → users/{moi}/blocked/{lui}. Le serveur prévient son compte en silence (blockedBy) :
//   chacun ne voit plus l'autre, et les règles Firestore l'empêchent de suivre, commenter, écrire ou entrer dans les lives.

export type ReportType = 'user' | 'post' | 'comment' | 'message' | 'live';
export type ReportTarget = {
  type: ReportType;
  /** identifiant de ce qui est signalé (publication, chemin du commentaire, salle du live…) */
  ref: string;
  /** compte concerné (vide pour les exemples) */
  uid?: string;
  pseudo?: string;
  /** texte signalé (commentaire, message), gardé tel quel pour la modération */
  text?: string;
};

const REASONS = [
  { id: 'harassment', emoji: '😡', label: 'Harcèlement ou intimidation' },
  { id: 'hate', emoji: '🚫', label: 'Propos haineux ou discriminatoires' },
  { id: 'nudity', emoji: '🔞', label: 'Nudité ou contenu sexuel' },
  { id: 'violence', emoji: '⚠️', label: 'Violence ou menaces' },
  { id: 'minor', emoji: '🧒🏾', label: 'Mineur en danger' },
  { id: 'spam', emoji: '📢', label: 'Spam ou arnaque' },
  { id: 'other', emoji: '💬', label: 'Autre chose' },
] as const;

const WHAT: Record<ReportType, string> = {
  user: 'ce compte',
  post: 'cette publication',
  comment: 'ce commentaire',
  message: 'ce message',
  live: 'ce live',
};

export type MenuItem = { label: string; onPress: () => void; destructive?: boolean };
/** Petit menu d'actions (feuille d'actions sur iPhone, boîte de dialogue sur Android) */
export function showMenu(title: string, items: MenuItem[]) {
  if (!items.length) return;
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        options: [...items.map((i) => i.label), 'Annuler'],
        cancelButtonIndex: items.length,
        destructiveButtonIndex: items.map((i, k) => (i.destructive ? k : -1)).filter((k) => k >= 0),
      },
      (i) => items[i]?.onPress(),
    );
  } else {
    // Android : 3 boutons au plus (au-delà, « Plus… » ouvre la suite) ; on ferme en touchant à côté
    const page = items.length > 3 ? [...items.slice(0, 2), { label: 'Plus…', onPress: () => showMenu(title, items.slice(2)) }] : items;
    Alert.alert(title, undefined, page.map((i: MenuItem) => ({ text: i.label, style: i.destructive ? ('destructive' as const) : undefined, onPress: i.onPress })), {
      cancelable: true,
    });
  }
}

/**
 * Appui long sur le message de quelqu'un dans un live :
 * l'hôte peut effacer le message, mettre son auteur en sourdine ou l'exclure ; tout le monde peut signaler ou bloquer.
 * `did` : l'identifiant du message dans la base, quand l'écran garde sa propre copie (jeux)
 */
export function useMessageMenu(room: string | null | undefined, isHost: boolean) {
  const safety = useContext(SafetyCtx);
  const { user } = useSession();
  const silenced = useSilenced(room, isHost);
  return useCallback(
    (m: { id: string | number; did?: string; uid?: string; user: string; text: string }) => {
      if (!safety || !m.uid || m.uid === user?.uid) return;
      const uid = m.uid;
      const id = m.did ?? (typeof m.id === 'string' ? m.id : null);
      showMenu(m.user, [
        ...(isHost && room && id ? [{ label: 'Supprimer ce message', destructive: true, onPress: () => safety.eraseMessage(room, id) }] : []),
        ...(isHost && room ? [{ label: silenceLabel(silenced.get(uid)), onPress: () => safety.hush(room, uid, m.user, silenced.get(uid)) }] : []),
        ...(isHost && room ? [{ label: 'Exclure du live', destructive: true, onPress: () => safety.exclude(room, uid, m.user) }] : []),
        { label: 'Signaler ce message', onPress: () => safety.report({ type: 'message', ref: String(m.id), uid, pseudo: m.user, text: m.text }) },
        { label: `Bloquer ${m.user}`, destructive: true, onPress: () => safety.block(uid, m.user) },
      ]);
    },
    [safety, user?.uid, isHost, room, silenced],
  );
}

/** Le bouton de sourdine, selon que la personne y est déjà */
const silenceLabel = (until = 0) => (until > Date.now() ? 'Laisser écrire de nouveau' : 'Empêcher d’écrire');
/** La même chose en ligne de menu, pour la fiche d'une personne */
export const silenceRow = (until = 0) =>
  until > Date.now()
    ? { emoji: '💬', title: silenceLabel(until), sub: 'Elle est en sourdine en ce moment' }
    : { emoji: '🔇', title: silenceLabel(until), sub: 'Elle regarde toujours, mais ne commente plus' };

// ── comptes masqués (bloqués par moi, ou qui m'ont bloqué) : lisibles partout, même hors des écrans ──
let hidden = new Set<string>();
const subs = new Set<() => void>();
const setHidden = (s: Set<string>) => {
  hidden = s;
  subs.forEach((f) => f());
};
/** Les comptes à ne plus montrer (dans les deux sens) */
export function useHidden() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => hidden,
  );
}

type Blocked = { uid: string; pseudo: string };
type Ctx = {
  /** ouvre la fenêtre « Signaler » */
  report: (t: ReportTarget) => void;
  /** demande confirmation puis bloque */
  block: (uid: string, pseudo: string) => void;
  unblock: (uid: string) => Promise<void>;
  /** ai-je bloqué ce compte ? */
  isBlocked: (uid: string | undefined) => boolean;
  blocked: Blocked[];
  openBlockedList: () => void;
  /** l'hôte exclut quelqu'un de son live (sortie immédiate, retour impossible jusqu'à la fin du live) */
  exclude: (room: string, uid: string, pseudo: string) => void;
  /** l'hôte efface un commentaire de son live, pour tout le monde */
  eraseMessage: (room: string, id: string) => void;
  /** l'hôte met quelqu'un en sourdine (5 minutes ou tout le live), ou la retire si `until` n'est pas passé */
  hush: (room: string, uid: string, pseudo: string, until?: number) => void;
};
const SafetyCtx = createContext<Ctx | null>(null);

export function useSafety() {
  const c = useContext(SafetyCtx);
  if (!c) throw new Error('useSafety hors de SafetyProvider');
  return c;
}

export function SafetyProvider({ children }: { children: React.ReactNode }) {
  const { user, requireAuth } = useSession();
  const me = user?.uid ?? null;
  const [blocked, setBlocked] = useState<Blocked[]>([]);
  const [blockedBy, setBlockedBy] = useState<string[]>([]);
  const [target, setTarget] = useState<ReportTarget | null>(null);
  const [listOpen, setListOpen] = useState(false);

  useEffect(() => {
    if (!me) {
      setBlocked([]);
      setBlockedBy([]);
      return;
    }
    const a = onSnapshot(
      collection(db, 'users', me, 'blocked'),
      (s) => setBlocked(s.docs.map((d) => ({ uid: d.id, pseudo: String(d.data().pseudo ?? '') }))),
      () => {},
    );
    const b = onSnapshot(
      collection(db, 'users', me, 'blockedBy'),
      (s) => setBlockedBy(s.docs.map((d) => d.id)),
      () => {},
    );
    return () => {
      a();
      b();
    };
  }, [me]);

  useEffect(() => setHidden(new Set([...blocked.map((x) => x.uid), ...blockedBy])), [blocked, blockedBy]);

  const report = useCallback((t: ReportTarget) => requireAuth('Connecte-toi pour signaler un contenu.', () => setTarget(t)), [requireAuth]);

  const block = useCallback(
    (uid: string, pseudo: string) =>
      requireAuth('Connecte-toi pour bloquer un compte.', () => {
        const u = me;
        if (!u || !uid || uid === u) return;
        Alert.alert(
          `Bloquer @${pseudo} ?`,
          'Tu ne verras plus ses publications, ses commentaires, ses messages ni ses lives. Cette personne ne pourra plus te suivre, commenter tes publications, écrire dans tes lives ni y entrer. Elle ne sera pas prévenue.',
          [
            { text: 'Annuler', style: 'cancel' },
            {
              text: 'Bloquer',
              style: 'destructive',
              onPress: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                setDoc(doc(db, 'users', u, 'blocked', uid), { pseudo: pseudo.slice(0, 40), createdAt: serverTimestamp() })
                  .then(() => Alert.alert('Compte bloqué', `@${pseudo} est bloqué. Tu peux le débloquer dans Paramètres → Comptes bloqués.`))
                  .catch(() => Alert.alert('Oups', 'Le blocage n’a pas marché. Réessaie.'));
              },
            },
          ],
        );
      }),
    [me, requireAuth],
  );

  const unblock = useCallback(async (uid: string) => {
    if (!me) return;
    await deleteDoc(doc(db, 'users', me, 'blocked', uid));
  }, [me]);

  const exclude = useCallback((room: string, uid: string, pseudo: string) => {
    if (!room || !uid) return;
    Alert.alert(`Exclure @${pseudo} du live ?`, 'La personne quitte le live tout de suite et ne pourra pas revenir avant la fin de ce live.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Exclure',
        style: 'destructive',
        onPress: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
          setDoc(doc(db, 'lives', room, 'bans', uid), { pseudo: pseudo.slice(0, 40), createdAt: serverTimestamp() }).catch(() =>
            Alert.alert('Oups', 'L’exclusion n’a pas marché. Réessaie.'),
          );
        },
      },
    ]);
  }, []);

  const eraseMessage = useCallback((room: string, id: string) => {
    void Haptics.selectionAsync().catch(() => {});
    deleteLiveMessage(room, id).catch(() => Alert.alert('Oups', 'Le message n’a pas été supprimé. Réessaie.'));
  }, []);
  const hush = useCallback((room: string, uid: string, pseudo: string, until = 0) => {
    const oops = () => Alert.alert('Oups', 'Ça n’a pas marché. Réessaie.');
    if (until > Date.now()) return void unsilence(room, uid).catch(oops);
    const go = (minutes: number) => () => void silence(room, uid, pseudo, minutes).catch(oops);
    // une fenêtre à la fois : le menu précédent se ferme d'abord
    setTimeout(
      () =>
        showMenu(`@${pseudo} regarde toujours, mais ne peut plus écrire`, [
          { label: 'Pendant 5 minutes', onPress: go(5) },
          { label: 'Jusqu’à la fin du live', onPress: go(WHOLE_LIVE) },
        ]),
      350,
    );
  }, []);

  const isBlocked = useCallback((uid: string | undefined) => !!uid && blocked.some((b) => b.uid === uid), [blocked]);

  const value = useMemo<Ctx>(
    () => ({ report, block, unblock, isBlocked, blocked, openBlockedList: () => setListOpen(true), exclude, eraseMessage, hush }),
    [report, block, unblock, isBlocked, blocked, exclude, eraseMessage, hush],
  );

  return (
    <SafetyCtx.Provider value={value}>
      {children}
      <ReportSheet target={target} onClose={() => setTarget(null)} />
      <BlockedList open={listOpen} onClose={() => setListOpen(false)} />
    </SafetyCtx.Provider>
  );
}

/** Fenêtre « Signaler » : le motif, quelques mots si on veut, puis l'envoi à la modération */
function ReportSheet({ target, onClose }: { target: ReportTarget | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const safety = useContext(SafetyCtx);
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // nouvelle cible : on repart de zéro
  const [shownFor, setShownFor] = useState<ReportTarget | null>(null);
  if (target !== shownFor) {
    setShownFor(target);
    setReason(null);
    setDetails('');
    setSent(false);
    setError(null);
  }

  const send = async () => {
    if (!target || !reason || !user) return;
    setBusy(true);
    setError(null);
    try {
      await addDoc(collection(db, 'reports'), {
        by: user.uid,
        type: target.type,
        targetUid: target.uid ?? '',
        ref: target.ref.slice(0, 300),
        text: (target.text ?? '').slice(0, 500),
        reason,
        details: details.trim().slice(0, 500),
        createdAt: serverTimestamp(),
        status: 'open',
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setSent(true);
    } catch {
      setError('L’envoi n’a pas marché. Vérifie ta connexion et réessaie.');
    } finally {
      setBusy(false);
    }
  };

  const canBlock = !!target?.uid && target.uid !== user?.uid && !safety?.isBlocked(target.uid);

  return (
    <Modal visible={!!target} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <Pressable style={styles.fill} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.grabber} />
          {sent ? (
            <View style={{ alignItems: 'center', paddingVertical: 8 }}>
              <View style={styles.okCircle}>
                <Ionicons name="checkmark" size={30} color={colors.bg} />
              </View>
              <Text style={styles.title}>Merci, c’est envoyé</Text>
              <Text style={styles.sub}>
                L’équipe de modération Zembo va examiner ce signalement sous 24 h. La personne signalée ne saura pas que c’est toi.
              </Text>
              {canBlock && (
                <Pressable
                  style={styles.blockBtn}
                  onPress={() => {
                    const t = target!;
                    onClose();
                    setTimeout(() => safety?.block(t.uid!, t.pseudo || 'ce compte'), 350);
                  }}
                >
                  <Ionicons name="ban" size={18} color="#F07167" />
                  <Text style={styles.blockText}>Bloquer @{target?.pseudo || 'ce compte'}</Text>
                </Pressable>
              )}
              <Pressable style={styles.closeBtn} onPress={onClose}>
                <Text style={styles.closeText}>Fermer</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Text style={styles.title}>Signaler {target ? WHAT[target.type] : ''}</Text>
              <Text style={styles.sub}>Pourquoi ? Ton signalement reste anonyme.</Text>
              <View style={{ marginTop: 10 }}>
                {REASONS.map((r) => {
                  const on = reason === r.id;
                  return (
                    <Pressable
                      key={r.id}
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        setReason(r.id);
                      }}
                      style={[styles.reason, on && styles.reasonOn]}
                    >
                      <Text style={{ fontSize: 18 }}>{r.emoji}</Text>
                      <Text style={[styles.reasonText, on && { color: colors.goldLight }]}>{r.label}</Text>
                      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.gold : colors.textFaint} />
                    </Pressable>
                  );
                })}
              </View>
              {!!reason && (
                <TextInput
                  value={details}
                  onChangeText={setDetails}
                  placeholder="Ajoute des détails (facultatif)"
                  placeholderTextColor={colors.textFaint}
                  multiline
                  maxLength={500}
                  style={styles.input}
                  selectionColor={colors.gold}
                />
              )}
              {!!error && <Text style={styles.error}>{error}</Text>}
              <Pressable onPress={send} disabled={!reason || busy} style={{ marginTop: 14, opacity: reason ? 1 : 0.45 }}>
                <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
                  {busy ? <ActivityIndicator color="#1D1405" /> : <Text style={styles.ctaText}>Envoyer le signalement</Text>}
                </LinearGradient>
              </Pressable>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Paramètres → Comptes bloqués */
function BlockedList({ open, onClose }: { open: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const safety = useContext(SafetyCtx);
  const list = safety?.blocked ?? [];
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.fill} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 14, maxHeight: '75%' }]}>
        <View style={styles.grabber} />
        <Text style={styles.title}>Comptes bloqués</Text>
        <Text style={styles.sub}>Ces personnes ne te voient plus et tu ne les vois plus.</Text>
        <FlatList
          data={list}
          keyExtractor={(b) => b.uid}
          style={{ marginTop: 10 }}
          ListEmptyComponent={<Text style={[styles.sub, { marginTop: 20 }]}>Tu n’as bloqué personne.</Text>}
          renderItem={({ item }) => (
            <View style={styles.blockedRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{(item.pseudo || '?').slice(0, 1).toUpperCase()}</Text>
              </View>
              <Text style={styles.blockedName} numberOfLines={1}>
                @{item.pseudo || 'compte'}
              </Text>
              <Pressable
                style={styles.unblock}
                onPress={() =>
                  Alert.alert(`Débloquer @${item.pseudo} ?`, 'Vous pourrez à nouveau voir vos publications et vos lives.', [
                    { text: 'Annuler', style: 'cancel' },
                    { text: 'Débloquer', onPress: () => void safety?.unblock(item.uid).catch(() => {}) },
                  ])
                }
              >
                <Text style={styles.unblockText}>Débloquer</Text>
              </Pressable>
            </View>
          )}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 18,
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginTop: 8, marginBottom: 10 },
  title: { color: colors.text, fontSize: 18, fontWeight: '900', textAlign: 'center', marginTop: 4 },
  sub: { color: colors.textDim, fontSize: 13, textAlign: 'center', marginTop: 6, lineHeight: 18 },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    marginBottom: 7,
  },
  reasonOn: { borderColor: colors.gold, backgroundColor: 'rgba(212,175,55,0.08)' },
  reasonText: { flex: 1, color: colors.text, fontSize: 14.5, fontWeight: '700' },
  input: {
    marginTop: 8,
    minHeight: 70,
    maxHeight: 120,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.25)',
    padding: 12,
    color: colors.text,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  error: { color: '#F7A49B', fontSize: 13, textAlign: 'center', marginTop: 10 },
  cta: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1D1405', fontSize: 15.5, fontWeight: '900' },
  okCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  blockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 18,
    paddingHorizontal: 18,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: 'rgba(240,113,103,0.5)',
  },
  blockText: { color: '#F7A49B', fontSize: 14.5, fontWeight: '800' },
  closeBtn: { marginTop: 12, height: 46, alignSelf: 'stretch', borderRadius: 23, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  blockedRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.goldLight, fontWeight: '900', fontSize: 16 },
  blockedName: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  unblock: { paddingHorizontal: 14, height: 34, borderRadius: 17, borderWidth: 1, borderColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  unblockText: { color: colors.goldLight, fontSize: 13, fontWeight: '800' },
});
