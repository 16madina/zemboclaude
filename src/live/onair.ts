import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { useHidden } from '../lib/safety';
import { addDoc, collection, deleteDoc, doc, getDoc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where, Timestamp } from './db';
import { auth, db } from '../lib/firebase';
import { filterText, hasLink, prepare } from '../lib/moderation';
import { silenceText } from './chatText';
import { useGhost } from './essai/ghost';
import { useGone } from './commentState';
import { mySlow } from './mod/data';
import { waitLeft } from './mod/words';
import { watchLiveList } from './liveList';
import { onMediaBack } from './reconnect';

// Lives en cours, visibles sur l'accueil.
// - onAir/{salle} : le live (format, titre, hôte), tenu par l'hôte tant que son live est ouvert ;
// - onAir/{salle}/chat : les messages du chat, en temps réel ;
// - onAir/{salle}/viewers/{uid} : qui regarde (le serveur compte les spectateurs).
// L'hôte « signe » toutes les 30 s : un live qui ne signe plus depuis 90 s n'est plus montré
// (téléphone éteint, app fermée de force…).

export type LiveFormat = 'table' | 'slam' | 'openmic' | 'lettres' | 'motdor' | 'champions' | 'karaoke' | 'live';

export const FORMAT_LABEL: Record<LiveFormat, string> = {
  table: 'Zembo Table',
  slam: 'Mic d’Or Thérapie',
  openmic: 'Micro Ouvert',
  lettres: 'Lettres d’Or',
  motdor: 'Mot d’Or',
  champions: 'Le Défi des Champions',
  karaoke: 'Karaoké Live',
  live: 'Live',
};

/** Le nom du format à l'écran (« Live audio » pour un salon audio) */
export const labelOf = (l: { format: LiveFormat; mode?: 'video' | 'audio' }) => (l.mode === 'audio' ? 'Live audio' : FORMAT_LABEL[l.format]);

/** Qui peut écrire dans le chat d'un live */
export type CommentsMode = 'all' | 'followers' | 'none';
/** Qui peut regarder un live : tout le monde, ou seulement les abonnés de l'hôte */
export type AudienceMode = 'all' | 'followers';
/** Ce que l'hôte remplit avant de lancer un Talk Show (titre, description, commentaires, règles) */
export type TalkConfig = {
  title: string;
  description: string;
  comments: CommentsMode;
  rules: string;
  /** Mic d'Or Thérapie : l'hôte passe en premier, avec son genre, sa durée, sa musique et son texte */
  passage?: { kind: string; duration: 1 | 3; mood: string; sound: string | null; soundUrl: string | null; lyrics: string | null };
};
export const DEFAULT_RULES = 'Respect • Pas de jugement • Bonne vibe uniquement ! ✨';

export type OnAirLive = {
  room: string;
  uid: string;
  format: LiveFormat;
  title: string;
  pseudo: string;
  name: string;
  viewers: number;
  startedAt: number;
  aliveAt: number;
  description: string;
  rules: string;
  comments: CommentsMode;
  audience: AudienceMode;
  /** sujet choisi par l'hôte (live normal) */
  category: string;
  /** salon audio : pas de caméra (live normal) */
  mode: 'video' | 'audio';
  /** live à deux : l'autre créateur (écrit par le serveur) ; `hush` : son coupé dans ce live */
  duo?: { uid: string; pseudo: string; since: number; hush: boolean } | null;
  /** déjà en live à deux */
  busy?: boolean;
  /** live d'exemple (fictif) : montre à quoi ressemblera l'accueil, ouvre la démonstration */
  demo?: boolean;
  /** photo de couverture choisie par l'hôte (lien), ou illustration d'un live d'exemple */
  cover?: string | number;
  /** photo de l'hôte (exemples) */
  face?: number | string;
};

/** `reply` : le commentaire auquel la personne répond */
export type LiveReply = { id: string; uid: string; pseudo: string; text: string };
export type LiveChatMsg = { id: string; uid: string; pseudo: string; text: string; at: number; reply?: LiveReply };

const BEAT = 15_000;
const STALE = 90_000;
/** Sans signe de l'hôte depuis ce temps : « l'hôte a perdu la connexion, on l'attend » */
export const HOST_WAIT_MS = 45_000;
/** Sans signe de l'hôte depuis ce temps : le live est terminé pour tout le monde */
export const HOST_GONE_MS = 180_000;

/**
 * Depuis combien de temps l'hôte ne donne plus signe de vie (en ms), vu de mon téléphone.
 * On mesure avec l'heure de MON téléphone le moment où son signal (toutes les 15 s) arrive, pour ne pas
 * dépendre d'une horloge mal réglée. Être éliminé ou descendu de scène ne compte pas : seul le téléphone compte.
 * pulse : un autre signe de vie de l'hôte (sa vidéo arrive, sa partie avance) : chaque changement remet le compteur à zéro,
 * pour ne jamais dire « l'hôte a perdu la connexion » alors qu'on le voit jouer.
 */
export function useHostSilence(live: OnAirLive | null | undefined, pulse?: number) {
  const last = useRef({ beat: 0, at: Date.now() });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (live && live.aliveAt !== last.current.beat) last.current = { beat: live.aliveAt, at: Date.now() };
  }, [live]);
  useEffect(() => {
    if (pulse) last.current = { ...last.current, at: Date.now() };
  }, [pulse]);
  if (!live) return 0;
  return Math.max(0, now - last.current.at);
}

/** Nom de la salle d'un live : format + identifiant de l'hôte (ex. table-abc123) */
export const roomOf = (format: LiveFormat, uid: string) => `${format}-${uid}`;

const ms = (t: unknown) => (t instanceof Timestamp ? t.toMillis() : 0);

const COVER_HOST = 'https://firebasestorage.googleapis.com/v0/b/zembo-claude.firebasestorage.app/o/avatars%2F';
function toLive(room: string, d: Record<string, unknown>): OnAirLive {
  const duo = d.duo as { uid?: unknown; pseudo?: unknown; since?: unknown; hush?: unknown } | undefined;
  return {
    room,
    uid: String(d.uid ?? ''),
    format: (d.format as LiveFormat) ?? 'table',
    title: String(d.title ?? ''),
    pseudo: String(d.pseudo ?? ''),
    name: String(d.name ?? d.pseudo ?? ''),
    viewers: Math.max(0, Number(d.viewers ?? 0)),
    description: String(d.description ?? ''),
    rules: String(d.rules ?? ''),
    comments: d.comments === 'followers' || d.comments === 'none' ? d.comments : 'all',
    audience: d.audience === 'followers' ? 'followers' : 'all',
    category: String(d.category ?? ''),
    mode: d.mode === 'audio' ? 'audio' : 'video',
    duo: duo?.uid ? { uid: String(duo.uid), pseudo: String(duo.pseudo || 'Créateur'), since: Number(duo.since) || 0, hush: duo.hush === true } : null,
    busy: d.busy === true || !!duo?.uid,
    // seulement une image envoyée dans Zembo
    cover: typeof d.cover === 'string' && d.cover.startsWith(COVER_HOST) ? d.cover : undefined,
    startedAt: ms(d.startedAt),
    // date du serveur pas encore arrivée : c'est tout frais ; liste du serveur (pas de date) : 0, il fait lui-même le tri
    aliveAt: 'aliveAt' in d ? ms(d.aliveAt) || Date.now() : 0,
  };
}

/** Les lives en cours (les plus récents d'abord), en temps réel */
export function useOnAirLives() {
  const [lives, setLives] = useState<OnAirLive[]>([]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    // une seule écoute pour toute l'app (accueil, Découvrir, messages, profils)
    return watchLiveList<OnAirLive>(
      {
        // la liste tenue par le serveur : un seul document, relu seulement quand un live commence, finit ou change
        feed: (next, fail) =>
          onSnapshot(
            doc(db, 'feeds', 'lives'),
            (s) => {
              // hors connexion, « absent » veut seulement dire « pas encore lu »
              if (!s.exists()) return s.metadata.fromCache ? undefined : fail();
              const rows = (s.data().lives ?? []) as Record<string, unknown>[];
              // le serveur retire lui-même les lives sans hôte : ceux de la liste sont en direct
              next(rows.map((d) => toLive(String(d.room), { ...d, startedAt: Timestamp.fromMillis(Number(d.startedAt) || Date.now()) })));
            },
            fail,
          ),
        // ancien chemin, si la liste n'existe pas encore sur le serveur
        direct: (next) =>
          onSnapshot(
            query(collection(db, 'onAir'), where('aliveAt', '>', Timestamp.fromMillis(Date.now() - 6 * 3600_000)), orderBy('aliveAt', 'desc'), limit(30)),
            (snap) => next(snap.docs.map((s) => toLive(s.id, s.data()))),
            () => {},
          ),
      },
      setLives,
    );
  }, []);
  // on revérifie régulièrement les lives qui ne donnent plus signe de vie
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  // les lives des comptes bloqués (dans un sens ou dans l'autre) n'apparaissent pas
  const hidden = useHidden();
  return useMemo(() => lives.filter((l) => (!l.aliveAt || now - l.aliveAt < STALE) && !hidden.has(l.uid)).sort((a, b) => b.startedAt - a.startedAt), [lives, now, hidden]);
}

/** Un live précis, en temps réel (null quand il est terminé, undefined tant qu'on ne sait pas) */
export function useOnAirLive(room: string | null) {
  const [live, setLive] = useState<OnAirLive | null | undefined>(undefined);
  useEffect(() => {
    if (!room) return;
    setLive(undefined);
    return onSnapshot(
      doc(db, 'onAir', room),
      (s) => setLive(s.exists() ? toLive(s.id, s.data()) : null),
      () => setLive(null),
    );
  }, [room]);
  return live;
}

/** Les derniers messages du chat d'un live, en temps réel */
export function useLiveChatFeed(room: string | null, max = 40) {
  const [msgs, setMsgs] = useState<LiveChatMsg[]>([]);
  useEffect(() => {
    if (!room) return setMsgs([]);
    // une écoute refusée ou coupée s'arrête pour de bon : on la relance (3 s, 6 s, 12 s… 1 min au plus)
    let stop = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const open = () => {
      stop = onSnapshot(
        query(collection(db, 'onAir', room, 'chat'), orderBy('createdAt', 'desc'), limit(max)),
        (snap) =>
          setMsgs(
            snap.docs
              .map((s) => {
                const d = s.data();
                return { id: s.id, uid: d.uid, pseudo: d.pseudo, text: d.text, at: ms(d.createdAt) || Date.now(), ...(d.reply ? { reply: d.reply as LiveReply } : {}) };
              })
              .reverse(),
          ),
        () => {
          if (tries < 8) timer = setTimeout(open, Math.min(60_000, 3000 * 2 ** tries++));
        },
      );
    };
    open();
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [room, max]);
  // les messages des comptes bloqués sont masqués
  const hidden = useHidden();
  return useMemo(() => (hidden.size ? msgs.filter((m) => !hidden.has(m.uid) && !hidden.has(m.reply?.uid ?? '')) : msgs), [msgs, hidden]);
}

/** L'heure de mon dernier message, par live (mode lent) */
const lastSent = new Map<string, number>();
/** Envoie un message dans le chat d'un live */
export async function sendLiveMessage(room: string, pseudo: string, text: string, reply?: LiveReply) {
  const uid = auth.currentUser?.uid;
  // insultes masquées avant l'envoi
  const { text: t, filtered } = prepare(text.trim().slice(0, 200));
  if (!uid || !t) return;
  const host = room.split('-')[1] === uid;
  if (!host && hasLink(t)) return Alert.alert('Pas de lien ici', 'Les liens ne sont pas autorisés dans les commentaires d’un live, pour protéger tout le monde des arnaques.');
  // mode lent : le serveur refuse un message trop rapproché, on le dit avant
  const left = waitLeft(lastSent.get(room) ?? 0, mySlow(room), Date.now());
  if (left) return Alert.alert('Mode lent', `Attends encore ${left} seconde${left > 1 ? 's' : ''} avant d’écrire de nouveau.`);
  lastSent.set(room, Date.now());
  await addDoc(collection(db, 'onAir', room, 'chat'), { uid, pseudo, text: t, ...(filtered ? { filtered } : {}), ...(reply ? { reply } : {}), createdAt: serverTimestamp() }).catch(async (e: { code?: string }) => {
    if (e.code !== 'permission-denied' || !(await explainRefusal(room, uid))) throw e;
  });
}
/** Pourquoi mon message est refusé : sourdine ou commentaires fermés. Faux si la raison est ailleurs */
async function explainRefusal(room: string, uid: string) {
  const [quiet, air] = await Promise.all([getDoc(doc(db, 'lives', room, 'silenced', uid)), getDoc(doc(db, 'onAir', room))]).catch(() => [null, null]);
  const until = ms(quiet?.data()?.until);
  if (until > Date.now()) Alert.alert('Tu es en sourdine', `Tu peux regarder le live, mais pas écrire ${silenceText(until)}.`);
  else if (air?.data()?.comments === 'none') Alert.alert('Commentaires fermés', 'L’hôte a fermé les commentaires de ce live.');
  else if (air?.data()?.comments === 'followers') Alert.alert('Commentaires réservés', 'Seuls les abonnés de l’hôte peuvent commenter ce live.');
  else return false;
  return true;
}

/** Jusqu'à quand la modération m'interdit de lancer un live ; 0 si je peux */
export async function liveBlockedUntil() {
  const uid = auth.currentUser?.uid;
  const s = uid ? await getDoc(doc(db, 'sanctions', uid)).catch(() => null) : null;
  const until = ms(s?.data()?.liveBlockedUntil);
  return until > Date.now() ? until : 0;
}
export const blockedText = (until: number) =>
  `La modération Zembo a suspendu tes lives jusqu’au ${new Date(until).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. Tu peux voir le motif et contester dans Paramètres → Statut de mon compte.`;

/** L'hôte change, pendant le live, qui peut commenter (tout le monde, ses abonnés, personne) */
export async function setLiveComments(room: string, comments: CommentsMode) {
  await updateDoc(doc(db, 'onAir', room), { comments });
}

/** Le live que je regarde en ce moment (le bandeau « tu es accepté » ne s'affiche pas dans ce live même) */
export const watchingNow = { room: '' };

/** Je regarde ce live : je compte parmi les spectateurs tant que l'écran est ouvert */
export function useWatching(room: string | null) {
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!room || !uid) return;
    const ref = doc(db, 'onAir', room, 'viewers', uid);
    // déjà compté : le serveur refuse, sans effet. Après une coupure ou un retour dans l'app, on se signale de nouveau
    // (le serveur retire ceux qui ont disparu de la salle vidéo)
    const here = () => void setDoc(ref, { createdAt: serverTimestamp() }).catch(() => {});
    here();
    watchingNow.room = room;
    const app = AppState.addEventListener('change', (s) => s === 'active' && here());
    const back = onMediaBack(here);
    return () => {
      app.remove();
      back();
      if (watchingNow.room === room) watchingNow.room = '';
      void deleteDoc(ref).catch(() => {});
    };
  }, [room]);
}

/**
 * Côté hôte : met le live sur l'accueil tant que `active` est vrai, puis l'en retire.
 * Les messages des spectateurs arrivent par `onMessage` (une seule fois chacun), pour les
 * mêler au chat de l'écran du live ; `send` envoie le message de l'hôte à tous.
 */
export function useHostOnAir(
  format: LiveFormat,
  opts: {
    active: boolean;
    /** reprise après une coupure : le live est encore à l'antenne, on garde son heure de début */
    resume?: boolean;
    title: string;
    pseudo?: string;
    name?: string;
    onMessage?: (m: LiveChatMsg) => void;
    /** commentaires effacés (par l'hôte) : à retirer de la copie de l'écran */
    onGone?: (ids: string[]) => void;
    /** Talk Show : ce que l'hôte a rempli avant de lancer */
    config?: Omit<TalkConfig, 'title'> & { audience?: AudienceMode; category?: string; mode?: 'video' | 'audio'; cover?: string };
  },
) {
  const ghost = useGhost();
  const uid = ghost?.uid ?? auth.currentUser?.uid ?? null;
  const room = opts.active && uid ? roomOf(format, uid) : null;
  const live = useOnAirLive(room);
  const titleRef = useRef(opts.title);
  titleRef.current = opts.title;
  const configRef = useRef(opts.config);
  configRef.current = opts.config;
  const resumeRef = useRef(opts.resume);
  resumeRef.current = opts.resume;

  // la modération Zembo a arrêté ce live, ou il n'a pas le droit de commencer : l'écran du live se ferme
  const [stopped, setStopped] = useState(false);
  // mise à l'antenne, signe de vie toutes les 15 s, retrait à la fermeture
  useEffect(() => {
    if (!room || !uid) return;
    const ref = doc(db, 'onAir', room);
    const c = configRef.current;
    const resumed = !!resumeRef.current;
    setDoc(ref, {
      uid,
      format,
      title: filterText((titleRef.current || FORMAT_LABEL[format]).slice(0, 80)),
      ...(c
        ? {
            description: filterText(c.description.trim().slice(0, 300)),
            rules: filterText((c.rules.trim() || DEFAULT_RULES).slice(0, 200)),
            comments: c.comments,
            ...(c.audience ? { audience: c.audience } : {}),
            ...(c.category ? { category: c.category.slice(0, 40) } : {}),
            ...(c.cover ? { cover: c.cover } : {}),
            ...(c.mode === 'audio' ? { mode: 'audio' } : {}),
          }
        : {}),
      pseudo: opts.pseudo ?? '',
      name: (opts.name || opts.pseudo || '').slice(0, 40),
      ...(resumed ? {} : { startedAt: serverTimestamp() }),
      aliveAt: serverTimestamp(),
    }, { merge: resumed }).catch(async (e: { code?: string }) => {
      if (e.code !== 'permission-denied') return;
      // la modération a suspendu mes lives, ou mon compte n'est pas en règle : on ne laisse pas croire qu'on est en direct
      setStopped(true);
      const until = await liveBlockedUntil();
      Alert.alert('Live impossible', until ? blockedText(until) : 'Ton live n’a pas pu démarrer. Vérifie ton compte dans Paramètres → Statut de mon compte.');
    });
    const t = setInterval(() => updateDoc(ref, { aliveAt: serverTimestamp() }).catch(() => {}), BEAT);
    return () => {
      clearInterval(t);
      void deleteDoc(ref).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room]);

  // le titre peut changer pendant le live
  useEffect(() => {
    if (!room || !opts.title) return;
    updateDoc(doc(db, 'onAir', room), { title: filterText(opts.title.slice(0, 80)) }).catch(() => {});
  }, [room, opts.title]);

  // messages des spectateurs (pas les miens : l'écran du live les affiche déjà)
  const msgs = useLiveChatFeed(room, 20);
  const seen = useRef(new Set<string>());
  const started = useRef(0);
  useEffect(() => {
    if (room) started.current = Date.now();
    seen.current = new Set();
  }, [room]);
  useGone(msgs, (ids) => opts.onGone?.(ids));
  const onMessage = useRef(opts.onMessage);
  onMessage.current = opts.onMessage;
  useEffect(() => {
    for (const m of msgs) {
      if (seen.current.has(m.id)) continue;
      seen.current.add(m.id);
      if (m.uid !== uid && m.at >= started.current - 5000) onMessage.current?.(m);
    }
  }, [msgs, uid]);

  const send = (text: string, reply?: LiveReply) => {
    if (room) void sendLiveMessage(room, opts.pseudo ?? '', text, reply).catch(() => {});
  };

  // la modération Zembo a arrêté ce live : l'écran du live se ferme (voir `stopped`)
  useEffect(() => {
    if (!room) return;
    const since = Date.now() - 5000;
    let told = false;
    return onSnapshot(
      doc(db, 'lives', room),
      (s) => {
        const t = s.data()?.stopped;
        const at = t instanceof Timestamp ? t.toMillis() : 0;
        if (at > since && !told) {
          told = true;
          setStopped(true);
          Alert.alert('Live arrêté', 'La modération Zembo a arrêté ton live, car il ne respecte pas les règles de la communauté.');
        }
      },
      () => {},
    );
  }, [room]);

  // mon live a été retiré pendant mon absence (plus de 3 min sans connexion) : il est terminé
  const had = useRef(false);
  if (live) had.current = true;
  if (!room) had.current = false;
  const lost = had.current && live === null;

  return { room, viewers: live?.viewers ?? 0, send, stopped, lost };
}
