import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  KeyboardAvoidingView,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { hx, useQuiet } from '../live/quiet';
import { useSfx } from './sfx';
import { padBottom } from '../lib/keyboard';
import { useGone } from '../live/commentState';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goldGradient } from '../theme';
import { FadeIn, LiveChat, LiveSlide, Sheet, Toast, faceOf, tap, useFloaters, useLiveChat, useToast, type Gift } from '../talk/LiveKit';
import { DEENA_PHOTO } from '../table/data';
import { findPerson } from './botFaces';
import { useSession } from '../lib/session';
import { auth, db } from '../lib/firebase';
import { doc as fsDoc, getDoc } from '../live/db';
import { CameraFeed, CameraPreview, mediaAvailable, useLiveMedia } from '../live/media';
import { filterText } from '../lib/moderation';
import { HOST_GONE_MS, HOST_WAIT_MS, sendLiveMessage, useHostOnAir, useHostSilence, useLiveChatFeed, useOnAirLive, useWatching, type OnAirLive } from '../live/onair';
import { recapRows, useLiveRecap } from '../live/LiveSummary';
import { UserProfile, type ProfileTarget } from '../post/UserProfile';
import { useStage } from '../live/stage';
import { isWord } from './engine';
import { mapKeys, publishGame, sendMove, toLocal, toShared, useGameState, useMoves } from './gameSync';
import { Backdrop } from './LettresDor';
import { GuestPrepare, useGuestReady } from '../live/GuestPrepare';
import { useGhost } from '../live/essai/ghost';
import { CROWD, fakePhoto, isFake } from '../live/essai/people';
import { useEssai } from '../live/essai/mode';
import { PlayerSheet } from './PlayerSheet';
import { fillSeats, realFirst } from './seats';
import { hourText } from '../live/mod/words';
import { GameThrowLayer, ThrowPicker, useGameThrows } from './GameThrows';
import { BarButton, quoted, useLiveDock } from '../live/LiveDock';
import { LiveReport, type LiveOver } from '../live/LiveReport';
import { AwayBadge, awayEndsFromShare, awayEndsLocal, awayForShare, forgetSeat, useAbsences, useAwaySignal } from './presence';
import { throwImage } from '../table/ThrowFx';
import { BOTS, LEVEL_INFO } from './bots';
import { ModeTabs, SeatPlanner, useSendSeatInvites, type PlayMode, type SeatPick } from './GameSetup';
import { Avatar, usePublicProfile } from '../lib/profiles';
import {
  LEVELS,
  MAX_TRIES,
  LEVEL_LABEL,
  botFindChance,
  botGuess,
  checkGuess,
  givenCount,
  knownLetters,
  markGuess,
  pickWords,
  pool,
  turnTime,
  wordPoints,
  type Level,
  type Mark,
  type Row,
} from './motdorEngine';

// « Mot d'Or Zembo » : le jeu du mot à trouver en live.
//
// - 4 joueurs sur scène, qui jouent chacun leur tour sur la grille commune.
// - Chaque joueur a son propre mot (même longueur), 6 essais, un chrono.
// - Première lettre donnée (les deux premières pour 9 lettres). Vert = bien placée, jaune = mal placée, gris = absente.
// - 6 niveaux : 4, 5, 6, 7, 8 puis 9 lettres. Ceux qui trouvent passent, les autres descendent.
//   Un seul trouve : il est champion. Personne : on rejoue le niveau (2 reprises au plus), puis départage.
// - Le champion reste sur scène, 3 joueurs de la liste d'attente montent (sur invitation de l'hôte).
//
// Ici : toi (l'hôte) + des joueurs simulés. Le serveur (mots secrets, chrono, scores) viendra avec la synchronisation.

const GOLD = '#F3D27A';
const GOLD2 = '#E9B949';
const INK = '#1D1405';
const NAVY = 'rgba(14,16,52,0.9)';
const PURPLE = '#8B5CF6';
const GREEN = '#22B24C';
const YELLOW = '#F4B400';
const GREY = '#5C5A6B';
const RED = '#FF5A6E';
const FLIP = 350; // délai entre deux cases qui se retournent (ms), comme une note toutes les 0,35 s

/** real : vraie personne (uid Zembo) ; bot : joueur simulé qui complète la scène d'un vrai live */
type P = { id: string; name: string; photo: number | string; me?: boolean; skill: number; about?: string; real?: boolean; bot?: boolean };
/** training = Solo ; duo = face-à-face ; amis = Entre amis (jusqu'à 4, en boucle) ; live = Tournoi ouvert à tous */
type Mode = 'live' | 'training' | 'duo' | 'amis';
type Res = { found: boolean; tries: number; time: number; greens: number; points: number };
/** lobby = formulaire de départ ; room = salle d'attente du vrai live (les joueurs s'assoient) */
type Phase = 'lobby' | 'room' | 'intro' | 'turn' | 'turnEnd' | 'levelEnd' | 'champion';
type Summary = { qualified: string[]; eliminated: string[]; note: string; title: string };
type QItem = { p: P; status: 'waiting' | 'invited' | 'accepted' | 'declined' };

const ME: P = { id: 'me', name: 'Toi', photo: DEENA_PHOTO, me: true, skill: 0.9 };
const person = (id: string, name: string, skill: number, face = name): P => {
  const w = findPerson(id);
  return { id, name, photo: w?.photo ?? faceOf(face, 300), skill };
};
const viewer = (name: string, k: number): P => ({ id: `q${k}-${name}`, name, photo: faceOf(name, 300), skill: 0.82 + (k % 4) * 0.04 });
/** à une place du live : une vraie personne, ou quelqu'un du public fictif d'une répétition */
const seated = (p: P) => !!p.real || isFake(p.id);
/** un joueur virtuel : il complète, et cède sa place à une vraie personne entre deux parties */
const isIA = (p: P) => !!p.bot && !isFake(p.id);
const nameOf = (p?: P) => (p ? (p.me ? 'Toi' : p.bot && !isFake(p.id) ? `${p.name} · IA` : p.name) : '');
/** Entraînement : 3 adversaires tirés parmi les 4 du niveau */
const pickTrio = (level: Level): P[] =>
  [...BOTS[level]]
    .sort(() => Math.random() - 0.5)
    .slice(0, 3)
    .map((b) => ({ id: b.id, name: b.name, photo: b.photo, skill: b.skill, about: b.about }));
/** Les joueurs IA que l'hôte peut faire monter depuis les demandes (ils ne montent jamais tout seuls) */
const IA_POOL: P[] = Object.values(BOTS)
  .flat()
  .filter((b, i, all) => all.findIndex((x) => x.id === b.id) === i)
  .slice(0, 8)
  .map((b) => ({ id: b.id, name: b.name, photo: b.photo, skill: b.skill, about: b.about, bot: true }));
const QUEUE0 = ['Fatou', 'Idriss', 'Nadia', 'Malik', 'Mariam', 'Yann', 'Chloé', 'Samir'];
const LATER = ['Bintou', 'Jordan', 'Leïla', 'Djamal', 'Noura', 'Karim', 'Emma', 'Alex', 'Sophie', 'Kader'];

const CHAT0: [string, string][] = [
  ['Fatou', 'Allez Moussa ! 🔥'],
  ['Yann', 'Trop hâte de voir la grille 😍'],
  ['Chloé', 'Quel sera le premier mot ? 🤔'],
];
const AUTO: [string, string][] = [
  ['Nadia', 'Commence par les voyelles !'],
  ['Samir', 'Il y a un E, c’est sûr 😏'],
  ['Mariam', 'Mot d’Or, j’adore ce format 👑'],
  ['Yann', 'Le chrono stresse 😅'],
  ['Chloé', 'Bien joué !! 👏'],
  ['Malik', 'Les 9 lettres vont être chaudes'],
  ['Idriss', 'Allez Aïcha ! 💪'],
];
const GIFTS: Gift[] = [
  { name: 'Rose', emoji: '🌹', cost: 5 },
  { name: 'Cœur', emoji: '💖', cost: 10 },
  { name: 'Lettre d’or', emoji: '🅰️', cost: 20 },
  { name: 'Étoile', emoji: '⭐', cost: 25 },
  { name: 'Trophée', emoji: '🏆', cost: 50 },
  { name: 'Couronne', emoji: '👑', cost: 99 },
];
const KEYS = ['AZERTYUIOP', 'QSDFGHJKLM', 'WXCVBN'];

/** Ce que l'hôte publie pour les joueurs et les spectateurs (jamais les mots secrets) */
type SharedP = { id: string; name: string; photo: string | null; real: boolean; bot: boolean; skill: number };
type MotSnap = {
  phase: Phase;
  players: SharedP[];
  out: string[];
  levelIdx: number;
  retry: number;
  tiebreak: boolean;
  order: string[];
  turnPos: number;
  results: Record<string, Res>;
  totals: Record<string, number>;
  rows: Row[];
  typed: string;
  revealRow: number | null;
  turnStartAt: number;
  /** heure de l'hôte au moment de l'envoi (pour le chrono des joueurs, sans dépendre de leur horloge) */
  sentAt?: number;
  /** joueurs absents : depuis combien de ms au moment de l'envoi */
  away?: Record<string, number>;
  turnTotal: number;
  known: (string | null)[];
  turnEnd: { found: boolean; word: string; pts: number } | null;
  summary: Summary | null;
  champion: string | null;
  streaks: Record<string, number>;
  queue: { id: string; name: string; photo: string | null; real: boolean; status: QItem['status'] }[];
  /** places à côté de l'hôte : un ami (uid) ou ouverte (null) */
  plan?: SeatPick[];
  /** Duo, Entre amis ou Tournoi (pour reprendre la partie après une coupure) */
  mode?: Mode;
  level?: Level;
  /** l'hôte a fermé les demandes */
  closed?: boolean;
};

/** Photo d'un joueur : sa vraie photo de profil, sinon son initiale (vraie personne) ou la photo du joueur IA */
function Face({ p, style }: { p: P; style: object | object[] }) {
  const myUid = auth.currentUser?.uid ?? null;
  // moi : ma propre fiche ; une vraie personne : la sienne
  const uid = p.me ? myUid : p.real ? p.id : null;
  const pub = usePublicProfile(uid);
  if (pub?.photo) return <Image source={pub.photo} style={style} contentFit="cover" transition={150} />;
  if (uid) {
    const f = StyleSheet.flatten(style) as { width?: number };
    return (
      <View style={[style, { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#1A1530' }]}>
        <Avatar uid={uid} name={p.me ? (pub?.pseudo || p.name) : p.name} size={Math.min(56, f.width ?? 56)} />
      </View>
    );
  }
  return <Image source={p.photo} style={style} contentFit="cover" />;
}

const fmt = (s: number) => {
  const t = Math.max(0, Math.ceil(s));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** `preview` : simple aperçu (live d'exemple de l'accueil), sans caméra en direct ni live sur l'accueil */
/** instant : s'affiche tout de suite, sans glisser depuis le bas (live d'exemple ouvert depuis l'accueil) */
/** follow : le Mot d'Or en direct d'un autre membre (on regarde, on peut demander à jouer) */
export function MotDor({
  open,
  onClose,
  preview,
  quiet,
  muted,
  instant,
  follow,
  resume,
}: {
  open: boolean;
  onClose: () => void;
  preview?: boolean;
  quiet?: boolean;
  muted?: boolean;
  instant?: boolean;
  follow?: OnAirLive;
  /** l'hôte revient après une coupure : sa partie reprend (mêmes joueurs, mêmes scores) */
  resume?: boolean;
}) {
  // follow + quiet : aperçu d'une vraie partie dans le fil d'accueil (on regarde, sans compter comme spectateur)
  if (follow) return <Game onClose={onClose} follow={follow} quiet={quiet} muted={muted} />;
  // quiet : aperçu dans le fil d'accueil (sans glissade, sans son, sans vibration)
  if (quiet) return <Game onClose={onClose} preview quiet muted={muted} />;
  if (instant) return <Game onClose={onClose} preview={preview} />;
  return (
    <LiveSlide open={open}>
      <Game onClose={onClose} preview={preview} resume={resume} />
    </LiveSlide>
  );
}

/** Répétition en spectateur : la partie d'un animateur fictif, jouée pour de vrai mais jamais affichée */
export function MotDorGhost() {
  return <Game onClose={() => {}} quiet muted />;
}

function Game({
  onClose,
  preview,
  quiet,
  muted,
  follow,
  resume,
}: {
  onClose: () => void;
  preview?: boolean;
  quiet?: boolean;
  muted?: boolean;
  follow?: OnAirLive;
  resume?: boolean;
}) {
  useQuiet(quiet);
  // répétition en spectateur : cet écran (invisible) joue l'hôte fictif. Ses joueurs tapent vite : mon tour arrive bientôt
  const ghost = useGhost();
  // follower : on suit la partie d'un autre (son téléphone est l'arbitre) ; sinon c'est nous l'hôte
  const follower = !!follow;
  const myUid = ghost?.uid ?? auth.currentUser?.uid ?? '';
  // vrai live (hôte connecté, vraie caméra) : pas de commentaires ni de demandes simulés
  const realHost = !preview && !follower && mediaAvailable && !!myUid;
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const T = insets.top;
  const session = useSession();
  const profile = ghost ? { ...session.profile!, pseudo: ghost.pseudo, prenom: ghost.pseudo, nom: '' } : session.profile;
  const toast = useToast();
  const chat = useLiveChat(realHost || follower ? [] : CHAT0, realHost || follower ? [] : AUTO, 4200);
  const floaters = useFloaters();
  const [soundOn, setSoundOn] = useState(true);
  const sfx = useSfx(soundOn && !muted);

  // ── la scène ──
  const [mode, setMode] = useState<Mode>('live');
  const [level, setLevel] = useState<Level>('difficile');
  const levelRef = useRef<Level>('difficile');
  levelRef.current = level;
  const [trio, setTrio] = useState<P[]>(() => pickTrio('difficile'));
  const [focus, setFocus] = useState<P | null>(null); // fiche d'un joueur (cadeau, applaudir, profil)
  // vrai profil d'un vrai joueur (pour l'ajouter en ami)
  const [profileOf, setProfileOf] = useState<ProfileTarget | null>(null);
  const training = mode === 'training';
  const duo = mode === 'duo';
  const amis = mode === 'amis';
  /** nombre de joueurs sur scène */
  const size = duo ? 2 : 4;
  // les places à côté de l'hôte : un ami invité, ou ouverte à tous (null)
  const [seatPlan, setSeatPlan] = useState<SeatPick[]>([]);
  const [hostPlays, setHostPlays] = useState(!preview && !ghost);
  const [stage, setStage] = useState<P[]>([]);
  const [out, setOut] = useState<string[]>([]); // éliminés de la partie en cours (vignette grisée)
  const [phase, setPhase] = useState<Phase>('lobby');
  const phaseRef = useRef<Phase>('lobby');
  const go = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };
  // le formulaire : autant de places à choisir que de joueurs à côté de l'hôte
  const planSlots = training || preview ? 0 : size - (hostPlays ? 1 : 0);
  useEffect(() => {
    if (follower || phase !== 'lobby') return;
    // tournoi : toutes les places ouvertes
    if (mode === 'live') return setSeatPlan(Array(planSlots).fill(null));
    setSeatPlan((pl) => (pl.length === planSlots ? pl : Array.from({ length: planSlots }, (_, i) => pl[i] ?? null)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planSlots, phase, mode]);
  const [levelIdx, setLevelIdx] = useState(0);
  const [retry, setRetry] = useState(0);
  const [tiebreak, setTiebreak] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [turnPos, setTurnPos] = useState(0);
  const [results, setResults] = useState<Record<string, Res>>({});
  const resultsRef = useRef<Record<string, Res>>({});
  const [totals, setTotals] = useState<Record<string, number>>({});
  const totalsRef = useRef<Record<string, number>>({});
  const secretsRef = useRef<Record<string, string>>({});
  const usedRef = useRef(new Set<string>());
  const [summary, setSummary] = useState<Summary | null>(null);
  const nextRef = useRef<(() => void) | null>(null);
  const [champion, setChampion] = useState<string | null>(null);
  const [streaks, setStreaks] = useState<Record<string, number>>({});

  // ── le tour en cours ──
  const [rows, setRows] = useState<Row[]>([]);
  const rowsRef = useRef<Row[]>([]);
  const [typed, setTyped] = useState('');
  const typedRef = useRef('');
  const setTyping = (t: string) => {
    typedRef.current = t;
    setTyped(t);
  };
  const [revealRow, setRevealRow] = useState<number | null>(null);
  const busyRef = useRef(false);
  const turnStartRef = useRef(0);
  const lastTurnStart = useRef(0);
  const turnTotalRef = useRef(0); // durée du tour en cours (s)
  const [timeLeft, setTimeLeft] = useState(0);
  const tokenRef = useRef(0);
  const canFindRef = useRef(true);
  const [turnEnd, setTurnEnd] = useState<{ found: boolean; word: string; pts: number } | null>(null);
  const shake = useRef(new Animated.Value(0)).current;

  // ── liste d'attente ──
  const qSeq = useRef(0);
  // vrai live : pas de faux spectateurs dans la liste d'attente
  const [queue, setQueue] = useState<QItem[]>(() => (realHost || follower ? [] : QUEUE0.map((n) => ({ p: viewer(n, qSeq.current++), status: 'waiting' as const }))));
  const [requestsOpen, setRequestsOpen] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const [joined, setJoined] = useState<number | null>(null); // fenêtre « tu es à la Xe place »
  const [rulesOpen, setRulesOpen] = useState(false);
  const [chatH, setChatH] = useState(120);

  const len = LEVELS[levelIdx];
  const activeId = order[turnPos];
  const active = stage.find((p) => p.id === activeId);
  const meOnStage = stage.some((p) => p.me) && !out.includes('me');
  const myTurn = phase === 'turn' && activeId === 'me';
  // ── les places : réservées à un ami ou ouvertes ──
  const toUid = (id: string) => (id === 'me' ? myUid : id);
  // ── lancers (œuf, tomate, cœur…) : on choisit un joueur puis l'objet, il vole jusqu'à sa caméra ──
  const [throwOpen, setThrowOpen] = useState(false);
  // partager le live (amis, applis, signaler) et choisir des émojis pour le chat
  // la case (caméra) de chaque joueur, par uid : l'objet lancé vole jusqu'à elle
  const tiles = useRef(new Map<string, React.ComponentRef<typeof View>>());
  const tileRef = (id: string) => (r: React.ComponentRef<typeof View> | null) => {
    if (r) tiles.current.set(toUid(id), r);
    else tiles.current.delete(toUid(id));
  };
  const hostUidG = follower ? follow!.uid : myUid;
  const planned = seatPlan.length > 0;
  const reservedUids = seatPlan.filter((x): x is NonNullable<SeatPick> => !!x).map((x) => x.uid);
  const seatedUids = stage.map((p) => toUid(p.id));
  // Entre amis : aucune place ouverte, seulement les invités
  // places non réservées à un ami (entre amis : c'est l'hôte qui choisit qui s'y assoit)
  const openTotal = planned ? seatPlan.filter((x) => !x).length : size - (hostPlays ? 1 : 0);
  /** Tournoi et Duo : les demandes montent toutes seules, dans l'ordre d'arrivée. Entre amis : l'hôte choisit. */
  const autoSeat = !amis;
  const openUsed = stage.filter((p) => toUid(p.id) !== hostUidG && !reservedUids.includes(toUid(p.id))).length;
  const openFree = Math.max(0, openTotal - openUsed);
  const reservedFree = seatPlan.map((x, i) => ({ x, i })).filter((r) => !!r.x && !seatedUids.includes(r.x.uid));
  const reservedForMe = reservedUids.includes(myUid);
  const playersOf = (ids: string[]) => ids.map((id) => stage.find((p) => p.id === id)).filter((p): p is P => !!p);

  // ── caméras (LiveKit) : pendant un tour, seul le joueur actif a le micro ouvert ; entre les tours, tout le monde parle ──
  const [camReady, setCamReady] = useState(false);
  const [myMic, setMyMic] = useState(true);
  // l'hôte a terminé son live : le direct s'arrête pour tout le monde et il voit son bilan
  const [over, setOver] = useState<LiveOver | null>(null);
  const liveRoom = !over && !follower && !preview && mediaAvailable && !training && phase !== 'lobby' && myUid ? `motdor-${myUid}` : null;
  // la salle partagée : la mienne si je suis l'hôte, celle de l'hôte si je le suis
  // on suit la partie d'un autre : elle s'arrête quand l'hôte termine son live (on quitte alors la salle vidéo)
  const followAir = useOnAirLive(follower && !quiet ? follow!.room : null);
  // l'hôte ne donne plus signe de vie (coupure, batterie, app fermée) : on l'attend 3 min, puis le live est terminé
  // autre signe de vie de l'hôte : sa vidéo arrive ou sa partie avance (voir plus bas)
  const [hostPulse, setHostPulse] = useState(0);
  const silent = useHostSilence(follower && !quiet ? followAir : null, hostPulse);
  const ended = follower && !quiet && (followAir === null || silent > HOST_GONE_MS);
  const hostWaiting = follower && !quiet && !ended && silent > HOST_WAIT_MS;
  const sharedRoom = follower ? (ended ? null : follow!.room) : liveRoom;
  const throws = useGameThrows(sharedRoom, myUid, profile?.pseudo);
  // entre amis (toutes les places réservées) : le serveur refuse aussi les demandes des autres
  const st = useStage(sharedRoom, { host: !follower, /* 4 : l'hôte peut présenter sans jouer, les quatre joueurs sont alors des invités */ slots: 4, pseudo: profile?.pseudo, seating: follower ? undefined : { friends: false, invited: reservedUids } });
  useWatching(follower && !quiet && !ended ? follow!.room : null);
  // spectateur : l'hôte m'a accepté(e), ou la partie est finie et je suis parmi les prochains, ou déjà sur scène → je choisis ma caméra et mon micro
  const meSeated = stage.some((p) => p.me);
  const myTurnNext = queue.findIndex((x) => x.p.me);
  const iAmNext = myTurnNext >= 0 && (queue[myTurnNext].status === 'accepted' || (autoSeat && phase === 'champion' && myTurnNext < size - 1));
  const guest = useGuestReady(follower && !quiet && iAmNext, follower && !quiet && meSeated);
  // j'ai dit non : si une place m'est donnée (ou l'était déjà), je la rends
  const giveBack = guest.refused && meSeated;
  useEffect(() => {
    if (giveBack && follow) sendMove(follow.room, { quit: true, seq: Date.now() }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [giveBack]);
  const media = useLiveMedia(sharedRoom, {
    // l'hôte parle toujours à son live (même s'il présente sans jouer) ; caméra seulement quand il est sur scène.
    // entre amis : éliminé, on reste à l'écran caméra allumée
    publish: follower ? guest.ready && (amis ? meSeated : meOnStage) : true,
    camera: (follower ? guest.cam : camReady) && (amis ? stage.some((p) => p.me) : meOnStage),
    // pendant un tour, seul le joueur actif parle (personne ne souffle le mot) ; entre les tours, tout le monde peut parler
    mic: myMic && (phase !== 'turn' || activeId === 'me'),
    name: profile?.pseudo,
    // aperçu muet dans le fil : on reçoit seulement les images
    audio: !(quiet && muted),
  });

  // le live apparaît sur l'accueil ; les messages des spectateurs arrivent dans le chat
  const onAir = useHostOnAir('motdor', {
    active: !!liveRoom,
    title: 'Mot d’Or',
    pseudo: profile?.pseudo,
    name: [profile?.prenom, profile?.nom].filter(Boolean).join(' '),
    onMessage: (m) => {
      recap.current.messages += 1;
      chat.push(m.pseudo, m.text, false, m.uid, m.id, quoted(m));
    },
    onGone: (ids) => chat.drop(ids),
  });
  // le bilan du live (pour l'hôte, quand il le termine)
  const recap = useLiveRecap(!!liveRoom, onAir.viewers, stage);
  useSendSeatInvites(liveRoom, seatPlan, !!liveRoom && !training);
  // la modération Zembo a arrêté le live : on ferme
  useEffect(() => {
    if (onAir.stopped) onClose();
  }, [onAir.stopped, onClose]);
  // hôte : ma connexion a été coupée plus de 3 min, mon live a été arrêté
  useEffect(() => {
    if (!onAir.lost) return;
    Alert.alert('Live terminé', 'Ta connexion a été coupée plus de 3 minutes : ton live s’est arrêté. Tu peux en relancer un.');
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAir.lost]);

  // ── la partie ──
  const startLevel = (idx: number, ids: string[], retryN = 0, tb = false) => {
    const L = LEVELS[idx];
    const words = pickWords(L, ids.length, usedRef.current, levelRef.current);
    words.forEach((w) => usedRef.current.add(w));
    secretsRef.current = Object.fromEntries(ids.map((id, i) => [id, words[i]]));
    resultsRef.current = {};
    setResults({});
    setLevelIdx(idx);
    setRetry(retryN);
    setTiebreak(tb);
    setOrder(ids);
    setTurnPos(0);
    setRows([]);
    rowsRef.current = [];
    setTyping('');
    go('intro');
  };

  // joueurs qui ont abandonné la partie en cours (leurs tours sont passés, ils sont éliminés)
  const quitRef = useRef(new Set<string>());
  const startGame = (raw: P[]) => {
    // dans un vrai live, les joueurs simulés qui complètent la scène sont marqués « IA »
    const players = realHost ? raw.map((p) => (p.me || p.real ? p : { ...p, bot: true })) : raw;
    quitRef.current = new Set();
    setStage(players);
    setOut([]);
    setChampion(null);
    usedRef.current = new Set();
    totalsRef.current = {};
    setTotals({});
    startLevel(
      0,
      players.map((p) => p.id),
    );
  };

  // aperçu (live d'exemple de l'accueil) : la partie démarre tout de suite, 4 joueurs sur scène, tu regardes
  useEffect(() => {
    if (preview) startGame(lobbyPlayers(false));
    if (ghost) startGame(CROWD.slice(0, 4).map((x) => ({ id: x.uid, name: x.pseudo, photo: fakePhoto(x.uid), bot: true, skill: 0.7 })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // présentation du joueur, puis son tour commence
  useEffect(() => {
    if (phase !== 'intro' || follower) return;
    const t = setTimeout(() => {
      const id = order[turnPos];
      const p = stage.find((x) => x.id === id);
      if (quitRef.current.has(id)) {
        // il a abandonné : son tour est passé
        rowsRef.current = [];
        setRows([]);
        turnStartRef.current = Date.now();
        go('turn');
        endTurn(false);
        return;
      }
      rowsRef.current = [];
      setRows([]);
      setTyping('');
      setRevealRow(null);
      busyRef.current = false;
      canFindRef.current = !p || p.me ? true : ghost ? turnPos === 0 : Math.random() < botFindChance(p.skill, LEVELS[levelIdx]);
      turnStartRef.current = Date.now();
      turnTotalRef.current = turnTime(LEVELS[levelIdx], levelRef.current);
      setTimeLeft(turnTotalRef.current);
      tokenRef.current += 1;
      go('turn');
      sfx('turn');
      if (p?.me) void hx.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      else if (p && !p.real) scheduleBot(p); // un vrai joueur tape lui-même
    }, 1800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, turnPos, order]);

  // le chrono (il ne repart pas de zéro à chaque essai)
  useEffect(() => {
    if (phase !== 'turn') return;
    let lastSec = -1;
    const t = setInterval(() => {
      const left = Math.max(0, turnTotalRef.current - (Date.now() - turnStartRef.current) / 1000);
      setTimeLeft(left);
      const sec = Math.ceil(left);
      if (sec <= 10 && sec > 0 && sec !== lastSec) sfx('tick');
      lastSec = sec;
      if (left <= 0 && !busyRef.current && !follower) endTurn(false);
    }, 200);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, levelIdx]);

  const timeIsUp = () => turnTime(LEVELS[levelIdx], levelRef.current) - (Date.now() - turnStartRef.current) / 1000 <= 0;

  /** Une proposition : vérifiée, colorée case par case, puis la suite */
  const submit = (guess: string, byMe: boolean) => {
    if (phaseRef.current !== 'turn' || busyRef.current) return;
    const secret = secretsRef.current[order[turnPos]];
    if (!secret) return;
    if (byMe) {
      const err = checkGuess(guess, secret);
      if (err) {
        sfx('bad');
        toast.show(err);
        void hx.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        Animated.sequence([10, -10, 7, -7, 0].map((x) => Animated.timing(shake, { toValue: x, duration: 55, useNativeDriver: true }))).start(() => {
          // la ligne s'efface toute seule : pas besoin d'appuyer sur ⌫
          if (phaseRef.current === 'turn') setTyping('');
        });
        return;
      }
    }
    const marks = markGuess(guess, secret);
    const next = [...rowsRef.current, { guess, marks }];
    rowsRef.current = next;
    setRows(next);
    setTyping('');
    busyRef.current = true;
    setRevealRow(next.length - 1);
    const token = tokenRef.current;
    marks.forEach((m, i) =>
      setTimeout(
        () => {
          if (tokenRef.current === token) sfx(m);
        },
        i * FLIP + 150,
      ),
    );
    setTimeout(
      () => {
        if (tokenRef.current !== token) return;
        busyRef.current = false;
        setRevealRow(null);
        if (guess === secret) endTurn(true);
        else if (next.length >= MAX_TRIES || timeIsUp()) endTurn(false);
        else {
          const p = stage.find((x) => x.id === order[turnPos]);
          if (p && !p.me && !p.real) scheduleBot(p);
        }
      },
      secret.length * FLIP + 380,
    );
  };

  /** Un joueur simulé réfléchit, tape son mot lettre par lettre, puis valide */
  const scheduleBot = (p: P) => {
    const token = tokenRef.current;
    const secret = secretsRef.current[p.id];
    const L = secret.length;
    setTimeout(
      () => {
        if (tokenRef.current !== token || phaseRef.current !== 'turn') return;
        const guess = botGuess(secret, rowsRef.current, p.skill - 0.15, canFindRef.current);
        if (!guess) return; // il sèche : le chrono finira son tour
        let k = 0;
        const typeNext = () => {
          if (tokenRef.current !== token || phaseRef.current !== 'turn') return;
          k += 1;
          setTyping(guess.slice(0, k));
          sfx('key');
          if (k < L) setTimeout(typeNext, ghost ? rand(70, 120) : rand(150, 260));
          else setTimeout(() => submit(guess, false), 420);
        };
        typeNext();
      },
      ghost ? rand(700, 1300) : rand(2200, 4200) + L * 250,
    );
  };

  /** Fin du tour : mot trouvé ou non, points, puis joueur suivant */
  const endTurn = (found: boolean) => {
    if (phaseRef.current !== 'turn') return;
    tokenRef.current += 1;
    const id = order[turnPos];
    const L = LEVELS[levelIdx];
    const tries = rowsRef.current.length;
    const time = Math.min(turnTime(L, levelRef.current), (Date.now() - turnStartRef.current) / 1000);
    const greens = Math.max(0, ...rowsRef.current.map((r) => r.marks.filter((m) => m === 'ok').length));
    const points = found ? wordPoints(L, tries, 1 - time / turnTime(L, levelRef.current)) : 0;
    // bilan du live : mes mots
    if (liveRoom && id === 'me') {
      recap.current.rounds += 1;
      if (found) recap.current.roundsWon += 1;
      recap.current.points += points;
    }
    resultsRef.current = { ...resultsRef.current, [id]: { found, tries, time, greens, points } };
    setResults(resultsRef.current);
    totalsRef.current = { ...totalsRef.current, [id]: (totalsRef.current[id] ?? 0) + points };
    setTotals(totalsRef.current);
    setTurnEnd({ found, word: secretsRef.current[id], pts: points });
    sfx(found ? 'win' : 'fail');
    if (found) void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    go('turnEnd');
  };

  useEffect(() => {
    if (phase !== 'turnEnd' || follower) return;
    const t = setTimeout(() => {
      if (turnPos + 1 < order.length) {
        setTurnPos(turnPos + 1);
        go('intro');
      } else finishLevel();
    }, 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // ── fin d'un niveau : qui passe, qui descend ──
  const showLevelEnd = (s: Summary, then: () => void) => {
    if (s.eliminated.length) setOut((o) => [...o, ...s.eliminated]);
    setSummary(s);
    nextRef.current = then;
    go('levelEnd');
  };
  useEffect(() => {
    if (phase !== 'levelEnd' || follower) return;
    const t = setTimeout(() => nextRef.current?.(), 5200);
    return () => clearTimeout(t);
  }, [phase]);

  const best = (ids: string[]) =>
    [...ids].sort((a, b) => {
      const ra = resultsRef.current[a];
      const rb = resultsRef.current[b];
      return Number(rb?.found) - Number(ra?.found) || (rb?.points ?? 0) - (ra?.points ?? 0) || (ra?.time ?? 999) - (rb?.time ?? 999) || Math.random() - 0.5;
    });

  const finalCompare = (ids: string[]) => {
    const max = Math.max(...ids.map((id) => totalsRef.current[id] ?? 0));
    const tops = ids.filter((id) => (totalsRef.current[id] ?? 0) === max);
    if (tops.length === 1) return declare(tops[0]);
    toast.show('Égalité au score ! Manche de départage à 9 lettres');
    startLevel(LEVELS.length - 1, tops, 0, true);
  };

  const finishLevel = () => {
    // ceux qui ont abandonné ne comptent plus
    const A = order.filter((id) => !quitRef.current.has(id));
    if (A.length <= 1) return declare(A[0] ?? order[0]);
    const R = resultsRef.current;
    const F = A.filter((id) => R[id]?.found);
    const lost = A.filter((id) => !R[id]?.found);
    const last = levelIdx === LEVELS.length - 1;
    const names = (ids: string[]) => playersOf(ids).map(nameOf).join(', ');

    if (tiebreak) {
      const champ = best(A)[0];
      return showLevelEnd(
        { title: 'Départage', qualified: [champ], eliminated: A.filter((x) => x !== champ), note: `${names([champ])} gagne le départage.` },
        () => declare(champ),
      );
    }
    if (F.length === A.length) {
      return showLevelEnd(
        {
          title: `Niveau ${len} lettres terminé`,
          qualified: F,
          eliminated: [],
          note: last ? 'Tout le monde a trouvé les 9 lettres ! On compare les scores.' : 'Tout le monde a trouvé : tout le monde passe au niveau suivant !',
        },
        () => (last ? finalCompare(F) : startLevel(levelIdx + 1, F)),
      );
    }
    if (F.length === 1) {
      return showLevelEnd(
        { title: `Niveau ${len} lettres terminé`, qualified: F, eliminated: lost, note: `${names(F)} est le seul à avoir trouvé : champion !` },
        () => declare(F[0]),
      );
    }
    if (F.length > 1) {
      return showLevelEnd(
        {
          title: `Niveau ${len} lettres terminé`,
          qualified: F,
          eliminated: lost,
          note: last
            ? 'Ceux qui ont trouvé les 9 lettres se départagent au score.'
            : amis
              ? `${names(lost)} ${lost.length > 1 ? 'sont éliminés' : 'est éliminé'} ❌ et ${lost.length > 1 ? 'rejouent' : 'rejoue'} à la prochaine partie.`
              : `${names(lost)} ${lost.length > 1 ? 'descendent' : 'descend'} parmi les spectateurs.`,
        },
        () => (last ? finalCompare(F) : startLevel(levelIdx + 1, F)),
      );
    }
    // personne n'a trouvé
    if (retry < 2) {
      return showLevelEnd(
        {
          title: 'Personne n’a trouvé',
          qualified: A,
          eliminated: [],
          note: `On rejoue le niveau ${len} lettres avec de nouveaux mots (reprise ${retry + 1}/2).`,
        },
        () => startLevel(levelIdx, A, retry + 1),
      );
    }
    // départage : le plus de lettres bien placées, puis le plus rapide
    const maxG = Math.max(...A.map((id) => R[id]?.greens ?? 0));
    const tops = A.filter((id) => (R[id]?.greens ?? 0) === maxG);
    const keep = tops.length === 1 ? tops : tops.length === A.length ? [best(tops)[0]] : tops;
    return showLevelEnd(
      {
        title: 'Départage',
        qualified: keep,
        eliminated: A.filter((id) => !keep.includes(id)),
        note:
          keep.length === 1
            ? `Personne n’a trouvé après 2 reprises : ${names(keep)} a placé le plus de lettres. Champion !`
            : `Personne n’a trouvé : ${names(keep)} ont placé le plus de lettres et continuent.`,
      },
      () => (keep.length === 1 ? declare(keep[0]) : last ? finalCompare(keep) : startLevel(levelIdx + 1, keep)),
    );
  };

  /** Le champion reste sur scène */
  const declare = (id: string) => {
    setChampion(id);
    // bilan du live : parties jouées et gagnées par l'hôte
    if (liveRoom && order.includes('me')) {
      recap.current.games += 1;
      if (id === 'me') recap.current.gamesWon += 1;
    }
    setStreaks((s) => {
      const wasChamp = Object.keys(s).filter((k) => s[k] > 0);
      const next: Record<string, number> = {};
      for (const k of wasChamp) if (k === id) next[k] = s[k];
      next[id] = (next[id] ?? 0) + 1;
      return next;
    });
    sfx('win');
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    go('champion');
  };

  // ── liste d'attente ──
  useEffect(() => {
    if (!requestsOpen || training || follower || realHost) return;
    const t = setInterval(() => {
      setQueue((q) => {
        if (q.length >= 14) return q;
        const name = LATER[qSeq.current % LATER.length];
        const v = viewer(name, qSeq.current++);
        chat.push(v.name, '🙋 demande à jouer');
        return [...q, { p: v, status: 'waiting' }];
      });
    }, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestsOpen, training]);

  const invite = (ids: string[]) => {
    if (!ids.length) return;
    tap();
    setQueue((q) => q.map((x) => (ids.includes(x.p.id) ? { ...x, status: 'invited' } : x)));
    ids.forEach((id) => {
      const me = id === 'me';
      const real = queue.find((x) => x.p.id === id)?.p.real;
      setTimeout(
        () => {
          const yes = me || real || Math.random() < 0.85;
          setQueue((q) => {
            const item = q.find((x) => x.p.id === id);
            if (!item || item.status !== 'invited') return q;
            if (!yes) toast.show(`${item.p.name} a refusé l’invitation`);
            return q.map((x) => (x.p.id === id ? { ...x, status: yes ? 'accepted' : 'declined' } : x));
          });
          if (!yes) setTimeout(() => setQueue((q) => q.filter((x) => x.p.id !== id)), 2500);
        },
        me || real ? 300 : rand(1500, 4000),
      );
    });
  };
  const accepted = queue.filter((x) => x.status === 'accepted');
  const pending = queue.filter((x) => x.status === 'invited');
  const inviteNext = () => {
    const room = size - 1 - accepted.length - pending.length;
    invite(
      queue
        .filter((x) => x.status === 'waiting')
        .slice(0, Math.max(0, room))
        .map((x) => x.p.id),
    );
  };
  const removeFromQueue = (id: string, why: string) => {
    tap();
    const item = queue.find((x) => x.p.id === id);
    if (item?.p.real || isFake(id)) st.decline(id).catch(() => {});
    setQueue((q) => q.filter((x) => x.p.id !== id));
    if (item) toast.show(`${nameOf(item.p)} ${why}`);
  };
  const meQueued = queue.find((x) => x.p.me);
  const asked = !!meQueued || st.role === 'requested';
  /** une place m'attend tout de suite : la mienne, ou une place ouverte dans la salle d'attente */
  const seatNow = phase === 'room' && (reservedForMe || (autoSeat && openFree > 0));
  const askToPlay = () => {
    tap();
    if (meOnStage) return toast.show('Tu es déjà sur scène 🎤');
    if (follower) {
      setDrawer(false);
      setTimeout(dock.openAsk, drawer ? 250 : 0);
      return;
    }
    if (meQueued) return;
    setQueue((q) => [...q, { p: ME, status: 'waiting' }]);
    setDrawer(false);
    setJoined(queue.length + 1);
  };

  /** Vrai live : qui monte à côté du champion (jamais un spectateur sans l'accord de l'hôte) */
  const nextUp = (champ: P): P[] => {
    const n = size - 1;
    const up: P[] = [];
    const add = (p: P | undefined) => p && p.id !== champ.id && !up.some((x) => x.id === p.id) && up.length < n && up.push(p);
    if (hostPlays && !quitRef.current.has('me')) add(ME);
    if (mode === 'live') {
      // tournoi : l'ordinateur fait monter les inscrits dans l'ordre d'arrivée (vrais joueurs et IA choisis par l'hôte)
      realFirst(queue.filter((x) => x.status !== 'declined' && !x.p.me).map((x) => x.p), isIA).forEach(add);
      return up;
    }
    if (amis) {
      // entre amis : le même groupe rejoue, puis ceux que l'hôte a acceptés prennent les places libres
      realFirst([...stage.filter((p) => !quitRef.current.has(p.id)), ...accepted.map((x) => x.p)], isIA).forEach(add);
      return up;
    }
    // duo : l'adversaire choisi par l'hôte (demande acceptée ou IA), sinon le même
    accepted.forEach((x) => add(x.p));
    stage.forEach((p) => !quitRef.current.has(p.id) && add(p));
    return up;
  };
  const newGame = () => {
    const champ = stage.find((p) => p.id === champion);
    if (!champ) return;
    const up = realHost ? nextUp(champ) : accepted.slice(0, size - 1).map((x) => x.p);
    if (!realHost && up.length < size - 1) return;
    if (realHost && !up.length) {
      // personne en face du champion : on attend de nouveaux joueurs
      setStage([champ]);
      chat.push('Zembo', '⏳ En attente de nouveaux joueurs pour la prochaine partie');
      return go('room');
    }
    const ids = up.map((p) => p.id);
    setQueue((q) => q.filter((x) => !ids.includes(x.p.id)));
    if (up.some((p) => p.me)) {
      setCamReady(true);
      toast.show('À toi ! Tu montes sur scène 🎤');
    }
    // les vrais joueurs reçoivent le droit d'envoyer caméra et micro
    const reals = [champ, ...up].filter((p) => seated(p));
    if (liveRoom) st.setStageList(reals.map((p) => ({ uid: p.id, pseudo: p.name }))).catch(() => {});
    startGame([champ, ...up]);
  };

  // l'hôte fictif relance tout seul la partie suivante
  const again = useRef(newGame);
  useEffect(() => {
    again.current = newGame;
  });
  useEffect(() => {
    if (!ghost || phase !== 'champion') return;
    const t = setTimeout(() => again.current(), 8000);
    return () => clearTimeout(t);
  }, [ghost, phase]);

  // ── salle d'attente (vrai live) : un ami prend sa place, les autres une place ouverte ──
  useEffect(() => {
    if (phase !== 'room' || follower) return;
    // tournoi / duo : les inscrits dans l'ordre ; entre amis : les invités, et ceux que l'hôte a acceptés
    const waiting = queue.filter(
      (x) => (x.p.real || x.p.bot) && !x.p.me && x.status !== 'declined' && !stage.some((p) => p.id === x.p.id) && (autoSeat || x.status === 'accepted' || reservedUids.includes(x.p.id)),
    );
    if (!waiting.length) return;
    // plus de place libre : une vraie personne prend celle d'un joueur virtuel
    const ok = new Set(waiting.filter((x) => x.status === 'accepted').map((x) => x.p.id));
    const { seats: next, up: add, out: gone } = fillSeats(
      stage,
      waiting.map((x) => x.p),
      { size, free: openFree, isBot: isIA, may: () => autoSeat, kept: (p) => ok.has(p.id) || reservedUids.includes(p.id) },
    );
    if (!add.length) return;
    gone.forEach((b) => chat.push('Zembo', `🤖 ${b.name} (IA) laisse sa place`));
    setStage(next);
    setQueue((q) => q.filter((x) => !add.some((a) => a.id === x.p.id)));
    if (liveRoom) st.setStageList(next.filter((p) => seated(p)).map((p) => ({ uid: p.id, pseudo: p.name }))).catch(() => {});
    add.forEach((a) => chat.push('Zembo', `✅ ${a.name} prend une place`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, queue]);
  /** L'hôte choisit un joueur IA dans les demandes */
  const pickIA = (b: P) => {
    tap();
    if (stage.some((x) => x.id === b.id) || queue.some((x) => x.p.id === b.id)) return;
    if (phase === 'room' && stage.length < size) {
      setStage((s) => [...s, b]);
      chat.push('Zembo', `🤖 ${b.name} (IA) prend une place`);
      return;
    }
    setQueue((q) => [...q, { p: b, status: 'accepted' }]);
    toast.show(`${b.name} (IA) montera à la prochaine partie`);
  };
  /** L'hôte commence avec les joueurs assis (au moins 2) */
  const startFromRoom = () => {
    const seats = [...stage];
    // jamais d'IA ajoutée toute seule : l'hôte les choisit dans les demandes
    if (seats.length < 2) {
      toast.show('Il faut au moins 2 joueurs : invite un ami, accepte une demande ou choisis un joueur IA');
      setDrawer(true);
      return;
    }
    const reals = seats.filter((p) => seated(p));
    if (liveRoom) st.setStageList(reals.map((p) => ({ uid: p.id, pseudo: p.name }))).catch(() => {});
    chat.push('Zembo', '🎮 La partie commence !');
    startGame(seats);
  };
  // toutes les places prises : on commence sans attendre
  useEffect(() => {
    if (phase !== 'room' || follower || stage.length < size) return;
    const t = setTimeout(() => startFromRoom(), 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, stage.length]);

  /**
   * Hôte : un joueur abandonne. Il est éliminé de la partie (vignette grisée), ses tours sont passés,
   * sa caméra s'arrête ; s'il ne reste qu'un joueur, il est champion.
   */
  const forfeit = (id: string, why?: string) => {
    const who = stage.find((p) => p.id === id);
    setQueue((q) => q.filter((x) => x.p.id !== id));
    if (id === 'me') setHostPlays(false);
    if (!who) return;
    chat.push('Zembo', why ?? `🏳️ ${who.me ? (profile?.pseudo ?? 'L’hôte') : who.name} déclare forfait`);
    const reals = stage.filter((p) => seated(p) && p.id !== id);
    if (liveRoom) st.setStageList(reals.map((p) => ({ uid: p.id, pseudo: p.name }))).catch(() => {});
    if (phaseRef.current === 'room' || phaseRef.current === 'lobby') {
      setStage((s) => s.filter((p) => p.id !== id));
      return;
    }
    if (phaseRef.current === 'champion') return;
    quitRef.current.add(id);
    setOut((o) => (o.includes(id) ? o : [...o, id]));
    const left = order.filter((x) => !quitRef.current.has(x) && !out.includes(x));
    if (left.length === 1) {
      tokenRef.current += 1;
      declare(left[0]);
      return;
    }
    if (phaseRef.current === 'turn' && order[turnPos] === id) endTurn(false);
  };
  /** Moi : j'abandonne (ou je quitte ma place dans la salle d'attente) */
  const quitGame = () => {
    const room = phase === 'room';
    Alert.alert(room ? 'Quitter ta place ?' : 'Déclarer forfait ?', room ? 'Ta place redevient libre.' : 'Tu es éliminé et la partie continue sans toi.', [
      { text: 'Rester', style: 'cancel' },
      {
        text: room ? 'Quitter la place' : 'Forfait',
        style: 'destructive',
        onPress: () => {
          tap();
          if (follower) {
            sendMove(follow!.room, { quit: true, seq: Date.now() }).catch(() => {});
            st.cancelRequest().catch(() => {});
            st.leave().catch(() => {});
            toast.show(room ? 'Tu as quitté ta place' : 'Tu as déclaré forfait 🏳️ Tu peux continuer à regarder');
          } else forfeit('me');
        },
      },
    ]);
  };

  // ── saisie au clavier ──
  const secretNow = secretsRef.current[activeId ?? ''] ?? '';
  const given = givenCount(len);
  // les indices n'apparaissent qu'une fois les cases retournées
  const knownHere = useMemo(() => (secretNow ? knownLetters(secretNow, revealRow == null ? rows : rows.slice(0, revealRow)) : []), [secretNow, rows, revealRow]);
  // ── un joueur s'absente (appel, mise à jour, réseau) : case grisée, son tour passe, sa place l'attend 2 min ──
  const absences = useAbsences({
    active: !!liveRoom,
    players: stage,
    present: media.status === 'on' ? (id) => media.present(id) ?? true : null,
    onAway: (p) => chat.push('Zembo', `📵 ${p.name} s’est absenté. Sa place l’attend 2 minutes.`),
    onBack: (p) => chat.push('Zembo', `✅ ${p.name} est de retour`),
    onGone: (p) => forfeit(p.id, `⏱️ ${p.name} n’est pas revenu à temps : il quitte la partie`),
  });
  const awayKey = Object.keys(absences.away).sort().join(',');
  useEffect(() => {
    if (!liveRoom || phase !== 'turn') return;
    const id = order[turnPos];
    if (!id || !absences.away[id]) return;
    chat.push('Zembo', `📵 ${stage.find((p) => p.id === id)?.name ?? 'Le joueur'} est absent : son tour passe`);
    endTurn(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRoom, phase, turnPos, awayKey]);
  // moi, joueur sur scène chez quelqu'un : je préviens l'hôte quand je quitte l'app
  useAwaySignal(follower && !quiet && !ended ? follow!.room : null, stage.some((p) => p.me));
  useEffect(
    () => () => {
      if (follower && !quiet) forgetSeat();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const snap = useGameState<MotSnap>(follower ? follow!.room : null);
  // l'hôte est là tant que sa partie avance ou que sa vidéo arrive (même si son signal sur le serveur tarde)
  useEffect(() => {
    if (follower && snap) setHostPulse(Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap]);
  useEffect(() => {
    if (!follower || quiet || media.status !== 'on') return;
    const check = () => {
      if (media.present(follow!.uid)) setHostPulse(Date.now());
    };
    check();
    const t = setInterval(check, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.status]);
  // les absents, avec l'heure (sur mon téléphone) où leur place sera perdue
  const [awayShared, setAwayShared] = useState<Record<string, number>>({});
  useEffect(() => {
    if (follower && snap) setAwayShared(awayEndsFromShare(mapKeys(snap.away, lo), Date.now()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap]);
  const awayEnds = follower ? awayShared : awayEndsLocal(absences.away);
  // chez un joueur ou un spectateur, l'hôte envoie seulement les lettres connues, jamais le mot
  const known = follower ? (snap?.known ?? []) : knownHere;
  const hasWord = follower ? known.length > 0 : !!secretNow;
  const startLetters = known.slice(0, given).join('');

  // ══ partie à plusieurs ══
  const sh = (id: string) => toShared(id, myUid);
  const lo = (id: string) => toLocal(id, myUid);

  // ── hôte : publie l'état de la partie à chaque changement ──
  useEffect(() => {
    if (!liveRoom) return;
    const snapPlayers: SharedP[] = stage.map((p) => ({
      id: sh(p.id),
      name: p.me ? (profile?.pseudo ?? 'Hôte') : p.name,
      photo: typeof p.photo === 'string' ? p.photo : null,
      real: !!(p.me || p.real),
      bot: !!p.bot,
      skill: p.skill,
    }));
    const state: MotSnap = {
      phase,
      players: snapPlayers,
      out: out.map(sh),
      levelIdx,
      retry,
      tiebreak,
      order: order.map(sh),
      turnPos,
      results: mapKeys(results, sh),
      totals: mapKeys(totals, sh),
      rows,
      typed,
      revealRow,
      turnStartAt: turnStartRef.current,
      sentAt: Date.now(),
      away: awayForShare(absences.away),
      turnTotal: turnTotalRef.current,
      known: knownHere,
      turnEnd,
      summary: summary ? { ...summary, qualified: summary.qualified.map(sh), eliminated: summary.eliminated.map(sh) } : null,
      champion: champion ? sh(champion) : null,
      streaks: mapKeys(streaks, sh),
      queue: queue.map((x) => ({ id: sh(x.p.id), name: x.p.name, photo: typeof x.p.photo === 'string' ? x.p.photo : null, real: !!(x.p.real || x.p.me), status: x.status })),
      plan: seatPlan,
      mode,
      level,
      closed: !requestsOpen,
    };
    publishGame(liveRoom, state).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRoom, phase, stage, out, levelIdx, retry, tiebreak, order, turnPos, results, totals, rows, typed, revealRow, knownHere, turnEnd, summary, champion, streaks, queue, seatPlan, mode, level, awayKey, requestsOpen]);

  // ── hôte : la saisie et les propositions du vrai joueur dont c'est le tour ──
  useMoves(liveRoom, (m) => {
    if (m.quit) return forfeit(m.uid);
    if (typeof m.away === 'boolean') return absences.flag(m.uid, m.away);
    if (phaseRef.current !== 'turn' || m.uid !== order[turnPos]) return;
    if (typeof m.guess === 'string') {
      const secret = secretsRef.current[m.uid];
      if (secret && !checkGuess(m.guess, secret)) submit(m.guess, false);
    } else if (typeof m.typed === 'string' && !busyRef.current) {
      setTyping(m.typed.slice(0, LEVELS[levelIdx]));
      sfx('key');
    }
  });

  // ── hôte : les vrais spectateurs qui demandent à jouer entrent dans la liste d'attente ──
  useEffect(() => {
    if (!liveRoom) return;
    setQueue((q) => {
      // places toutes réservées à des amis : les autres ne peuvent pas demander
      const allowed = st.requests;
      const ids = new Set(allowed.map((r) => r.uid));
      // demandes annulées
      let next = q.filter((x) => !(x.p.real || isFake(x.p.id)) || ids.has(x.p.id) || x.status !== 'waiting');
      for (const r of allowed) {
        if (next.some((x) => x.p.id === r.uid) || stage.some((p) => p.id === r.uid)) continue;
        const friend = reservedUids.includes(r.uid);
        // demandes fermées : seuls les amis invités entrent
        if (!requestsOpen && !friend) continue;
        next = [...next, { p: isFake(r.uid) ? { id: r.uid, name: r.pseudo, photo: fakePhoto(r.uid), bot: true, skill: 0.55 } : { id: r.uid, name: r.pseudo || 'Invité', photo: '', real: true, skill: 0 }, status: friend ? 'accepted' : 'waiting' }];
        chat.push(r.pseudo || 'Invité', friend ? '💛 est arrivé' : '🙋 demande à jouer');
        if (phaseRef.current !== 'room') toast.show(friend ? `💛 ${r.pseudo || 'Ton ami'} est arrivé : il monte à la prochaine partie` : `🙋 ${r.pseudo || 'Quelqu’un'} veut jouer`);
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRoom, st.requests, requestsOpen]);

  // ── reprise après une coupure : l'hôte retrouve sa partie (mêmes joueurs, mêmes scores) ;
  // le niveau en cours recommence avec de nouveaux mots ──
  const resumed = useRef(false);
  const needStageSync = useRef(!!ghost);
  useEffect(() => {
    if (!resume || follower || resumed.current || !myUid) return;
    resumed.current = true;
    getDoc(fsDoc(db, 'lives', `motdor-${myUid}`, 'game', 'state'))
      .then((d) => {
        const g = d.data() as MotSnap | undefined;
        if (!g?.players) return toast.show('Impossible de retrouver ta partie. Lance-en une nouvelle.');
        const players: P[] = g.players.map((x) =>
          x.id === myUid
            ? { ...ME }
            : { id: lo(x.id), name: x.name, photo: x.photo ?? findPerson(x.id)?.photo ?? faceOf(x.name, 300), real: x.real, bot: x.bot, skill: x.skill },
        );
        const out = (g.out ?? []).map(lo);
        if (g.mode) setMode(g.mode);
        if (g.level) setLevel(g.level);
        setHostPlays(players.some((p) => p.me));
        setCamReady(players.some((p) => p.me));
        setSeatPlan(g.plan ?? []);
        setStage(players);
        setOut(out);
        totalsRef.current = mapKeys(g.totals, lo);
        setTotals(totalsRef.current);
        setStreaks(mapKeys(g.streaks, lo));
        setQueue(
          (g.queue ?? []).map((x) => ({
            p: { id: lo(x.id), name: x.name, photo: x.photo ?? faceOf(x.name, 300), real: x.real, me: x.id === myUid, skill: 0 },
            status: x.status,
          })),
        );
        needStageSync.current = true;
        chat.push('Zembo', '🔄 L’hôte est de retour : la partie reprend');
        if (g.phase === 'room') return go('room');
        if (g.phase === 'champion' && g.champion) {
          setChampion(lo(g.champion));
          return go('champion');
        }
        const order = (g.order ?? []).map(lo).filter((id) => !out.includes(id));
        startLevel(g.levelIdx ?? 0, order.length ? order : players.map((p) => p.id));
      })
      .catch(() => toast.show('Impossible de retrouver ta partie. Lance-en une nouvelle.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume]);
  // la scène vient d'être rouverte : les vrais joueurs retrouvent leur caméra
  useEffect(() => {
    if (!needStageSync.current || !st.ready || !liveRoom) return;
    needStageSync.current = false;
    st.setStageList(stage.filter((p) => seated(p) && !p.me).map((p) => ({ uid: p.id, pseudo: p.name }))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.ready, liveRoom]);

  // ── joueur / spectateur : la partie telle que l'hôte la publie ──
  const lastRows = useRef(0);
  const lastPhase = useRef<Phase | null>(null);
  useEffect(() => {
    if (!follower || !snap) return;
    const players: P[] = (snap.players ?? []).map((x) => ({
      id: lo(x.id),
      name: x.name,
      photo: x.photo ?? findPerson(x.id)?.photo ?? faceOf(x.name, 300),
      me: x.id === myUid,
      real: x.real,
      bot: x.bot,
      skill: x.skill,
    }));
    setStage(players);
    setOut((snap.out ?? []).map(lo));
    setLevelIdx(snap.levelIdx ?? 0);
    setRetry(snap.retry ?? 0);
    setTiebreak(!!snap.tiebreak);
    const ord = (snap.order ?? []).map(lo);
    setOrder(ord);
    setTurnPos(snap.turnPos ?? 0);
    resultsRef.current = mapKeys(snap.results, lo);
    setResults(resultsRef.current);
    totalsRef.current = mapKeys(snap.totals, lo);
    setTotals(totalsRef.current);
    const newRows = snap.rows ?? [];
    // une nouvelle ligne : les cases se retournent avec leur son, comme chez l'hôte
    if (newRows.length > lastRows.current && newRows.length) {
      const marks = newRows[newRows.length - 1].marks;
      marks.forEach((mk, i) => setTimeout(() => sfx(mk), i * FLIP + 150));
      busyRef.current = false;
    }
    lastRows.current = newRows.length;
    rowsRef.current = newRows;
    setRows(newRows);
    const mine = ord[snap.turnPos ?? 0] === 'me' && snap.phase === 'turn';
    if (!mine || !typedRef.current) setTyping(snap.typed ?? '');
    if (mine && newRows.length && typedRef.current === newRows[newRows.length - 1].guess) setTyping('');
    setRevealRow(snap.revealRow ?? null);
    // chrono : mesuré avec MON horloge à partir de la réception (les horloges des téléphones peuvent différer)
    if (snap.turnStartAt !== lastTurnStart.current) {
      lastTurnStart.current = snap.turnStartAt ?? 0;
      const hostElapsed = snap.sentAt && snap.turnStartAt ? Math.max(0, snap.sentAt - snap.turnStartAt) : 0;
      turnStartRef.current = Date.now() - hostElapsed;
    }
    turnTotalRef.current = snap.turnTotal ?? 0;
    setTurnEnd(snap.turnEnd ?? null);
    setSummary(snap.summary ? { ...snap.summary, qualified: snap.summary.qualified.map(lo), eliminated: snap.summary.eliminated.map(lo) } : null);
    setChampion(snap.champion ? lo(snap.champion) : null);
    setStreaks(mapKeys(snap.streaks, lo));
    setSeatPlan(snap.plan ?? []);
    setRequestsOpen(!snap.closed);
    setQueue(
      (snap.queue ?? []).map((x) => ({
        p: { id: lo(x.id), name: x.name, photo: x.photo ?? faceOf(x.name, 300), real: x.real, me: x.id === myUid, skill: 0 },
        status: x.status,
      })),
    );
    if (snap.phase !== lastPhase.current) {
      if (snap.phase === 'turn') {
        sfx('turn');
        if (mine) {
          busyRef.current = false;
          void hx.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        }
      }
      if (snap.phase === 'turnEnd' && snap.turnEnd) sfx(snap.turnEnd.found ? 'win' : 'fail');
      if (snap.phase === 'champion') sfx('win');
      lastPhase.current = snap.phase;
      go(snap.phase);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap]);

  // je viens de monter sur scène
  const wasOnStage = useRef(false);
  useEffect(() => {
    if (follower && meOnStage && !wasOnStage.current) toast.show('À toi ! Tu montes sur scène 🎤');
    wasOnStage.current = meOnStage;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meOnStage]);

  // les vrais commentaires du live (chez un spectateur)
  const feed = useLiveChatFeed(follower ? follow!.room : null, 20);
  useGone(feed, (ids) => chat.drop(ids));
  const seenMsgs = useRef(new Set<string>());
  useEffect(() => {
    for (const m of feed) {
      if (seenMsgs.current.has(m.id)) continue;
      seenMsgs.current.add(m.id);
      if (m.uid !== myUid) chat.push(m.pseudo, m.text, false, m.uid, m.id, quoted(m));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed]);
  const press = (k: string) => {
    if (!myTurn || busyRef.current) return;
    if (k === '⌫') {
      tap();
      setTyping(typedRef.current.slice(0, -1));
      if (follower) sendMove(follow!.room, { typed: typedRef.current, seq: Date.now() }).catch(() => {});
      return;
    }
    if (k === 'OK') {
      const word = typedRef.current;
      if (word.length < len) {
        sfx('bad');
        return toast.show(`Il faut ${len} lettres`);
      }
      if (follower) return submitToHost(word);
      return submit(word, true);
    }
    if (typedRef.current.length >= len) return;
    sfx('key');
    setTyping(typedRef.current + k);
    if (follower) sendMove(follow!.room, { typed: typedRef.current, seq: Date.now() }).catch(() => {});
  };
  /** Ma proposition, vérifiée ici (longueur, début, dictionnaire), puis envoyée à l'hôte qui la colore */
  const submitToHost = (word: string) => {
    const err =
      word.length !== len
        ? `Il faut ${len} lettres`
        : !word.startsWith(startLetters)
          ? `Le mot commence par ${startLetters}`
          : !isWord(word) && !pool(len).includes(word)
            ? 'Ce mot n’est pas dans le dictionnaire'
            : null;
    if (err) {
      sfx('bad');
      toast.show(err);
      Animated.sequence([10, -10, 7, -7, 0].map((x) => Animated.timing(shake, { toValue: x, duration: 55, useNativeDriver: true }))).start(() => setTyping(''));
      return;
    }
    busyRef.current = true;
    sendMove(follow!.room, { guess: word, typed: word, seq: Date.now() }).catch(() => {
      busyRef.current = false;
      toast.show('Connexion perdue, réessaie');
    });
  };

  const dock = useLiveDock({
    room: sharedRoom,
    isHost: realHost,
    hostUid: follower ? follow!.uid : myUid,
    hostName: follower ? follow!.pseudo : (profile?.pseudo ?? ''),
    title: 'Mot d’Or',
    start: follow,
    media,
    off: quiet,
    ended,
    onClose,
    onEnd: setOver,
    recap: () => recapRows(recap.current, 'Mots trouvés', false),
    inviteText: 'à jouer à Mot d’Or',
    onSend: (raw, reply) => {
      // insultes masquées avant l'affichage et l'envoi
      const t = filterText(raw);
      chat.push(profile?.pseudo ?? 'Toi', t, true, myUid || undefined, undefined, reply && { user: reply.pseudo, text: reply.text });
      onAir.send(t, reply);
      if (follower) sendLiveMessage(follow!.room, profile?.pseudo ?? 'Invité', t, reply).catch(() => {});
    },
    ask:
      follower && !meOnStage
        ? {
            title: 'Demander à jouer à Mot d’Or',
            cta: 'Demander à jouer',
            free: phase === 'room' ? Math.max(openFree + stage.filter(isIA).length, reservedForMe ? 1 : 0) : 0,
            when: seatNow ? 'Tu t’assois dans un instant.' : autoSeat ? 'Tu montes à la prochaine partie, dans l’ordre d’arrivée.' : 'Si l’hôte t’accepte, tu montes à la prochaine partie.',
            asked,
            closed: requestsOpen || reservedForMe ? null : 'L’hôte a fermé les demandes pour le moment.',
            send: () => st.request(profile?.pseudo ?? 'Invité'),
            cancel: st.cancelRequest,
          }
        : null,
    tools: (
      <>
        {follower && !meOnStage ? null : (
          <BarButton icon="people-outline" label="Liste d’attente" badge={realHost ? queue.filter((x) => x.status === 'waiting').length : 0} onPress={() => setDrawer(true)} />
        )}
        <BarButton node={<Image source={throwImage('tomato')} style={{ width: 25, height: 25 }} contentFit="contain" />} label="Lancer quelque chose" onPress={() => setThrowOpen(true)} />
      </>
    ),
    more: [
      ...(follower && meSeated ? [{ icon: guest.cam ? ('video-off-outline' as const) : ('video-outline' as const), label: guest.cam ? 'Couper ma caméra' : 'Allumer ma caméra', onPress: () => guest.setCam((v) => !v) }] : []),
      { icon: soundOn ? 'volume-high' : 'volume-off', label: soundOn ? 'Couper les effets sonores' : 'Remettre les effets sonores', onPress: () => setSoundOn((x) => !x) },
      { icon: 'book-open-variant', label: 'Règles du jeu', onPress: () => setRulesOpen(true) },
    ],
  });

  // ── mise en page ──
  const boardInner = width - 24 - 4 - 20;
  // la grille prend toute la largeur du cadre ; les cases grandissent aussi en hauteur sur les grands écrans
  const gridW = boardInner;
  const tileW = Math.floor((gridW - (len - 1) * 5) / len);
  // en live : le clavier (ou les commentaires), les joueurs et la barre du bas doivent tenir ensemble à l'écran
  const tight = !training && !quiet;
  const maxTileH = tight ? Math.max(28, Math.min(44, Math.floor((height - 664) / 6))) : Math.max(34, Math.min(46, Math.floor((height - 590) / 6.2)));
  const tileH = Math.min(maxTileH, Math.max(30, tileW));
  const camW = (width - 24 - 3 * 8) / 4;
  const chatRows = Math.max(1, Math.ceil(chatH / 46)); // pendant ton tour, pas de ligne coupée sous le clavier
  const timeTotal = turnTime(len, level);
  const clock = phase === 'turn' ? timeLeft : phase === 'intro' ? timeTotal : phase === 'turnEnd' ? timeLeft : timeTotal;
  const champStreak = champion ? (streaks[champion] ?? 1) : 0;

  const statusOf = (p: P): { text: string; icon: keyof typeof Ionicons.glyphMap; color: string } => {
    if (out.includes(p.id)) return { text: 'Éliminé', icon: 'close-circle', color: RED };
    if (phase === 'lobby') return { text: 'Prêt', icon: 'ellipsis-horizontal-circle', color: '#C9B8FF' };
    if (phase === 'champion' && p.id === champion) return { text: 'Champion', icon: 'trophy', color: GOLD };
    const r = results[p.id];
    if (phase === 'levelEnd' && summary?.qualified.includes(p.id)) return { text: 'Qualifié', icon: 'checkmark-circle', color: GREEN };
    if (r) return r.found ? { text: 'Trouvé', icon: 'checkmark-circle', color: GREEN } : { text: 'Échec', icon: 'close-circle', color: RED };
    if (p.id === activeId && (phase === 'turn' || phase === 'intro'))
      return { text: p.me ? 'À toi !' : 'En jeu', icon: 'ellipsis-horizontal-circle', color: GOLD };
    if (order.includes(p.id)) return { text: 'À venir', icon: 'ellipsis-horizontal-circle', color: '#C9B8FF' };
    return { text: 'En attente', icon: 'ellipsis-horizontal-circle', color: '#C9B8FF' };
  };
  const triesOf = (p: P) => {
    const r = results[p.id];
    if (r) return r.tries;
    if (p.id === activeId && (phase === 'turn' || phase === 'turnEnd') && rows.length) return rows.length;
    return null;
  };

  // la grille : les lignes jouées, la ligne en cours (avec ce qui est déjà connu), puis les lignes vides
  const gridRows = Array.from({ length: MAX_TRIES }).map((_, r) => {
    const played = rows[r];
    if (played) return played.guess.split('').map((ch, i) => ({ ch, mark: played.marks[i], hint: false, given: false }));
    const current = r === rows.length && (phase === 'turn' || phase === 'intro') && hasWord;
    return Array.from({ length: len }).map((__, i) => {
      if (!current) return { ch: '', mark: null as Mark | null, hint: false, given: false };
      const t = typed[i];
      if (t) return { ch: t, mark: null, hint: false, given: false };
      return { ch: known[i] ?? '', mark: null, hint: !!known[i], given: i < given };
    });
  });

  return (
    <View style={{ flex: 1, backgroundColor: '#07061A' }}>
      <Backdrop />

      {/* dans le fil d'accueil (quiet), on ne voit que la grille et les joueurs, comme un live TikTok */}
      {quiet && <View style={{ height: T + 6 }} />}
      {/* ── en-tête ── */}
      {!quiet && (
      <View style={[styles.header, { paddingTop: T - 2 }]}>
        <Pressable onPress={dock.quit} hitSlop={8} style={styles.roundBtn}>
          <Ionicons name="chevron-back" size={19} color="#fff" />
        </Pressable>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={styles.title} numberOfLines={1}>
            Mot d’Or <Text style={styles.titleZembo}>ZEMBO</Text>
          </Text>
          <View style={styles.liveRow}>
            {training ? (
              <View style={styles.trainBadge}>
                <Text style={styles.trainText}>ENTRAÎNEMENT · {LEVEL_LABEL[level].toUpperCase()}</Text>
              </View>
            ) : (
              <>
                <View style={styles.liveBadge}>
                  <Text style={styles.liveText}>LIVE</Text>
                </View>
                <View style={styles.viewers}>
                  <Ionicons name="eye-outline" size={12} color="#fff" />
                  <Text style={styles.viewersText}>{follower ? (followAir?.viewers ?? 0) : onAir.viewers}</Text>
                </View>
              </>
            )}
          </View>
        </View>
      </View>

      )}

      {/* ── manche, longueur du mot, chrono ── */}
      {!quiet && (
      <View style={styles.infoRow}>
        <View style={styles.infoPill}>
          <Text style={styles.infoText}>
            Manche <Text style={{ color: GOLD }}>{levelIdx + 1}</Text>/{LEVELS.length}
          </Text>
        </View>
        <View style={[styles.infoPill, { flex: 1 }]}>
          <Text style={styles.infoText} numberOfLines={1}>
            {tiebreak ? 'Départage · ' : retry ? `Reprise ${retry}/2 · ` : 'Mot de '}
            <Text style={styles.infoBig}>{len}</Text> lettres
          </Text>
        </View>
        <View style={[styles.infoPill, phase === 'turn' && clock <= 10 && { borderColor: RED }]}>
          <Ionicons name="stopwatch-outline" size={15} color={phase === 'turn' && clock <= 10 ? RED : '#fff'} />
          <Text style={[styles.infoText, { fontVariant: ['tabular-nums'] }, phase === 'turn' && clock <= 10 && { color: RED }]}>{fmt(clock)}</Text>
        </View>
      </View>

      )}

      {/* ── légende, en tout petit ── */}
      {!quiet && (
      <View style={styles.legendLine}>
        <Legend color={GREEN} text="Bien placée" />
        <Legend color={YELLOW} text="Mal placée" />
        <Legend color={GREY} text="Absente" />
      </View>

      )}
      {/* ── la grille ── */}
      <View style={styles.boardWrap}>
        <View style={styles.board}>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            {gridRows.map((cells, r) => {
              const isCurrent = r === rows.length && phase === 'turn';
              return (
                <Animated.View key={r} style={[styles.gridRow, { gap: 5 }, isCurrent && { transform: [{ translateX: shake }] }]}>
                  {cells.map((c, i) => (
                    <Tile
                      key={i}
                      w={tileW}
                      h={tileH}
                      ch={c.ch}
                      mark={c.mark}
                      delay={revealRow === r ? i * FLIP : undefined}
                      hint={c.hint}
                      given={c.given}
                      cursor={isCurrent && myTurn && i === typed.length}
                    />
                  ))}
                </Animated.View>
              );
            })}

            {/* bandeaux : au tour de…, mot trouvé, mot non trouvé */}
            {phase === 'intro' && active && (
              <FadeIn style={styles.banner} pointerEvents="none">
                <Image source={active.photo} style={styles.bannerAv} />
                <Text style={styles.bannerText}>{active.me ? 'À toi de jouer !' : `Au tour de ${active.name} !`}</Text>
                <Text style={styles.bannerSub}>
                  {len} lettres · {MAX_TRIES} essais · {fmt(timeTotal)}
                </Text>
              </FadeIn>
            )}
            {phase === 'turnEnd' && turnEnd && (
              <FadeIn style={[styles.banner, turnEnd.found && styles.bannerWin]} pointerEvents="none">
                <Text style={[styles.bannerText, turnEnd.found && { color: GOLD }]}>{turnEnd.found ? 'MOT TROUVÉ !' : 'Mot non trouvé'}</Text>
                <View style={{ flexDirection: 'row', gap: 3, marginTop: 6 }}>
                  {turnEnd.word.split('').map((ch, i) => (
                    <View key={i} style={[styles.solTile, { backgroundColor: turnEnd.found ? GREEN : '#3A2E6E' }]}>
                      <Text style={styles.solText}>{ch}</Text>
                    </View>
                  ))}
                </View>
                {turnEnd.found && <Text style={styles.bannerPts}>+{turnEnd.pts} pts</Text>}
              </FadeIn>
            )}
          </View>
        </View>
      </View>

      {/* ── les 4 joueurs ── */}
      <View style={styles.players}>
        {(stage.length ? stage : training ? [ME, ...trio] : lobbyPlayers(hostPlays)).map((p) => {
          const st = statusOf(p);
          const isActive = p.id === activeId && (phase === 'turn' || phase === 'intro');
          const isOut = out.includes(p.id);
          const tries = triesOf(p);
          const crown = streaks[p.id] ?? 0;
          // l'état réel du micro : la règle du jeu, et le bouton de chacun (un joueur peut couper le sien)
          const micOn = (phase !== 'turn' || p.id === activeId) && (p.me ? myMic : !p.real || media.status !== 'on' || media.micOn(p.id));
          return (
            <Pressable
              key={p.id}
              ref={tileRef(p.id)}
              style={{ width: camW }}
              onPress={() => {
                tap();
                setFocus(p);
              }}
            >
              <View style={[styles.cam, p.me && styles.camMe, isOut && { opacity: 0.45 }]}>
                <Face p={p} style={StyleSheet.absoluteFill} />
                {p.me && <CameraFeed trackRef={media.cameraOf('me')} mirror={media.facing === 'user'} style={StyleSheet.absoluteFill} />}
                {!p.me && p.real && <CameraFeed trackRef={media.cameraOf(p.id)} style={StyleSheet.absoluteFill} />}
                {/* pas d'ombre sombre sur la caméra : le nom reste lisible grâce à l'ombre du texte */}
                {!!awayEnds[p.id] && !p.me && <AwayBadge endsAt={awayEnds[p.id]} />}
                {crown > 0 && (
                  <View style={styles.crown} pointerEvents="none">
                    <Text style={{ fontSize: 17 }}>👑</Text>
                    {crown > 1 && <Text style={styles.crownN}>{crown}</Text>}
                  </View>
                )}
                <View style={[styles.mic, !micOn && { backgroundColor: 'rgba(229,72,77,0.85)' }]}>
                  <Ionicons name={micOn ? 'mic' : 'mic-off'} size={11} color="#fff" />
                </View>
                {p.me && media.status === 'on' && (phase !== 'turn' || myTurn) && (
                  <Pressable
                    onPress={() => {
                      tap();
                      toast.show(myMic ? '🔇 Ton micro est coupé' : '🎤 Ton micro est ouvert');
                        setMyMic(!myMic);
                    }}
                    hitSlop={10}
                    style={[styles.myMicBtn, !myMic && { backgroundColor: RED }]}
                    accessibilityLabel={myMic ? 'Couper mon micro' : 'Ouvrir mon micro'}
                  >
                    <Ionicons name={myMic ? 'mic' : 'mic-off'} size={12} color="#fff" />
                  </Pressable>
                )}
                <View style={styles.camBottom}>
                  <Text style={styles.camName} numberOfLines={1}>
                    {nameOf(p)}
                  </Text>
                  <View style={styles.statusRow}>
                    <Ionicons name={st.icon} size={13} color={st.color} />
                    <Text style={[styles.statusText, { color: st.color === GOLD ? GOLD : '#fff' }]} numberOfLines={1}>
                      {st.text}
                    </Text>
                  </View>
                  <View style={[styles.triesPill, tries == null && styles.triesEmpty]}>
                    <Text style={[styles.triesText, tries == null && { color: 'rgba(255,255,255,0.5)' }]}>
                      {tries == null ? '—' : `${tries} essai${tries > 1 ? 's' : ''}`}
                    </Text>
                  </View>
                </View>
              </View>
              {isActive && <ActiveGlow />}
              {p.me && !training && !preview && !quiet && !isOut && ['room', 'intro', 'turn', 'turnEnd', 'levelEnd'].includes(phase) && (
                <Pressable onPress={quitGame} hitSlop={6} style={styles.quitPill}>
                  <Text style={styles.quitPillText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{phase === 'room' ? 'Quitter la place' : '🏳️ Forfait'}</Text>
                </Pressable>
              )}
            </Pressable>
          );
        })}
      </View>

      {/* ── clavier quand c'est ton tour, sinon progression et commentaires ── */}
      {quiet ? null : myTurn ? (
        <>
          <View style={styles.keyboard}>
            <Text style={styles.kbInfo}>
              Essai {rows.length + 1}/{MAX_TRIES} · le mot commence par {startLetters}
            </Text>
            {KEYS.map((row, r) => (
              <View key={r} style={styles.kbRow}>
                {row.split('').map((k) => (
                  <Key low={tight} key={k} label={k} onPress={() => press(k)} />
                ))}
                {r === 2 && <Key low={tight} label="⌫" wide onPress={() => press('⌫')} />}
                {r === 2 && <Key low={tight} label="Valider" ok onPress={() => press('OK')} />}
              </View>
            ))}
          </View>
          {/* pas la place pour une ligne entière de commentaires sous le clavier : on n'en montre pas une moitié */}
          {!training && height < 900 ? (
            <View style={{ flex: 1 }} />
          ) : (
            <View style={styles.chatWrap} onLayout={(e) => setChatH(e.nativeEvent.layout.height)}>
              <View style={styles.chat}>
                {!training && <LiveChat msgs={chat.msgs} max={chatRows} {...dock.chat} style={{ paddingHorizontal: 0, width: '100%' }} />}
              </View>
            </View>
          )}
        </>
      ) : (
        <>
          {phase !== 'room' && <Progress levelIdx={levelIdx} started={phase !== 'lobby'} />}
          {/* salle d'attente : les commentaires passent au-dessus du voile, on doit pouvoir lire et répondre */}
          <View style={[{ marginTop: 8 }, phase === 'room' && { zIndex: 40, marginTop: 'auto' }]} pointerEvents="box-none">{!training && dock.mod.notice}</View>
          <View pointerEvents="box-none" style={[styles.chatWrap, phase === 'room' && { zIndex: 40, flex: 0, height: 108 }]} onLayout={(e) => setChatH(e.nativeEvent.layout.height)}>
            <View style={styles.chat}>
              {!training && <LiveChat msgs={chat.msgs} max={chatRows} {...dock.chat} style={{ paddingHorizontal: 0, width: '100%' }} />}
            </View>
          </View>
        </>
      )}

      {/* ── barre du bas ── */}
      {quiet ? null : training ? (
        <View style={[styles.trainBar, { paddingBottom: padBottom(insets.bottom, 6, 10) }]}>
          <Text style={styles.trainBarText}>🎯 Entraînement contre l’ordinateur · niveau {LEVEL_LABEL[level]}</Text>
        </View>
      ) : (
        // au-dessus du voile des cartes (salle d'attente, résultats) : on peut toujours commenter, offrir, demander à jouer
        <KeyboardAvoidingView behavior="position" style={phase !== 'lobby' && { zIndex: 40 }}>
          {dock.bar}
        </KeyboardAvoidingView>
      )}

      {floaters.layer}
      <GameThrowLayer events={throws.events} tileOf={(uid) => tiles.current.get(uid)} />
      {!quiet && dock.layer}
      {follower && !quiet && (
        <GuestPrepare
          open={guest.open && !ended}
          title={meSeated ? 'C’est à toi de jouer !' : 'Tu es accepté(e) : c’est bientôt à toi'}
          timed={meSeated}
          host={follow!.pseudo}
          name={profile?.pseudo ?? ''}
          cam={guest.cam}
          mic={myMic}
          onCam={() => guest.setCam((v) => !v)}
          onMic={() => setMyMic((v) => !v)}
          onGo={guest.go}
          onLeave={() => {
            // je ne joue pas : ma place, ou ma demande, est rendue
            guest.refuse();
            st.cancelRequest().catch(() => {});
            st.leave().catch(() => {});
            toast.show('Tu restes spectateur');
          }}
        />
      )}
      <ThrowPicker
        open={throwOpen}
        onClose={() => setThrowOpen(false)}
        gold={GOLD}
        targets={stage.filter((p) => !p.me).map((p) => ({ id: p.id, uid: toUid(p.id), name: nameOf(p), photo: p.photo, real: !!p.real }))}
        onThrow={(uid, kind) => throws.throwAt(uid, kind)}
      />

      {/* ── écrans par-dessus ── */}
      {phase === 'lobby' && follower && (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', padding: 30 }]} pointerEvents="none">
          <Text style={[styles.cardTitle, { textAlign: 'center' }]}>La partie va commencer…</Text>
        </View>
      )}
      {phase === 'lobby' && !follower && (
        <Lobby
          top={T + 56}
          mode={mode}
          setMode={(m) => {
            tap();
            setMode(m);
            // en duo et entre amis, l'hôte joue toujours
            if (m === 'duo' || m === 'amis') setHostPlays(true);
          }}
          level={level}
          setLevel={(l) => {
            setLevel(l);
            setTrio(pickTrio(l));
          }}
          hostPlays={hostPlays}
          setHostPlays={setHostPlays}
          realHost={realHost}
          seatPlan={seatPlan}
          setSeatPlan={setSeatPlan}
          players={training ? [ME, ...trio] : duo ? [ME, lobbyPlayers(false)[0]] : lobbyPlayers(hostPlays)}
          onStart={() => {
            void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            setCamReady(!training && hostPlays);
            if (realHost && !training) {
              // vrai live : la salle d'attente s'ouvre, les amis invités et les spectateurs s'assoient
              setStage(hostPlays ? [ME] : []);
              go('room');
              return;
            }
            startGame(training ? [ME, ...trio] : duo ? [ME, lobbyPlayers(false)[0]] : lobbyPlayers(hostPlays));
          }}
          onClose={onClose}
        />
      )}
      {/* salle d'attente du vrai live : les places, et qui s'assoit */}
      {phase === 'room' && !quiet && (
        <Cover top={T + 56}>
          <Text style={styles.cardTitle}>{follower ? 'Salle d’attente' : 'Qui va jouer ?'}</Text>
          <Text style={styles.cardSub}>
            {duo ? '⚔️ Duo' : amis ? '💛 Entre amis' : '🏆 Tournoi'} · {Math.min(stage.length, size)}/{size} joueurs
          </Text>
          {stage.map((p) => (
            <View key={p.id} style={styles.resRow}>
              <Face p={p} style={styles.resAv} />
              <Text style={[styles.resName, { flex: 1 }]} numberOfLines={1}>
                {nameOf(p)}
              </Text>
              <Text style={[styles.resTotal, { color: GREEN }]}>✅ Assis</Text>
            </View>
          ))}
          {reservedFree.map(({ x, i }) => {
            const mine = x!.uid === myUid;
            return (
              <Pressable
                key={`ami-${i}`}
                style={[styles.resRow, { borderWidth: 1, borderColor: GOLD2 }]}
                onPress={() => {
                  if (follower) return mine ? askToPlay() : toast.show(`Place réservée à @${x!.pseudo}`);
                  Alert.alert(`Place réservée à @${x!.pseudo}`, 'Il a reçu ton invitation. Tu veux plutôt ouvrir cette place à tout le monde ?', [
                    { text: 'Garder', style: 'cancel' },
                    { text: 'Ouvrir la place', onPress: () => setSeatPlan((pl) => pl.map((y, k) => (k === i ? null : y))) },
                  ]);
                }}
              >
                <Avatar uid={x!.uid} name={x!.pseudo} size={38} />
                <Text style={[styles.resName, { flex: 1 }]} numberOfLines={1}>
                  {mine ? 'Ta place' : `@${x!.pseudo}`}
                </Text>
                <Text style={styles.resTotal}>{mine ? (st.role === 'requested' ? 'Tu t’assois…' : 'Touche pour jouer') : '💛 Réservée'}</Text>
              </Pressable>
            );
          })}
          {Array.from({ length: planned ? Math.min(openFree, Math.max(0, size - stage.length - reservedFree.length)) : Math.max(0, size - stage.length) }, (_, i) => (
            <Pressable
              key={`libre-${i}`}
              style={[styles.resRow, { borderWidth: 1, borderStyle: 'dashed', borderColor: GOLD2 }]}
              onPress={() => (follower ? askToPlay() : setDrawer(true))}
            >
              <View style={[styles.resAv, { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' }]}>
                <Text style={{ color: GOLD, fontSize: 22, fontWeight: '800' }}>+</Text>
              </View>
              <Text style={[styles.resName, { flex: 1 }]}>Place libre</Text>
              <Text style={styles.resTotal}>{follower && !meOnStage ? (asked ? (autoSeat ? 'Tu t’assois…' : 'Demande envoyée') : autoSeat ? 'Jouer' : 'Demander') : follower ? '' : 'Choisir'}</Text>
            </Pressable>
          ))}
          <Text style={[styles.formHint, { marginTop: 6 }]}>
            {!follower
              ? autoSeat
                ? 'Les spectateurs qui demandent à jouer s’assoient ici tout seuls. Touche une place pour inviter un ami ou ajouter un joueur IA.'
                : 'Tes amis invités s’assoient tout seuls. Touche une place pour accepter une demande, inviter un ami ou ajouter un joueur IA.'
              : meOnStage
                ? 'Tu es assis 🎤 La partie commence quand l’hôte est prêt.'
                : reservedForMe
                  ? 'Ta place t’attend 💛 Touche-la pour jouer.'
                  : !autoSeat
                    ? 'Touche une place libre pour demander à jouer : l’hôte choisit qui monte.'
                    : openFree > 0
                      ? 'Touche une place libre pour jouer.'
                      : asked
                        ? 'Ta demande est envoyée ✓ Tu montes dès qu’une place se libère.'
                        : 'Toutes les places sont prises. Touche le petit bonhomme + en bas pour entrer dans la file d’attente.'}
          </Text>
          {follower && meOnStage && (
            <Pressable onPress={quitGame} style={{ alignSelf: 'center', marginTop: 4, padding: 6 }}>
              <Text style={styles.quitPillText}>Quitter ma place</Text>
            </Pressable>
          )}
          {!follower && (
            <Pressable
              onPress={() => {
                tap();
                startFromRoom();
              }}
            >
              {stage.length < 2 ? (
                <View style={[styles.cta, styles.ctaWait]}>
                  <Text style={[styles.ctaText, { color: GOLD }]}>{`Encore ${2 - stage.length} joueur${stage.length ? '' : 's'} pour commencer`}</Text>
                </View>
              ) : (
                <LinearGradient colors={goldGradient} style={styles.cta}>
                  <Ionicons name="play" size={18} color={INK} />
                  <Text style={styles.ctaText}>{`Commencer la partie à ${Math.min(stage.length, size)}`}</Text>
                </LinearGradient>
              )}
            </Pressable>
          )}
          {!follower && (
            <Pressable onPress={dock.quit} style={{ alignSelf: 'center', marginTop: 12, padding: 6 }}>
              <Text style={styles.quit}>Terminer le live</Text>
            </Pressable>
          )}
        </Cover>
      )}
      {phase === 'levelEnd' && summary && <LevelEnd s={summary} players={stage} results={results} totals={totals} top={T + 110} />}
      {phase === 'champion' && champion && (
        <ChampionCard
          top={T + 70}
          champ={stage.find((p) => p.id === champion)!}
          streak={champStreak}
          ranking={[...stage].sort((a, b) => (totals[b.id] ?? 0) - (totals[a.id] ?? 0))}
          totals={totals}
          accepted={accepted.map((x) => x.p)}
          pending={pending.map((x) => x.p)}
          onInvite={inviteNext}
          onChoose={() => setDrawer(true)}
          onStart={newGame}
          slots={size - 1}
          amis={amis}
          tournoi={mode === 'live'}
          auto={realHost && champion ? nextUp(stage.find((p) => p.id === champion) ?? ME) : undefined}
          training={training}
          viewer={follower}
          onReplay={() => {
            const t = pickTrio(level);
            setTrio(t);
            startGame([ME, ...t]);
          }}
          onLobby={() => {
            setStage([]);
            go('lobby');
          }}
          onClose={follower ? onClose : dock.quit}
        />
      )}

      <QueueDrawer
        open={drawer}
        onClose={() => setDrawer(false)}
        queue={queue}
        top={T}
        requestsOpen={requestsOpen}
        meOnStage={meOnStage}
        playing={phase !== 'champion' && phase !== 'lobby' && phase !== 'room'}
        onToggleRequests={() => {
          tap();
          setRequestsOpen((o) => !o);
        }}
        onInvite={(id) => invite([id])}
        onInviteNext={inviteNext}
        onRemove={(id) => removeFromQueue(id, 'a été retiré de la liste')}
        onRefuse={(id) => removeFromQueue(id, ': demande refusée')}
        onAsk={askToPlay}
        askedAt={realHost ? (id) => st.requests.find((r) => r.uid === id)?.at : undefined}
        asked={asked}
        viewer={follower}
        auto={mode === 'live'}
        ia={realHost ? IA_POOL.filter((b) => !stage.some((x) => x.id === b.id) && !queue.some((x) => x.p.id === b.id)) : []}
        onPickIA={pickIA}
        onFriends={
          realHost
            ? () => {
                tap();
                setDrawer(false);
                setTimeout(dock.openInvite, 260);
              }
            : undefined
        }
        room={phase === 'room'}
        onLeave={() => {
          if (follower) {
            st.cancelRequest().catch(() => {});
            return toast.show('Tu as quitté la liste');
          }
          removeFromQueue('me', 'as quitté la liste');
        }}
      />


      <Sheet open={rulesOpen} onClose={() => setRulesOpen(false)} title="Règles de Mot d’Or" subtitle="Trouve ton mot en 6 essais">
        <Text style={styles.rules}>
          {[
            '• 4 joueurs sur scène jouent chacun leur tour, chacun avec son propre mot.',
            '• La première lettre est donnée (les deux premières pour 9 lettres).',
            '• Vert : bien placée. Jaune : présente mais mal placée. Gris : absente.',
            '• 6 niveaux : de 4 à 9 lettres. Ceux qui trouvent passent, les autres descendent.',
            '• Un seul trouve : il est champion. Personne : on rejoue le niveau (2 fois au plus).',
            '• Points : longueur × 10, + bonus selon les essais (+30 en 1 essai… +5 en 6) et la rapidité.',
            '• Le champion reste sur scène, 3 nouveaux joueurs montent.',
          ].join('\n')}
        </Text>
      </Sheet>

      {joined != null && (
        <View style={[StyleSheet.absoluteFill, styles.popWrap]}>
          <FadeIn style={styles.pop}>
            <Text style={{ fontSize: 36, textAlign: 'center' }}>🙋</Text>
            <Text style={styles.cardTitle}>Demande envoyée !</Text>
            <Text style={styles.popPlace}>
              Tu es à la <Text style={{ color: GOLD }}>{joined === 1 ? '1re' : `${joined}e`}</Text> place
            </Text>
            <View style={styles.popRule}>
              <Ionicons name="videocam" size={18} color={GOLD} />
              <Text style={styles.popRuleText}>Pour monter sur scène, la caméra est obligatoire. Tu seras invité quand ce sera ton tour.</Text>
            </View>
            <Pressable onPress={() => setJoined(null)}>
              <LinearGradient colors={goldGradient} style={styles.cta}>
                <Text style={styles.ctaText}>J’ai compris</Text>
              </LinearGradient>
            </Pressable>
          </FadeIn>
        </View>
      )}
      <UserProfile target={profileOf} onClose={() => setProfileOf(null)} />
      <PlayerSheet
        player={focus ? { ...focus, uid: focus.real && !focus.me ? focus.id : undefined } : null}
        onOpenProfile={(uid, name) => setProfileOf({ uid, pseudo: name, name })}
        about={focus?.about ?? (focus && !focus.me ? 'Joueur Zembo' : undefined)}
        stats={
          focus
            ? [
                `${totals[focus.id] ?? 0} points dans cette partie`,
                streaks[focus.id]
                  ? `👑 ${streaks[focus.id]} victoire${streaks[focus.id] > 1 ? 's' : ''} de suite`
                  : out.includes(focus.id)
                    ? 'Éliminé de cette partie'
                    : 'En course',
                training ? `Niveau ${LEVEL_LABEL[level]}` : 'Sur scène en direct',
              ]
            : []
        }
        gifts={GIFTS}
        actions={!training}
        onThrow={focus && !focus.me ? (kind) => throws.throwAt(toUid(focus.id), kind) : undefined}
        onClose={() => setFocus(null)}
        onGift={(g) => {
          if (!focus) return;
          floaters.add(g.emoji, undefined, undefined, true);
          chat.push(profile?.pseudo ?? 'Toi', `a envoyé ${g.emoji} ${g.name} à ${focus.name}`, true);
          toast.show(`${g.emoji} ${g.name} envoyé à ${focus.name} !`);
        }}
        onApplaud={() => {
          if (!focus) return;
          tap();
          for (let k = 0; k < 5; k++) setTimeout(() => floaters.add('👏', width / 2 - 60 + Math.random() * 120, T + 520), k * 110);
          chat.push(profile?.pseudo ?? 'Toi', `👏 applaudit ${focus.name}`, true);
        }}
      />
      <Toast text={toast.text} top={T + 110} />
      {/* l'hôte a terminé son live */}
      {hostWaiting && (
        <View style={[styles.hostWait, { top: T + 54 }]} pointerEvents="none">
          <Text style={styles.hostWaitTitle}>⏳ L’hôte a perdu la connexion</Text>
          <Text style={styles.hostWaitSub}>
            On l’attend encore {Math.floor(Math.max(0, HOST_GONE_MS - silent) / 60000)}:{String(Math.floor((Math.max(0, HOST_GONE_MS - silent) % 60000) / 1000)).padStart(2, '0')} · la partie reprend dès son retour
          </Text>
        </View>
      )}
      {!!over && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 200 }]}>
          <LiveReport live={over} onClose={onClose} />
        </View>
      )}
    </View>
  );
}

const lobbyPlayers = (hostPlays: boolean): P[] => {
  const base = [person('moussa', 'Moussa', 0.95), person('aicha', 'Aïcha', 0.9, 'Aïssatou'), person('kevin', 'Kevin', 0.87), person('sarah', 'Sarah', 0.92)];
  return hostPlays ? [ME, ...base.slice(0, 3)] : base;
};

// ── Une case de la grille : elle se retourne pour montrer sa couleur ──
function Tile({
  ch,
  mark,
  delay,
  w,
  h,
  hint,
  given,
  cursor,
}: {
  ch: string;
  mark: Mark | null;
  delay?: number;
  w: number;
  h: number;
  hint: boolean;
  given: boolean;
  cursor: boolean;
}) {
  const flip = useRef(new Animated.Value(mark ? 1 : 0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const [shown, setShown] = useState<Mark | null>(mark);
  useEffect(() => {
    if (!mark) {
      flip.setValue(0);
      setShown(null);
      return;
    }
    if (delay == null) {
      flip.setValue(1);
      setShown(mark);
      return;
    }
    flip.setValue(0);
    setShown(null);
    Animated.timing(flip, { toValue: 0.5, duration: 160, delay, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
      setShown(mark);
      Animated.timing(flip, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    });
  }, [mark, delay, flip]);
  useEffect(() => {
    if (!ch || mark || hint || given) return;
    pop.setValue(1.15);
    Animated.spring(pop, { toValue: 1, friction: 4, useNativeDriver: true }).start();
  }, [ch, mark, hint, given, pop]);
  const rotateX = flip.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '90deg', '0deg'] });
  const bg = shown === 'ok' ? GREEN : shown === 'near' ? YELLOW : shown === 'no' ? GREY : '#14112E';
  return (
    <Animated.View
      style={[
        styles.tile,
        {
          width: w,
          height: h,
          borderRadius: Math.round(Math.min(w, h) * 0.2),
          backgroundColor: bg,
          transform: [{ perspective: 500 }, { rotateX }, { scale: pop }],
        },
        shown && styles.tileDone,
        cursor && styles.tileCursor,
        given && styles.tileGiven,
      ]}
    >
      {!!ch && (
        <Text
          style={[
            styles.tileText,
            { fontSize: Math.round(Math.min(w * 0.6, h * 0.62)) },
            hint && { color: given ? 'rgba(243,210,122,0.55)' : 'rgba(255,255,255,0.28)' },
            shown === 'near' && { color: '#2A1A00' },
          ]}
        >
          {ch}
        </Text>
      )}
    </Animated.View>
  );
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <View style={styles.legendRow}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{text}</Text>
    </View>
  );
}

function Key({ label, mark, wide, ok, low, onPress }: { /** touche moins haute (en live) */ low?: boolean; label: string; mark?: Mark; wide?: boolean; ok?: boolean; onPress: () => void }) {
  const bg = ok ? undefined : mark === 'ok' ? GREEN : mark === 'near' ? YELLOW : mark === 'no' ? '#2A2836' : 'rgba(255,255,255,0.12)';
  const inner =
    label === '⌫' ? (
      <Ionicons name="backspace-outline" size={26} color="#fff" />
    ) : (
      <Text
        style={[
          styles.keyText,
          ok && { color: INK, fontSize: 16 },
          mark === 'near' && { color: '#2A1A00' },
          mark === 'no' && { color: 'rgba(255,255,255,0.4)' },
        ]}
      >
        {label}
      </Text>
    );
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ flex: wide ? 1.7 : ok ? 2.3 : 1 }, pressed && { opacity: 0.6, transform: [{ scale: 0.94 }] }]}>
      {ok ? (
        <LinearGradient colors={goldGradient} style={[styles.key, low && { height: 46 }]}>
          {inner}
        </LinearGradient>
      ) : (
        <View style={[styles.key, low && { height: 46 }, { backgroundColor: bg }]}>{inner}</View>
      )}
    </Pressable>
  );
}

function ActiveGlow() {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View pointerEvents="none" style={[styles.activeGlow, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }]} />;
}

function Progress({ levelIdx, started }: { levelIdx: number; started: boolean }) {
  return (
    <View style={styles.progressWrap}>
      <View style={styles.progress}>
        {LEVELS.map((L, i) => {
          const done = started && i < levelIdx;
          const cur = started && i === levelIdx;
          return (
            <View key={L} style={{ flex: 1, alignItems: 'center' }}>
              {i > 0 && <View style={[styles.progLine, (done || cur) && { backgroundColor: done ? GREEN : GOLD2 }]} />}
              <View style={[styles.progDot, done && { backgroundColor: GREEN, borderColor: GREEN }, cur && styles.progDotCur]}>
                <Ionicons
                  name={done ? 'checkmark' : cur ? 'chevron-down' : 'lock-closed'}
                  size={done ? 14 : 12}
                  color={done ? '#fff' : cur ? GOLD : 'rgba(255,255,255,0.6)'}
                />
              </View>
              <Text style={[styles.progText, cur && { color: GOLD, fontWeight: '900' }]}>{L} lettres</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Cover({ top, children }: { top: number; children: React.ReactNode }) {
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,4,20,0.72)', zIndex: 30 }]}>
      <ScrollView contentContainerStyle={{ paddingTop: top, paddingHorizontal: 16, paddingBottom: 110 }}>
        <FadeIn style={styles.card}>{children}</FadeIn>
      </ScrollView>
    </View>
  );
}

// ── Avant de commencer : live ou entraînement, niveau, ton rôle, ta caméra ──
function Lobby({
  top,
  mode,
  setMode,
  level,
  setLevel,
  hostPlays,
  setHostPlays,
  players,
  onStart,
  onClose,
  realHost,
  seatPlan,
  setSeatPlan,
}: {
  top: number;
  mode: Mode;
  setMode: (m: Mode) => void;
  realHost: boolean;
  seatPlan: SeatPick[];
  setSeatPlan: (s: SeatPick[]) => void;
  level: Level;
  setLevel: (l: Level) => void;
  hostPlays: boolean;
  setHostPlays: (b: boolean) => void;
  players: P[];
  onStart: () => void;
  onClose: () => void;
}) {
  const essai = useEssai();
  const training = mode === 'training';
  const withCam = !training && hostPlays;
  return (
    <Cover top={top}>
      <Text style={styles.cardTitle}>Mot d’Or</Text>
      <Text style={styles.cardSub}>Trouve le mot caché en 6 essais, du mot de 4 lettres au mot de 9 lettres.</Text>

      <ModeTabs
        value={(mode === 'training' ? 'solo' : mode === 'duo' ? 'duo' : mode === 'amis' ? 'amis' : 'tournoi') as PlayMode}
        onChange={(m) => setMode(m === 'solo' ? 'training' : m === 'duo' ? 'duo' : m === 'amis' ? 'amis' : 'live')}
        gold={GOLD}
        ink={INK}
      />

      <Text style={styles.formLabel}>Niveau</Text>
      <View style={styles.choice}>
        {(['facile', 'difficile', 'expert'] as Level[]).map((l) => (
          <Pressable key={l} onPress={() => setLevel(l)} style={[styles.choiceBtn, level === l && styles.choiceOn]}>
            <Text style={[styles.choiceText, level === l && { color: INK }]}>
              {LEVEL_INFO[l].emoji} {LEVEL_LABEL[l]}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.formHint}>{LEVEL_INFO[level].text}</Text>

      {mode === 'live' && (
        <>
          <Text style={styles.formLabel}>Ton rôle</Text>
          <View style={styles.choice}>
            {[
              { v: true, t: 'Je joue', d: 'Tu prends une des 4 places sur scène' },
              { v: false, t: 'Je présente sans jouer', d: 'Tu animes et gères la liste d’attente' },
            ].map((o) => (
              <Pressable key={String(o.v)} onPress={() => setHostPlays(o.v)} style={[styles.choiceCard, hostPlays === o.v && styles.choiceOn]}>
                <Text style={[styles.choiceText, hostPlays === o.v && { color: INK }]}>{o.t}</Text>
                <Text style={[styles.choiceDesc, hostPlays === o.v && { color: INK }]}>{o.d}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}

      {withCam && (
        <View style={styles.lobbyCam}>
          <Image source={DEENA_PHOTO} style={StyleSheet.absoluteFill} contentFit="cover" />
          <CameraPreview active style={StyleSheet.absoluteFill} />
          <Text style={styles.lobbyCamText}>{mediaAvailable ? '📷 Ta caméra' : 'Aperçu dans l’app installée'}</Text>
        </View>
      )}

      {(mode === 'duo' || mode === 'amis') ? (
        <>
          <Text style={styles.formLabel}>{mode === 'duo' ? 'Ton adversaire' : 'Tes amis'}</Text>
          <SeatPlanner seats={seatPlan} onChange={setSeatPlan} gold={GOLD} friendsOnly={mode === 'amis'} />
          <Text style={styles.formHint}>
            {mode === 'amis'
              ? 'Tes invités s’assoient, en boucle, les éliminés restent à l’écran. Les spectateurs peuvent demander à jouer : c’est toi qui choisis (joueurs IA compris).'
              : seatPlan[0]
                ? 'Seul ton ami peut prendre la place.'
                : 'Le premier spectateur qui demande prend la place. Personne ? Choisis un joueur IA dans les demandes.'}
          </Text>
        </>
      ) : mode === 'live' ? (
        <Text style={styles.formHint}>Tournoi ouvert à tous : les spectateurs demandent à jouer et montent dans l’ordre d’arrivée. Le champion reste sur scène. Il manque des joueurs ? Ajoute des joueurs IA dans les demandes.</Text>
      ) : (
        <>
          <Text style={styles.formLabel}>{training ? 'Tes adversaires' : 'Montent sur scène'}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {players.map((p, i) => (
              <View key={p.id} style={{ flex: 1, alignItems: 'center' }}>
                <Face p={p} style={[styles.upAv, p.me && { borderColor: GOLD }]} />
                <Text style={styles.upName} numberOfLines={1}>
                  {training ? nameOf(p) : `${i + 1}. ${nameOf(p)}`}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}
      <Pressable onPress={onStart}>
        <LinearGradient colors={goldGradient} style={styles.cta}>
          <Ionicons name={withCam ? 'videocam' : 'play'} size={18} color={INK} />
          <Text style={styles.ctaText}>{training ? 'Commencer l’entraînement' : realHost ? (essai ? 'Commencer la répétition' : 'Ouvrir la partie en live') : withCam ? 'Je suis prêt, on commence !' : 'Lancer la partie'}</Text>
        </LinearGradient>
      </Pressable>
      <Pressable onPress={onClose} style={{ alignSelf: 'center', marginTop: 12, padding: 6 }}>
        <Text style={styles.quit}>Annuler</Text>
      </Pressable>
    </Cover>
  );
}

function LevelEnd({
  s,
  players,
  results,
  totals,
  top,
}: {
  s: Summary;
  players: P[];
  results: Record<string, Res>;
  totals: Record<string, number>;
  top: number;
}) {
  const shown = players.filter((p) => s.qualified.includes(p.id) || s.eliminated.includes(p.id));
  return (
    <Cover top={top}>
      <Text style={styles.cardTitle}>{s.title}</Text>
      <Text style={styles.cardSub}>{s.note}</Text>
      {shown.map((p) => {
        const r = results[p.id];
        const ok = s.qualified.includes(p.id);
        return (
          <View key={p.id} style={[styles.resRow, ok ? styles.resOk : { opacity: 0.6 }]}>
            <Face p={p} style={styles.resAv} />
            <View style={{ flex: 1 }}>
              <Text style={styles.resName}>{nameOf(p)}</Text>
              <Text style={styles.resSub}>
                {r
                  ? r.found
                    ? `Trouvé en ${r.tries} essai${r.tries > 1 ? 's' : ''} · +${r.points} pts`
                    : `Pas trouvé · ${r.greens} lettre${r.greens > 1 ? 's' : ''} bien placée${r.greens > 1 ? 's' : ''}`
                  : '—'}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[styles.resTag, { color: ok ? GREEN : RED }]}>{ok ? 'Qualifié' : 'Éliminé'}</Text>
              <Text style={styles.resTotal}>{totals[p.id] ?? 0} pts</Text>
            </View>
          </View>
        );
      })}
    </Cover>
  );
}

function ChampionCard({
  top,
  champ,
  streak,
  ranking,
  totals,
  accepted,
  pending,
  onInvite,
  onChoose,
  onStart,
  training,
  onReplay,
  onLobby,
  onClose,
  viewer,
  auto,
  slots = 3,
  amis,
  tournoi,
}: {
  amis?: boolean;
  tournoi?: boolean;
  slots?: number;
  /** vrai live : les prochains joueurs déjà choisis (l'hôte peut lancer tout de suite) */
  auto?: P[];
  viewer?: boolean;
  training: boolean;
  onReplay: () => void;
  onLobby: () => void;
  onClose: () => void;
  top: number;
  champ: P;
  streak: number;
  ranking: P[];
  totals: Record<string, number>;
  accepted: P[];
  pending: P[];
  onInvite: () => void;
  onChoose: () => void;
  onStart: () => void;
}) {
  const ready = accepted.length >= slots;
  if (auto && !training && !viewer) {
    return (
      <Cover top={top}>
        <Text style={{ fontSize: 46, textAlign: 'center' }}>👑</Text>
        <Text style={styles.cardTitle}>{champ.me ? 'Tu es champion !' : `${champ.name} est champion !`}</Text>
        <Text style={styles.cardSub}>{`${streak > 1 ? `${nameOf(champ)} — ${streak} victoires consécutives. ` : ''}Le champion reste sur scène.`}</Text>
        {ranking.map((p, i) => (
          <View key={p.id} style={[styles.resRow, p.id === champ.id && styles.resOk]}>
            <Text style={styles.rankPos}>{i + 1}</Text>
            <Face p={p} style={styles.resAv} />
            <Text style={[styles.resName, { flex: 1 }]}>{nameOf(p)}</Text>
            <Text style={styles.resTotal}>{totals[p.id] ?? 0} pts</Text>
          </View>
        ))}
        <View style={styles.hostBox}>
          <Text style={styles.hostTitle}>Prochaine partie avec</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            {auto.map((p) => {
              const ok = accepted.some((a) => a.id === p.id);
              return (
                <View key={p.id} style={{ flex: 1, alignItems: 'center' }}>
                  <Face p={p} style={[styles.upAv, { borderColor: ok ? GREEN : GOLD2 }]} />
                  <Text style={styles.upName} numberOfLines={1}>
                    {nameOf(p)}
                  </Text>
                  <Text style={[styles.upState, { color: ok ? GREEN : GOLD }]}>{ok ? 'demande acceptée' : p.bot ? 'ordinateur' : 'rejoue'}</Text>
                </View>
              );
            })}
          </View>
          <Text style={[styles.upState, { textAlign: 'center', marginBottom: 6 }]}>
            {amis
              ? 'Entre amis : tout le monde rejoue, les éliminés aussi. Tu peux accepter des demandes ou ajouter des joueurs IA.'
              : tournoi
                ? auto.length
                  ? 'Tournoi : les prochains inscrits montent dans l’ordre.'
                  : 'Personne d’inscrit : attends des joueurs ou ajoute des joueurs IA dans les demandes.'
                : 'Accepte une demande ou ajoute un joueur IA pour changer d’adversaire.'}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={onStart} style={{ flex: 1 }}>
              <LinearGradient colors={goldGradient} style={styles.cta}>
                <Ionicons name="play" size={18} color={INK} />
                <Text style={[styles.ctaText, { fontSize: 13.5 }]}>{amis ? 'On rejoue !' : 'Nouvelle partie'}</Text>
              </LinearGradient>
            </Pressable>
            {(
              <Pressable onPress={onChoose} style={[styles.cta, styles.ctaGhost]}>
                <Text style={[styles.ctaText, { color: GOLD, fontSize: 13.5 }]}>Demandes</Text>
              </Pressable>
            )}
          </View>
        </View>
      </Cover>
    );
  }
  return (
    <Cover top={top}>
      <Text style={{ fontSize: 46, textAlign: 'center' }}>👑</Text>
      <Text style={styles.cardTitle}>{champ.me ? 'Tu es champion !' : `${champ.name} est champion !`}</Text>
      <Text style={styles.cardSub}>
        {training
          ? champ.me
            ? 'Bravo, tu as battu l’ordinateur !'
            : 'Entraîne-toi encore, tu vas y arriver !'
          : `${streak > 1 ? `${nameOf(champ)} — Champion, ${streak} victoires consécutives. ` : ''}Le champion reste sur scène.`}
      </Text>
      {ranking.map((p, i) => (
        <View key={p.id} style={[styles.resRow, p.id === champ.id && styles.resOk]}>
          <Text style={styles.rankPos}>{i + 1}</Text>
          <Face p={p} style={styles.resAv} />
          <Text style={[styles.resName, { flex: 1 }]}>{nameOf(p)}</Text>
          <Text style={styles.resTotal}>{totals[p.id] ?? 0} pts</Text>
        </View>
      ))}
      {training ? (
        <View>
          <Pressable onPress={onReplay}>
            <LinearGradient colors={goldGradient} style={styles.cta}>
              <Ionicons name="refresh" size={18} color={INK} />
              <Text style={styles.ctaText}>Rejouer</Text>
            </LinearGradient>
          </Pressable>
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 24, marginTop: 12 }}>
            <Pressable onPress={onLobby} style={{ padding: 6 }}>
              <Text style={styles.quit}>Changer de niveau</Text>
            </Pressable>
            <Pressable onPress={onClose} style={{ padding: 6 }}>
              <Text style={styles.quit}>Quitter</Text>
            </Pressable>
          </View>
        </View>
      ) : viewer ? (
        <View style={styles.hostBox}>
          <Text style={styles.hostTitle}>Le champion reste sur scène. La prochaine partie commence bientôt…</Text>
        </View>
      ) : (
        <View style={styles.hostBox}>
          <Text style={styles.hostTitle}>
            {ready
              ? `${slots} joueur${slots > 1 ? 's' : ''} prêt${slots > 1 ? 's' : ''} à monter`
              : `${slots - accepted.length} place${slots - accepted.length > 1 ? 's' : ''} disponible${slots - accepted.length > 1 ? 's' : ''}`}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            {Array.from({ length: slots }, (_, i) => i).map((i) => {
              const p = accepted[i] ?? pending[i - accepted.length];
              const ok = i < accepted.length;
              return (
                <View key={i} style={{ flex: 1, alignItems: 'center' }}>
                  {p ? (
                    <Face p={p} style={[styles.upAv, { borderColor: ok ? GREEN : GOLD2, opacity: ok ? 1 : 0.6 }]} />
                  ) : (
                    <View style={[styles.upAv, styles.upEmpty]} />
                  )}
                  <Text style={styles.upName} numberOfLines={1}>
                    {p ? nameOf(p) : 'Libre'}
                  </Text>
                  <Text style={[styles.upState, { color: ok ? GREEN : GOLD }]}>{p ? (ok ? 'a accepté' : 'invité…') : ''}</Text>
                </View>
              );
            })}
          </View>
          {ready ? (
            <Pressable onPress={onStart}>
              <LinearGradient colors={goldGradient} style={styles.cta}>
                <Ionicons name="play" size={18} color={INK} />
                <Text style={styles.ctaText}>Démarrer une nouvelle partie</Text>
              </LinearGradient>
            </Pressable>
          ) : (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={onInvite} style={{ flex: 1 }}>
                <LinearGradient colors={goldGradient} style={styles.cta}>
                  <Text style={[styles.ctaText, { fontSize: 13.5 }]}>{slots > 1 ? `Inviter les ${slots} prochains` : 'Inviter le prochain'}</Text>
                </LinearGradient>
              </Pressable>
              <Pressable onPress={onChoose} style={[styles.cta, styles.ctaGhost]}>
                <Text style={[styles.ctaText, { color: GOLD, fontSize: 13.5 }]}>Choisir</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </Cover>
  );
}

// ── Liste d'attente : tiroir qui s'ouvre depuis la droite ──
function QueueDrawer({
  open,
  onClose,
  queue,
  top,
  requestsOpen,
  meOnStage,
  playing,
  onToggleRequests,
  onInvite,
  onInviteNext,
  onRemove,
  onRefuse,
  onAsk,
  askedAt,
  asked,
  onLeave,
  viewer,
  auto,
  ia = [],
  onPickIA,
  onFriends,
  room,
}: {
  /** spectateur : pas d'outils d'hôte (inviter, retirer, fermer les demandes) */
  viewer?: boolean;
  /** tournoi : les inscrits montent tout seuls, dans l'ordre */
  auto?: boolean;
  /** joueurs IA que l'hôte peut faire monter */
  ia?: P[];
  onPickIA?: (p: P) => void;
  /** vrai live : l'hôte invite un ami */
  onFriends?: () => void;
  room?: boolean;
  open: boolean;
  onClose: () => void;
  queue: QItem[];
  top: number;
  requestsOpen: boolean;
  meOnStage: boolean;
  playing: boolean;
  onToggleRequests: () => void;
  onInvite: (id: string) => void;
  onInviteNext: () => void;
  onRemove: (id: string) => void;
  onRefuse: (id: string) => void;
  onAsk: () => void;
  /** heure de la demande (côté hôte) */
  askedAt?: (id: string) => number | undefined;
  /** ma demande est partie (même si elle n'est pas encore dans la liste) */
  asked: boolean;
  onLeave: () => void;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const W = Math.round(width * 0.84);
  const x = useRef(new Animated.Value(W)).current;
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) setShown(true);
    Animated.timing(x, { toValue: open ? 0 : W, duration: open ? 260 : 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(
      ({ finished }) => finished && !open && setShown(false),
    );
  }, [open, W, x]);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dx > 12 && Math.abs(g.dy) < 20,
        onPanResponderMove: (_, g) => x.setValue(Math.max(0, g.dx)),
        onPanResponderRelease: (_, g) => {
          if (g.dx > 80) onClose();
          else Animated.spring(x, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [x, onClose],
  );
  if (!shown) return null;
  const list = queue.filter((x2) => x2.status !== 'declined' || true);
  const mine = queue.findIndex((q) => q.p.me);
  const waiting = queue.filter((q) => q.status === 'waiting').length;
  const medal = (i: number) => ['🥇', '🥈', '🥉'][i] ?? '👤';
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 50 }]}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.5)' }]} onPress={onClose} />
      <Animated.View
        {...pan.panHandlers}
        style={[styles.drawer, { width: W, paddingTop: top + 8, paddingBottom: insets.bottom + 10, transform: [{ translateX: x }] }]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.drawerTitle}>{!viewer && room ? 'QUI VA JOUER ?' : 'PROCHAINS JOUEURS'}</Text>
            <Text style={styles.drawerSub}>
              {!viewer && room
                ? 'Accepte une demande, invite un ami ou ajoute un joueur IA'
                : list.length
                  ? `${list.length} personne${list.length > 1 ? 's' : ''} attende${list.length > 1 ? 'nt' : ''} de monter sur scène`
                  : 'Ils montent à la prochaine partie'}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={8} style={styles.roundBtn}>
            <Ionicons name="close" size={18} color="#fff" />
          </Pressable>
        </View>

        {/* commandes de l'hôte */}
        {!viewer && auto && <Text style={styles.drawerNote}>Tournoi : les inscrits montent tout seuls, dans l’ordre d’arrivée.</Text>}
        {!viewer && !auto && (
          <View style={styles.hostTools}>
            {!room && waiting > 1 && (
              <Pressable onPress={onInviteNext} style={{ flex: 1 }}>
                <LinearGradient colors={goldGradient} style={styles.toolBtn}>
                  <Text style={styles.toolText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {`Accepter les ${Math.min(waiting, 3)} premiers`}
                  </Text>
                </LinearGradient>
              </Pressable>
            )}
            <Pressable onPress={onToggleRequests} style={[styles.toolBtn, styles.toolGhost, { flex: 1 }]}>
              <Text style={[styles.toolText, { color: GOLD }]}>{requestsOpen ? 'Fermer les demandes' : 'Rouvrir les demandes'}</Text>
            </Pressable>
          </View>
        )}
        {playing && <Text style={styles.drawerNote}>Partie en cours : les invités monteront à la prochaine partie.</Text>}

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 10 }}>
          {!viewer && <Text style={styles.iaTitle}>🙋 ILS DEMANDENT À JOUER</Text>}
          {list.length === 0 && <Text style={styles.drawerEmpty}>{viewer ? 'Personne dans la liste pour l’instant.' : 'Aucune demande pour l’instant.'}</Text>}
          {list.map((q, i) => (
            <View key={q.p.id} style={[styles.qRow, q.p.me && { borderColor: GOLD2, borderWidth: 1 }]}>
              <Text style={styles.qPos}>{i + 1}</Text>
              <Text style={{ fontSize: 15 }}>{medal(i)}</Text>
              <Face p={q.p} style={styles.qAv} />
              <View style={{ flex: 1 }}>
                <Text style={styles.qName} numberOfLines={1}>
                  {nameOf(q.p)}
                </Text>
                <Text
                  style={[
                    styles.qState,
                    q.status === 'accepted' && { color: GREEN },
                    q.status === 'invited' && { color: GOLD },
                    q.status === 'declined' && { color: RED },
                  ]}
                >
                  {q.status === 'waiting' ? (askedAt?.(q.p.id) ? `Demande à ${hourText(askedAt(q.p.id)!)}` : 'En attente') : q.status === 'invited' ? 'Invité…' : q.status === 'accepted' ? 'A accepté ✓' : 'A refusé'}
                </Text>
              </View>
              {!viewer && !q.p.me && q.status === 'waiting' && !auto && (
                <>
                  <Pressable onPress={() => onInvite(q.p.id)} hitSlop={4} accessibilityRole="button">
                    <LinearGradient colors={goldGradient} style={styles.iaBtn}>
                      <Text style={styles.iaBtnText}>Accepter</Text>
                    </LinearGradient>
                  </Pressable>
                  <Pressable onPress={() => onRefuse(q.p.id)} hitSlop={4} style={styles.qAction}>
                    <Ionicons name="close-circle" size={22} color="rgba(255,255,255,0.5)" />
                  </Pressable>
                </>
              )}
              {!viewer && !q.p.me && (auto || (q.status !== 'waiting' && q.status !== 'declined')) && (
                <Pressable onPress={() => onRemove(q.p.id)} hitSlop={4} style={styles.qAction}>
                  <Ionicons name="trash-outline" size={19} color="rgba(255,255,255,0.5)" />
                </Pressable>
              )}
            </View>
          ))}
          {!viewer && onFriends && (
            <Pressable onPress={onFriends} style={styles.friendBtn} accessibilityRole="button">
              <Ionicons name="person-add" size={16} color={GOLD} />
              <Text style={styles.friendBtnText}>Inviter un ami</Text>
            </Pressable>
          )}
          {/* joueurs IA : l'hôte les choisit s'il manque des joueurs */}
          {!viewer && ia.length > 0 && (
            <>
              <Text style={styles.iaTitle}>🤖 JOUEURS IA</Text>
              {ia.map((b) => (
                <View key={b.id} style={styles.qRow}>
                  <Face p={b} style={styles.qAv} />
                  <Text style={[styles.qName, { flex: 1 }]} numberOfLines={1}>
                    {nameOf(b)}
                  </Text>
                  <Pressable onPress={() => onPickIA?.(b)}>
                    <LinearGradient colors={goldGradient} style={styles.iaBtn}>
                      <Text style={styles.iaBtnText}>{room ? 'Faire monter' : 'Ajouter'}</Text>
                    </LinearGradient>
                  </Pressable>
                </View>
              ))}
            </>
          )}
        </ScrollView>

        {/* toi, comme spectateur (l'hôte, lui, a choisi au départ s'il joue) */}
        <View style={{ paddingHorizontal: 16 }}>
          {!viewer && onFriends ? null : meOnStage ? (
            <Text style={styles.drawerMe}>🎤 Tu es sur scène</Text>
          ) : mine >= 0 || asked ? (
            <>
              <Text style={[styles.drawerMe, { color: GREEN }]}>{mine >= 0 ? `✓ Tu es dans la liste — Position ${mine + 1}` : '✓ Ta demande est envoyée'}</Text>
              <Pressable onPress={onLeave} style={{ alignSelf: 'center', padding: 6 }}>
                <Text style={styles.quit}>Quitter la liste</Text>
              </Pressable>
            </>
          ) : (
            <Pressable onPress={onAsk} disabled={!requestsOpen}>
              <LinearGradient colors={requestsOpen ? goldGradient : ['#3A2E18', '#2A2010']} style={styles.cta}>
                <Text style={[styles.ctaText, !requestsOpen && { color: GOLD }]}>{requestsOpen ? '🙋 Demander à jouer' : 'Demandes fermées'}</Text>
              </LinearGradient>
            </Pressable>
          )}
        </View>
      </Animated.View>
    </View>
  );
}

const glow = { shadowColor: '#FFB347', shadowOpacity: 0.7, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } };

const styles = StyleSheet.create({
  hostWait: { position: 'absolute', left: 16, right: 16, zIndex: 60, padding: 12, borderRadius: 16, backgroundColor: 'rgba(20,14,4,0.94)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.6)', alignItems: 'center' },
  hostWaitTitle: { color: '#F3D27A', fontSize: 15, fontWeight: '900' },
  hostWaitSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12, textAlign: 'center', marginTop: 3 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  roundBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(10,10,40,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  title: { color: GOLD, fontSize: 18, fontWeight: '900', fontStyle: 'italic', fontFamily: 'Georgia' },
  titleZembo: { color: '#fff', fontSize: 12, fontStyle: 'normal', fontWeight: '900', letterSpacing: 1.5 },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  liveBadge: { backgroundColor: '#FF2D55', paddingHorizontal: 9, height: 20, borderRadius: 6, justifyContent: 'center' },
  liveText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  viewers: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  viewersText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  queueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: GOLD2,
    backgroundColor: 'rgba(12,10,40,0.85)',
  },
  queueBtnText: { color: GOLD, fontSize: 13, fontWeight: '900' },

  infoRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 12, marginTop: 10 },
  infoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: GOLD2,
    backgroundColor: 'rgba(10,10,40,0.85)',
  },
  infoText: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
  infoBig: { color: GOLD, fontSize: 17, fontWeight: '900' },

  boardWrap: { paddingHorizontal: 12, marginTop: 6 },
  board: {
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: GOLD2,
    backgroundColor: NAVY,
    ...glow,
  },
  side: { width: 88, gap: 8, justifyContent: 'center' },
  levelBox: {
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: GOLD2,
    paddingVertical: 8,
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  levelSmall: { color: '#fff', fontSize: 12, fontWeight: '800' },
  levelBig: { color: GOLD, fontSize: 15, fontWeight: '900' },
  legend: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(233,185,73,0.5)',
    paddingVertical: 8,
    paddingHorizontal: 6,
    gap: 9,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 10, height: 10, borderRadius: 3 },
  legendText: { color: 'rgba(255,255,255,0.75)', fontSize: 10.5, fontWeight: '700' },
  legendLine: { flexDirection: 'row', justifyContent: 'center', gap: 14, marginTop: 6 },
  gridRow: { flexDirection: 'row', marginVertical: 2.5 },
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(233,185,73,0.32)',
  },
  tileDone: { borderColor: 'rgba(255,255,255,0.25)' },
  tileCursor: { borderColor: GOLD, borderWidth: 2 },
  tileGiven: { borderColor: GOLD2 },
  tileText: { color: '#fff', fontWeight: '900' },
  banner: {
    position: 'absolute',
    left: 6,
    right: 6,
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderRadius: 18,
    backgroundColor: 'rgba(10,8,34,0.95)',
    borderWidth: 1.5,
    borderColor: PURPLE,
  },
  bannerWin: { borderColor: GOLD, ...glow },
  bannerAv: { width: 54, height: 54, borderRadius: 27, borderWidth: 2, borderColor: GOLD, marginBottom: 6 },
  bannerText: { color: '#fff', fontSize: 20, fontWeight: '900', fontFamily: 'Georgia', textAlign: 'center' },
  bannerSub: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, fontWeight: '700', marginTop: 3 },
  bannerPts: { color: GOLD, fontSize: 16, fontWeight: '900', marginTop: 6 },
  solTile: { width: 26, height: 30, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  solText: { color: '#fff', fontSize: 16, fontWeight: '900' },

  players: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, marginTop: 10 },
  cam: {
    height: 122,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#9B6BFF',
    backgroundColor: '#15114A',
  },
  camMe: { borderColor: GOLD2 },
  activeGlow: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 16, borderWidth: 3, borderColor: GOLD, ...glow },
  crown: { position: 'absolute', top: 3, left: 5, flexDirection: 'row', alignItems: 'center' },
  crownN: { color: GOLD, fontSize: 12, fontWeight: '900', marginLeft: 1 },
  mic: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  myMicBtn: {
    position: 'absolute',
    top: 30,
    right: 5,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  camBottom: { position: 'absolute', left: 0, right: 0, bottom: 6, alignItems: 'center' },
  camName: { color: '#fff', fontSize: 14, fontWeight: '900', maxWidth: '92%', textShadowColor: 'rgba(0,0,0,0.85)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 1, maxWidth: '94%' },
  statusText: { fontSize: 11.5, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.85)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  triesPill: { marginTop: 4, paddingHorizontal: 10, height: 20, borderRadius: 10, justifyContent: 'center', backgroundColor: GOLD2 },
  triesEmpty: { backgroundColor: 'rgba(0,0,0,0.4)', borderWidth: 1, borderColor: 'rgba(233,185,73,0.5)' },
  triesText: { color: INK, fontSize: 11.5, fontWeight: '900' },

  progressWrap: { paddingHorizontal: 12, marginTop: 10 },
  progress: {
    flexDirection: 'row',
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(233,185,73,0.7)',
    backgroundColor: 'rgba(10,10,40,0.85)',
  },
  progLine: { position: 'absolute', top: 12, right: '50%', width: '100%', height: 2.5, backgroundColor: 'rgba(255,255,255,0.18)' },
  progDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: '#1C1940',
    alignItems: 'center',
    justifyContent: 'center',
  },
  progDotCur: { borderColor: GOLD, borderWidth: 2.5, backgroundColor: '#2A2050' },
  progText: { color: 'rgba(255,255,255,0.8)', fontSize: 10.5, fontWeight: '700', marginTop: 3 },

  chatWrap: { flex: 1, paddingHorizontal: 12, marginTop: 6, marginBottom: 6 },
  chat: { flex: 1, justifyContent: 'flex-end', overflow: 'hidden' },
  msg: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 27 },
  msgWho: { flexDirection: 'row', alignItems: 'center', gap: 7, maxWidth: 120 },
  msgAv: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: GOLD2 },
  msgName: { flexShrink: 1, color: '#C9B8FF', fontSize: 13.5, fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 3 },
  msgText: { flex: 1, color: '#fff', fontSize: 13.5, fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.85)', textShadowRadius: 3 },

  keyboard: { paddingHorizontal: 4, marginTop: 8, gap: 6 },
  kbInfo: { color: GOLD, fontSize: 12, fontWeight: '800', textAlign: 'center', marginBottom: 2 },
  kbRow: { flexDirection: 'row', gap: 4 },
  key: { height: 52, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  keyText: { color: '#fff', fontSize: 23, fontWeight: '900' },

  bottomBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 2 },
  comment: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: 'rgba(10,10,40,0.6)',
  },
  commentInput: { flex: 1, color: '#fff', fontSize: 14 },
  sendBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center', marginRight: -8 },

  card: { borderRadius: 22, borderWidth: 2, borderColor: GOLD2, backgroundColor: 'rgba(14,16,52,0.97)', padding: 16, ...glow },
  cardTitle: { color: GOLD, fontSize: 22, fontWeight: '900', textAlign: 'center', fontFamily: 'Georgia' },
  cardSub: { color: '#fff', fontSize: 13, textAlign: 'center', marginTop: 4, marginBottom: 12, lineHeight: 18 },
  choice: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  choiceBtn: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: GOLD2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceOn: { backgroundColor: GOLD },
  choiceText: { color: GOLD, fontSize: 13.5, fontWeight: '900' },
  choiceCard: {
    flex: 1,
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: GOLD2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  choiceDesc: { color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '700', textAlign: 'center', marginTop: 2 },
  formLabel: { color: GOLD, fontSize: 13, fontWeight: '900', letterSpacing: 0.5, marginBottom: 6 },
  formHint: { color: 'rgba(255,255,255,0.7)', fontSize: 12, textAlign: 'center', marginTop: -6, marginBottom: 12 },
  trainBadge: {
    backgroundColor: 'rgba(61,220,151,0.18)',
    borderWidth: 1,
    borderColor: GREEN,
    paddingHorizontal: 8,
    height: 20,
    borderRadius: 6,
    justifyContent: 'center',
  },
  trainText: { color: '#7CF2B5', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.5 },
  trainBar: { alignItems: 'center', paddingTop: 8 },
  trainBarText: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5, fontWeight: '800' },
  lobbyCam: {
    alignSelf: 'center',
    width: 92,
    height: 120,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: GOLD2,
    marginBottom: 10,
    backgroundColor: '#15114A',
  },
  lobbyCamText: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingVertical: 5,
    textAlign: 'center',
    color: '#fff',
    fontSize: 10.5,
    fontWeight: '800',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  sectionTitle: { color: GOLD, fontSize: 14, fontWeight: '900', marginBottom: 8 },
  upAv: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: PURPLE },
  upEmpty: { borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.35)', backgroundColor: 'rgba(255,255,255,0.05)' },
  upName: { color: '#fff', fontSize: 12, fontWeight: '800', marginTop: 4 },
  upState: { fontSize: 10.5, fontWeight: '800', marginTop: 1 },
  cta: { marginTop: 14, height: 48, borderRadius: 24, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  ctaGhost: { borderWidth: 1.5, borderColor: GOLD2 },
  ctaText: { color: INK, fontSize: 16, fontWeight: '900' },
  quit: { color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '800' },
  iaTitle: { color: GOLD, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8, marginTop: 14, marginBottom: 6, marginLeft: 4 },
  iaBtn: { height: 30, paddingHorizontal: 11, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  iaBtnText: { color: INK, fontSize: 12, fontWeight: '900' },
  quitPill: { alignSelf: 'stretch', marginTop: 5, paddingHorizontal: 6, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(229,72,77,0.18)', borderWidth: 1, borderColor: 'rgba(229,72,77,0.6)' },
  quitPillText: { color: '#FF8A8A', fontSize: 11, fontWeight: '900' },
  resRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 9, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)', marginBottom: 6 },
  resOk: { backgroundColor: 'rgba(233,185,73,0.16)', borderWidth: 1, borderColor: GOLD2 },
  resAv: { width: 38, height: 38, borderRadius: 19 },
  resName: { color: '#fff', fontSize: 14.5, fontWeight: '900' },
  resSub: { color: 'rgba(255,255,255,0.7)', fontSize: 12, marginTop: 1 },
  resTag: { fontSize: 12.5, fontWeight: '900' },
  resTotal: { color: GOLD, fontSize: 14, fontWeight: '900' },
  rankPos: { width: 20, textAlign: 'center', color: '#fff', fontSize: 15, fontWeight: '900' },
  hostBox: { marginTop: 10, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(233,185,73,0.5)', backgroundColor: 'rgba(0,0,0,0.25)' },
  hostTitle: { color: GOLD, fontSize: 14.5, fontWeight: '900', textAlign: 'center' },

  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    backgroundColor: '#0E0B2C',
    borderLeftWidth: 1.5,
    borderLeftColor: GOLD2,
    borderTopLeftRadius: 22,
    borderBottomLeftRadius: 22,
  },
  drawerTitle: { color: GOLD, fontSize: 17, fontWeight: '900', letterSpacing: 1 },
  drawerSub: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, marginTop: 2 },
  hostTools: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, marginTop: 12 },
  toolBtn: { height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  toolGhost: { borderWidth: 1.5, borderColor: GOLD2 },
  toolText: { color: INK, fontSize: 12.5, fontWeight: '900' },
  drawerNote: { color: 'rgba(255,255,255,0.65)', fontSize: 11.5, paddingHorizontal: 16, marginTop: 8 },
  drawerEmpty: { color: 'rgba(255,255,255,0.6)', textAlign: 'center', marginTop: 20 },
  qRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.05)',
    marginTop: 8,
  },
  qPos: { width: 18, textAlign: 'center', color: GOLD, fontSize: 13, fontWeight: '900' },
  qAv: { width: 36, height: 36, borderRadius: 18 },
  qName: { color: '#fff', fontSize: 14, fontWeight: '900' },
  qState: { color: 'rgba(255,255,255,0.65)', fontSize: 11.5, fontWeight: '700', marginTop: 1 },
  qAction: { padding: 2 },
  drawerMe: { color: GOLD, fontSize: 14, fontWeight: '900', textAlign: 'center', paddingVertical: 10 },

  popWrap: { backgroundColor: 'rgba(5,4,20,0.7)', zIndex: 60, justifyContent: 'center', paddingHorizontal: 24 },
  friendBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 44, borderRadius: 22, marginTop: 12, marginBottom: 4, borderWidth: 1.5, borderColor: GOLD2 },
  friendBtnText: { color: GOLD, fontSize: 14.5, fontWeight: '800' },
  ctaWait: { backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.35)' },
  pop: { borderRadius: 22, borderWidth: 2, borderColor: GOLD2, backgroundColor: 'rgba(14,16,52,0.98)', padding: 18, ...glow },
  popPlace: { color: '#fff', fontSize: 18, fontWeight: '900', textAlign: 'center', marginTop: 6 },
  popRule: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(233,185,73,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(233,185,73,0.5)',
  },
  popRuleText: { flex: 1, color: '#fff', fontSize: 13, lineHeight: 18, fontWeight: '700' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  menuText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  rules: { color: '#fff', fontSize: 13.5, lineHeight: 22 },
});
