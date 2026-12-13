import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { arrayRemove, arrayUnion, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { colors, goldGradient } from '../theme';
import { db } from '../lib/firebase';
import { scan } from '../lib/moderation';
import { SANCTION, dateHour, useSanctions } from '../lib/sanctions';
import { adminAction, getOverview, getUsers, sendPush, stopLive, type AdminActionInput, type AdminUser, type Overview } from '../lib/admin';

// Administration Zembo : chiffres, signalements, comptes, messages à tout le monde.

export type AdminTab = 'home' | 'push' | 'reports' | 'support' | 'users' | 'messages' | 'filter' | 'errors';
const TABS: { id: AdminTab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'home', label: 'Vue d’ensemble', icon: 'stats-chart' },
  { id: 'push', label: 'Notifications', icon: 'notifications' },
  { id: 'reports', label: 'Signalements', icon: 'flag' },
  { id: 'support', label: 'Aide', icon: 'help-buoy' },
  { id: 'users', label: 'Utilisateurs', icon: 'people' },
  { id: 'messages', label: 'Message dans l’app', icon: 'megaphone' },
  { id: 'filter', label: 'Filtre', icon: 'shield-checkmark' },
  { id: 'errors', label: 'Erreurs', icon: 'bug' },
];

// Modèles de notifications (modifiables avant l'envoi)
const TEMPLATES: { emoji: string; label: string; title: string; text: string }[] = [
  { emoji: '👋', label: 'Bienvenue', title: 'Bienvenue sur Zembo 👋', text: 'Ton aventure commence ici : publie, rejoins une Table, lance ton live. On est heureux de t’avoir parmi nous !' },
  { emoji: '✉️', label: 'Nouveau message', title: 'Tu as reçu un message ✉️', text: 'Quelqu’un t’a écrit sur Zembo. Ouvre l’app pour lui répondre.' },
  { emoji: '🛡', label: 'Administration', title: 'Message de l’administration', text: 'Information importante de l’équipe Zembo : ' },
  { emoji: '🎁', label: 'Promotion', title: 'Promo Zembo 🎁', text: 'Aujourd’hui seulement : tes Zems à -30 %. Profites-en vite !' },
  { emoji: '🚀', label: 'Mise à jour', title: 'Nouvelle mise à jour 🚀', text: 'Zembo s’améliore : nouvelles fonctions et corrections. Mets l’app à jour pour en profiter.' },
  { emoji: '🔴', label: 'Live ce soir', title: 'Ce soir en live 🔴', text: 'Grand live Zembo ce soir à 21 h. Ne le rate pas !' },
  { emoji: '🏆', label: 'Jeu', title: 'Le Mot d’Or t’attend 🏆', text: 'Joue, gagne des Zems et grimpe au classement.' },
  { emoji: '💛', label: 'Tu nous manques', title: 'Tu nous manques 💛', text: 'Ça fait un moment ! Viens voir les nouveaux lives et les nouvelles publications.' },
];

const REASON: Record<string, string> = {
  harassment: '😡 Harcèlement',
  hate: '🚫 Haine',
  nudity: '🔞 Nudité',
  violence: '⚠️ Violence',
  minor: '🧒🏾 Mineur en danger',
  spam: '📢 Spam',
  other: '💬 Autre',
  language: '🤬 Insultes (filtre auto)',
  name: '🤬 Pseudo ou nom (filtre auto)',
};
const TYPE: Record<string, string> = { user: 'Compte', post: 'Publication', comment: 'Commentaire', message: 'Message de live', live: 'Live' };

type Report = {
  id: string;
  type: string;
  targetUid: string;
  ref: string;
  text: string;
  reason: string;
  details: string;
  status: string;
  createdAt: number;
};

const date = (ms: number) => (ms ? new Date(ms).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—');
const ago = (ms: number) => {
  if (!ms) return 'jamais';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 60) return `il y a ${Math.max(1, m)} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} j`;
};

/** Lance une action et affiche le résultat */
async function run(input: AdminActionInput, done: string) {
  try {
    await adminAction(input);
    Alert.alert('C’est fait', done);
    return true;
  } catch (e) {
    Alert.alert('Impossible', e instanceof Error ? e.message : 'Réessaie.');
    return false;
  }
}

/** Combien de temps l'hôte ne peut plus lancer de live */
const DURATIONS: { hours: number; label: string }[] = [
  { hours: 1, label: '1 heure' },
  { hours: 24, label: '24 heures' },
  { hours: 24 * 7, label: '7 jours' },
  { hours: 24 * 30, label: '30 jours' },
];

export function AdminScreen({ open, start = 'home', onClose }: { open: boolean; start?: AdminTab; onClose: () => void }) {
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>{open && <Body start={start} onClose={onClose} />}</SafeAreaProvider>
    </Modal>
  );
}

type Sheet = { title: string; items: { label: string; danger?: boolean; onPress: () => void }[] } | null;
type Compose = { title: string; sub?: string; withTitle?: boolean; placeholder: string; send: (title: string, text: string) => Promise<boolean> } | null;

function Body({ start, onClose }: { start: AdminTab; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<AdminTab>(start);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [compose, setCompose] = useState<Compose>(null);
  const [historyOf, setHistoryOf] = useState<{ uid: string; who: string } | null>(null);

  // actions sur un compte (depuis les signalements ou la liste des utilisateurs)
  const userActions = useCallback((u: { uid: string; pseudo: string; disabled?: boolean }) => {
    const who = u.pseudo ? `@${u.pseudo}` : 'ce compte';
    setSheet({
      title: who,
      items: [
        { label: '📋 Historique des sanctions', onPress: () => setHistoryOf({ uid: u.uid, who }) },
        {
          label: '⚠️ Envoyer un avertissement',
          onPress: () =>
            setCompose({
              title: `Avertir ${who}`,
              sub: 'Il le verra dans l’app à sa prochaine ouverture, et en notification.',
              placeholder: 'Ex. : Les insultes ne sont pas tolérées sur Zembo. Au prochain écart, ton compte sera suspendu.',
              send: (_t, text) => run({ action: 'warn', uid: u.uid, text }, `${who} a reçu l’avertissement.`),
            }),
        },
        {
          label: '✉️ Envoyer un message dans l’app',
          onPress: () =>
            setCompose({
              title: `Message à ${who}`,
              withTitle: true,
              placeholder: 'Ton message…',
              send: (title, text) => run({ action: 'message', uid: u.uid, title, text }, `Message envoyé à ${who}.`),
            }),
        },
        {
          label: '🔔 Envoyer une notification',
          onPress: () =>
            setCompose({
              title: `Notification à ${who}`,
              withTitle: true,
              placeholder: 'Le texte de la notification…',
              send: (title, text) => run({ action: 'push', uid: u.uid, title, text }, `Notification envoyée à ${who}.`),
            }),
        },
        {
          label: '🚫 Interdire de live…',
          danger: true,
          onPress: () =>
            setSheet({
              title: `Interdire ${who} de live pendant…`,
              items: DURATIONS.map((d) => ({
                label: d.label,
                onPress: () =>
                  setCompose({
                    title: `${who} : pas de live pendant ${d.label}`,
                    sub: 'Son live en cours s’arrête. La personne voit la durée et le motif, et peut contester.',
                    placeholder: 'Motif, ex. : Arnaque pendant le live',
                    send: (_t, text) => run({ action: 'liveBlock', uid: u.uid, hours: d.hours, text }, `${who} ne peut plus lancer de live pendant ${d.label}.`),
                  }),
              })),
            }),
        },
        { label: '🟢 Autoriser de nouveau les lives', onPress: () => void run({ action: 'liveUnblock', uid: u.uid }, `${who} peut de nouveau lancer des lives.`) },
        u.disabled
          ? { label: '✅ Réactiver le compte', onPress: () => void run({ action: 'unban', uid: u.uid }, `${who} peut de nouveau se connecter.`) }
          : {
              label: '⛔ Suspendre le compte',
              danger: true,
              onPress: () =>
                setCompose({
                  title: `Suspendre ${who}`,
                  sub: 'Le compte est déconnecté tout de suite, ne peut plus se connecter, et ses lives sont arrêtés.',
                  placeholder: 'Raison (gardée dans le journal de modération)',
                  send: (_t, text) => run({ action: 'ban', uid: u.uid, text }, `${who} est suspendu.`),
                }),
            },
      ],
    });
  }, []);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.head}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
          <Ionicons name="close" size={24} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>Administration</Text>
        <View style={styles.close} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} style={{ flexGrow: 0 }}>
        {TABS.map((t) => {
          const on = t.id === tab;
          return (
            <Pressable key={t.id} onPress={() => setTab(t.id)} style={[styles.tab, on && styles.tabOn]}>
              <Ionicons name={t.icon} size={15} color={on ? colors.bg : colors.goldLight} />
              <Text style={[styles.tabText, on && { color: colors.bg }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={{ flex: 1 }}>
        {tab === 'home' && <Home />}
        {tab === 'push' && <Push />}
        {tab === 'reports' && <Reports onUser={userActions} setSheet={setSheet} />}
        {tab === 'support' && <Support onUser={userActions} setSheet={setSheet} setCompose={setCompose} />}
        {tab === 'users' && <Users onUser={userActions} />}
        {tab === 'messages' && <Messages />}
        {tab === 'filter' && <Filter />}
        {tab === 'errors' && <Errors />}
      </View>

      <HistorySheet of={historyOf} onClose={() => setHistoryOf(null)} />
      <ActionSheet sheet={sheet} onClose={() => setSheet(null)} />
      <ComposeSheet compose={compose} onClose={() => setCompose(null)} />
    </View>
  );
}

// ── Vue d'ensemble ──
function Home() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const fetchIt = useCallback(
    () =>
      getOverview()
        .then((d) => {
          setData(d);
          setError(null);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Erreur'))
        .finally(() => setBusy(false)),
    [],
  );
  useEffect(() => {
    void fetchIt();
  }, [fetchIt]);
  const load = () => {
    setBusy(true);
    void fetchIt();
  };
  const cards: [string, number | undefined, string][] = [
    ['Comptes créés', data?.accounts, 'people'],
    ['Actifs cette semaine', data?.active7, 'pulse'],
    ['Nouveaux cette semaine', data?.new7, 'person-add'],
    ['Profils Zembo complets', data?.profiles, 'id-card'],
    ['Publications', data?.posts, 'images'],
    ['Lives en cours', data?.lives, 'radio'],
    ['Signalements à traiter', data?.openReports, 'flag'],
    ['Comptes suspendus', data?.disabled, 'ban'],
    ['Téléphones avec notifications', data?.withPush, 'notifications'],
  ];
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} refreshControl={<RefreshControl refreshing={busy} onRefresh={load} tintColor={colors.gold} />}>
      {error && <Text style={styles.error}>{error}</Text>}
      <View style={styles.grid}>
        {cards.map(([label, n, icon]) => (
          <View key={label} style={styles.card}>
            <Ionicons name={icon as keyof typeof Ionicons.glyphMap} size={18} color={colors.gold} />
            <Text style={styles.cardNum}>{n ?? (busy ? '…' : '—')}</Text>
            <Text style={styles.cardLabel}>{label}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.note}>
        « Comptes créés » compte toutes les personnes inscrites. Le nombre exact de téléchargements se trouve dans App Store Connect et la Google Play Console
        (certaines personnes téléchargent sans créer de compte).
      </Text>
    </ScrollView>
  );
}

// ── Signalements ──
function Reports({ onUser, setSheet }: { onUser: (u: { uid: string; pseudo: string }) => void; setSheet: (s: Sheet) => void }) {
  const [items, setItems] = useState<Report[] | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [pseudos, setPseudos] = useState<Record<string, string>>({});
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(200)),
        (s) =>
          setItems(
            s.docs.map((d) => {
              const x = d.data();
              return {
                id: d.id,
                type: x.type,
                targetUid: x.targetUid ?? '',
                ref: x.ref ?? '',
                text: x.text ?? '',
                reason: x.reason,
                details: x.details ?? '',
                status: x.status ?? 'open',
                createdAt: x.createdAt instanceof Timestamp ? x.createdAt.toMillis() : 0,
              };
            }),
          ),
        () => setItems([]),
      ),
    [],
  );
  // les pseudos des comptes signalés
  useEffect(() => {
    if (!items?.some((r) => r.targetUid && !(r.targetUid in pseudos))) return;
    getUsers()
      .then((list) => setPseudos(Object.fromEntries(list.map((u) => [u.uid, u.pseudo || u.email]))))
      .catch(() => {});
  }, [items, pseudos]);

  // « Mineur en danger » passe devant tout le reste
  const shown = (items ?? []).filter((r) => (showDone ? r.status !== 'open' : r.status === 'open')).sort((a, b) => Number(b.reason === 'minor') - Number(a.reason === 'minor'));
  // nombre de signalements par compte : pour repérer les récidivistes
  const perTarget = useMemo(() => {
    const m: Record<string, number> = {};
    (items ?? []).forEach((r) => r.targetUid && (m[r.targetUid] = (m[r.targetUid] ?? 0) + 1));
    return m;
  }, [items]);

  const act = (r: Report) => {
    const who = pseudos[r.targetUid] || '';
    // le motif envoyé à la personne, sans l'émoji
    const why = (REASON[r.reason] ?? '').replace(/^\S+\s/, '').replace(/ \(.*\)$/, '');
    const list: { label: string; danger?: boolean; onPress: () => void }[] = [];
    if (r.type === 'post' && r.ref && !r.ref.startsWith('demo'))
      list.push({ label: '🗑 Supprimer la publication', danger: true, onPress: () => void run({ action: 'deletePost', postId: r.ref, text: why }, 'Publication supprimée.') });
    if (r.type === 'comment' && r.ref.includes('/')) {
      const [postId, cid] = r.ref.split('/');
      list.push({ label: '🗑 Supprimer le commentaire', danger: true, onPress: () => void run({ action: 'deleteComment', postId, cid, text: why }, 'Commentaire supprimé.') });
    }
    if (r.type === 'live' && r.ref && !r.ref.startsWith('demo'))
      list.push({
        label: '⏹ Arrêter le live…',
        danger: true,
        onPress: () =>
          setSheet({
            title: 'Arrêter ce live, et pas de nouveau live pendant…',
            items: DURATIONS.map((d) => ({
              label: d.label,
              danger: true,
              onPress: () =>
                void stopLive(r.ref, why || 'Signalement', d.hours)
                  .then(() => Alert.alert('Live arrêté', `Le live est arrêté pour tout le monde. L’hôte ne peut pas en relancer un pendant ${d.label}.`))
                  .catch(() => Alert.alert('Impossible', 'Réessaie dans un instant.')),
            })),
          }),
      });
    if (r.targetUid) list.push({ label: `👤 Agir sur ${who ? `@${who}` : 'le compte'}…`, onPress: () => setTimeout(() => onUser({ uid: r.targetUid, pseudo: who }), 350) });
    if (r.status === 'open') list.push({ label: '✓ Classer (traité)', onPress: () => void run({ action: 'resolve', reportId: r.id }, 'Signalement classé.') });
    setSheet({ title: `${TYPE[r.type] ?? r.type} · ${REASON[r.reason] ?? r.reason}`, items: list });
  };

  if (!items) return <ActivityIndicator color={colors.gold} style={{ marginTop: 40 }} />;
  return (
    <FlatList
      data={shown}
      keyExtractor={(r) => r.id}
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
      ListHeaderComponent={
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>{showDone ? 'Signalements traités' : `${shown.length} à traiter`}</Text>
          <Pressable onPress={() => setShowDone((v) => !v)} hitSlop={8}>
            <Text style={styles.link}>{showDone ? 'Voir à traiter' : 'Voir les traités'}</Text>
          </Pressable>
        </View>
      }
      ListEmptyComponent={<Text style={styles.empty}>{showDone ? 'Aucun signalement traité.' : 'Aucun signalement à traiter 🎉'}</Text>}
      renderItem={({ item: r }) => (
        <Pressable onPress={() => act(r)} style={[styles.report, r.reason === 'minor' && r.status === 'open' && styles.urgent]}>
          <View style={styles.rowBetween}>
            <Text style={styles.reportReason}>{REASON[r.reason] ?? r.reason}</Text>
            <Text style={styles.reportDate}>{date(r.createdAt)}</Text>
          </View>
          <Text style={styles.reportType}>
            {TYPE[r.type] ?? r.type}
            {r.targetUid ? ` · @${pseudos[r.targetUid] || '…'}` : ' · exemple'}
            {r.targetUid && perTarget[r.targetUid] > 1 ? `  ·  ${perTarget[r.targetUid]} signalements` : ''}
          </Text>
          {!!r.text && <Text style={styles.quote}>« {r.text} »</Text>}
          {!!r.details && <Text style={styles.details}>Détails : {r.details}</Text>}
          <Text style={styles.tapHint}>Toucher pour agir</Text>
        </Pressable>
      )}
    />
  );
}

// ── Erreurs de l'app (remontées par les téléphones, regroupées) ──
type AppError = { id: string; where: string; message: string; count: number; fatal: boolean; platform: string; version: string; lastAt: number };
function Errors() {
  const [items, setItems] = useState<AppError[] | null>(null);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'clientErrors'), orderBy('lastAt', 'desc'), limit(100)),
        (s) =>
          setItems(
            s.docs.map((d) => {
              const x = d.data();
              return { id: d.id, where: x.where ?? '', message: x.message ?? '', count: x.count ?? 1, fatal: !!x.fatal, platform: x.platform ?? '', version: x.version ?? '', lastAt: x.lastAt instanceof Timestamp ? x.lastAt.toMillis() : 0 };
            }),
          ),
        () => setItems([]),
      ),
    [],
  );
  if (!items) return <ActivityIndicator color={colors.gold} style={{ marginTop: 40 }} />;
  return (
    <FlatList
      data={items}
      keyExtractor={(x) => x.id}
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
      ListEmptyComponent={<Text style={styles.empty}>Aucune erreur remontée.</Text>}
      renderItem={({ item: x }) => (
        <View style={styles.report}>
          <View style={styles.rowBetween}>
            <Text style={styles.reportReason}>{`${x.fatal ? 'App fermée' : 'Erreur'} · ${x.count} fois`}</Text>
            <Text style={styles.reportDate}>{date(x.lastAt)}</Text>
          </View>
          <Text style={styles.reportType}>{`${x.where} · ${x.platform} · ${x.version}`}</Text>
          <Text style={styles.details}>{x.message}</Text>
        </View>
      )}
    />
  );
}

// ── Utilisateurs ──
function Users({ onUser }: { onUser: (u: AdminUser) => void }) {
  const [list, setList] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const fetchIt = useCallback(
    () =>
      getUsers()
        .then((l) => {
          setList(l);
          setError(null);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Erreur'))
        .finally(() => setBusy(false)),
    [],
  );
  useEffect(() => {
    void fetchIt();
  }, [fetchIt]);
  const load = () => {
    setBusy(true);
    void fetchIt();
  };
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (list ?? []).filter(
      (u) => !s || u.pseudo.toLowerCase().includes(s) || u.email.toLowerCase().includes(s) || u.name.toLowerCase().includes(s) || u.telephone.replace(/\s/g, '').includes(s.replace(/\s/g, '')),
    );
  }, [list, q]);
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.search}>
        <Ionicons name="search" size={17} color={colors.textDim} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Pseudo, nom, email ou téléphone"
          placeholderTextColor={colors.textFaint}
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
          selectionColor={colors.gold}
        />
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
      {!list && !error ? (
        <ActivityIndicator color={colors.gold} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(u) => u.uid}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={busy} onRefresh={load} tintColor={colors.gold} />}
          ListHeaderComponent={<Text style={styles.sectionTitle}>{shown.length} compte{shown.length > 1 ? 's' : ''}</Text>}
          renderItem={({ item: u }) => (
            <Pressable onPress={() => onUser(u)} style={styles.user}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{(u.pseudo || u.email || '?').slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.userName} numberOfLines={1}>
                  {u.pseudo ? `@${u.pseudo}` : 'Sans profil'}
                  {u.name ? <Text style={styles.userSub}>  {u.name}</Text> : null}
                </Text>
                <Text style={styles.userSub} numberOfLines={1}>
                  {[u.email, u.telephone].filter(Boolean).join(' · ') || '—'}
                </Text>
                <Text style={styles.userSub} numberOfLines={1}>
                  {[u.pays, `inscrit le ${date(u.created)}`, `vu ${ago(u.lastSeen)}`].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                {u.disabled && <Text style={[styles.badge, styles.badgeRed]}>Suspendu</Text>}
                {u.warnings > 0 && <Text style={styles.badge}>⚠️ {u.warnings}</Text>}
                {u.push && <Ionicons name="notifications" size={14} color={colors.gold} />}
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

// ── Notifications push ──
type Target = 'all' | 'country' | 'user';
type Sent = { id: string; title: string; text: string; country: string; uid: string; people: number; at: number };

function Push() {
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [target, setTarget] = useState<Target>('all');
  const [country, setCountry] = useState('');
  const [person, setPerson] = useState<AdminUser | null>(null);
  const [q, setQ] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<Sent[]>([]);

  useEffect(() => {
    getUsers()
      .then(setUsers)
      .catch(() => setUsers([]));
  }, []);
  // les dernières notifications envoyées (journal de modération)
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'modActions'), orderBy('createdAt', 'desc'), limit(60)),
        (s) =>
          setHistory(
            s.docs
              .map((d) => ({ id: d.id, ...d.data() }) as Record<string, unknown> & { id: string })
              .filter((x) => x.action === 'push')
              .slice(0, 12)
              .map((x) => ({
                id: x.id,
                title: String(x.title ?? ''),
                text: String(x.text ?? ''),
                country: String(x.country ?? ''),
                uid: String(x.uid ?? ''),
                people: Number(x.people ?? 0),
                at: x.createdAt instanceof Timestamp ? x.createdAt.toMillis() : 0,
              })),
          ),
        () => {},
      ),
    [],
  );

  const countries = useMemo(() => [...new Set((users ?? []).map((u) => u.pays).filter(Boolean))].sort(), [users]);
  const reach = useMemo(() => {
    const l = users ?? [];
    if (target === 'user') return person?.push ? 1 : 0;
    return l.filter((u) => u.push && !u.disabled && (target === 'all' || u.pays === country)).length;
  }, [users, target, country, person]);
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return (users ?? []).filter((u) => u.pseudo.toLowerCase().includes(s) || u.email.toLowerCase().includes(s) || u.name.toLowerCase().includes(s)).slice(0, 6);
  }, [users, q]);

  const send = () => {
    if (!text.trim()) return Alert.alert('Notification vide', 'Choisis un modèle ou écris ton message.');
    if (target === 'country' && !country) return Alert.alert('Pays', 'Choisis un pays.');
    if (target === 'user' && !person) return Alert.alert('Destinataire', 'Choisis une personne.');
    const to = target === 'all' ? 'tous les utilisateurs' : target === 'country' ? `les utilisateurs (${country})` : `@${person?.pseudo || person?.email}`;
    Alert.alert('Envoyer la notification ?', `À ${to} — environ ${reach} personne${reach > 1 ? 's' : ''} avec les notifications activées.`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Envoyer',
        onPress: async () => {
          setBusy(true);
          try {
            const r = await sendPush({
              title: title.trim() || 'Zembo',
              text: text.trim(),
              uid: target === 'user' ? person?.uid : undefined,
              country: target === 'country' ? country : undefined,
            });
            Alert.alert('Notification envoyée', `Reçue par ${r.people} personne${r.people > 1 ? 's' : ''} (${r.phones} téléphone${r.phones > 1 ? 's' : ''}).`);
          } catch (e) {
            Alert.alert('Impossible', e instanceof Error ? e.message : 'Réessaie.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.sectionTitle}>Envoyer une notification</Text>
        <Text style={[styles.note, { marginTop: 0 }]}>Elle arrive sur l’écran du téléphone, même quand Zembo est fermé ou en arrière-plan.</Text>

        {/* modèles */}
        <Text style={styles.label}>MODÈLES</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {TEMPLATES.map((t) => (
            <Pressable
              key={t.label}
              onPress={() => {
                setTitle(t.title);
                setText(t.text);
              }}
              style={({ pressed }) => [styles.chip, pressed && { opacity: 0.7 }]}
            >
              <Text style={{ fontSize: 15 }}>{t.emoji}</Text>
              <Text style={styles.chipText}>{t.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* destinataires */}
        <Text style={styles.label}>DESTINATAIRES</Text>
        <View style={styles.seg}>
          {(
            [
              ['all', 'Tout le monde'],
              ['country', 'Un pays'],
              ['user', 'Une personne'],
            ] as const
          ).map(([id, l]) => (
            <Pressable key={id} onPress={() => setTarget(id)} style={[styles.segItem, target === id && styles.segOn]}>
              <Text style={[styles.segText, target === id && { color: colors.bg }]}>{l}</Text>
            </Pressable>
          ))}
        </View>
        {target === 'country' && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 10 }}>
            {countries.length === 0 && <Text style={styles.note}>Aucun pays renseigné pour l’instant.</Text>}
            {countries.map((c) => (
              <Pressable key={c} onPress={() => setCountry(c)} style={[styles.chip, country === c && styles.chipOn]}>
                <Text style={[styles.chipText, country === c && { color: colors.bg }]}>{c}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        {target === 'user' &&
          (person ? (
            <Pressable onPress={() => setPerson(null)} style={[styles.chip, styles.chipOn, { alignSelf: 'flex-start', marginTop: 10 }]}>
              <Text style={[styles.chipText, { color: colors.bg }]}>@{person.pseudo || person.email}</Text>
              <Ionicons name="close" size={14} color={colors.bg} />
            </Pressable>
          ) : (
            <>
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder="Chercher un pseudo, un nom, un email"
                placeholderTextColor={colors.textFaint}
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
                selectionColor={colors.gold}
              />
              {found.map((u) => (
                <Pressable key={u.uid} onPress={() => setPerson(u)} style={styles.user}>
                  <Text style={styles.userName}>{u.pseudo ? `@${u.pseudo}` : u.email}</Text>
                  {!u.push && <Text style={styles.userSub}>  notifications coupées</Text>}
                </Pressable>
              ))}
            </>
          ))}
        <Text style={styles.reach}>
          {users ? `${reach} personne${reach > 1 ? 's' : ''} recevr${reach > 1 ? 'ont' : 'a'} la notification` : 'Calcul des destinataires…'}
        </Text>

        {/* contenu */}
        <TextInput value={title} onChangeText={setTitle} placeholder="Titre" placeholderTextColor={colors.textFaint} style={styles.input} maxLength={80} selectionColor={colors.gold} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Texte de la notification"
          placeholderTextColor={colors.textFaint}
          style={[styles.input, { minHeight: 90, textAlignVertical: 'top' }]}
          multiline
          maxLength={300}
          selectionColor={colors.gold}
        />

        {/* aperçu, comme sur l'écran verrouillé */}
        <Text style={styles.label}>APERÇU</Text>
        <View style={styles.preview}>
          <View style={styles.previewIcon}>
            <Text style={{ color: colors.gold, fontWeight: '900', fontSize: 15 }}>Z</Text>
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.rowBetween}>
              <Text style={styles.previewApp}>ZEMBO</Text>
              <Text style={styles.previewTime}>maintenant</Text>
            </View>
            <Text style={styles.previewTitle} numberOfLines={1}>
              {title.trim() || 'Zembo'}
            </Text>
            <Text style={styles.previewText} numberOfLines={3}>
              {text.trim() || 'Le texte de ta notification apparaîtra ici.'}
            </Text>
          </View>
        </View>

        <Pressable onPress={send} disabled={busy} style={{ marginTop: 18 }}>
          <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
            {busy ? <ActivityIndicator color="#1D1405" /> : <Text style={styles.ctaText}>Envoyer la notification</Text>}
          </LinearGradient>
        </Pressable>

        {/* historique */}
        {history.length > 0 && (
          <>
            <Text style={[styles.label, { marginTop: 26 }]}>DERNIÈRES NOTIFICATIONS</Text>
            {history.map((h) => (
              <View key={h.id} style={styles.histRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.userName} numberOfLines={1}>
                    {h.title}
                  </Text>
                  <Text style={styles.userSub} numberOfLines={2}>
                    {h.text}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.userSub}>{date(h.at)}</Text>
                  <Text style={styles.badge}>{h.uid ? '1 personne' : h.country ? h.country : 'Tout le monde'}</Text>
                  <Text style={styles.userSub}>{h.people} reçue{h.people > 1 ? 's' : ''}</Text>
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── Message à tout le monde ──
function Messages() {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [push, setPush] = useState(true);
  const [busy, setBusy] = useState(false);
  const send = () => {
    if (!text.trim()) return Alert.alert('Message vide', 'Écris ton message.');
    Alert.alert('Envoyer à tous les utilisateurs ?', push ? 'Le message s’affichera dans l’app et en notification.' : 'Le message s’affichera dans l’app.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Envoyer',
        onPress: async () => {
          setBusy(true);
          const ok = await run({ action: 'broadcast', title: title.trim(), text: text.trim(), push }, 'Message envoyé à tout le monde.');
          setBusy(false);
          if (ok) {
            setTitle('');
            setText('');
          }
        },
      },
    ]);
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.sectionTitle}>Message à tous les utilisateurs</Text>
        <Text style={styles.note}>Il s’affiche dans l’app à la prochaine ouverture (une seule fois par personne). Tu peux aussi l’envoyer en notification.</Text>
        <TextInput value={title} onChangeText={setTitle} placeholder="Titre (ex. : Nouveauté sur Zembo 🎉)" placeholderTextColor={colors.textFaint} style={styles.input} maxLength={80} selectionColor={colors.gold} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Ton message…"
          placeholderTextColor={colors.textFaint}
          style={[styles.input, { minHeight: 120, textAlignVertical: 'top' }]}
          multiline
          maxLength={1000}
          selectionColor={colors.gold}
        />
        <View style={[styles.rowBetween, { marginTop: 14 }]}>
          <Text style={styles.switchLabel}>Aussi en notification push</Text>
          <Switch value={push} onValueChange={setPush} trackColor={{ true: colors.gold, false: colors.surface2 }} thumbColor="#fff" />
        </View>
        <Pressable onPress={send} disabled={busy} style={{ marginTop: 20 }}>
          <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
            {busy ? <ActivityIndicator color="#1D1405" /> : <Text style={styles.ctaText}>Envoyer à tout le monde</Text>}
          </LinearGradient>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── Aide : messages envoyés depuis « Aide et contact » ──
const TOPIC: Record<string, string> = {
  bug: '🐞 Problème technique',
  account: '👤 Compte',
  safety: '🛡 Sécurité',
  privacy: '🔒 Données personnelles',
  appeal: '⚖️ Contestation',
  delete: '🗑 Suppression de compte',
  idea: '💡 Suggestion',
  other: '💬 Autre',
};
type SupportMsg = { id: string; uid: string; pseudo: string; email: string; topic: string; text: string; platform: string; source: string; status: string; createdAt: number; /** la décision contestée depuis l'app */ sanctionId: string; sanctionText: string };

function Support({
  onUser,
  setSheet,
  setCompose,
}: {
  onUser: (u: { uid: string; pseudo: string }) => void;
  setSheet: (s: Sheet) => void;
  setCompose: (c: Compose) => void;
}) {
  const [items, setItems] = useState<SupportMsg[] | null>(null);
  const [showDone, setShowDone] = useState(false);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'support'), orderBy('createdAt', 'desc'), limit(150)),
        (snap) =>
          setItems(
            snap.docs.map((d) => {
              const x = d.data();
              return {
                id: d.id,
                uid: String(x.uid ?? ''),
                pseudo: String(x.pseudo ?? ''),
                email: String(x.email ?? ''),
                topic: String(x.topic ?? 'other'),
                text: String(x.text ?? ''),
                platform: String(x.platform ?? ''),
                source: String(x.source ?? 'app'),
                status: String(x.status ?? 'open'),
                createdAt: x.createdAt instanceof Timestamp ? x.createdAt.toMillis() : 0,
                sanctionId: String(x.sanctionId ?? ''),
                sanctionText: String(x.sanctionText ?? ''),
              };
            }),
          ),
        () => setItems([]),
      ),
    [],
  );
  const mark = (m: SupportMsg, status: string) => updateDoc(doc(db, 'support', m.id), { status, answeredAt: serverTimestamp() }).catch(() => {});
  const act = (m: SupportMsg) => {
    const who = m.pseudo ? `@${m.pseudo}` : 'cette personne';
    const web = m.source === 'web' || !m.uid;
    const mail = () =>
      void Linking.openURL(`mailto:${m.email}?subject=${encodeURIComponent('Zembo : réponse à ton message')}`).catch(() =>
        Alert.alert('Email', `Réponds à : ${m.email}`),
      );
    const removeAccount = () =>
      Alert.alert(`Supprimer le compte ${who} ?`, `Demande reçue par le site avec l’email ${m.email}. Le compte et toutes ses données seront supprimés définitivement.`, [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Supprimer',
          style: 'destructive',
          onPress: async () => {
            const ok = await run({ action: 'deleteAccount', uid: m.uid, email: m.email }, `Le compte ${who} est supprimé. Pense à le confirmer par email à ${m.email}.`);
            if (ok) await mark(m, 'done');
          },
        },
      ]);
    if (m.sanctionId) {
      const answer = (accept: boolean) => () =>
        setCompose({
          title: accept ? `Lever la sanction de ${who}` : `Maintenir la sanction de ${who}`,
          sub: accept ? 'La sanction est retirée tout de suite. La personne reçoit ta réponse.' : 'La sanction reste. La personne reçoit ta réponse.',
          placeholder: 'Ta réponse, ex. : Nous avons revu le live…',
          send: async (_t, text) => {
            const ok = await run({ action: 'appeal', uid: m.uid, sanctionId: m.sanctionId, accept, text }, accept ? 'La sanction est levée.' : 'La sanction est maintenue.');
            if (ok) await mark(m, 'answered');
            return ok;
          },
        });
      setSheet({
        title: `⚖️ Contestation · ${who}`,
        items: [
          ...(m.status === 'open'
            ? [
                { label: '✅ Accepter : lever la sanction', onPress: answer(true) },
                { label: '✋ Maintenir la sanction', danger: true, onPress: answer(false) },
              ]
            : []),
          { label: `👤 Agir sur ${who}…`, onPress: () => onUser({ uid: m.uid, pseudo: m.pseudo }) },
        ],
      });
      return;
    }
    if (web) {
      setSheet({
        title: `${TOPIC[m.topic] ?? m.topic} · ${m.email}`,
        items: [
          { label: '✉️ Répondre par email', onPress: mail },
          ...(m.topic === 'delete' && m.uid ? [{ label: `🗑 Supprimer le compte ${who}`, danger: true, onPress: () => setTimeout(removeAccount, 350) }] : []),
          ...(m.uid ? [{ label: `👤 Agir sur ${who}…`, onPress: () => setTimeout(() => onUser({ uid: m.uid, pseudo: m.pseudo }), 350) }] : []),
          ...(m.status === 'open' ? [{ label: '✓ Marquer comme traité', onPress: () => void mark(m, 'done') }] : []),
        ],
      });
      return;
    }
    setSheet({
      title: `${TOPIC[m.topic] ?? m.topic} · ${who}`,
      items: [
        {
          label: '✉️ Répondre dans l’app',
          onPress: () =>
            setTimeout(
              () =>
                setCompose({
                  title: `Répondre à ${who}`,
                  sub: 'La réponse s’affiche dans son app, avec une notification.',
                  placeholder: 'Bonjour, merci pour ton message…',
                  send: async (_t, text) => {
                    const ok = await run({ action: 'message', uid: m.uid, title: 'Réponse de l’équipe Zembo', text }, `Réponse envoyée à ${who}.`);
                    if (ok) await mark(m, 'answered');
                    return ok;
                  },
                }),
              350,
            ),
        },
        ...(m.status === 'open' ? [{ label: '✓ Marquer comme traité', onPress: () => void mark(m, 'done') }] : []),
        { label: `👤 Agir sur ${who}…`, onPress: () => setTimeout(() => onUser({ uid: m.uid, pseudo: m.pseudo }), 350) },
      ],
    });
  };
  if (!items) return <ActivityIndicator color={colors.gold} style={{ marginTop: 40 }} />;
  const shown = items.filter((m) => (showDone ? m.status !== 'open' : m.status === 'open'));
  return (
    <FlatList
      data={shown}
      keyExtractor={(m) => m.id}
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
      ListHeaderComponent={
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>{showDone ? 'Messages traités' : `${shown.length} à traiter`}</Text>
          <Pressable onPress={() => setShowDone((v) => !v)} hitSlop={8}>
            <Text style={styles.link}>{showDone ? 'Voir à traiter' : 'Voir traités'}</Text>
          </Pressable>
        </View>
      }
      ListEmptyComponent={<Text style={styles.empty}>{showDone ? 'Aucun message traité.' : 'Aucun message en attente 🎉'}</Text>}
      renderItem={({ item: m }) => (
        <Pressable onPress={() => act(m)} style={styles.report}>
          <View style={styles.rowBetween}>
            <Text style={styles.reportReason}>{TOPIC[m.topic] ?? m.topic}</Text>
            <Text style={styles.reportDate}>{date(m.createdAt)}</Text>
          </View>
          <Text style={styles.reportType}>
            @{m.pseudo || '—'}
            {m.email ? ` · ${m.email}` : ''}
          </Text>
          {!!m.sanctionText && <Text style={styles.details}>Décision contestée : {m.sanctionText}</Text>}
          <Text style={[styles.quote, { fontStyle: 'normal' }]}>{m.text}</Text>
          {m.source === 'web' && m.topic === 'delete' && !m.uid && <Text style={[styles.details, { color: '#F7A49B' }]}>Aucun compte avec ce pseudo.</Text>}
          <Text style={styles.details}>
            {m.platform}
            {m.status === 'answered' ? ' · ✓ répondu' : m.status === 'spam' ? ' · abus (trop de messages)' : ''}
          </Text>
          <Text style={styles.tapHint}>{m.source === 'web' ? 'Reçu par le site · toucher pour répondre par email' : 'Toucher pour répondre'}</Text>
        </Pressable>
      )}
    />
  );
}

// ── Filtre d'insultes : mots ajoutés par l'administration (en plus de la liste de base français / anglais) ──
function Filter() {
  const [words, setWords] = useState<string[] | null>(null);
  const [word, setWord] = useState('');
  const [trial, setTrial] = useState('');
  const ref = doc(db, 'config', 'moderation');
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'config', 'moderation'),
        (d) => setWords(((d.data()?.words as string[]) ?? []).slice().sort((a, b) => a.localeCompare(b))),
        () => setWords([]),
      ),
    [],
  );
  const add = () => {
    const w = word.trim().toLowerCase().slice(0, 40);
    if (w.length < 2) return;
    setWord('');
    setDoc(ref, { words: arrayUnion(w) }, { merge: true }).catch(() => Alert.alert('Impossible', 'Le mot n’a pas été ajouté. Réessaie.'));
  };
  const remove = (w: string) =>
    Alert.alert(`Retirer « ${w} » ?`, 'Ce mot ne sera plus masqué.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Retirer', style: 'destructive', onPress: () => void setDoc(ref, { words: arrayRemove(w) }, { merge: true }).catch(() => {}) },
    ]);
  const tested = trial.trim() ? scan(trial) : null;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.sectionTitle}>Filtre automatique des insultes</Text>
        <Text style={[styles.note, { marginTop: 0 }]}>
          Les insultes (français et anglais) sont masquées par •••• dans les commentaires, les chats de live, les légendes et les titres de live. Les
          pseudos et noms injurieux sont refusés à l’inscription. Après 3 messages filtrés en 24 h, la personne reçoit un avertissement automatique et un
          signalement arrive ici.
        </Text>

        <Text style={styles.label}>ESSAYER UNE PHRASE</Text>
        <TextInput value={trial} onChangeText={setTrial} placeholder="Écris une phrase pour voir ce que le filtre masque" placeholderTextColor={colors.textFaint} style={styles.input} selectionColor={colors.gold} />
        {tested && (
          <Text style={[styles.reach, !tested.hits && { color: colors.textDim }]}>
            {tested.hits ? `→ ${tested.text}` : '→ Rien à masquer'}
          </Text>
        )}

        <Text style={styles.label}>MOTS AJOUTÉS PAR ZEMBO</Text>
        <Text style={[styles.note, { marginTop: 0, marginBottom: 10 }]}>
          Ajoute les insultes locales (wolof, nouchi, lingala, bambara…). Un mot est masqué tel quel et au pluriel ; une expression (plusieurs mots) est
          masquée quand les mots se suivent.
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TextInput
            value={word}
            onChangeText={setWord}
            onSubmitEditing={add}
            placeholder="Mot ou expression"
            placeholderTextColor={colors.textFaint}
            style={[styles.input, { flex: 1, marginTop: 0 }]}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={40}
            selectionColor={colors.gold}
            returnKeyType="done"
          />
          <Pressable onPress={add} style={[styles.chip, styles.chipOn, { height: 46, paddingHorizontal: 18 }]}>
            <Text style={[styles.chipText, { color: '#1D1405' }]}>Ajouter</Text>
          </Pressable>
        </View>
        {words === null ? (
          <ActivityIndicator color={colors.gold} style={{ marginTop: 20 }} />
        ) : words.length === 0 ? (
          <Text style={[styles.note, { textAlign: 'center' }]}>Aucun mot ajouté pour l’instant.</Text>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
            {words.map((w) => (
              <Pressable key={w} onPress={() => remove(w)} style={[styles.chip, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
                <Text style={styles.chipText}>{w}</Text>
                <Ionicons name="close" size={14} color={colors.textDim} />
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── petites fenêtres ──
/** Toutes les décisions prises sur un compte, et ses contestations */
function HistorySheet({ of, onClose }: { of: { uid: string; who: string } | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!of} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.fill} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 12, maxHeight: '75%' }]}>
        <View style={styles.grabber} />
        <Text style={styles.sheetTitle}>Historique de {of?.who}</Text>
        {!!of && <History key={of.uid} uid={of.uid} />}
      </View>
    </Modal>
  );
}
function History({ uid }: { uid: string }) {
  const list = useSanctions(uid);
  if (!list) return <ActivityIndicator color={colors.gold} style={{ margin: 30 }} />;
  if (!list.length) return <Text style={styles.empty}>Aucune sanction sur ce compte.</Text>;
  return (
    <ScrollView contentContainerStyle={{ gap: 10, paddingVertical: 10 }}>
      {list.map((s) => (
        <View key={s.id} style={styles.report}>
          <View style={styles.rowBetween}>
            <Text style={styles.reportReason}>
              {SANCTION[s.kind].emoji} {SANCTION[s.kind].label}
            </Text>
            <Text style={styles.reportDate}>{dateHour(s.at)}</Text>
          </View>
          {!!s.reason && <Text style={styles.details}>{s.reason}</Text>}
          {!!s.until && <Text style={styles.details}>Jusqu’au {dateHour(s.until)}</Text>}
          {s.auto && <Text style={styles.details}>Filtre automatique</Text>}
          {!!s.appeal && (
            <Text style={styles.quote}>
              ⚖️ « {s.appeal.text} » · {s.appeal.status === 'open' ? 'à examiner' : s.appeal.status === 'accepted' ? 'acceptée' : 'maintenue'}
            </Text>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

function ActionSheet({ sheet, onClose }: { sheet: Sheet; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!sheet} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.fill} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.grabber} />
        <Text style={styles.sheetTitle}>{sheet?.title}</Text>
        {sheet?.items.map((i) => (
          <Pressable
            key={i.label}
            style={styles.sheetRow}
            onPress={() => {
              onClose();
              setTimeout(i.onPress, 350);
            }}
          >
            <Text style={[styles.sheetText, i.danger && { color: '#F7A49B' }]}>{i.label}</Text>
          </Pressable>
        ))}
        {!sheet?.items.length && <Text style={styles.empty}>Rien à faire ici.</Text>}
      </View>
    </Modal>
  );
}

function ComposeSheet({ compose, onClose }: { compose: Compose; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [shownFor, setShownFor] = useState<Compose>(null);
  if (compose !== shownFor) {
    setShownFor(compose);
    setTitle('');
    setText('');
  }
  const send = async () => {
    if (!compose) return;
    setBusy(true);
    const ok = await compose.send(title.trim(), text.trim());
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal visible={!!compose} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <Pressable style={styles.fill} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.grabber} />
          <Text style={styles.sheetTitle}>{compose?.title}</Text>
          {!!compose?.sub && <Text style={styles.note}>{compose.sub}</Text>}
          {compose?.withTitle && (
            <TextInput value={title} onChangeText={setTitle} placeholder="Titre (facultatif)" placeholderTextColor={colors.textFaint} style={styles.input} maxLength={80} selectionColor={colors.gold} />
          )}
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={compose?.placeholder}
            placeholderTextColor={colors.textFaint}
            style={[styles.input, { minHeight: 100, textAlignVertical: 'top' }]}
            multiline
            maxLength={1000}
            selectionColor={colors.gold}
          />
          <Pressable onPress={send} disabled={busy} style={{ marginTop: 14 }}>
            <LinearGradient colors={goldGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cta}>
              {busy ? <ActivityIndicator color="#1D1405" /> : <Text style={styles.ctaText}>Envoyer</Text>}
            </LinearGradient>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B0805' },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8 },
  close: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: colors.gold, fontSize: 18, fontWeight: '900', textAlign: 'center', letterSpacing: 0.5 },
  tabs: { paddingHorizontal: 14, gap: 8, paddingBottom: 10 },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.4)',
  },
  tabOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  tabText: { color: colors.goldLight, fontSize: 13, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  card: {
    width: '48%',
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.18)',
  },
  cardNum: { color: colors.text, fontSize: 26, fontWeight: '900', marginTop: 8 },
  cardLabel: { color: colors.textDim, fontSize: 12, fontWeight: '700', marginTop: 2 },
  note: { color: colors.textDim, fontSize: 12.5, lineHeight: 18, marginTop: 14 },
  error: { color: '#F7A49B', fontSize: 13, textAlign: 'center', margin: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginBottom: 10 },
  link: { color: colors.goldLight, fontSize: 13, fontWeight: '800', marginBottom: 10 },
  empty: { color: colors.textDim, fontSize: 14, textAlign: 'center', marginTop: 30 },
  report: {
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(240,113,103,0.25)',
    marginBottom: 10,
  },
  urgent: { borderColor: '#F07167', borderWidth: 2, backgroundColor: 'rgba(240,113,103,0.12)' },
  reportReason: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  reportDate: { color: colors.textFaint, fontSize: 12 },
  reportType: { color: colors.goldLight, fontSize: 12.5, fontWeight: '700', marginTop: 4 },
  quote: { color: colors.text, fontSize: 13.5, marginTop: 8, fontStyle: 'italic' },
  details: { color: colors.textDim, fontSize: 12.5, marginTop: 6 },
  tapHint: { color: colors.textFaint, fontSize: 11, marginTop: 8 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 12,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 14.5 },
  user: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.goldLight, fontWeight: '900', fontSize: 16 },
  userName: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  userSub: { color: colors.textDim, fontSize: 12, fontWeight: '500', marginTop: 1 },
  badge: { color: colors.goldLight, fontSize: 11, fontWeight: '800' },
  badgeRed: { color: '#F7A49B' },
  input: {
    marginTop: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.25)',
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 14.5,
  },
  switchLabel: { color: colors.text, fontSize: 14, fontWeight: '700' },
  label: { color: colors.textDim, fontSize: 11, fontWeight: '900', letterSpacing: 1, marginTop: 18, marginBottom: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.3)',
  },
  chipOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  seg: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: 14, backgroundColor: colors.surface },
  segItem: { flex: 1, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: colors.gold },
  segText: { color: colors.textDim, fontSize: 13, fontWeight: '800' },
  reach: { color: colors.goldLight, fontSize: 13, fontWeight: '800', marginTop: 12 },
  preview: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  previewIcon: { width: 38, height: 38, borderRadius: 9, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.gold },
  previewApp: { color: colors.textDim, fontSize: 11.5, fontWeight: '700' },
  previewTime: { color: colors.textFaint, fontSize: 11 },
  previewTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 2 },
  previewText: { color: colors.text, fontSize: 13.5, marginTop: 1, lineHeight: 18 },
  histRow: { flexDirection: 'row', gap: 10, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  cta: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#1D1405', fontSize: 15.5, fontWeight: '900' },
  fill: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 18 },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.textFaint, marginTop: 8, marginBottom: 8 },
  sheetTitle: { color: colors.gold, fontSize: 15, fontWeight: '900', marginVertical: 8 },
  sheetRow: { paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  sheetText: { color: colors.text, fontSize: 15, fontWeight: '700' },
});
