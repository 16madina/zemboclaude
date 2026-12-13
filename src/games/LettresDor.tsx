import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, Keyboard } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { hx, useQuiet } from '../live/quiet';
import { useSafety } from '../lib/safety';
import { useGone } from '../live/commentState';
import { useSfx } from './sfx';
import { padBottom, useKeyboardOpen } from '../lib/keyboard';
import { GIFTS as GIFTS_ON } from '../lib/features';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurMask, Canvas, Circle, LinearGradient as SkLinear, Oval, Path, RadialGradient, Rect, Skia, vec } from '@shopify/react-native-skia';
import { goldGradient } from '../theme';
import { FadeIn, GiftGrid, LiveSlide, Sheet, Toast, faceOf, tap, useFloaters, useLiveChat, useToast, type Gift } from '../talk/LiveKit';
import { DEENA_PHOTO } from '../table/data';
import { findPerson } from './botFaces';
import { useSession } from '../lib/session';
import { auth, db } from '../lib/firebase';
import { doc as fsDoc, getDoc } from 'firebase/firestore';
import { CameraFeed, CameraPreview, mediaAvailable, useLiveMedia } from '../live/media';
import { filterText } from '../lib/moderation';
import { HOST_GONE_MS, HOST_WAIT_MS, sendLiveMessage, useHostOnAir, useHostSilence, useLiveChatFeed, useOnAirLive, useWatching, type OnAirLive } from '../live/onair';
import { LiveEndedScreen, confirmEndLive } from '../live/LiveEnded';
import { LiveSummary, useLiveRecap } from '../live/LiveSummary';
import { UserProfile, type ProfileTarget } from '../post/UserProfile';
import { InviteSheet } from '../live/InviteSheet';
import { useStage } from '../live/stage';
import { Initial } from '../live/LiveViewer';
import { Avatar, usePublicProfile } from '../lib/profiles';
import { publishGame, sendMove, shareDeep, unshareDeep, useGameState, useMoves } from './gameSync';
import { PlayerSheet } from './PlayerSheet';
import { GameThrowLayer, ThrowPicker, useGameThrows } from './GameThrows';
import { LiveShareSheet } from '../live/LiveShareSheet';
import { useModeration } from '../live/mod/Moderation';
import { ModBadge } from '../live/mod/ModBadge';
import { EmojiSheet, dropLast } from '../live/EmojiSheet';
import { AwayBadge, awayEndsFromShare, awayEndsLocal, awayForShare, forgetSeat, useAbsences, useAwaySignal } from './presence';
import { throwImage } from '../table/ThrowFx';
import { BOTS, LEVEL_INFO } from './bots';
import { ModeTabs, SeatPlanner, useSendSeatInvites, type PlayMode, type SeatPick } from './GameSetup';
import { LEVEL_LABEL, type Level } from './motdorEngine';
import {
  LETTER_COUNT,
  MIN_CONSONANTS,
  MIN_VOWELS,
  OPS,
  applyOp,
  botCount,
  botWord,
  drawNumbers,
  drawOne,
  isVowel,
  isWord,
  rand,
  solveLetters,
  solveNumbers,
  type BotLevel,
  type Op,
} from './engine';

// « Lettres d'Or Zembo » (nom provisoire) : le jeu des lettres et des chiffres en live.
//
// MODE TOURNOI
// - 4 joueurs sur scène (caméra obligatoire), les autres attendent dans la file.
// - Tour à 4 : Lettres, Lettres, Chiffres → le dernier descend.
// - Tour à 3 : Lettres, Lettres, Chiffres → le dernier descend.
// - Finale à 2 : Chiffres, Chiffres, Lettres → le gagnant prend une couronne.
// - Le gagnant reste, 3 joueurs de la file montent. 5 manches de suite.
// - Pour les lettres, les joueurs choisissent Voyelle ou Consonne chacun leur tour.
// - Réponses cachées, chrono qui s'arrête quand tout le monde a répondu, puis révélation.
//
// MODE GROUPE (championnat)
// - L'hôte choisit 12, 16 ou 20 joueurs ; les spectateurs s'inscrivent.
// - Ronde 1 : tables de 4 au hasard. Chaque table joue Lettres, Lettres, Chiffres.
// - Points au classement général : 1er 4 pts, 2e 3, 3e 2, 4e 1.
// - Rondes suivantes : tables refaites d'après le classement (système suisse).
// - Après la dernière ronde, les 4 premiers jouent la grande finale.
//
// Ici : toi + des joueurs simulés.

const GOLD = '#F3D27A';
const GOLD2 = '#E9B949';
const INK = '#1D1405';
const NAVY = 'rgba(14,16,52,0.88)';
const PURPLE = '#8B5CF6';
const BLUE = '#5B7CFF';
const GREEN = '#3DDC97';
// chrono selon le niveau : plus long en Facile, plus court en Expert
const DURS: Record<Level, { L: number; C: number }> = { facile: { L: 45, C: 60 }, difficile: { L: 30, C: 40 }, expert: { L: 20, C: 30 } };
// entraînement : 6 épreuves contre l'ordinateur, sans élimination
const TRAIN_STAGE = { n: 4, label: 'Entraînement', rounds: ['L', 'L', 'C', 'L', 'L', 'C'] as Kind[] };
const TICK = 250;
/** Durée de l'animation du nombre à trouver (les chiffres roulent, puis se fixent un par un de droite à gauche) */
const ROLL_MS = 4000;
const MANCHES = 5;
const CHOOSE_TIME = 6;

type Kind = 'L' | 'C';
const STAGES: { n: number; label: string; rounds: Kind[] }[] = [
  { n: 4, label: 'Tour à 4', rounds: ['L', 'L', 'C'] },
  { n: 3, label: 'Tour à 3', rounds: ['L', 'L', 'C'] },
  { n: 2, label: 'Finale', rounds: ['C', 'C', 'L'] },
];

// championnat : une table joue 3 épreuves, la grande finale en joue 4
const TABLE_STAGE = { n: 4, label: 'Table', rounds: ['L', 'L', 'C'] as Kind[] };
const FINAL_STAGE = { n: 4, label: 'Grande finale', rounds: ['L', 'C', 'L', 'C'] as Kind[] };
const GROUP_SIZES = [12, 16, 20];
const RONDES: Record<number, number> = { 12: 5, 16: 4, 20: 3 }; // environ 15 parties, soit à peu près 1 h
const TABLE_POINTS = [4, 3, 2, 1];
const PARTIE_MIN = 3; // durée moyenne d'une table, en minutes
const CALL_TIME = 60; // appel « Prépare-toi » pendant la dernière épreuve de la table d'avant
const CALL_TIME_LATE = 25; // appel au dernier moment (table connue seulement à la fin de la ronde)

/** real : vraie personne (uid Zembo) ; bot : joueur simulé qui complète la scène d'un vrai live */
type Player = { id: string; name: string; photo: number | string; me?: boolean; level: BotLevel; score: number; last: number; real?: boolean; bot?: boolean };
type Answer = { at: number; word?: string; value?: number; steps?: string[] };
type RoundData =
  | { kind: 'L'; letters: string[]; sol: ReturnType<typeof solveLetters> }
  | { kind: 'C'; plaques: number[]; target: number; best: number; bestSteps: string[]; reach: Map<number, string[]> };
type Result = { id: string; answer: Answer | null; valid: boolean; points: number; dist?: number; note: string };
type Phase =
  | 'mode'
  | 'intro'
  | 'choose'
  | 'draw'
  | 'play'
  | 'reveal'
  | 'elim'
  | 'champion'
  | 'end'
  | 'size'
  | 'signup'
  | 'tableEnd'
  | 'leagueEnd'
  | 'camcheck'
  | 'level'
  | 'trainEnd'
  /** live réel : on attend de vrais joueurs avant de compléter avec des joueurs IA */
  | 'lobby';
/**
 * training = Solo (entraînement) ; duo = face-à-face ; amis = Entre amis (jusqu'à 4, en boucle, les éliminés restent à l'écran) ;
 * tournoi = ouvert à tous (on s'inscrit, le dernier descend, le gagnant reste) ; groupe = ancien championnat (masqué)
 */
type Format = 'tournoi' | 'groupe' | 'training' | 'duo' | 'amis';
type Standing = { p: Player; pts: number; game: number; wins: number };
type TableEnd = {
  ranking: Player[];
  label: string;
  next: Player[];
  nextLabel: string;
  note: string;
  step: 'table' | 'ronde' | 'final';
  tables?: Player[][];
  absent?: string[];
};
const IDLE: Phase[] = ['lobby', 'intro', 'mode', 'elim', 'champion', 'end', 'size', 'signup', 'tableEnd', 'leagueEnd', 'camcheck', 'level', 'trainEnd'];
type Overlay = { who: Player; ranking: Player[]; up?: Player[] };
type Crowns = Record<string, { n: number; p: Player }>;

const LEVELS: BotLevel[] = [
  { exact: 0.5, slack: [0, 1, 1, 2] },
  { exact: 0.35, slack: [0, 1, 2, 2, 3] },
  { exact: 0.6, slack: [0, 0, 1, 2] },
  { exact: 0.4, slack: [0, 1, 2] },
];
// spectateurs qui demandent à monter (simulés)
const VIEWERS = [
  'Fatou',
  'Yann',
  'Nadia',
  'Karim',
  'Sophie',
  'Djamal',
  'Lina',
  'Alex',
  'Emma',
  'Momo',
  'Sarah',
  'Kevin',
  'Bintou',
  'Idriss',
  'Leïla',
  'Malik',
  'Noura',
  'Jordan',
  'Mariam',
  'Samir',
];

const fresh = (p: Player): Player => ({ ...p, score: 0, last: 0 });
/** Entraînement : 3 adversaires tirés parmi les 4 du niveau */
const pickBots = (level: Level): Player[] =>
  [...BOTS[level]]
    .sort(() => Math.random() - 0.5)
    .slice(0, 3)
    .map((b) => ({ id: b.id, name: b.name, photo: b.photo, level: b.letters, score: 0, last: 0 }));
const aboutOf = (id: string) =>
  Object.values(BOTS)
    .flat()
    .find((b) => b.id === id)?.about;
const shuffle = <T,>(a: T[]) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};
const chunk4 = <T,>(a: T[]) => Array.from({ length: Math.ceil(a.length / 4) }, (_, i) => a.slice(i * 4, i * 4 + 4));
// classement général : points, puis points de jeu, puis victoires
const sortStandings = (st: Record<string, Standing>) => Object.values(st).sort((a, b) => b.pts - a.pts || b.game - a.game || b.wins - a.wins);
const nameOf = (p: Player) => (p.me ? 'Toi' : p.bot ? `${p.name} · IA` : p.name);

/** Photo d'un joueur : sa vraie photo de profil, sinon son initiale (vraie personne) ou la photo du joueur IA */
function Face({ p, style }: { p: Player; style: object | object[] }) {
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
const pts = (n: number) => `${n} pt${n > 1 ? 's' : ''}`;
const worldPlayer = (id: string, level: BotLevel): Player => {
  const p = findPerson(id);
  return { id, name: p?.name ?? id, photo: p?.photo ?? '', level, score: 0, last: 0 };
};
// quand l'hôte présente sans jouer, cette joueuse prend sa place sur scène
const HOST_SEAT: Player = { id: 'v-sarah', name: 'Sarah', photo: faceOf('Sarah', 300), level: LEVELS[3], score: 0, last: 0 };
/** Salle d'attente d'un vrai live : le temps laissé aux vrais joueurs pour prendre une place libre */
/** Les joueurs IA qui complètent les places restées libres */
const botSeats = () => [worldPlayer('moussa', LEVELS[0]), worldPlayer('awa', LEVELS[1]), worldPlayer('kenji', LEVELS[2]), HOST_SEAT];
const ME: Player = { id: 'me', name: 'Toi', photo: DEENA_PHOTO, me: true, level: LEVELS[0], score: 0, last: 0 };
/** Les joueurs IA que l'hôte peut faire monter depuis les demandes (ils ne montent jamais tout seuls) */
const IA_POOL: Player[] = Object.values(BOTS)
  .flat()
  .filter((b, i, all) => all.findIndex((x) => x.id === b.id) === i)
  .slice(0, 8)
  .map((b) => ({ id: b.id, name: b.name, photo: b.photo, level: b.letters, score: 0, last: 0, bot: true }));

const CHAT0: [string, string][] = [
  ['Fatou', '🔥 Ce jeu est trop bien !'],
  ['Yann', 'Allez Moussa ! 💪'],
  ['Emma', 'Quel mot vous trouvez ? 🤔'],
  ['Nadia', 'Hâte de voir les réponses !'],
];
const AUTO: [string, string][] = [
  ['Karim', 'Moi je vois un 8 lettres 😏'],
  ['Sophie', 'Lettres d’Or Zembo, j’adore ! 👑'],
  ['Momo', 'Le compte est bon ?!'],
  ['Lina', 'Awa est trop forte 💯'],
  ['Alex', 'Chrono arrêté, révélation !! 👏'],
  ['Yann', 'Les réponses cachées, ça met la pression 😅'],
  ['Fatou', 'Kenji calcule trop vite 🤯'],
  ['Emma', 'Consonne ! Consonne ! 😂'],
];
const GIFTS: Gift[] = [
  { name: 'Rose', emoji: '🌹', cost: 5 },
  { name: 'Cœur', emoji: '💖', cost: 10 },
  { name: 'Lettre d’or', emoji: '🅰️', cost: 20 },
  { name: 'Étoile', emoji: '⭐', cost: 25 },
  { name: 'Trophée', emoji: '🏆', cost: 50 },
  { name: 'Couronne', emoji: '👑', cost: 99 },
];

/** `preview` : simple aperçu (live d'exemple de l'accueil), sans caméra en direct ni live sur l'accueil */
/** instant : s'affiche tout de suite, sans glisser depuis le bas (live d'exemple ouvert depuis l'accueil) */
/** follow : les Lettres d'Or en direct d'un autre membre (on regarde, on peut demander à monter) */
export function LettresDor({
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
  // follower : on suit la partie d'un autre (son téléphone est l'arbitre) ; sinon c'est nous l'hôte
  const follower = !!follow;
  const safety = useSafety();
  const myUid = auth.currentUser?.uid ?? '';
  // vrai live (hôte connecté, vraie caméra) : pas de commentaires ni de demandes simulés
  const realHost = !preview && !follower && mediaAvailable && !!myUid;
  const kbOpen = useKeyboardOpen();
  const sfx = useSfx(!muted);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const T = insets.top;
  const { profile } = useSession();
  const toast = useToast();
  const chat = useLiveChat(realHost || follower ? [] : CHAT0, realHost || follower ? [] : AUTO, 3800);
  const floaters = useFloaters();
  const [giftOpen, setGiftOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  // rejoindre une place libre : d'abord la caméra (aperçu), puis on s'assoit
  const [joinOpen, setJoinOpen] = useState(false);
  const [camOk, setCamOk] = useState<'ask' | 'ok' | 'denied'>('ask');
  const [draft, setDraft] = useState('');
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const chatY = useRef(600);
  const [chatH, setChatH] = useState(160);
  const [answersTop, setAnswersTop] = useState(480); // l'appel « Prépare-toi » se pose sur les réponses, pas sur le chat // hauteur du chat : autant de messages que la place le permet

  // ── le tournoi ──
  const viewerSeq = useRef(0);
  const newViewer = () => {
    const k = viewerSeq.current++;
    const name = VIEWERS[k % VIEWERS.length];
    return { id: `v${k}`, name, photo: faceOf(name, 300), level: LEVELS[k % LEVELS.length], score: 0, last: 0 } as Player;
  };
  // aperçu (live d'exemple de l'accueil) : la partie est déjà lancée, 4 joueurs sur scène, tu regardes
  const [stage, setStage] = useState<Player[]>(() =>
    preview
      ? [worldPlayer('moussa', LEVELS[0]), worldPlayer('awa', LEVELS[1]), worldPlayer('kenji', LEVELS[2]), fresh(HOST_SEAT)]
      : [ME, worldPlayer('moussa', LEVELS[0]), worldPlayer('awa', LEVELS[1]), worldPlayer('kenji', LEVELS[2])],
  );
  const [queue, setQueue] = useState<Player[]>(() => (realHost || follower ? [] : Array.from({ length: 4 }, newViewer)));
  const [crowns, setCrowns] = useState<Crowns>({});
  const [manche, setManche] = useState(1);
  const [stageIdx, setStageIdx] = useState(0);
  const [epreuve, setEpreuve] = useState(0);
  const [phase, setPhase] = useState<Phase>(preview ? 'intro' : 'mode');
  // salle d'attente : fin du compte à rebours (heure de l'hôte), et l'heure qui avance pour l'afficher
  const [lobbyUntil, setLobbyUntil] = useState(0);
  const [lobbyNow, setLobbyNow] = useState(Date.now());
  const [overlay, setOverlay] = useState<Overlay | null>(null);

  // ── l'épreuve en cours ──
  const [data, setData] = useState<RoundData | null>(null);
  const [shown, setShown] = useState(0); // plaques déjà affichées
  const [elapsed, setElapsed] = useState(0);
  const [stoppedEarly, setStoppedEarly] = useState(false);
  const botAnswers = useRef<Record<string, Answer | null>>({});
  const [mine, setMine] = useState<Answer | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [revealed, setRevealed] = useState(0);
  const [nextIn, setNextIn] = useState(0);
  // choix des lettres
  const [letters, setLetters] = useState<string[]>([]);
  const [lastPick, setLastPick] = useState<{ who: string; whoId: string; type: 'V' | 'C'; forced: boolean } | null>(null);
  const [chooseLeft, setChooseLeft] = useState(CHOOSE_TIME);
  // saisie lettres
  const [picked, setPicked] = useState<number[]>([]);
  // saisie chiffres
  const [items, setItems] = useState<{ v: number; used: boolean; made?: boolean }[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [op, setOp] = useState<Op | null>(null);
  const [steps, setSteps] = useState<{ a: number; b: number; text: string }[]>([]);

  // ── le championnat (mode groupe) ──
  const [format, setFormat] = useState<Format>('tournoi');
  const [lgSize, setLgSize] = useState(16);
  const [signups, setSignups] = useState<Player[]>([]);
  const [standings, setStandings] = useState<Record<string, Standing>>({});
  const [ronde, setRonde] = useState(1);
  const [tables, setTables] = useState<Player[][]>([]);
  const [tableIdx, setTableIdx] = useState(0);
  const [isFinal, setIsFinal] = useState(false);
  const [tableEnd, setTableEnd] = useState<TableEnd | null>(null);
  const [champ, setChamp] = useState<{ who: Player; ranking: Player[] } | null>(null);
  // appel avant de monter : ta réponse (prêt / absent), la fenêtre et son compte à rebours
  const [ready, setReady] = useState<boolean | null>(null);
  const [callUp, setCallUp] = useState(false);
  const [callLeft, setCallLeft] = useState(0);
  const [absentIds, setAbsentIds] = useState<string[]>([]);
  const tableEndAt = useRef(0);
  const group = format === 'groupe';
  const training = format === 'training';
  const duo = format === 'duo';
  const amis = format === 'amis';
  // Entre amis : le perdant du tour est éliminé (croix) mais reste à l'écran jusqu'à la manche suivante
  const [benched, setBenched] = useState<Player[]>([]);
  /** nombre de joueurs sur scène */
  const size = duo ? 2 : 4;
  /** le duo joue directement la finale (à 2) */
  const firstStage = duo ? STAGES.length - 1 : 0;
  /** le tour de départ selon le nombre de joueurs (4 : tour à 4, 3 : tour à 3, 2 : finale) */
  const stageFor = (n: number) => Math.max(0, STAGES.findIndex((x) => x.n === Math.min(4, Math.max(2, n))));
  // les places à côté de l'hôte : un ami invité, ou ouverte à tous (null)
  const [seatPlan, setSeatPlan] = useState<SeatPick[]>([]);
  // demandes acceptées par l'hôte (uid), dans l'ordre : elles montent aux prochaines places
  const [accepted, setAccepted] = useState<string[]>([]);
  // les joueurs du début de la manche (ils remontent si personne d'autre n'est accepté)
  const mancheStart = useRef<Player[]>([]);
  const [level, setLevel] = useState<Level>('difficile');
  const [trainBots, setTrainBots] = useState<Player[]>(() => pickBots('difficile'));
  const [hostPlays, setHostPlays] = useState(!preview); // l'hôte prend une des 4 places, ou présente sans jouer
  // le formulaire : autant de places à choisir que de joueurs à côté de l'hôte
  const planSlots = training || preview ? 0 : size - (hostPlays ? 1 : 0);
  useEffect(() => {
    if (follower || (phase !== 'mode' && phase !== 'level')) return;
    if (format === 'tournoi') return setSeatPlan(Array(planSlots).fill(null));
    setSeatPlan((pl) => (pl.length === planSlots ? pl : Array.from({ length: planSlots }, (_, i) => pl[i] ?? null)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planSlots, phase, format]);
  const [focus, setFocus] = useState<Player | null>(null);
  // vrai profil d'un vrai joueur (pour l'ajouter en ami)
  const [profileOf, setProfileOf] = useState<ProfileTarget | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const rondes = RONDES[lgSize] ?? 4;
  const general = sortStandings(standings);
  const rankOf = (id: string) => general.findIndex((x) => x.p.id === id) + 1;

  const STAGE = training ? TRAIN_STAGE : group ? (isFinal ? FINAL_STAGE : TABLE_STAGE) : STAGES[stageIdx];
  const kind = STAGE.rounds[epreuve];
  const duration = DURS[level][kind];
  const left = duration - elapsed;
  const meOnStage = stage.some((p) => p.me);
  const meBenched = benched.some((p) => p.me);
  const meQueued = queue.some((p) => p.me);
  const chooser = stage[(epreuve + stageIdx + letters.length) % stage.length];
  // ── les places : réservées à un ami ou ouvertes ──
  const toUid = (id: string) => (id === 'me' ? myUid : id);
  // ── lancers (œuf, tomate, cœur…) : on choisit un joueur puis l'objet, il vole jusqu'à sa caméra ──
  const [throwOpen, setThrowOpen] = useState(false);
  // partager le live (amis, applis, signaler) et choisir des émojis pour le chat
  const [shareOpen, setShareOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  // la case (caméra) de chaque joueur, par uid : l'objet lancé vole jusqu'à elle
  const tiles = useRef(new Map<string, React.ComponentRef<typeof View>>());
  const tileRef = (id: string) => (r: React.ComponentRef<typeof View> | null) => {
    if (r) tiles.current.set(toUid(id), r);
    else tiles.current.delete(toUid(id));
  };
  const hostUidG = follower ? follow!.uid : myUid;
  const planned = seatPlan.length > 0;
  const reservedUids = seatPlan.filter((x): x is NonNullable<SeatPick> => !!x).map((x) => toUid(x.uid));
  const seatedUids = stage.map((p) => toUid(p.id));
  // places non réservées à un ami (entre amis : c'est l'hôte qui choisit qui s'y assoit)
  const openTotal = planned ? seatPlan.filter((x) => !x).length : size - (hostPlays ? 1 : 0);
  /** Tournoi et Duo : les demandes montent toutes seules, dans l'ordre d'arrivée. Entre amis : l'hôte choisit. */
  const autoSeat = !amis;
  const openUsed = stage.filter((p) => toUid(p.id) !== hostUidG && !reservedUids.includes(toUid(p.id))).length;
  const openFree = Math.max(0, openTotal - openUsed);
  const reservedFree = seatPlan.map((x, i) => ({ x, i })).filter((r) => !!r.x && !seatedUids.includes(toUid(r.x.uid)));
  const reservedForMe = reservedUids.includes(myUid);
  /** je peux demander à jouer : il y a des places ouvertes, ou une place m'est réservée */
  const canAsk = true;
  const iAmAccepted = accepted.some((u) => toUid(u) === myUid);

  // ── caméras et micros (LiveKit) : ta caméra est diffusée quand tu es sur scène,
  // les micros se coupent pendant le chrono pour ne pas gâcher les réponses cachées ──
  // tu vérifies ta caméra avant le direct ; ensuite tu peux couper ton micro et retourner la caméra
  const [camReady, setCamReady] = useState(false);
  const [myMic, setMyMic] = useState(true);
  // l'hôte a terminé son live : le direct s'arrête pour tout le monde et il voit son bilan
  const [hostEnded, setHostEnded] = useState(false);
  const liveRoom = !hostEnded && !follower && !preview && mediaAvailable && !training && !['mode', 'level'].includes(phase) && auth.currentUser ? `lettres-${auth.currentUser.uid}` : null;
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
  // l'hôte d'un vrai live confirme avant de terminer pour tout le monde
  const leaveLive = () => (!follower && liveRoom ? confirmEndLive(() => setHostEnded(true)) : onClose());
  // appui long sur un message : exclure (hôte), signaler, bloquer
  const mod = useModeration(sharedRoom, realHost, { off: quiet });
  const throws = useGameThrows(sharedRoom, myUid, profile?.pseudo);
  // entre amis (toutes les places réservées) : le serveur refuse aussi les demandes des autres
  const st = useStage(sharedRoom, { host: !follower, slots: 3, pseudo: profile?.pseudo, seating: follower ? undefined : { friends: false, invited: reservedUids } });
  useWatching(follower && !quiet && !ended ? follow!.room : null);
  const media = useLiveMedia(sharedRoom, {
    // éliminé entre amis : on reste à l'écran, caméra allumée
    // l'hôte parle toujours à son live, même pendant les inscriptions ou s'il présente sans jouer ;
    // sa caméra s'allume quand il est sur scène
    publish: follower ? !quiet && (meOnStage || meBenched) && phase !== 'mode' : !['mode', 'size', 'camcheck'].includes(phase),
    camera: follower ? true : camReady && (meOnStage || meBenched) && phase !== 'signup',
    mic: myMic && phase !== 'play',
    name: profile?.pseudo,
    // aperçu muet dans le fil : on reçoit seulement les images
    audio: !(quiet && muted),
  });

  // ── un joueur s'absente (appel, mise à jour, réseau) : case grisée, il ne fait pas attendre, sa place l'attend 2 min ──
  const absences = useAbsences({
    active: !!liveRoom,
    players: [...stage, ...benched],
    present: media.status === 'on' ? (id) => media.present(id) ?? true : null,
    onAway: (p) => chat.push('Zembo', `📵 ${p.name} s’est absenté. Sa place l’attend 2 minutes.`),
    onBack: (p) => chat.push('Zembo', `✅ ${p.name} est de retour`),
    onGone: (p) => forfeit(p.id, `⏱️ ${p.name} n’est pas revenu à temps : il quitte la partie`),
  });
  const awayKey = Object.keys(absences.away).sort().join(',');
  // celui qui choisit voyelle / consonne est absent : le jeu choisit pour lui tout de suite
  const chooserAway = !!chooser && !!absences.away[chooser.id];
  // moi, joueur sur scène chez quelqu'un : je préviens l'hôte quand je quitte l'app
  useAwaySignal(follower && !quiet && !ended ? follow!.room : null, stage.some((p) => p.me));
  useEffect(
    () => () => {
      if (follower && !quiet) forgetSeat();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // le live apparaît sur l'accueil ; les messages des spectateurs arrivent dans le chat
  const onAir = useHostOnAir('lettres', {
    active: !!liveRoom,
    title: 'Lettres d’Or',
    pseudo: profile?.pseudo,
    name: [profile?.prenom, profile?.nom].filter(Boolean).join(' '),
    onMessage: (m) => {
      recap.current.messages += 1;
      chat.push(m.pseudo, m.text, false, m.uid, m.id);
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
  const micsOff = phase === 'play';
  useEffect(() => {
    if (media.status === 'error') toast.show('Caméra indisponible pour le moment. Le jeu continue.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.status]);

  // ── championnat : ta place, la prochaine table ──
  const nextTable = group && !isFinal && tableIdx + 1 < tables.length ? tables[tableIdx + 1] : null;
  const nextNote =
    !group || isFinal || phase === 'size' || phase === 'signup' || phase === 'leagueEnd'
      ? null
      : nextTable
        ? 'Ensuite'
        : ronde < rondes
          ? `Ronde ${ronde + 1} ensuite`
          : 'Finale ensuite';
  const myTable = group ? tables.findIndex((t) => t.some((p) => p.me)) : -1;
  const myStatus = (() => {
    if (!group || meOnStage || !general.length || phase === 'size' || phase === 'signup' || phase === 'leagueEnd') return null;
    const r = rankOf('me');
    // ta place n'a de sens qu'une fois les premiers points distribués
    const place = general.some((x) => x.pts > 0) ? ` · ${r === 1 ? '1er' : `${r}e`} (${pts(standings.me?.pts ?? 0)})` : '';
    if (isFinal) return `Tu finis${place.replace(' ·', '')} · place à la finale`;
    if (ready === true) return '✅ Prêt · tu montes juste après';
    if (ready === false) return '❌ Tu passes ta table · 0 point';
    if (myTable === tableIdx && absentIds.includes('me')) return '❌ Absent à ta table · 0 point';
    if (myTable > tableIdx) {
      if (myTable === tableIdx + 1) return `🎮 Tu joues juste après${place}`;
      const left = myTable - tableIdx - (phase === 'tableEnd' ? 1 : epreuve / STAGE.rounds.length);
      return `🎮 Table ${myTable + 1} · dans ~${Math.max(1, Math.round(left * PARTIE_MIN))} min${place}`;
    }
    return `✔︎ Ta table a joué${place}`;
  })();
  const chatRows = Math.max(2, Math.floor((chatH - 8) / 28));

  // ── des spectateurs demandent à monter de temps en temps ──
  useEffect(() => {
    if (phase === 'mode' || phase === 'level' || group || training || follower || realHost) return;
    const t = setInterval(() => {
      setQueue((q) => {
        if (q.length >= 6) return q;
        const v = newViewer();
        chat.push(v.name, '🙋 demande à monter sur scène');
        return [...q, v];
      });
    }, 14000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase === 'mode', group]);

  // ── championnat : les spectateurs s'inscrivent jusqu'à ce que le groupe soit complet ──
  useEffect(() => {
    if (phase !== 'signup' || signups.length >= lgSize || follower) return;
    const t = setTimeout(
      () => {
        const taken = new Set(signups.map((p) => p.name));
        let v = newViewer();
        for (let k = 0; k < 40 && taken.has(v.name); k++) v = newViewer();
        chat.push(v.name, '✍️ s’inscrit au championnat');
        setSignups((cur) => [...cur, v]);
      },
      rand(250, 600),
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, signups, lgSize]);

  const pickSize = (n: number) => {
    tap();
    setLgSize(n);
    setSignups([...(hostPlays ? [ME] : [newViewer()]), worldPlayer('moussa', LEVELS[0]), worldPlayer('awa', LEVELS[1]), worldPlayer('kenji', LEVELS[2])]);
    setPhase('signup');
  };

  // ronde 1 : tables de 4 au hasard
  const startLeague = () => {
    tap();
    const st: Record<string, Standing> = {};
    for (const p of signups) st[p.id] = { p: fresh(p), pts: 0, game: 0, wins: 0 };
    const tb = chunk4(shuffle(signups));
    setStandings(st);
    setTables(tb);
    setTableIdx(0);
    setRonde(1);
    setIsFinal(false);
    setChamp(null);
    setReady(null);
    setCallUp(false);
    setAbsentIds([]);
    setStage(tb[0].map(fresh));
    setStageIdx(0);
    setEpreuve(0);
    setPhase('intro');
  };

  // fin d'une table : points au classement, puis table suivante, ronde suivante ou grande finale
  const endTable = (present: Player[]) => {
    // les absents finissent derniers, avec 0 point
    const away = absentIds
      .map((id) => standings[id]?.p)
      .filter((p): p is Player => !!p)
      .map(fresh);
    if (isFinal) {
      // égalité en finale : le mieux classé des rondes passe devant
      const fin = [...present].sort((x, y) => y.score - x.score || y.last - x.last || rankOf(x.id) - rankOf(y.id));
      setChamp({ who: fin[0], ranking: [...fin, ...away] });
      setPhase('leagueEnd');
      return;
    }
    const ranking = [...present, ...away];
    const absent = absentIds;
    const st = { ...standings };
    present.forEach((p, i) => {
      const cur = st[p.id];
      if (cur) st[p.id] = { ...cur, pts: cur.pts + TABLE_POINTS[i], game: cur.game + p.score, wins: cur.wins + (i === 0 ? 1 : 0) };
    });
    setStandings(st);
    const label = `Ronde ${ronde}/${rondes} · Table ${tableIdx + 1}/${tables.length}`;
    if (tableIdx + 1 < tables.length) {
      setTableEnd({ ranking, absent, label, next: tables[tableIdx + 1], nextLabel: `Table ${tableIdx + 2} monte sur scène`, note: '', step: 'table' });
    } else if (ronde < rondes) {
      // système suisse : les premiers ensemble, les derniers ensemble ; on commence par le bas du classement
      const tb = chunk4(sortStandings(st).map((x) => x.p)).reverse();
      setTableEnd({
        ranking,
        absent,
        label,
        next: tb[0],
        nextLabel: `Ronde ${ronde + 1} · Table 1 monte sur scène`,
        note: `Fin de la ronde ${ronde} ! Les tables sont refaites d’après le classement : les premiers jouent ensemble, les derniers aussi.`,
        step: 'ronde',
        tables: tb,
      });
    } else {
      setTableEnd({
        ranking,
        absent,
        label,
        next: sortStandings(st)
          .slice(0, 4)
          .map((x) => x.p),
        nextLabel: 'Grande finale : les 4 premiers',
        note: 'Fin des rondes ! Les 4 premiers du classement jouent la grande finale.',
        step: 'final',
      });
    }
    tableEndAt.current = Date.now();
    setPhase('tableEnd');
  };

  useEffect(() => {
    if (phase !== 'tableEnd' || !tableEnd || follower) return;
    const meNext = tableEnd.next.some((p) => p.me);
    const mustConfirm = meNext && !stage.some((p) => p.me);
    if (mustConfirm && ready === null) return; // on attend ta réponse à l'appel « Prépare-toi »
    const wait = Math.max(mustConfirm ? 1200 : 0, 9000 - (Date.now() - tableEndAt.current));
    const t = setTimeout(() => {
      const away = mustConfirm && ready !== true;
      if (tableEnd.step === 'table') setTableIdx((i) => i + 1);
      if (tableEnd.step === 'ronde') {
        setTables(tableEnd.tables ?? []);
        setTableIdx(0);
        setRonde((r) => r + 1);
      }
      if (tableEnd.step === 'final') setIsFinal(true);
      setAbsentIds(away ? ['me'] : []);
      setStage((away ? tableEnd.next.filter((p) => !p.me) : tableEnd.next).map(fresh));
      if (meNext && !away) toast.show('À toi ! Ta table monte sur scène 🎤');
      setReady(null);
      setCallUp(false);
      setEpreuve(0);
      setTableEnd(null);
      setPhase('intro');
    }, wait);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, tableEnd, ready]);

  // ── appel « Prépare-toi » : pendant la dernière épreuve de la table d'avant, ou à la fin de la ronde ──
  useEffect(() => {
    if (!group || callUp || ready !== null || meOnStage || follower) return;
    const lastEpreuve = epreuve === STAGE.rounds.length - 1 && ['intro', 'choose', 'draw', 'play'].includes(phase);
    let left = 0;
    if (lastEpreuve && nextTable?.some((p) => p.me)) left = CALL_TIME;
    else if (phase === 'tableEnd' && tableEnd?.next.some((p) => p.me)) left = CALL_TIME_LATE;
    if (!left) return;
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    setCallLeft(left);
    setCallUp(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group, phase, epreuve, tableEnd, callUp, ready, meOnStage]);

  // compte à rebours : sans réponse, tu es absent pour cette table
  useEffect(() => {
    if (!callUp || follower) return;
    if (callLeft <= 0) {
      setReady(false);
      setCallUp(false);
      toast.show('Pas de réponse : tu es absent pour cette table (0 point)');
      return;
    }
    const t = setTimeout(() => setCallLeft((x) => x - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callUp, callLeft]);

  const confirmReady = () => {
    setReady(true);
    setCallUp(false);
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    toast.show('Parfait ! Tu montes juste après 🎤');
  };
  const skipTable = () => {
    tap();
    setReady(false);
    setCallUp(false);
    toast.show('Tu passes cette table : 0 point. Tu restes dans le championnat.');
  };

  // ── 1. Intro de l'épreuve ──
  useEffect(() => {
    if (phase !== 'intro' || follower) return;
    const t = setTimeout(() => {
      setMine(null);
      setElapsed(0);
      setStoppedEarly(false);
      setResults([]);
      setRevealed(0);
      setPicked([]);
      setSel(null);
      setOp(null);
      setSteps([]);
      if (kind === 'L') {
        setData(null);
        setLetters([]);
        setLastPick(null);
        setPhase('choose');
      } else {
        const { plaques, target } = drawNumbers();
        const s = solveNumbers(plaques, target);
        const answers: Record<string, Answer | null> = {};
        for (const b of stage.filter((p) => !p.me && !p.real)) {
          const c = botCount(s.reach, target, b.level);
          answers[b.id] = Math.random() < 0.05 ? null : { at: rand(0.35, 0.92) * duration, value: c.value, steps: c.steps };
        }
        botAnswers.current = answers;
        setData({ kind: 'C', plaques, target, best: s.best, bestSteps: s.steps, reach: s.reach });
        setItems(plaques.map((v) => ({ v, used: false })));
        setShown(0);
        setPhase('draw');
      }
    }, 2600);
    return () => clearTimeout(t);
  }, [phase, kind, stage]);

  // ── effets sonores (ceux de Mot d'Or) : lettre tirée, top départ, tic-tac, réponses, fin de tour ──
  const nLetters = letters.length;
  useEffect(() => {
    if (phase === 'choose' && nLetters > 0) sfx('key');
  }, [nLetters, phase, sfx]);
  useEffect(() => {
    if (phase === 'play') sfx('turn');
    else if (phase === 'elim') sfx('fail');
    else if (phase === 'champion' || phase === 'end') sfx('win');
  }, [phase, sfx]);
  const secLeft = Math.ceil(duration - elapsed);
  useEffect(() => {
    if (phase === 'play' && secLeft <= 10 && secLeft > 0) sfx('tick');
  }, [phase, secLeft, sfx]);
  useEffect(() => {
    if (phase !== 'reveal' || revealed < 1 || revealed > results.length) return;
    const r = results[revealed - 1];
    sfx(!r?.answer ? 'no' : r.valid ? 'ok' : 'bad');
  }, [phase, revealed, results, sfx]);

  // ── 2a. Lettres : chaque joueur choisit Voyelle ou Consonne à son tour ──
  // mon choix voyelle / consonne en attente (chez un joueur, la lettre arrive du téléphone de l'hôte)
  const [pendingPick, setPendingPick] = useState<'V' | 'C' | null>(null);
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setPendingPick(null);
    if (pendingTimer.current) clearTimeout(pendingTimer.current);
    // nouveau tirage : mon bouton peut de nouveau servir
    if (phase !== 'choose') myPickAt.current = -1;
  }, [letters.length, phase]);
  // mon propre bouton : une seule lettre par appui, même si le doigt tape deux fois très vite
  const myPickAt = useRef(-1);
  const pressPick = (want: 'V' | 'C') => {
    if (myPickAt.current === letters.length) return;
    myPickAt.current = letters.length;
    choose(want);
  };
  const choose = (want: 'V' | 'C') => {
    if (phase !== 'choose' || letters.length >= LETTER_COUNT) return;
    if (follower) {
      if (!chooser?.me || pendingPick) return;
      // réponse immédiate : vibration, bouton enfoncé, « ? » à la place de la prochaine lettre
      setPendingPick(want);
      void hx.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const retry = () => {
        setPendingPick(null);
        myPickAt.current = -1;
      };
      sendMove(follow!.room, { pick: want, seq: Date.now() }).catch(retry);
      // pas de réponse de l'hôte au bout de 5 s (connexion) : on peut retoucher
      if (pendingTimer.current) clearTimeout(pendingTimer.current);
      pendingTimer.current = setTimeout(retry, 5000);
      return;
    }
    const v = letters.filter(isVowel).length;
    const c = letters.length - v;
    const remaining = LETTER_COUNT - letters.length;
    let type = want;
    if (type === 'C' && v + remaining - 1 < MIN_VOWELS) type = 'V';
    if (type === 'V' && c + remaining - 1 < MIN_CONSONANTS) type = 'C';
    setLetters([...letters, drawOne(type, letters)]);
    setLastPick({ who: nameOf(chooser), whoId: chooser.id, type, forced: type !== want });
    void hx.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  useEffect(() => {
    if (phase !== 'choose') return;
    if (follower) {
      // chez un joueur : le compte à rebours de mon choix (l'hôte tire la lettre)
      if (!chooser?.me || letters.length >= LETTER_COUNT) return;
      void hx.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setChooseLeft(CHOOSE_TIME);
      const t = setInterval(() => setChooseLeft((x) => x - 1), 1000);
      return () => clearInterval(t);
    }
    if (letters.length >= LETTER_COUNT) {
      // tirage complet : on cherche les solutions et on lance le chrono
      const t = setTimeout(() => {
        const sol = solveLetters(letters);
        const answers: Record<string, Answer | null> = {};
        for (const b of stage.filter((p) => !p.me && !p.real)) {
          const w = botWord(sol, b.level);
          answers[b.id] = !w || Math.random() < 0.05 ? null : { at: rand(0.27, 0.9) * duration, word: w };
        }
        botAnswers.current = answers;
        setData({ kind: 'L', letters, sol });
        setPhase('play');
      }, 700);
      return () => clearTimeout(t);
    }
    if (chooser.real) {
      // un vrai joueur choisit chez lui ; trop tard (ou absent), le jeu choisit pour lui
      const t = setTimeout(() => choose(Math.random() < 0.45 ? 'V' : 'C'), chooserAway ? 900 : (CHOOSE_TIME + 1) * 1000);
      return () => clearTimeout(t);
    }
    if (!chooser.me) {
      // joueur simulé : garde un bon équilibre voyelles / consonnes
      const v = letters.filter(isVowel).length;
      const wantV = v < letters.length * 0.42 ? Math.random() < 0.75 : Math.random() < 0.3;
      const t = setTimeout(() => choose(wantV ? 'V' : 'C'), rand(800, 1400));
      return () => clearTimeout(t);
    }
    // c'est ton tour : vibration pour te prévenir
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    setChooseLeft(CHOOSE_TIME);
    const t = setInterval(() => setChooseLeft((x) => x - 1), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, letters.length, chooserAway]);

  // trop tard : le jeu choisit pour toi
  useEffect(() => {
    if (!follower && phase === 'choose' && chooser?.me && chooseLeft <= 0 && letters.length < LETTER_COUNT) choose(Math.random() < 0.45 ? 'V' : 'C');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chooseLeft]);

  // ── 2b. Chiffres : les plaques apparaissent une par une ──
  useEffect(() => {
    if (phase !== 'draw' || !data || data.kind !== 'C' || follower) return;
    const total = data.plaques.length + 1;
    if (shown >= total) {
      const t = setTimeout(() => setPhase('play'), 500);
      return () => clearTimeout(t);
    }
    const t = setTimeout(
      () => {
        setShown((n) => n + 1);
        void hx.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      },
      shown === data.plaques.length ? ROLL_MS : 260,
    );
    return () => clearTimeout(t);
  }, [phase, data, shown]);

  // ── 3. Le chrono ──
  const playStartRef = useRef(0);
  const lastPlayStart = useRef(0);
  useEffect(() => {
    if (phase !== 'play') return;
    if (follower) {
      // chez un joueur : le chrono suit l'heure de départ donnée par l'hôte
      const t = setInterval(() => setElapsed(Math.max(0, (Date.now() - playStartRef.current) / 1000)), TICK);
      return () => clearInterval(t);
    }
    playStartRef.current = Date.now() - elapsed * 1000;
    const t = setInterval(() => setElapsed((e) => e + TICK / 1000), TICK);
    return () => clearInterval(t);
  }, [phase]);

  const [sharedAnswered, setSharedAnswered] = useState<string[]>([]);
  const answered = (id: string) => {
    if (id === 'me') return !!mine;
    if (follower) return sharedAnswered.includes(id);
    const a = botAnswers.current[id];
    return !!a && a.at <= elapsed;
  };
  const allAnswered = stage.every((p) => answered(p.id));

  // ══ partie à plusieurs ══

  const answeredKey = stage
    .filter((p) => answered(p.id))
    .map((p) => p.id)
    .join(',');
  // ── hôte : publie l'état de la partie (jamais les réponses avant la révélation) ──
  useEffect(() => {
    if (!liveRoom) return;
    const dataShared =
      data?.kind === 'L'
        ? { kind: 'L', letters: data.letters, sol: { words: data.sol.words.slice(0, 3), common: [] } }
        : data
          ? { kind: 'C', plaques: data.plaques, target: data.target, best: data.best, bestSteps: data.bestSteps }
          : null;
    const state = {
      phase, stage, queue, crowns, manche, stageIdx, epreuve, overlay, data: dataShared, shown, stoppedEarly,
      results: phase === 'reveal' ? results : [], revealed, nextIn, letters, lastPick, format, lgSize, signups,
      standings, ronde, tables, tableIdx, isFinal, tableEnd, champ, hostPlays, level,
      answered: answeredKey ? answeredKey.split(',') : [],
      playStartAt: playStartRef.current,
      // l'heure de l'hôte au moment de l'envoi : chaque joueur en déduit le temps écoulé sans dépendre de son horloge
      sentAt: Date.now(),
      away: awayForShare(absences.away),
      lobbyUntil,
      plan: seatPlan,
      accepted,
      benched,
    };
    publishGame(liveRoom, { json: JSON.stringify(shareDeep(state, myUid, profile?.pseudo ?? 'Hôte')) }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRoom, phase, stage, queue, crowns, manche, stageIdx, epreuve, overlay, data, shown, stoppedEarly, results, revealed, nextIn, letters, lastPick, format, lgSize, signups, standings, ronde, tables, tableIdx, isFinal, tableEnd, champ, hostPlays, level, answeredKey, lobbyUntil, seatPlan, accepted, benched, awayKey]);

  // ── hôte : le choix voyelle/consonne et les réponses des vrais joueurs ──
  useMoves(liveRoom, (m) => {
    if (m.quit) return forfeit(m.uid);
    if (typeof m.away === 'boolean') return absences.flag(m.uid, m.away);
    if (typeof m.pick === 'string' && phase === 'choose' && chooser?.id === m.uid) choose(m.pick === 'V' ? 'V' : 'C');
    const ans = m.answer as Answer | undefined;
    if (ans && phase === 'play' && stage.some((p) => p.id === m.uid) && !botAnswers.current[m.uid]) {
      botAnswers.current = { ...botAnswers.current, [m.uid]: { ...ans, at: elapsed } };
    }
  });

  // ── hôte : les vrais spectateurs qui demandent à monter entrent dans la file ──
  const seenRequests = useRef(new Set<string>());
  // heure de mise à l'antenne : une demande plus ancienne vient d'une autre fois, on l'ignore
  const liveSince = useRef(0);
  useEffect(() => {
    liveSince.current = liveRoom ? Date.now() : 0;
  }, [liveRoom]);
  const freshRequests = st.requests.filter((r) => !liveSince.current || r.at >= liveSince.current - 3000);
  useEffect(() => {
    if (!liveRoom) return;
    // une alerte pour chaque nouvelle demande (sinon elle passait inaperçue dans la file)
    // places toutes réservées à des amis : les autres ne peuvent pas demander
    const allowed = freshRequests;
    for (const r of allowed) {
      if (seenRequests.current.has(r.uid)) continue;
      seenRequests.current.add(r.uid);
      void hx.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      if (reservedUids.includes(r.uid)) {
        // l'ami invité arrive : il a déjà sa place
        setAccepted((a) => (a.includes(r.uid) ? a : [...a, r.uid]));
        if (phase !== 'lobby') toast.show(`💛 ${r.pseudo || 'Ton ami'} est arrivé : il monte à la prochaine manche`);
      } else if (phase !== 'lobby' || !autoSeat)
        toast.show(autoSeat ? `🙋 ${r.pseudo || 'Quelqu’un'} s’inscrit : il montera à son tour` : `🙋 ${r.pseudo || 'Quelqu’un'} veut jouer · touche 🙋 pour choisir`);
    }
    setQueue((q) => {
      const ids = new Set(allowed.map((r) => r.uid));
      let next = q.filter((p) => !p.real || ids.has(p.id));
      for (const r of allowed) {
        if (next.some((p) => p.id === r.uid) || stage.some((p) => p.id === r.uid)) continue;
        next = [...next, { id: r.uid, name: r.pseudo || 'Invité', photo: '', level: LEVELS[0], score: 0, last: 0, real: true }];
        chat.push(r.pseudo || 'Invité', '🙋 demande à monter sur scène');
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRoom, st.requests]);

  // ── reprise après une coupure : l'hôte retrouve sa partie telle qu'elle était publiée ──
  // mêmes joueurs, mêmes scores, même manche ; l'épreuve en cours recommence depuis le début
  const resumed = useRef(false);
  const needStageSync = useRef(false);
  useEffect(() => {
    if (!resume || follower || resumed.current || !myUid) return;
    resumed.current = true;
    getDoc(fsDoc(db, 'lives', `lettres-${myUid}`, 'game', 'state'))
      .then((d) => {
        const json = d.data()?.json;
        if (typeof json !== 'string') return toast.show('Impossible de retrouver ta partie. Lance-en une nouvelle.');
        const g = unshareDeep(JSON.parse(json), myUid, (id, name) => findPerson(id)?.photo ?? faceOf(name, 300)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
        // moi : je redeviens « Toi » (le partage me marquait comme vraie personne sous mon pseudo)
        const back = (p: Player): Player => (p.me ? { ...ME, score: p.score ?? 0, last: p.last ?? 0 } : { ...p, bot: !p.real });
        const players: Player[] = (g.stage ?? []).map(back);
        setFormat(g.format ?? 'tournoi');
        if (g.level) setLevel(g.level);
        setHostPlays(!!g.hostPlays);
        setCamReady(!!g.hostPlays);
        setSeatPlan(g.plan ?? []);
        setAccepted(g.accepted ?? []);
        setBenched((g.benched ?? []).map(back));
        setQueue((g.queue ?? []).filter((p: Player) => !p.me));
        setCrowns(g.crowns ?? {});
        setManche(g.manche ?? 1);
        setStageIdx(g.stageIdx ?? 0);
        setEpreuve(g.epreuve ?? 0);
        setStage(players);
        mancheStart.current = players;
        setOverlay(null);
        setData(null);
        setResults([]);
        setLetters([]);
        setMine(null);
        needStageSync.current = true;
        chat.push('Zembo', '🔄 L’hôte est de retour : la partie reprend');
        setPhase(g.phase === 'lobby' ? 'lobby' : 'intro');
      })
      .catch(() => toast.show('Impossible de retrouver ta partie. Lance-en une nouvelle.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume]);
  // la scène vient d'être rouverte : les vrais joueurs retrouvent leur caméra
  useEffect(() => {
    if (!needStageSync.current || !st.ready || !liveRoom) return;
    needStageSync.current = false;
    st.setStageList([...stage, ...benched].filter((p) => p.real && !p.me).map((p) => ({ uid: p.id, pseudo: p.name }))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.ready, liveRoom]);

  // ── joueur / spectateur : la partie telle que l'hôte la publie ──
  const snap = useGameState<{ json?: string }>(follower ? follow!.room : null);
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
  const awayEnds = follower ? awayShared : awayEndsLocal(absences.away);
  const lastPhase = useRef<Phase | null>(null);
  useEffect(() => {
    if (!follower || !snap?.json) return;
    let g: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      g = unshareDeep(JSON.parse(snap.json), myUid, (id, name) => findPerson(id)?.photo ?? faceOf(name, 300)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    } catch {
      return;
    }
    setStage((g.stage ?? []).map((p: Player) => ({ ...p, bot: !p.real && !p.me })));
    setAwayShared(awayEndsFromShare(g.away, Date.now()));
    setQueue(g.queue ?? []);
    setCrowns(g.crowns ?? {});
    setManche(g.manche ?? 1);
    setStageIdx(g.stageIdx ?? 0);
    setEpreuve(g.epreuve ?? 0);
    setOverlay(g.overlay ?? null);
    const d = g.data;
    setData(d ? (d.kind === 'L' ? d : { ...d, reach: new Map() }) : null);
    setShown(g.shown ?? 0);
    setStoppedEarly(!!g.stoppedEarly);
    setResults(g.results ?? []);
    setRevealed(g.revealed ?? 0);
    setNextIn(g.nextIn ?? 0);
    setLetters(g.letters ?? []);
    setLastPick(g.lastPick ?? null);
    setFormat(g.format ?? 'tournoi');
    setLgSize(g.lgSize ?? 16);
    setSignups(g.signups ?? []);
    setStandings(g.standings ?? {});
    setRonde(g.ronde ?? 1);
    setTables(g.tables ?? []);
    setTableIdx(g.tableIdx ?? 0);
    setIsFinal(!!g.isFinal);
    setTableEnd(g.tableEnd ?? null);
    setChamp(g.champ ?? null);
    setHostPlays(!!g.hostPlays);
    if (g.level) setLevel(g.level);
    setSharedAnswered(g.answered ?? []);
    setLobbyUntil(g.lobbyUntil ?? 0);
    setSeatPlan(g.plan ?? []);
    setAccepted(g.accepted ?? []);
    setBenched((g.benched ?? []).map((p: Player) => ({ ...p, bot: !p.real && !p.me })));
    // chrono : on mesure avec MON horloge, à partir du moment où je reçois l'état (les horloges des téléphones
    // peuvent avoir une minute d'écart : avant, le chrono d'un joueur pouvait finir trop tôt et descendre à -63)
    if (g.playStartAt !== lastPlayStart.current) {
      lastPlayStart.current = g.playStartAt ?? 0;
      const hostElapsed = g.sentAt && g.playStartAt ? Math.max(0, g.sentAt - g.playStartAt) : 0;
      playStartRef.current = Date.now() - hostElapsed;
    }
    if (g.phase !== lastPhase.current) {
      // nouvelle épreuve : je repars d'une saisie vide
      if (g.phase === 'intro' || g.phase === 'choose' || g.phase === 'draw') {
        setMine(null);
        setPicked([]);
        setSel(null);
        setOp(null);
        setSteps([]);
        setElapsed(0);
        if (d?.kind === 'C') setItems(d.plaques.map((v: number) => ({ v, used: false })));
      }
      if (g.phase === 'play' && d?.kind === 'C' && !items.length) setItems(d.plaques.map((v: number) => ({ v, used: false })));
      lastPhase.current = g.phase;
      setPhase(g.phase);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap]);

  // je viens de monter sur scène
  const wasOnStage = useRef(false);
  useEffect(() => {
    if (follower && meOnStage && !wasOnStage.current && phase !== 'mode') toast.show('À toi ! Tu montes sur scène 🎤');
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
      if (m.uid !== myUid) chat.push(m.pseudo, m.text, false, m.uid, m.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed]);

  useEffect(() => {
    if (phase !== 'play' || follower) return;
    if (allAnswered || elapsed >= duration) finish(allAnswered && elapsed < duration);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsed, allAnswered, phase]);

  // valeur actuelle de mon compte
  /** La case qui sera envoyée comme réponse : celle choisie, sinon le dernier résultat calculé */
  const answerIdx = useMemo(() => {
    if (sel !== null && items[sel]) return sel;
    for (let k = items.length - 1; k >= 0; k--) if (items[k].made && !items[k].used) return k;
    return null;
  }, [sel, items]);
  const myValue = answerIdx !== null ? items[answerIdx].v : null;

  const myWord = data?.kind === 'L' ? picked.map((i) => data.letters[i]).join('') : '';

  const submit = () => {
    if (phase !== 'play' || mine || !meOnStage) return;
    if (data?.kind === 'L') {
      if (myWord.length < 2) return toast.show('Forme un mot avec les lettres');
      setMine({ at: elapsed, word: myWord });
      if (follower) sendMove(follow!.room, { answer: { word: myWord }, seq: Date.now() }).catch(() => {});
    } else {
      if (myValue === null) return toast.show('Choisis une plaque ou fais un calcul');
      setMine({ at: elapsed, value: myValue, steps: steps.map((s) => s.text) });
      if (follower) sendMove(follow!.room, { answer: { value: myValue, steps: steps.map((s) => s.text) }, seq: Date.now() }).catch(() => {});
    }
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  };

  // ── 4. Fin du chrono : on calcule les points et on révèle ──
  const finish = (early: boolean) => {
    if (!data) return;
    setStoppedEarly(early);
    // sans validation, ce qui est tapé compte quand même
    let me = meOnStage ? mine : null;
    if (meOnStage && !me) {
      if (data.kind === 'L' && myWord.length >= 2) me = { at: duration, word: myWord };
      if (data.kind === 'C' && myValue !== null) me = { at: duration, value: myValue, steps: steps.map((s) => s.text) };
      if (me) setMine(me);
    }
    const all: Record<string, Answer | null> = { ...botAnswers.current, me };
    for (const id of Object.keys(all)) if (all[id] && all[id]!.at > elapsed + 0.01 && id !== 'me') all[id] = null;

    let res: Result[];
    if (data.kind === 'L') {
      res = stage.map((p) => {
        const a = all[p.id];
        if (!a?.word) return { id: p.id, answer: null, valid: false, points: 0, note: 'Aucune' };
        const ok = isWord(a.word);
        return { id: p.id, answer: a, valid: ok, points: ok ? a.word.length : 0, note: ok ? `${a.word.length} lettres` : 'Mot refusé' };
      });
      res.sort((x, y) => (x.valid ? x.answer!.word!.length : -1) - (y.valid ? y.answer!.word!.length : -1));
    } else {
      const dists = stage.map((p) => (all[p.id]?.value !== undefined ? Math.abs(all[p.id]!.value! - data.target) : Infinity));
      const min = Math.min(...dists);
      res = stage.map((p, i) => {
        const a = all[p.id];
        if (!a || a.value === undefined) return { id: p.id, answer: null, valid: false, points: 0, note: 'Aucune' };
        const d = dists[i];
        const pts = d === 0 ? 10 : d === min ? 7 : 0;
        return { id: p.id, answer: a, valid: true, dist: d, points: pts, note: d === 0 ? 'Compte bon !' : `Écart ${d}` };
      });
      res.sort((x, y) => (y.dist ?? 1e9) - (x.dist ?? 1e9));
    }
    setResults(res);
    // bilan du live : mes réponses (si je joue)
    const myRes = liveRoom ? res.find((x) => x.id === 'me') : undefined;
    if (myRes) {
      recap.current.answers += 1;
      if (myRes.valid && myRes.points > 0) recap.current.goodAnswers += 1;
      recap.current.points += myRes.points;
    }
    setRevealed(0);
    setPhase('reveal');
  };

  // ── 5. Révélation une par une ──
  useEffect(() => {
    if (phase !== 'reveal' || follower) return;
    if (revealed > results.length) {
      if (nextIn <= 0) return;
      const t = setTimeout(() => setNextIn((n) => n - 1), 1000);
      return () => clearTimeout(t);
    }
    const t = setTimeout(
      () => {
        void hx.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        if (revealed === results.length) {
          setStage((ps) =>
            ps.map((p) => {
              const pts = results.find((r) => r.id === p.id)?.points ?? 0;
              return { ...p, score: p.score + pts, last: pts };
            }),
          );
          setNextIn(5);
        }
        setRevealed((n) => n + 1);
      },
      revealed === 0 ? 900 : 1400,
    );
    return () => clearTimeout(t);
  }, [phase, revealed, results, nextIn]);

  useEffect(() => {
    if (!follower && phase === 'reveal' && revealed > results.length && nextIn === 0) next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextIn]);

  // classement du tour : points, puis la dernière épreuve, puis au hasard
  const ranked = (ps: Player[]) => [...ps].sort((a, b) => b.score - a.score || b.last - a.last || Math.random() - 0.5);

  const next = () => {
    if (phase !== 'reveal') return;
    if (epreuve < STAGE.rounds.length - 1) {
      setEpreuve(epreuve + 1);
      setPhase('intro');
      return;
    }
    const ranking = ranked(stage);
    if (training) {
      setOverlay({ who: ranking[0], ranking });
      setPhase('trainEnd');
      return;
    }
    if (group) return endTable(ranking);
    if (stage.length > 2) {
      // le dernier descend de la scène
      setOverlay({ who: ranking[ranking.length - 1], ranking });
      setPhase('elim');
      return;
    }
    // finale terminée : couronne pour le gagnant
    winManche(ranking[0], ranking);
  };

  /** La manche est gagnée (finale, ou tous les autres ont abandonné) */
  const winManche = (winner: Player, ranking: Player[]) => {
    setCrowns((c) => ({ ...c, [winner.id]: { n: (c[winner.id]?.n ?? 0) + 1, p: winner } }));
    // bilan du live : manches et tournois de l'hôte
    if (liveRoom && ranking.some((p) => p.me)) {
      recap.current.rounds += 1;
      if (winner.me) recap.current.roundsWon += 1;
    }
    if (liveRoom && manche >= MANCHES) {
      const after = { ...crowns, [winner.id]: { n: (crowns[winner.id]?.n ?? 0) + 1, p: winner } };
      const best = Math.max(0, ...Object.values(after).map((c) => c.n));
      const champMe = after[winner.id].n === best ? !!winner.me : (after.me?.n ?? 0) === best;
      if (after.me || ranking.some((p) => p.me)) {
        recap.current.games += 1;
        if (champMe) recap.current.gamesWon += 1;
      }
    }
    if (manche >= MANCHES) {
      setOverlay({ who: winner, ranking });
      setPhase('end');
      return;
    }
    setOverlay({ who: winner, ranking, up: nextUp(winner) });
    setPhase('champion');
  };

  /**
   * Hôte : un joueur abandonne. Il quitte la scène (sa caméra s'arrête), la partie continue sans lui ;
   * s'il ne reste qu'un joueur, il gagne la manche. Il ne remonte pas aux manches suivantes.
   */
  const forfeit = (id: string, why?: string) => {
    const who = stage.find((x) => x.id === id) ?? benched.find((x) => x.id === id);
    mancheStart.current = mancheStart.current.filter((x) => x.id !== id);
    setAccepted((a) => a.filter((x) => x !== id));
    setQueue((q) => q.filter((x) => x.id !== id));
    setBenched((b) => b.filter((x) => x.id !== id));
    if (id === 'me') setHostPlays(false);
    if (!who) return;
    chat.push('Zembo', why ?? `🏳️ ${who.me ? (profile?.pseudo ?? 'L’hôte') : who.name} déclare forfait`);
    const rest = stage.filter((x) => x.id !== id);
    setStage(rest);
    if (liveRoom) st.setStageList([...rest, ...benched].filter((x) => x.real && x.id !== id).map((x) => ({ uid: x.id, pseudo: x.name }))).catch(() => {});
    if (phase === 'lobby' || phase === 'mode' || phase === 'end' || phase === 'champion') return;
    if (rest.length === 1) {
      // plus qu'un joueur : il gagne la manche
      const winner = { ...rest[0] };
      winManche(winner, [winner, who]);
    }
  };
  /** L'hôte choisit un joueur IA dans les demandes */
  const pickIA = (b: Player) => {
    tap();
    if (stage.some((x) => x.id === b.id) || queue.some((x) => x.id === b.id)) return;
    if (phase === 'lobby' && stage.length < size) {
      setStage((s) => [...s, fresh(b)]);
      chat.push('Zembo', `🤖 ${b.name} (IA) prend une place`);
      return;
    }
    setQueue((q) => [...q, b]);
    if (format !== 'tournoi') setAccepted((a) => [...a, b.id]);
    toast.show(`${b.name} (IA) montera à la prochaine manche`);
  };
  /** Moi : j'abandonne (ou je quitte ma place dans la salle d'attente) */
  const quitGame = () => {
    const lobby = phase === 'lobby';
    Alert.alert(lobby ? 'Quitter ta place ?' : 'Déclarer forfait ?', lobby ? 'Ta place redevient libre.' : 'Tu quittes la scène et la partie continue sans toi.', [
      { text: 'Rester', style: 'cancel' },
      {
        text: lobby ? 'Quitter la place' : 'Forfait',
        style: 'destructive',
        onPress: () => {
          tap();
          if (follower) {
            sendMove(follow!.room, { quit: true, seq: Date.now() }).catch(() => {});
            st.cancelRequest().catch(() => {});
            st.leave().catch(() => {});
            toast.show(lobby ? 'Tu as quitté ta place' : 'Tu as déclaré forfait 🏳️ Tu peux continuer à regarder');
          } else forfeit('me');
        },
      },
    ]);
  };

  /**
   * Qui monte à côté du gagnant pour la manche suivante.
   * Vrai live : l'hôte s'il joue, puis les demandes qu'il a acceptées (dans l'ordre),
   * puis les joueurs de la manche d'avant, puis l'ordinateur. Jamais un spectateur sans l'accord de l'hôte.
   */
  const nextUp = (winner: Player): Player[] => {
    const n = size - 1;
    if (!realHost) {
      const q = [...queue];
      while (q.length < n) q.push(newViewer());
      return q.slice(0, n);
    }
    const up: Player[] = [];
    const has = (id: string) => id === winner.id || up.some((p) => p.id === id);
    const add = (p: Player | undefined) => p && !has(p.id) && up.length < n && up.push(p);
    if (hostPlays) add(ME);
    if (format === 'tournoi') {
      // tournoi : l'ordinateur fait monter les inscrits dans l'ordre d'arrivée (vrais joueurs et IA choisis par l'hôte)
      for (const p of queue) add(p);
      return up;
    }
    if (amis) {
      // entre amis : le même groupe rejoue, puis ceux que l'hôte a acceptés prennent les places libres
      for (const p of mancheStart.current) add(p);
      for (const id of accepted) add(queue.find((x) => x.id === id));
      return up;
    }
    // duo : l'adversaire choisi par l'hôte (demande acceptée ou IA), sinon le même
    for (const id of accepted) add(queue.find((x) => x.id === id));
    for (const p of mancheStart.current) add(p);
    return up;
  };

  // élimination : le dernier descend, on passe au tour suivant
  useEffect(() => {
    if (phase !== 'elim' || !overlay || follower) return;
    const t = setTimeout(() => {
      const out = overlay.who;
      if (amis) {
        // entre amis : il reste à l'écran avec une croix, et rejoue à la manche suivante
        setBenched((b) => [...b.filter((p) => p.id !== out.id), out]);
        if (out.me) toast.show('Tu es éliminé de cette manche ❌ Tu rejoues à la suivante !');
      } else if (out.me) toast.show('Tu descends de la scène… Touche 🙋 pour redemander à monter.');
      // les points continuent jusqu'à la finale (ils repartent de zéro seulement à la manche suivante)
      setStage((ps) => ps.filter((p) => p.id !== out.id));
      setStageIdx((s) => s + 1);
      setEpreuve(0);
      setOverlay(null);
      setPhase('intro');
    }, 4500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, overlay]);

  // fin de manche : le gagnant reste, 3 joueurs de la file montent
  useEffect(() => {
    if (phase !== 'champion' || !overlay?.up || follower) return;
    const t = setTimeout(() => {
      const up = overlay.up!;
      const ids = up.map((p) => p.id);
      if (!up.length) {
        // personne en face du gagnant : on attend de nouveaux joueurs
        setStage([fresh(overlay.who)]);
        setBenched([]);
        setOverlay(null);
        setManche((m) => m + 1);
        chat.push('Zembo', '⏳ En attente de nouveaux joueurs pour la manche suivante');
        setPhase('lobby');
        return;
      }
      setStage([fresh(overlay.who), ...up.map(fresh)]);
      setBenched([]);
      mancheStart.current = [overlay.who, ...up];
      setQueue((q) => q.filter((p) => !ids.includes(p.id)));
      setAccepted((a) => a.filter((id) => !ids.includes(id)));
      const reals = [overlay.who, ...up].filter((p) => p.real);
      if (liveRoom) st.setStageList(reals.map((p) => ({ uid: p.id, pseudo: p.name }))).catch(() => {});
      if (up.some((p) => p.me)) toast.show('À toi ! Tu montes sur scène 🎤');
      setManche((m) => m + 1);
      setStageIdx(stageFor(1 + up.length));
      setEpreuve(0);
      setOverlay(null);
      setPhase('intro');
    }, 5500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, overlay]);

  // ── salle d'attente (vrai live) ──
  /** La partie commence avec les joueurs assis (au moins 2). Les joueurs IA se choisissent dans les demandes. */
  const startFromLobby = () => {
    const seats = stage.map(fresh);
    if (seats.length < 2) {
      toast.show('Il faut au moins 2 joueurs : invite un ami, accepte une demande ou choisis un joueur IA');
      setQueueOpen(true);
      return;
    }
    mancheStart.current = seats;
    setBenched([]);
    const reals = seats.filter((p) => p.real);
    if (liveRoom) st.setStageList(reals.map((p) => ({ uid: p.id, pseudo: p.name }))).catch(() => {});
    chat.push('Zembo', '🎮 La partie commence !');
    setStage(seats);
    setLobbyUntil(0);
    setStageIdx(stageFor(seats.length));
    setEpreuve(0);
    setPhase('intro');
  };
  // salle d'attente : une place libre touchée = la personne s'assoit, sans validation de l'hôte
  useEffect(() => {
    if (phase !== 'lobby' || follower) return;
    const waiting = queue.filter((p) => (p.real || (autoSeat && p.bot)) && !stage.some((x) => x.id === p.id));
    if (!waiting.length || stage.length >= size) return;
    // un ami prend la place qui lui est réservée ; les autres, une place ouverte s'il en reste
    let free = openFree;
    const add: Player[] = [];
    for (const p of waiting) {
      if (stage.length + add.length >= size) break;
      if (reservedUids.includes(p.id)) add.push(fresh(p));
      else if (autoSeat && free > 0) {
        free -= 1;
        add.push(fresh(p));
      }
    }
    if (!add.length) return;
    const next = [...stage, ...add];
    setStage(next);
    setQueue((q) => q.filter((x) => !add.some((a) => a.id === x.id)));
    if (liveRoom) st.setStageList(next.filter((x) => x.real).map((x) => ({ uid: x.id, pseudo: x.name }))).catch(() => {});
    add.forEach((a) => chat.push('Zembo', `✅ ${a.name} prend une place`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, queue]);
  // toutes les places prises par de vrais joueurs : on commence sans attendre la fin du compte à rebours
  useEffect(() => {
    if (phase !== 'lobby' || follower || stage.length < size) return;
    const t = setTimeout(() => startFromLobby(), 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, stage.length]);
  // compte à rebours de la salle d'attente ; à zéro, la partie commence (côté hôte)
  useEffect(() => {
    if (phase !== 'lobby') return;
    const t = setInterval(() => setLobbyNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  const relaunch = () => {
    const champ = overlay?.who ?? ME;
    const up = nextUp(champ);
    const ids = up.map((p) => p.id);
    setStage([fresh(champ), ...up.map(fresh)]);
    setBenched([]);
    mancheStart.current = [champ, ...up];
    setQueue((cur) => cur.filter((p) => !ids.includes(p.id)));
    setAccepted((a) => a.filter((id) => !ids.includes(id)));
    const reals = [champ, ...up].filter((p) => p.real);
    if (liveRoom) st.setStageList(reals.map((p) => ({ uid: p.id, pseudo: p.name }))).catch(() => {});
    setCrowns({});
    setManche(1);
    setStageIdx(stageFor(1 + up.length));
    setEpreuve(0);
    setOverlay(null);
    setPhase('intro');
  };

  // ── file d'attente ──
  const requestStage = () => {
    tap();
    if (meOnStage) return toast.show('Tu es déjà sur scène 🎤');
    if (follower) {
      // je demande à l'hôte : il me fera monter quand une place se libère
      if (!canAsk && !meQueued && st.role !== 'requested') return toast.show('Les places sont réservées aux amis de l’hôte. Regarde et commente !');
      if (meQueued || st.role === 'requested') {
        st.cancelRequest().catch(() => {});
        return toast.show('Tu as quitté la file');
      }
      st.request(profile?.pseudo ?? 'Invité').catch(() => {});
      return toast.show(reservedForMe ? 'C’est noté 💛 Tu montes à la prochaine place' : 'Demande envoyée 🙋 L’hôte choisit qui monte');
    }
    if (meQueued) {
      setQueue((q) => q.filter((p) => !p.me));
      return toast.show('Tu as quitté la file');
    }
    setQueue((q) => [...q, fresh(ME)]);
    toast.show(`Demande envoyée : tu es n°${queue.length + 1} dans la file 🙋`);
  };

  // ── saisie ──
  const canPlay = phase === 'play' && meOnStage && !mine;
  const pickTile = (i: number) => {
    if (!canPlay || picked.includes(i)) return;
    tap();
    setPicked([...picked, i]);
  };
  const unpick = (pos: number) => {
    if (!canPlay) return;
    tap();
    setPicked(picked.filter((_, k) => k !== pos));
  };

  const pressPlaque = (i: number) => {
    if (!canPlay || items[i].used) return;
    tap();
    if (sel === null || op === null) return setSel(sel === i ? null : i);
    if (i === sel) return;
    const a = items[sel].v;
    const b = items[i].v;
    const r = applyOp(a, op, b);
    if (r === null) return toast.show(op === '−' ? 'Pas de résultat négatif ou nul' : 'Division non entière');
    const nextItems = items.map((x, k) => (k === sel || k === i ? { ...x, used: true } : x));
    nextItems.push({ v: r, used: false, made: true });
    setItems(nextItems);
    setSteps([...steps, { a: sel, b: i, text: `${a} ${op} ${b} = ${r}` }]);
    setSel(nextItems.length - 1);
    setOp(null);
    void hx.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  };
  /**
   * La flèche retour efface une seule chose à la fois, dans l'ordre inverse :
   * 50 × 4 = 200 → « 50 × ? » (on peut changer d'opération) → « 50 » → plus rien.
   */
  const undo = () => {
    if (!canPlay) return;
    tap();
    // 1. une opération choisie : on la retire (le premier nombre reste choisi)
    if (op !== null) return setOp(null);
    const last = steps[steps.length - 1];
    const lastIdx = items.length - 1;
    // 2. on vient de calculer (ou rien n'est choisi) : on reprend le dernier calcul,
    //    son résultat disparaît et on revient à « premier nombre + opération »
    if (last && (sel === null || sel === lastIdx)) {
      setItems(items.slice(0, -1).map((x, k) => (k === last.a || k === last.b ? { ...x, used: false } : x)));
      setSteps(steps.slice(0, -1));
      setSel(last.a);
      setOp(last.text.split(' ')[1] as Op);
      return;
    }
    // 3. un nombre choisi seul : on le relâche
    setSel(null);
  };

  // ── réactions du live ──
  const hearts = () => {
    tap();
    for (let k = 0; k < 3; k++) setTimeout(() => floaters.add(['❤️', '💖', '💗'][k], width - 46 - Math.random() * 26, chatY.current + 60), k * 120);
  };
  const sendComment = () => {
    // insultes masquées avant l'affichage et l'envoi
    const t = filterText(draft.trim());
    if (!t) return;
    tap();
    chat.push(profile?.pseudo ?? 'Toi', t, true);
    onAir.send(t);
    if (follower) sendLiveMessage(follow!.room, profile?.pseudo ?? 'Invité', t).catch(() => {});
    setDraft('');
  };
  // toucher le nom de quelqu'un dans le chat pour lui répondre
  const replyTo = (user: string) => {
    tap();
    setDraft(`@${user} `);
    inputRef.current?.focus();
  };

  // ── mise en page ──
  const n = phase === 'lobby' ? size : stage.length + benched.length;
  const card4 = (width - 24 - 3 * 8) / 4;
  const camW = (width - 24 - (n - 1) * 8) / n;
  const boardInner = width - 24 - 4 - 24;
  const ringSize = 60;
  const tile = Math.floor((boardInner - 9 * 4) / 10); // les 10 lettres sur une seule ligne
  const plaqueW = (boardInner - 5 * 5) / 6;
  const resultOf = (id: string) => results.find((r) => r.id === id);
  const revealedIds = results.slice(0, revealed).map((r) => r.id);
  const myChoice = phase === 'choose' && chooser?.me && letters.length < LETTER_COUNT;
  const ringValue = phase === 'play' ? left : phase === 'reveal' ? Math.max(0, duration - elapsed) : myChoice ? Math.max(0, chooseLeft) : duration;
  const ringTotal = myChoice ? CHOOSE_TIME : duration;
  const reveal = phase === 'reveal';
  const showLetters = kind === 'L' && (phase === 'choose' || ((phase === 'play' || phase === 'reveal') && data?.kind === 'L'));
  const boardLetters = phase === 'choose' ? letters : data?.kind === 'L' ? data.letters : [];
  const lastResult = steps.length > 0 && sel === items.length - 1 && items[sel]?.made;

  return (
    <View style={{ flex: 1, backgroundColor: '#07061A' }}>
      <Backdrop />

      {/* dans le fil d'accueil (quiet), on ne voit que le plateau et les joueurs, comme un live TikTok */}
      {quiet && <View style={{ height: T + 6 }} />}
      {/* ── en-tête compact ── */}
      {!quiet && (
      <View style={[styles.header, { paddingTop: T - 2 }]}>
        <Pressable onPress={leaveLive} hitSlop={8} style={styles.roundBtn}>
          <Ionicons name="chevron-back" size={19} color="#fff" />
        </Pressable>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={styles.title} numberOfLines={1}>
            Lettres d’Or <Text style={styles.titleZembo}>ZEMBO</Text>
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
        {!training && (
          <View style={styles.prize}>
            <Text style={{ fontSize: 15 }}>🏆</Text>
            <Text style={styles.prizeText}>Titre de champion</Text>
          </View>
        )}
        {!training && (
          <Pressable
            onPress={() => (sharedRoom ? setInviteOpen(true) : toast.show('Lance un vrai live pour inviter tes amis'))}
            hitSlop={8}
            style={[styles.roundBtn, { marginLeft: 8 }]}
            accessibilityLabel="Inviter des amis"
          >
            <Ionicons name="person-add-outline" size={16} color="#fff" />
          </Pressable>
        )}
        {preview && !follower && (
          <Pressable
            onPress={() => safety.report({ type: 'live', ref: 'demo-lettres' })}
            hitSlop={8}
            style={[styles.roundBtn, { marginLeft: 8 }]}
            accessibilityLabel="Signaler le live"
          >
            <Ionicons name="flag-outline" size={16} color="#fff" />
          </Pressable>
        )}
      </View>

      )}

      {/* ── le plateau : lettres ou chiffres (manche à gauche, tour à droite) ── */}
      <View style={styles.boardWrap}>
        <View style={styles.board}>
          <View style={[styles.boardLabelWrap, quiet && { opacity: 0 }]} pointerEvents="none">
            <View style={styles.sideLeft}>
              <View style={styles.sidePill}>
                <Text style={styles.sideText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {training
                    ? `Épreuve ${epreuve + 1}/${TRAIN_STAGE.rounds.length}`
                    : group
                      ? isFinal
                        ? 'Grande finale'
                        : `Ronde ${ronde}/${rondes}`
                      : `Manche ${manche}/${MANCHES}`}
                </Text>
              </View>
            </View>
            <View style={styles.boardLabel}>
              <LinearGradient colors={goldGradient} style={styles.boardLabelIcon}>
                <Text style={styles.boardLabelIconText}>{kind === 'L' ? 'Aa' : '12'}</Text>
              </LinearGradient>
              <Text style={styles.boardLabelText}>{kind === 'L' ? 'LES LETTRES' : 'LES CHIFFRES'}</Text>
            </View>
            <View style={styles.sideRight}>
              <View style={styles.sidePill}>
                <Text style={[styles.sideText, { color: GOLD, flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {training ? '🎯' : group ? (isFinal ? 'Top 4' : `Table ${tableIdx + 1}/${tables.length || 1}`) : duo ? 'Duo' : STAGE.label}
                </Text>
                <View style={styles.dots}>
                  {STAGE.rounds.map((k, i) => (
                    <View key={i} style={[styles.dot, i <= epreuve && { backgroundColor: k === 'L' ? GOLD2 : GREEN }]} />
                  ))}
                </View>
              </View>
            </View>
          </View>

          <View style={{ marginTop: 8 }}>
            {IDLE.includes(phase) && (
              <IntroText
                epreuve={epreuve}
                total={STAGE.rounds.length}
                stageLabel={group ? (isFinal ? 'Grande finale' : `Ronde ${ronde} · Table ${tableIdx + 1}`) : duo ? 'Duo' : STAGE.label}
                kind={kind}
              />
            )}

            {/* lettres : 10 tuiles sur une ligne */}
            {showLetters && (
              <View style={styles.tiles}>
                {Array.from({ length: LETTER_COUNT }).map((_, i) => {
                  const l = boardLetters[i];
                  if (!l && pendingPick && phase === 'choose' && i === boardLetters.length) {
                    // ma lettre arrive
                    return (
                      <View key={i} style={[styles.tile, styles.tilePending, { width: tile, height: 46 }]}>
                        <Text style={[styles.tileText, { color: GOLD, fontSize: Math.min(22, tile * 0.6) }]}>?</Text>
                      </View>
                    );
                  }
                  if (!l) return <View key={i} style={[styles.tile, styles.tileEmpty, { width: tile, height: 46 }]} />;
                  const used = picked.includes(i) || !!mine || reveal || !meOnStage || phase === 'choose';
                  const dim = phase === 'play' && (picked.includes(i) || !!mine);
                  return (
                    <Pressable key={i} onPress={() => pickTile(i)} disabled={!canPlay}>
                      <LinearGradient
                        colors={
                          dim || reveal
                            ? ['#4A3A1C', '#2B2210']
                            : isVowel(l) && phase === 'choose'
                              ? ['#FFF6D0', '#F6D36A', '#C99A2E']
                              : ['#FFF0B0', '#F3C14B', '#B98318']
                        }
                        style={[styles.tile, { width: tile, height: 46 }]}
                      >
                        <Text style={[styles.tileText, { fontSize: Math.min(24, tile * 0.68) }, (dim || reveal) && used && { color: 'rgba(243,210,122,0.5)' }]}>
                          {l}
                        </Text>
                      </LinearGradient>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {/* chiffres : nombre à trouver, plaques, résultats */}
            {kind === 'C' && data?.kind === 'C' && (phase === 'draw' || phase === 'play' || phase === 'reveal') && (
              <View>
                <View style={styles.targetRow}>
                  <Text style={styles.targetLabel}>À TROUVER</Text>
                  {shown > data.plaques.length || phase !== 'draw' ? (
                    <View style={{ flexDirection: 'row' }}>
                      {String(data.target)
                        .split('')
                        .map((d, i) => (
                          <Text key={i} style={[styles.target, styles.rollDigit]}>
                            {d}
                          </Text>
                        ))}
                    </View>
                  ) : shown === data.plaques.length ? (
                    <RollingTarget
                      value={data.target}
                      onLock={() => {
                        sfx('key');
                        void hx.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                      }}
                    />
                  ) : (
                    <Text style={styles.target}>???</Text>
                  )}

                </View>
                <View style={styles.plaques}>
                  {data.plaques.map((v, i) => {
                    const visible = i < shown || phase !== 'draw';
                    const x = phase === 'play' && meOnStage ? items[i] : { v, used: false };
                    return (
                      <Pressable key={i} onPress={() => pressPlaque(i)} disabled={!visible || !canPlay || x.used}>
                        <View
                          style={[
                            styles.plaque,
                            { width: plaqueW },
                            x.used && styles.plaqueUsed,
                            sel === i && canPlay && styles.plaqueSel,
                            !visible && styles.tileEmpty,
                          ]}
                        >
                          <Text style={[styles.plaqueText, x.used && styles.plaqueTextUsed]}>{visible ? x.v : ''}</Text>
                          {canPlay && answerIdx === i && op === null && <Text style={styles.ansTag}>RÉPONSE</Text>}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
                {/* la calculatrice : [plaque] [opération] [plaque] = [résultat], puis tes résultats en vert sur une ligne à part */}
                {phase === 'play' && meOnStage && (
                  <View style={styles.calcBox}>
                    {mine ? (
                      <Text style={styles.calcHint}>🔒 Ton compte est envoyé, caché jusqu’à la révélation.</Text>
                    ) : (
                      (() => {
                        const last = steps[steps.length - 1];
                        const showLast = lastResult && last && op === null;
                        const A = sel !== null && op !== null ? items[sel].v : showLast ? items[last.a].v : sel !== null ? items[sel].v : null;
                        const O = op ?? (showLast ? last.text.split(' ')[1] : null);
                        const B = showLast ? items[last.b].v : null;
                        const Rv = showLast ? items[sel!].v : null;
                        return (
                          <View style={styles.calcSlots}>
                            <View style={[styles.slot2, A !== null && styles.slot2On]}>
                              <Text style={[styles.slot2Text, A === null && styles.slot2Ph]}>{A ?? '1'}</Text>
                            </View>
                            <View style={[styles.slot2, styles.slot2Op, O !== null && styles.slot2OpOn]}>
                              <Text style={[styles.slot2Text, O === null ? styles.slot2Ph : { color: INK }]}>{O ?? '+−'}</Text>
                            </View>
                            <View style={[styles.slot2, B !== null && styles.slot2On]}>
                              <Text style={[styles.slot2Text, B === null && styles.slot2Ph]}>{B ?? '2'}</Text>
                            </View>
                            <Text style={styles.slot2Eq}>=</Text>
                            <View style={[styles.slot2, styles.slot2Res, Rv !== null && styles.slot2ResOn]}>
                              <Text style={[styles.slot2Text, Rv === null ? styles.slot2Ph : { color: '#06291B' }]}>{Rv ?? '?'}</Text>
                            </View>
                          </View>
                        );
                      })()
                    )}
                    {!mine && (
                      <Text style={styles.calcStep}>
                        {sel === null
                          ? '① Touche une plaque'
                          : op === null
                            ? lastResult
                              ? 'Continue : + − × ÷ avec ce résultat, ou une autre plaque'
                              : '② Choisis + − × ÷'
                            : '③ Touche une deuxième plaque'}
                      </Text>
                    )}
                    {items.length > 6 && (
                      <View style={styles.resRow2}>
                        <Text style={styles.resultsLabel}>TES RÉSULTATS</Text>
                        {items.slice(6).map((x, k) => {
                          const i = k + 6;
                          return (
                            <FadeIn key={i}>
                              <Pressable onPress={() => pressPlaque(i)} disabled={!canPlay || x.used}>
                                <View style={[styles.resultChip, x.used && styles.plaqueUsed, sel === i && canPlay && styles.plaqueSel]}>
                                  <Text style={[styles.resultText, x.used && styles.plaqueTextUsed]}>{x.v}</Text>
                                </View>
                              </Pressable>
                              {canPlay && answerIdx === i && op === null && <Text style={styles.ansTagOut}>RÉPONSE</Text>}
                            </FadeIn>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}
              </View>
            )}
          </View>

          {/* ligne du bas du plateau : chrono + ma saisie, ou le résultat */}
          <View style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <TimerRing size={ringSize} value={ringValue} total={ringTotal} paused={phase === 'reveal'} />
            <View style={{ flex: 1 }}>
              {IDLE.includes(phase) && (
                <Text style={styles.hint}>
                  {kind === 'L'
                    ? `Chacun choisit voyelle ou consonne à son tour. ${DURS[level].L} s · 1 point par lettre.`
                    : `6 plaques · ${DURS[level].C} s · 10 pts si exact, 7 au plus proche.`}
                </Text>
              )}

              {phase === 'choose' &&
                (letters.length >= LETTER_COUNT ? (
                  <Text style={styles.hint}>Tirage complet ! C’est parti…</Text>
                ) : myChoice ? (
                  <View>
                    <Text style={styles.myTurn}>À toi ! Voyelle ou consonne ?</Text>
                    <View style={styles.inputRow}>
                      {/* dès que le doigt touche (pas au relâcher), et bouton bloqué tant que la lettre n'est pas arrivée */}
                      <Pressable
                        onPressIn={() => pressPick('V')}
                        disabled={!!pendingPick}
                        hitSlop={8}
                        style={({ pressed }) => [{ flex: 1 }, (pressed || pendingPick === 'V') && styles.vcPressed, pendingPick === 'C' && { opacity: 0.35 }]}
                      >
                        <LinearGradient colors={['#FFF6D0', '#F6D36A', '#C99A2E']} style={styles.vcBtn}>
                          <Text style={styles.vcText}>{pendingPick === 'V' ? 'Voyelle…' : 'Voyelle'}</Text>
                        </LinearGradient>
                      </Pressable>
                      <Pressable
                        onPressIn={() => pressPick('C')}
                        disabled={!!pendingPick}
                        hitSlop={8}
                        style={({ pressed }) => [{ flex: 1 }, (pressed || pendingPick === 'C') && styles.vcPressed, pendingPick === 'V' && { opacity: 0.35 }]}
                      >
                        <LinearGradient colors={['#B79CFF', '#7C4DFF', '#4B2BB8']} style={styles.vcBtn}>
                          <Text style={[styles.vcText, { color: '#fff' }]}>{pendingPick === 'C' ? 'Consonne…' : 'Consonne'}</Text>
                        </LinearGradient>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View>
                    <Text style={styles.hint}>
                      <Text style={{ color: GOLD, fontWeight: '900' }}>{nameOf(chooser)}</Text> choisit…
                    </Text>
                    {lastPick && (
                      <Text style={styles.pickNote}>
                        {lastPick.who} → {lastPick.type === 'V' ? 'Voyelle' : 'Consonne'}
                        {lastPick.forced ? ' (imposée)' : ''}
                      </Text>
                    )}
                  </View>
                ))}

              {phase === 'draw' && <Text style={styles.hint}>Tirage des plaques…</Text>}

              {phase === 'play' && !meOnStage && !group && !quiet && (
                <Text style={styles.hint}>
                  {meBenched
                    ? 'Tu es éliminé de cette manche ❌ Tu rejoues à la suivante.'
                    : canAsk
                      ? 'Tu regardes. Touche 🙋 en bas pour demander à monter sur scène.'
                      : 'Partie entre amis : regarde et commente !'}
                </Text>
              )}
              {phase === 'play' && !meOnStage && group && <LeagueInfo status={myStatus} next={nextTable} note={nextNote} onPress={() => setQueueOpen(true)} />}

              {phase === 'play' && meOnStage && data?.kind === 'L' && (
                <View style={styles.inputRow}>
                  <View style={styles.strip}>
                    {picked.length === 0 ? (
                      <Text style={styles.stripPh} numberOfLines={1}>
                        Touche les lettres
                      </Text>
                    ) : (
                      picked.map((i, pos) => (
                        <Pressable key={pos} onPress={() => unpick(pos)} hitSlop={2}>
                          <Text style={styles.stripLetter}>{mine ? '•' : data.letters[i]}</Text>
                        </Pressable>
                      ))
                    )}
                    {picked.length > 0 && <Text style={styles.stripLen}>{picked.length}</Text>}
                  </View>
                  <Pressable onPress={() => picked.length && unpick(picked.length - 1)} disabled={!!mine} style={[styles.iconBtn, !!mine && { opacity: 0.4 }]}>
                    <Ionicons name="backspace-outline" size={18} color="#fff" />
                  </Pressable>
                  <SubmitBtn done={!!mine} onPress={submit} />
                </View>
              )}

              {phase === 'play' && meOnStage && data?.kind === 'C' && (
                <View style={{ gap: 6 }}>
                <View style={styles.inputRow}>
                  {OPS.map((o) => (
                    <Pressable
                      key={o}
                      onPress={() => {
                        if (mine || sel === null) return;
                        tap();
                        setOp(op === o ? null : o);
                      }}
                      style={[styles.op, op === o && styles.opOn, (sel === null || !!mine) && { opacity: 0.4 }]}
                    >
                      <Text style={[styles.opText, op === o && { color: INK }]}>{o}</Text>
                    </Pressable>
                  ))}
                  <Pressable onPress={undo} disabled={!!mine} style={[styles.iconBtn, !!mine && { opacity: 0.4 }]} accessibilityLabel="Annuler le dernier calcul">
                    <Ionicons name="arrow-undo" size={17} color="#fff" />
                  </Pressable>
                </View>
                {/* le nombre qui sera envoyé, toujours visible */}
                <View style={styles.inputRow}>
                  <View style={[styles.ansBox, myValue !== null && myValue === data.target && styles.ansBoxWin]}>
                    <Text style={styles.ansLabel} numberOfLines={2}>{'TA\nRÉPONSE'}</Text>
                    <Text style={styles.ansVal}>{mine ? (mine.value ?? '—') : (myValue ?? '—')}</Text>
                    {!mine && myValue !== null && (
                      <Text style={[styles.ansGap, myValue === data.target && { color: GREEN }]}>
                        {myValue === data.target ? '🎯 Compte bon' : `à ${Math.abs(myValue - data.target)}`}
                      </Text>
                    )}
                  </View>
                  <Pressable onPress={submit} disabled={!!mine || myValue === null} style={{ flex: 1 }}>
                    <LinearGradient colors={mine || myValue === null ? ['#3A2E18', '#2A2010'] : goldGradient} style={styles.submit}>
                      <Ionicons name={mine ? 'lock-closed' : 'checkmark'} size={16} color={mine || myValue === null ? GOLD : INK} />
                      <Text style={[styles.submitText, (mine || myValue === null) && { color: GOLD }]} numberOfLines={1} adjustsFontSizeToFit>
                        {mine ? 'Envoyé' : myValue === null ? 'Calcule d’abord' : `Valider ${myValue}`}
                      </Text>
                    </LinearGradient>
                  </Pressable>
                </View>
                </View>
              )}

              {phase === 'reveal' && data && (
                <View style={styles.revealLine}>
                  <View style={{ flex: 1 }}>
                    {revealed <= results.length ? (
                      <Text style={styles.revealMsg}>
                        {stoppedEarly ? 'Tout le monde a répondu : chrono arrêté ! Révélation…' : 'Temps écoulé ! Révélation…'}
                      </Text>
                    ) : data.kind === 'L' ? (
                      <Text style={styles.revealMsg} numberOfLines={2}>
                        Meilleur mot : <Text style={{ color: GOLD, fontWeight: '900' }}>{data.sol.words[0] ?? '—'}</Text>
                        {data.sol.words[0] ? ` (${data.sol.words[0].length} lettres)` : ''}
                      </Text>
                    ) : (
                      <Text style={[styles.revealMsg, { fontSize: 11.5 }]} numberOfLines={2}>
                        {data.best === data.target ? 'Le compte est bon : ' : `Au plus près : ${data.best} · `}
                        <Text style={{ color: GOLD, fontWeight: '800' }}>{data.bestSteps.join(' · ')}</Text>
                      </Text>
                    )}
                  </View>
                  {revealed > results.length && (
                    <Pressable onPress={next} style={styles.nextBtn}>
                      <Text style={styles.nextText}>{nextIn}</Text>
                      <Ionicons name="play-forward" size={13} color={INK} />
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          </View>
        </View>
      </View>

      {/* ── les joueurs sur scène (caméras) ── */}
      <View style={styles.players}>
        {stage.map((p) => {
          const r = resultOf(p.id);
          const flash = phase === 'reveal' && revealedIds.includes(p.id) && !!r?.points;
          const choosing = phase === 'choose' && letters.length < LETTER_COUNT && chooser?.id === p.id;
          const crown = group ? 0 : (crowns[p.id]?.n ?? 0);
          const rank = group && general.some((x) => x.pts > 0) ? rankOf(p.id) : 0;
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
              <View style={[styles.cam, { height: card4 * 1.6 }, p.me && styles.camMe, (flash || choosing) && styles.camFlash]}>
                <Face p={p} style={StyleSheet.absoluteFill} />
                {p.me && <CameraFeed trackRef={media.cameraOf('me')} mirror={media.facing === 'user'} style={StyleSheet.absoluteFill} />}
                {!p.me && p.real && <CameraFeed trackRef={media.cameraOf(p.id)} style={StyleSheet.absoluteFill} />}
                {p.me && media.status === 'on' && (
                  <View style={styles.camTools}>
                    <Pressable
                      onPress={() => {
                        tap();
                        // pendant le chrono, les micros de tout le monde sont coupés : on le dit au lieu de ne rien faire
                        if (micsOff) return toast.show('🔇 Les micros sont coupés pendant le chrono. Ils se rallument à la révélation.');
                        toast.show(myMic ? '🔇 Ton micro est coupé' : '🎤 Ton micro est ouvert');
                        setMyMic(!myMic);
                      }}
                      hitSlop={10}
                      style={[styles.camTool, (!myMic || micsOff) && styles.camToolOff]}
                      accessibilityLabel={myMic ? 'Couper mon micro' : 'Ouvrir mon micro'}
                    >
                      <Ionicons name={myMic && !micsOff ? 'mic' : 'mic-off'} size={13} color="#fff" />
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        tap();
                        void media.flipCamera();
                      }}
                      hitSlop={6}
                      style={styles.camTool}
                    >
                      <Ionicons name="camera-reverse" size={14} color="#fff" />
                    </Pressable>
                  </View>
                )}
                {/* pas d'ombre sombre sur la caméra : le nom reste lisible grâce à l'ombre du texte */}
                {!!awayEnds[p.id] && !p.me && <AwayBadge endsAt={awayEnds[p.id]} />}
                <View style={styles.camDot} />
                {(micsOff || (p.me ? !myMic : p.real && media.status === 'on' && !media.micOn(p.id))) && (
                  <View style={styles.micOff} pointerEvents="none">
                    <Ionicons name="mic-off" size={12} color="#fff" />
                  </View>
                )}
                {phase === 'choose' && lastPick?.whoId === p.id && (
                  <FadeIn key={letters.length} style={[styles.pickBubble, lastPick.type === 'V' ? styles.pickV : styles.pickC]} pointerEvents="none">
                    <Text style={[styles.pickBubbleText, lastPick.type === 'C' && { color: '#fff' }]}>
                      {lastPick.type === 'V' ? 'Voyelle !' : 'Consonne !'}
                    </Text>
                  </FadeIn>
                )}
                {choosing && (
                  <View style={styles.choosingTag}>
                    <Text style={styles.choosingText}>{p.me ? 'À toi !' : 'À son tour'}</Text>
                  </View>
                )}
                <View style={styles.camBottom}>
                  <Text style={styles.camName} numberOfLines={1}>
                    {nameOf(p)}
                  </Text>
                  <LinearGradient colors={['#FFE89A', '#E9B949', '#B98318']} style={styles.ptsPill}>
                    <Text style={styles.ptsText}>
                      {p.score}
                      <Text style={{ fontSize: 10 }}> pts</Text>
                    </Text>
                  </LinearGradient>
                </View>
              </View>
              {(crown > 0 || rank > 0) && (
                <View style={styles.crownPill} pointerEvents="none">
                  <Text style={styles.crownText}>{rank > 0 ? `#${rank} · ${pts(standings[p.id]?.pts ?? 0)}` : `👑 ${crown}`}</Text>
                </View>
              )}
              {p.me && !training && !preview && !quiet && !['mode', 'level', 'end'].includes(phase) && (
                <Pressable onPress={quitGame} hitSlop={6} style={styles.quitPill}>
                  <Text style={styles.quitPillText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{phase === 'lobby' ? 'Quitter la place' : '🏳️ Forfait'}</Text>
                </Pressable>
              )}
            </Pressable>
          );
        })}
        {/* entre amis : les éliminés de la manche restent à l'écran, avec une croix */}
        {benched.map((p) => (
          <View key={`out-${p.id}`} ref={tileRef(p.id)} style={{ width: camW }}>
            <View style={[styles.cam, { height: card4 * 1.6 }, p.me && styles.camMe]}>
              <Face p={p} style={StyleSheet.absoluteFill} />
              {p.me && <CameraFeed trackRef={media.cameraOf('me')} mirror={media.facing === 'user'} style={StyleSheet.absoluteFill} />}
              {!p.me && p.real && <CameraFeed trackRef={media.cameraOf(p.id)} style={StyleSheet.absoluteFill} />}
              <View style={styles.outShade} pointerEvents="none">
                <Ionicons name="close" size={Math.min(64, camW * 0.7)} color="#FF5A5A" />
              </View>
              <View style={styles.camBottom}>
                <Text style={styles.camName} numberOfLines={1}>
                  {nameOf(p)}
                </Text>
                <Text style={styles.outTag}>Éliminé</Text>
              </View>
            </View>
          </View>
        ))}
        {/* salle d'attente : les places réservées à un ami, puis les places ouvertes ; on touche pour monter jouer */}
        {phase === 'lobby' &&
          reservedFree.map(({ x, i }) => {
            const mine = toUid(x!.uid) === myUid;
            return (
              <Pressable
                key={`ami-${i}`}
                style={{ width: camW }}
                onPress={() => {
                  if (!follower) {
                    return Alert.alert(`Place réservée à @${x!.pseudo}`, 'Il a reçu ton invitation. Tu veux plutôt ouvrir cette place à tout le monde ?', [
                      { text: 'Garder', style: 'cancel' },
                      { text: 'Ouvrir la place', onPress: () => setSeatPlan((pl) => pl.map((y, k) => (k === i ? null : y))) },
                    ]);
                  }
                  if (!mine) return toast.show(`Place réservée à @${x!.pseudo}`);
                  if (meOnStage || quiet) return;
                  if (st.role === 'requested') return toast.show('Tu montes dans un instant…');
                  tap();
                  setJoinOpen(true);
                }}
              >
                <View style={[styles.cam, styles.camFree, styles.camFriend, { height: card4 * 1.6 }]}>
                  <Avatar uid={toUid(x!.uid)} name={x!.pseudo} size={Math.min(54, camW - 20)} />
                  <Text style={styles.camFreeText} numberOfLines={1}>
                    {mine ? (st.role === 'requested' ? 'Tu montes…' : 'Ta place') : `@${x!.pseudo}`}
                  </Text>
                  <Text style={styles.camFriendTag}>{mine ? 'Touche pour jouer' : '💛 Réservée'}</Text>
                </View>
              </Pressable>
            );
          })}
        {phase === 'lobby' &&
          Array.from({ length: planned ? Math.min(openFree, Math.max(0, size - stage.length - reservedFree.length)) : Math.max(0, size - stage.length) }, (_, i) => (
            <Pressable
              key={`libre-${i}`}
              style={{ width: camW }}
              onPress={() => {
                // l'hôte : une place libre ouvre les demandes (vrais joueurs et joueurs IA)
                if (!follower) return setQueueOpen(true);
                if (meOnStage || quiet) return;
                if (st.role === 'requested') return toast.show('Tu montes dans un instant…');
                tap();
                setJoinOpen(true);
              }}
            >
              <View style={[styles.cam, styles.camFree, { height: card4 * 1.6 }]}>
                <Text style={styles.camFreePlus}>+</Text>
                <Text style={styles.camFreeText}>
                  {follower && !meOnStage ? (st.role === 'requested' ? (autoSeat ? 'Tu montes…' : 'Demande envoyée') : autoSeat ? 'Jouer' : 'Demander') : 'Place libre'}
                </Text>
              </View>
            </Pressable>
          ))}
      </View>

      {/* ── réponses cachées ── */}
      <View style={styles.answersWrap} onLayout={(e) => setAnswersTop(e.nativeEvent.layout.y)}>
        <View style={styles.answers}>
          <View style={styles.answersLabelWrap} pointerEvents="none">
            <View style={styles.answersLabel}>
              <Text style={{ fontSize: 13 }}>🔒</Text>
              <Text style={styles.answersLabelText}>{phase === 'reveal' && revealed > 0 ? 'Réponses révélées' : 'Réponses (cachées)'}</Text>
            </View>
          </View>
          <View style={styles.slots}>
            {stage.map((p) => {
              const r = resultOf(p.id);
              const isOpen = phase === 'reveal' && revealedIds.includes(p.id);
              const did = phase === 'play' ? answered(p.id) : phase === 'reveal';
              return (
                <View key={p.id} style={[styles.slot, { width: camW - 6 }, did && !isOpen && styles.slotDone, isOpen && r?.points ? styles.slotWin : null]}>
                  {isOpen && r ? (
                    <>
                      <Text style={[styles.slotAnswer, !r.valid && !!r.answer && styles.slotBad]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                        {r.answer ? (data?.kind === 'L' ? r.answer.word : r.answer.value) : '—'}
                      </Text>
                      <Text style={[styles.slotPts, !r.points && { color: 'rgba(255,255,255,0.5)' }]} numberOfLines={1}>
                        {r.points ? `+${r.points}` : r.note}
                      </Text>
                    </>
                  ) : (
                    <>
                      <Ionicons name={did ? 'lock-closed' : 'lock-closed-outline'} size={17} color={did ? GOLD : 'rgba(243,210,122,0.75)'} />
                      <Text style={[styles.slotDots, did && { color: GOLD }]}>{did ? '✓' : '•••'}</Text>
                    </>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      </View>

      {/* ── chat ── */}
      {!quiet && mod.notice}
      <View
        style={[styles.chatWrap, quiet && { opacity: 0 }]}
        onLayout={(e) => {
          chatY.current = e.nativeEvent.layout.y;
          setChatH(e.nativeEvent.layout.height);
        }}
      >
        <View style={styles.chat}>
          {(training ? [] : chat.msgs.slice(-chatRows)).map((m) => {
            const mention = m.text.match(/^@\S+/)?.[0];
            return (
              <View key={m.id} style={styles.msg}>
                <Pressable onPress={() => !m.me && replyTo(m.user)} onLongPress={() => mod.openMsg(m)} delayLongPress={350} disabled={m.me} hitSlop={4} style={styles.msgWho}>
                  {m.uid ? (
                    <Avatar uid={m.uid} name={m.user} size={(styles.msgAv as { width: number }).width} />
                  ) : (
                    <Image source={faceOf(m.user, 60)} style={[styles.msgAv, m.me && { borderColor: GOLD, borderWidth: 1.5 }]} />
                  )}
                  <Text style={[styles.msgName, m.me && { color: GOLD }]} numberOfLines={1}>
                    {m.user}
                    {!!m.uid && mod.mods.has(m.uid) && <ModBadge />}
                  </Text>
                </Pressable>
                <Text style={styles.msgText} numberOfLines={1}>
                  {mention ? <Text style={styles.msgMention}>{mention}</Text> : null}
                  {mention ? m.text.slice(mention.length) : m.text}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* ── barre du bas ── */}
      {quiet ? null : training ? (
        <View style={[styles.trainBar, { paddingBottom: padBottom(insets.bottom, 6, 10) }]}>
          <Text style={styles.trainBarText}>🎯 Entraînement contre l’ordinateur · niveau {LEVEL_LABEL[level]}</Text>
        </View>
      ) : (
        <KeyboardAvoidingView behavior="position">
          <View style={[styles.bottomBar, { paddingBottom: padBottom(insets.bottom, 6, 10) }]}>
            <View style={styles.comment}>
              {/* 😊 à gauche (les émojis), le texte, puis l'envoi à droite */}
              <Pressable
                onPress={() => {
                  inputRef.current?.blur();
                  setEmojiOpen(true);
                }}
                hitSlop={6}
                accessibilityLabel="Émojis"
              >
                <Ionicons name="happy-outline" size={21} color="rgba(255,255,255,0.85)" />
              </Pressable>
              <TextInput
                ref={inputRef}
                value={draft}
                onChangeText={setDraft}
                placeholder="Écrire un commentaire…"
                placeholderTextColor="rgba(255,255,255,0.6)"
                style={styles.commentInput}
                onSubmitEditing={sendComment}
                returnKeyType="send"
                selectionColor={GOLD}
              />
              {!!draft.trim() && (
                <Pressable onPress={() => (Keyboard.dismiss(), sendComment())} hitSlop={6} style={styles.sendBtn}>
                  <Ionicons name="send" size={15} color={INK} />
                </Pressable>
              )}
            </View>
            {!kbOpen && (
              <RoundGold
                onPress={() => {
                  tap();
                  setThrowOpen(true);
                }}
              >
                <Image source={throwImage('tomato')} style={{ width: 26, height: 26 }} contentFit="contain" />
              </RoundGold>
            )}
            {GIFTS_ON && !kbOpen && (
              <RoundGold onPress={() => setGiftOpen(true)}>
                <Text style={{ fontSize: 20 }}>🎁</Text>
              </RoundGold>
            )}
            {GIFTS_ON && !kbOpen && (
            <RoundGold
              onPress={() => {
                tap();
                floaters.add('🌹', width - 70, chatY.current + 40);
                toast.show('Tu as envoyé une rose 🌹');
              }}
            >
              <Text style={{ fontSize: 20 }}>🌹</Text>
            </RoundGold>
            )}
            {!kbOpen && (
            <View>
              <RoundGold onPress={() => setQueueOpen(true)}>
                <Text style={{ fontSize: 20 }}>{group ? '📊' : '🙋'}</Text>
              </RoundGold>
              {!group && queue.length > 0 && (
                <View style={styles.badge} pointerEvents="none">
                  <Text style={styles.badgeText}>{queue.length}</Text>
                </View>
              )}
            </View>
            )}
            {/* partager le live : mes amis, WhatsApp, SMS… et signaler */}
            {!kbOpen && (
              <RoundGold
                onPress={() => {
                  tap();
                  setShareOpen(true);
                }}
              >
                <Ionicons name="arrow-redo" size={20} color="#fff" />
              </RoundGold>
            )}
          </View>
        </KeyboardAvoidingView>
      )}

      {floaters.layer}
      <GameThrowLayer events={throws.events} tileOf={(uid) => tiles.current.get(uid)} />
      <LiveShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        room={sharedRoom}
        hostUid={follower ? follow!.uid : myUid}
        hostPseudo={follower ? follow!.pseudo : (profile?.pseudo ?? '')}
        title="Lettres d’Or"
        gold={GOLD}
        onModerate={mod.can ? () => mod.openPanel() : undefined}
      />
      {mod.layer}
      <EmojiSheet
        open={emojiOpen}
        draft={draft}
        gold={GOLD}
        onClose={() => setEmojiOpen(false)}
        onPick={(e) => setDraft((d) => (d + e).slice(0, 200))}
        onBack={() => setDraft((d) => dropLast(d))}
        onSend={() => {
          sendComment();
          setEmojiOpen(false);
        }}
      />
      <ThrowPicker
        open={throwOpen}
        onClose={() => setThrowOpen(false)}
        gold={GOLD}
        targets={[...stage, ...benched].filter((p) => !p.me).map((p) => ({ id: p.id, uid: toUid(p.id), name: nameOf(p), photo: p.photo, real: !!p.real }))}
        onThrow={(uid, kind) => throws.throwAt(uid, kind)}
      />

      {/* ── écrans par-dessus : mode, élimination, fin de manche, fin du tournoi ── */}
      {(phase === 'mode' || phase === 'level') && follower && (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', padding: 30 }]} pointerEvents="none">
          <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900', textAlign: 'center' }}>La partie va commencer…</Text>
        </View>
      )}
      {(phase === 'mode' || phase === 'level') && !follower && (
        <StartForm
          top={T + 56}
          format={format}
          setFormat={(f) => {
            tap();
            setFormat(f);
            // en duo et entre amis, l'hôte joue toujours
            if (f === 'duo' || f === 'amis') setHostPlays(true);
          }}
          realHost={realHost}
          seatPlan={seatPlan}
          setSeatPlan={setSeatPlan}
          level={level}
          setLevel={(l) => {
            tap();
            setLevel(l);
            setTrainBots(pickBots(l));
          }}
          hostPlays={hostPlays}
          setHostPlays={setHostPlays}
          players={
            format === 'training'
              ? [ME, ...trainBots]
              : format === 'duo'
                ? [ME, worldPlayer('moussa', LEVELS[0])]
                : hostPlays
                ? [ME, worldPlayer('moussa', LEVELS[0]), worldPlayer('awa', LEVELS[1]), worldPlayer('kenji', LEVELS[2])]
                : [
                    worldPlayer('moussa', LEVELS[0]),
                    worldPlayer('awa', LEVELS[1]),
                    worldPlayer('kenji', LEVELS[2]),
                    HOST_SEAT,
                  ]
          }
          onStart={() => {
            void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            setStageIdx(firstStage);
            setEpreuve(0);
            setAccepted([]);
            setBenched([]);
            if (format === 'training') {
              setStage([fresh(ME), ...trainBots.map(fresh)]);
              setPhase('intro');
              return;
            }
            setCamReady(hostPlays);
            if (format === 'groupe') return setPhase('size');
            if (realHost) {
              // vrai live : on attend de vrais joueurs avant de compléter avec des joueurs IA
              setStage(hostPlays ? [fresh(ME)] : []);
              setLobbyUntil(0);
              setPhase('lobby');
              return;
            }
            const start = duo
              ? [fresh(ME), worldPlayer('moussa', LEVELS[0])]
              : hostPlays
                ? [fresh(ME), worldPlayer('moussa', LEVELS[0]), worldPlayer('awa', LEVELS[1]), worldPlayer('kenji', LEVELS[2])]
                : [worldPlayer('moussa', LEVELS[0]), worldPlayer('awa', LEVELS[1]), worldPlayer('kenji', LEVELS[2]), fresh(HOST_SEAT)];
            setStage(start);
            mancheStart.current = start;
            setPhase('intro');
          }}
          onClose={onClose}
        />
      )}
      {phase === 'lobby' && !quiet && (
        <View style={[styles.lobbyBanner, { top: T + 58 }]} pointerEvents="box-none">
          <Text style={styles.lobbyBannerTitle}>
            ⏳ En attente des joueurs · {Math.min(stage.length, size)}/{size}
          </Text>
          <Text style={styles.lobbyBannerSub}>
            {!follower
              ? stage.length < size
                ? format === 'tournoi' || duo
                  ? 'Les inscrits s’assoient dans l’ordre. Il manque des joueurs ? Ajoute des joueurs IA dans 🙋 Demandes. Il faut au moins 2 joueurs.'
                  : 'Tes amis invités s’assoient. Pour les autres, c’est toi qui choisis dans 🙋 Demandes (joueurs IA compris).'
                : 'Tout le monde est là, ça commence !'
              : meOnStage
                ? 'Tu es sur scène 🎤 La partie commence quand l’hôte est prêt.'
                : reservedForMe
                  ? 'Ta place t’attend 💛 Touche-la pour jouer.'
                  : !autoSeat
                    ? 'Touche une place libre pour demander à jouer : l’hôte choisit qui monte.'
                    : openFree > 0
                      ? 'Touche une place libre pour jouer.'
                      : 'Toutes les places sont prises. Regarde et commente !'}
          </Text>
          {!follower && stage.length < size && (
            <Pressable
              onPress={() => {
                tap();
                startFromLobby();
              }}
              style={{ marginTop: 10, alignSelf: 'stretch' }}
            >
              <LinearGradient colors={goldGradient} style={styles.lobbyGo}>
                <Ionicons name="play" size={16} color={INK} />
                <Text style={styles.lobbyGoText}>Commencer maintenant</Text>
              </LinearGradient>
            </Pressable>
          )}
        </View>
      )}
      {phase === 'trainEnd' && overlay && (
        <TrainEndCard
          o={overlay}
          level={level}
          top={T + 90}
          onReplay={() => {
            const b = pickBots(level);
            setTrainBots(b);
            setStage([fresh(ME), ...b.map(fresh)]);
            setEpreuve(0);
            setOverlay(null);
            setPhase('intro');
          }}
          onLevel={() => {
            setOverlay(null);
            setPhase('mode');
          }}
          onClose={onClose}
        />
      )}
      {phase === 'size' && !follower && <SizePicker top={T + 100} onPick={pickSize} onBack={() => setPhase('mode')} />}
      {phase === 'signup' && !follower && <SignupCard top={T + 90} size={lgSize} players={signups} onStart={startLeague} onBack={() => setPhase('size')} />}
      {phase === 'tableEnd' && tableEnd && <TableEndCard t={tableEnd} general={general} top={T + 80} />}
      {phase === 'leagueEnd' && champ && <LeagueEndCard c={champ} general={general} top={T + 80} onRelaunch={() => setPhase('size')} onClose={follower ? onClose : leaveLive} />}
      {callUp && (
        <FadeIn style={[styles.callCard, { top: answersTop - 8 }]}>
          <View style={styles.callCam}>
            <Image source={DEENA_PHOTO} style={StyleSheet.absoluteFill} contentFit="cover" />
            <CameraPreview active={callUp} style={StyleSheet.absoluteFill} />
            <View style={styles.camDot} />
            <Text style={styles.callCamText}>📷</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.callTitle} numberOfLines={1}>
              Prépare-toi ! 🎤
            </Text>
            <Text style={styles.callSub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {phase === 'tableEnd' ? 'Ta table monte maintenant !' : 'Ta table monte après cette épreuve.'}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 7 }}>
              <Pressable onPress={confirmReady} style={{ flex: 1 }}>
                <LinearGradient colors={goldGradient} style={styles.callBtn}>
                  <Text style={styles.callBtnText}>Je suis prêt ✅ · {callLeft}s</Text>
                </LinearGradient>
              </Pressable>
              <Pressable onPress={skipTable} hitSlop={8}>
                <Text style={styles.callSkip}>Passer</Text>
              </Pressable>
            </View>
          </View>
        </FadeIn>
      )}
      {phase === 'elim' && overlay && <ElimCard o={overlay} top={T + 150} amis={amis} />}
      {phase === 'champion' && overlay && <ChampionCard o={overlay} manche={manche} crowns={crowns} top={T + 130} />}
      {phase === 'end' && overlay && <EndCard o={overlay} crowns={crowns} top={T + 110} host={!follower} onRelaunch={relaunch} onClose={follower ? onClose : leaveLive} />}

      <Sheet
        open={queueOpen && group}
        onClose={() => setQueueOpen(false)}
        title="Classement général"
        subtitle={isFinal ? 'Grande finale en cours' : `Ronde ${ronde}/${rondes} · 1er 4 pts, 2e 3, 3e 2, 4e 1`}
      >
        {(myStatus || nextNote) && (
          <View style={{ marginBottom: 10 }}>
            <LeagueInfo status={myStatus} next={nextTable} note={nextNote} />
          </View>
        )}
        <ScrollView style={{ maxHeight: 420 }}>
          {general.length === 0 ? (
            <Text style={styles.queueEmpty}>Le classement apparaît quand le championnat commence.</Text>
          ) : (
            <StandingsList general={general} highlight={stage.map((p) => p.id)} />
          )}
        </ScrollView>
      </Sheet>

      <Sheet
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        title="Rejoindre la partie"
        subtitle="Tu joues en direct : ta caméra est visible par tout le live pendant la partie."
      >
        <View style={styles.joinPreview}>
          {camOk === 'ok' && mediaAvailable ? (
            <CameraPreview active={joinOpen} style={StyleSheet.absoluteFill} />
          ) : (
            <View style={styles.joinPreviewOff}>
              <Ionicons name={camOk === 'denied' ? 'videocam-off' : 'videocam'} size={34} color={GOLD} />
              <Text style={styles.joinPreviewText}>
                {camOk === 'denied'
                  ? 'Zembo n’a pas accès à ta caméra. Autorise-la dans les réglages du téléphone pour jouer.'
                  : !mediaAvailable
                    ? 'La caméra marche dans l’app installée depuis l’App Store ou Google Play.'
                    : 'Active ta caméra pour te voir avant de monter.'}
              </Text>
            </View>
          )}
        </View>
        {camOk === 'ok' ? (
          <Pressable
            onPress={() => {
              setJoinOpen(false);
              requestStage();
            }}
            style={{ marginTop: 14 }}
          >
            <LinearGradient colors={goldGradient} style={styles.replay}>
              <Text style={styles.replayText}>🎮 Je prends la place</Text>
            </LinearGradient>
          </Pressable>
        ) : camOk === 'denied' ? (
          <Pressable onPress={() => void Linking.openSettings()} style={{ marginTop: 14 }}>
            <LinearGradient colors={goldGradient} style={styles.replay}>
              <Text style={styles.replayText}>Ouvrir les réglages</Text>
            </LinearGradient>
          </Pressable>
        ) : (
          <Pressable
            onPress={async () => {
              tap();
              try {
                // eslint-disable-next-line @typescript-eslint/no-require-imports -- chargé seulement au moment de jouer
                const { Camera } = require('expo-camera') as typeof import('expo-camera');
                const c = await Camera.requestCameraPermissionsAsync();
                const m = await Camera.requestMicrophonePermissionsAsync();
                setCamOk(c.granted && m.granted ? 'ok' : 'denied');
              } catch {
                setCamOk('denied');
              }
            }}
            style={{ marginTop: 14 }}
          >
            <LinearGradient colors={goldGradient} style={styles.replay}>
              <Text style={styles.replayText}>📷 Activer ma caméra</Text>
            </LinearGradient>
          </Pressable>
        )}
        <Pressable onPress={() => setJoinOpen(false)} style={{ alignSelf: 'center', marginTop: 10, padding: 6 }}>
          <Text style={styles.quitText}>Annuler</Text>
        </Pressable>
      </Sheet>
      <Sheet
        open={queueOpen && !group}
        onClose={() => setQueueOpen(false)}
        title={realHost ? 'Demandes pour jouer' : 'File d’attente'}
        subtitle={
          realHost
            ? format === 'tournoi'
              ? 'Tournoi : les inscrits montent tout seuls, dans l’ordre. Il manque des joueurs ? Ajoute des joueurs IA.'
              : 'Tu choisis qui monte : accepte une demande ou ajoute un joueur IA.'
            : follower
              ? format === 'tournoi'
                ? 'Inscris-toi : tu montes à ton tour, dans l’ordre d’arrivée.'
                : 'L’hôte choisit qui monte sur scène.'
              : 'Les prochains à monter sur scène'
        }
      >
        <ScrollView style={{ maxHeight: 320 }}>
          {queue.length === 0 && <Text style={styles.queueEmpty}>{realHost ? 'Pas de demande pour l’instant.' : 'Personne dans la file pour l’instant.'}</Text>}
          {queue.map((p, i) => {
            const ok = accepted.includes(p.id);
            return (
              <View key={p.id} style={styles.queueRow}>
                <Text style={styles.queuePos}>{i + 1}</Text>
                <Face p={p} style={styles.rankAv} />
                <Text style={styles.queueName} numberOfLines={1}>
                  {nameOf(p)}
                </Text>
                {realHost && format === 'tournoi' ? (
                  <Pressable
                    onPress={() => {
                      tap();
                      setQueue((q) => q.filter((y) => y.id !== p.id));
                      if (p.real) st.decline(p.id).catch(() => {});
                    }}
                    style={[styles.qBtn, styles.qBtnOff]}
                  >
                    <Text style={[styles.qBtnText, { color: '#fff' }]}>Retirer</Text>
                  </Pressable>
                ) : realHost && (p.real || p.bot) ? (
                  ok ? (
                    <Pressable onPress={() => setAccepted((x) => x.filter((u) => u !== p.id))} hitSlop={6}>
                      <Text style={styles.queueNext}>✅ Acceptée</Text>
                    </Pressable>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <Pressable
                        onPress={() => {
                          tap();
                          setAccepted((x) => (x.includes(p.id) ? x : [...x, p.id]));
                          if (phase === 'lobby' && stage.length < size) {
                            // salle d'attente : la personne s'assoit tout de suite
                            const next = [...stage, fresh(p)];
                            setStage(next);
                            setQueue((q) => q.filter((y) => y.id !== p.id));
                            st.setStageList(next.filter((y) => y.real && !y.me).map((y) => ({ uid: y.id, pseudo: y.name }))).catch(() => {});
                          } else toast.show(`${p.name} montera à la prochaine manche ✅`);
                        }}
                      >
                        <LinearGradient colors={goldGradient} style={styles.qBtn}>
                          <Text style={styles.qBtnText}>Accepter</Text>
                        </LinearGradient>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          tap();
                          setQueue((q) => q.filter((y) => y.id !== p.id));
                          if (p.real) st.decline(p.id).catch(() => {});
                        }}
                        style={[styles.qBtn, styles.qBtnOff]}
                      >
                        <Text style={[styles.qBtnText, { color: '#fff' }]}>Refuser</Text>
                      </Pressable>
                    </View>
                  )
                ) : follower ? (
                  ok ? <Text style={styles.queueNext}>✅ Acceptée</Text> : null
                ) : (
                  i < 3 && <Text style={styles.queueNext}>prochain</Text>
                )}
              </View>
            );
          })}
          {/* joueurs IA : l'hôte les choisit s'il manque des joueurs */}
          {realHost && (
            <>
              <Text style={styles.iaTitle}>🤖 JOUEURS IA</Text>
              {IA_POOL.filter((b) => !stage.some((x) => x.id === b.id) && !queue.some((x) => x.id === b.id)).map((b) => (
                <View key={b.id} style={styles.queueRow}>
                  <Face p={b} style={styles.rankAv} />
                  <Text style={styles.queueName} numberOfLines={1}>
                    {nameOf(b)}
                  </Text>
                  <Pressable onPress={() => pickIA(b)}>
                    <LinearGradient colors={goldGradient} style={styles.qBtn}>
                      <Text style={styles.qBtnText}>{phase === 'lobby' ? 'Faire monter' : 'Ajouter'}</Text>
                    </LinearGradient>
                  </Pressable>
                </View>
              ))}
            </>
          )}
        </ScrollView>
        {follower && iAmAccepted && !meOnStage && <Text style={styles.queueMine}>✅ L’hôte t’a accepté·e : tu montes à la prochaine manche.</Text>}
        {!realHost && (
          <Pressable
            onPress={() => {
              requestStage();
              setQueueOpen(false);
            }}
            disabled={meOnStage}
          >
            <LinearGradient colors={meOnStage || !canAsk ? ['#3A2E18', '#2A2010'] : goldGradient} style={styles.replay}>
              <Text style={[styles.replayText, (meOnStage || !canAsk) && { color: GOLD }]}>
                {meOnStage ? 'Tu es sur scène 🎤' : meQueued || st.role === 'requested' ? 'Quitter la file' : !canAsk ? 'Places réservées aux amis' : '🙋 Demander à jouer'}
              </Text>
            </LinearGradient>
          </Pressable>
        )}
      </Sheet>

      <Sheet open={giftOpen} onClose={() => setGiftOpen(false)} title="Envoyer un cadeau" subtitle="Soutiens tes joueurs préférés">
        <GiftGrid
          gifts={GIFTS}
          onPick={(g) => {
            setGiftOpen(false);
            floaters.add(g.emoji, undefined, undefined, true);
            toast.show(`${g.emoji} ${g.name} envoyé !`);
          }}
        />
      </Sheet>
      <UserProfile target={profileOf} onClose={() => setProfileOf(null)} />
      <InviteSheet room={sharedRoom} open={inviteOpen} onClose={() => setInviteOpen(false)} what="à jouer à Lettres d’Or" />
      <PlayerSheet
        player={focus ? { ...focus, uid: focus.real && !focus.me ? focus.id : undefined } : null}
        onOpenProfile={(uid, name) => setProfileOf({ uid, pseudo: name, name })}
        about={focus ? (aboutOf(focus.id) ?? (focus.me ? undefined : 'Joueur Zembo')) : undefined}
        stats={
          focus
            ? [
                `${stage.find((x) => x.id === focus.id)?.score ?? focus.score} points dans ce tour`,
                group
                  ? `Classement : ${rankOf(focus.id) || '—'}${standings[focus.id] ? ` · ${pts(standings[focus.id].pts)}` : ''}`
                  : crowns[focus.id]
                    ? `👑 ${crowns[focus.id].n} couronne${crowns[focus.id].n > 1 ? 's' : ''}`
                    : 'Pas encore de couronne',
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
          for (let k = 0; k < 5; k++) setTimeout(() => floaters.add('👏', width / 2 - 60 + Math.random() * 120, chatY.current + 30), k * 110);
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
      {ended && <LiveEndedScreen host={follow?.pseudo} onClose={onClose} />}
      {hostEnded && <LiveSummary recap={recap.current} game="Lettres d’Or" roundsLabel="Manches gagnées" onClose={onClose} />}
    </View>
  );
}

// ── Fond de scène : dégradé violet, projecteurs, halo doré ──
export const Backdrop = memo(function Backdrop() {
  const { width: W, height: H } = useWindowDimensions();
  const beams = useMemo(
    () =>
      [
        [8, -40, 70, 0.55],
        [W - 8, W - 70, W + 40, 0.55],
        [W * 0.22, W * 0.05, W * 0.3, 0.3],
        [W * 0.78, W * 0.7, W * 0.95, 0.3],
      ].map(([a, b, c, o]) => ({
        path: Skia.Path.MakeFromSVGString(`M ${a} 60 L ${b} ${H * 0.72} L ${c} ${H * 0.72} Z`)!,
        o,
      })),
    [W, H],
  );
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Rect x={0} y={0} width={W} height={H}>
        <SkLinear start={vec(0, 0)} end={vec(0, H)} colors={['#1B0F45', '#0E0B33', '#0A0A2A', '#07061A']} positions={[0, 0.35, 0.7, 1]} />
      </Rect>
      {/* projecteurs */}
      {beams.map((b, i) => (
        <Path key={i} path={b.path} opacity={b.o}>
          <SkLinear start={vec(0, 60)} end={vec(0, H * 0.72)} colors={['rgba(110,140,255,0.55)', 'rgba(110,140,255,0)']} />
          <BlurMask blur={10} style="normal" />
        </Path>
      ))}
      {/* halos violets */}
      <Circle cx={0} cy={H * 0.33} r={W * 0.55}>
        <RadialGradient c={vec(0, H * 0.33)} r={W * 0.55} colors={['rgba(150,80,255,0.45)', 'rgba(150,80,255,0)']} />
      </Circle>
      <Circle cx={W} cy={H * 0.33} r={W * 0.55}>
        <RadialGradient c={vec(W, H * 0.33)} r={W * 0.55} colors={['rgba(150,80,255,0.45)', 'rgba(150,80,255,0)']} />
      </Circle>
      {/* halo doré derrière le titre */}
      <Circle cx={W / 2} cy={H * 0.2} r={W * 0.62}>
        <RadialGradient
          c={vec(W / 2, H * 0.2)}
          r={W * 0.62}
          colors={['rgba(255,190,80,0.42)', 'rgba(255,170,60,0.12)', 'rgba(255,170,60,0)']}
          positions={[0, 0.5, 1]}
        />
      </Circle>
      {/* scène dorée en bas */}
      <Oval x={-W * 0.3} y={H - 90} width={W * 1.6} height={150}>
        <RadialGradient c={vec(W / 2, H - 15)} r={W * 0.8} colors={['rgba(255,190,80,0.45)', 'rgba(255,190,80,0)']} />
      </Oval>
      {/* paillettes */}
      {Array.from({ length: 22 }).map((_, i) => {
        const x = (i * 97) % W;
        const y = 90 + ((i * 173) % (H * 0.75));
        return <Circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 2 : 1.2} color={i % 2 ? 'rgba(255,215,120,0.55)' : 'rgba(170,190,255,0.45)'} />;
      })}
    </Canvas>
  );
});

// ── Chrono circulaire bleu ──
function TimerRing({ size, value, total, paused }: { size: number; value: number; total: number; paused: boolean }) {
  const c = size / 2;
  const r = c - 7;
  const path = useMemo(() => Skia.Path.MakeFromSVGString(`M ${c} ${c - r} A ${r} ${r} 0 1 1 ${c} ${c + r} A ${r} ${r} 0 1 1 ${c} ${c - r} Z`)!, [c, r]);
  const p = Math.max(0, Math.min(1, value / total));
  const urgent = !paused && value <= 5;
  const color = urgent ? '#FF5A6E' : BLUE;
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Canvas style={StyleSheet.absoluteFill}>
        <Circle cx={c} cy={c} r={r} color="rgba(10,12,40,0.9)" />
        <Circle cx={c} cy={c} r={r} style="stroke" strokeWidth={5} color="rgba(91,124,255,0.18)" />
        <Path path={path} start={0} end={p} style="stroke" strokeWidth={7} strokeCap="round" color={color} opacity={0.7}>
          <BlurMask blur={6} style="solid" />
        </Path>
        <Path path={path} start={0} end={p} style="stroke" strokeWidth={3.5} strokeCap="round" color={urgent ? '#FFB3BC' : '#BFD0FF'} />
      </Canvas>
      <Text style={[styles.ringNum, { fontSize: size * 0.36 }, urgent && { color: '#FF8A97' }]}>
        {Math.max(0, Math.ceil(value))}
        <Text style={{ fontSize: size * 0.18 }}>s</Text>
      </Text>
      {paused && <Ionicons name="pause" size={9} color={GOLD} style={{ position: 'absolute', bottom: 8 }} />}
    </View>
  );
}

function IntroText({ epreuve, total, stageLabel, kind }: { epreuve: number; total: number; stageLabel: string; kind: Kind }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration: 450, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }).start();
  }, [epreuve, stageLabel, v]);
  return (
    <Animated.View
      style={{
        height: 46,
        justifyContent: 'center',
        alignItems: 'center',
        opacity: v,
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }],
      }}
    >
      <Text style={styles.introSmall}>
        {stageLabel.toUpperCase()} · ÉPREUVE {epreuve + 1}/{total}
      </Text>
      <Text style={styles.introBig}>{kind === 'L' ? 'Le mot le plus long' : 'Le compte est bon'}</Text>
    </Animated.View>
  );
}

function Cover({ top, children }: { top: number; children: React.ReactNode }) {
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,4,20,0.72)', zIndex: 30 }]}>
      <ScrollView contentContainerStyle={{ paddingTop: top, paddingHorizontal: 16, paddingBottom: 40 }}>
        <FadeIn style={styles.finalCard}>{children}</FadeIn>
      </ScrollView>
    </View>
  );
}

// ── Au lancement : mode, niveau, ton rôle, ta caméra (même format que Mot d'Or) ──
function StartForm({
  top,
  format,
  setFormat,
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
  format: Format;
  setFormat: (f: Format) => void;
  realHost: boolean;
  seatPlan: SeatPick[];
  setSeatPlan: (s: SeatPick[]) => void;
  level: Level;
  setLevel: (l: Level) => void;
  hostPlays: boolean;
  setHostPlays: (b: boolean) => void;
  players: Player[];
  onStart: () => void;
  onClose: () => void;
}) {
  const training = format === 'training';
  const withCam = !training && hostPlays;
  return (
    <Cover top={top}>
      <Text style={styles.finalTitle}>Lettres d’Or</Text>
      <Text style={styles.finalSub}>Le mot le plus long et le compte est bon, en direct.</Text>

      <ModeTabs
        value={(format === 'training' ? 'solo' : format === 'duo' ? 'duo' : format === 'amis' ? 'amis' : 'tournoi') as PlayMode}
        onChange={(m) => setFormat(m === 'solo' ? 'training' : m === 'duo' ? 'duo' : m === 'amis' ? 'amis' : 'tournoi')}
        gold={GOLD}
        ink={INK}
      />
      <Text style={styles.formHint}>
        {training
          ? 'Tu t’entraînes contre l’ordinateur. Pas de live, pas de caméra.'
          : format === 'duo'
            ? 'Toi contre un adversaire, en live : un ami que tu invites, ou un spectateur qui vient jouer.'
            : format === 'amis'
              ? 'Toi et tes amis, jusqu’à 4. Le perdant du tour est éliminé mais reste à l’écran, et vous rejouez en boucle.'
              : 'Tout le monde peut s’inscrire. Le dernier de chaque tour descend, le gagnant reste et affronte les suivants.'}
      </Text>

      <Text style={styles.formLabel}>Niveau</Text>
      <View style={styles.fChoice}>
        {(['facile', 'difficile', 'expert'] as Level[]).map((l) => (
          <Pressable key={l} onPress={() => setLevel(l)} style={[styles.fBtn, level === l && styles.fOn]}>
            <Text style={[styles.fText, level === l && { color: INK }]}>
              {LEVEL_INFO[l].emoji} {LEVEL_LABEL[l]}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.formHint}>
        Chrono : {DURS[level].L} s pour les lettres, {DURS[level].C} s pour les chiffres.
      </Text>

      {format === 'tournoi' && (
        <>
          <Text style={styles.formLabel}>Ton rôle</Text>
          <View style={styles.fChoice}>
            {[
              { v: true, t: 'Je joue', d: 'Tu prends une des 4 places sur scène' },
              { v: false, t: 'Je présente sans jouer', d: 'Tu animes et gères la liste d’attente' },
            ].map((o) => (
              <Pressable key={String(o.v)} onPress={() => setHostPlays(o.v)} style={[styles.fCard, hostPlays === o.v && styles.fOn]}>
                <Text style={[styles.fText, hostPlays === o.v && { color: INK }]}>{o.t}</Text>
                <Text style={[styles.fDesc, hostPlays === o.v && { color: INK }]}>{o.d}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}

      {withCam && (
        <View style={styles.fCam}>
          <Image source={DEENA_PHOTO} style={StyleSheet.absoluteFill} contentFit="cover" />
          <CameraPreview active style={StyleSheet.absoluteFill} />
          <Text style={styles.fCamText}>{mediaAvailable ? '📷 Ta caméra' : 'Aperçu dans l’app installée'}</Text>
        </View>
      )}

      {(format === 'duo' || format === 'amis') ? (
        <>
          <Text style={styles.formLabel}>{format === 'duo' ? 'Ton adversaire' : 'Tes amis'}</Text>
          <SeatPlanner seats={seatPlan} onChange={setSeatPlan} gold={GOLD} friendsOnly={format === 'amis'} />
          <Text style={[styles.formHint, { marginTop: 2 }]}>
            {format === 'amis'
              ? 'Tes invités s’assoient. Les spectateurs peuvent demander à jouer : c’est toi qui choisis (joueurs IA compris).'
              : seatPlan[0]
                ? 'Seul ton ami peut prendre la place.'
                : 'Le premier spectateur qui demande prend la place. Personne ? Choisis un joueur IA dans les demandes.'}
          </Text>
        </>
      ) : format === 'tournoi' ? (
        <Text style={[styles.formHint, { marginTop: 2 }]}>
          Les spectateurs s’inscrivent avec 🙋 et montent dans l’ordre d’arrivée. Il manque des joueurs ? Tu ajoutes des joueurs IA dans les demandes.
        </Text>
      ) : (
        <>
          <Text style={styles.formLabel}>{training ? 'Tes adversaires' : 'Montent sur scène'}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {players.map((p, i) => (
              <View key={p.id} style={{ flex: 1, alignItems: 'center' }}>
                <Face p={p} style={[styles.fAv, p.me && { borderColor: GOLD }]} />
                <Text style={styles.upName} numberOfLines={1}>
                  {training ? nameOf(p) : `${i + 1}. ${nameOf(p)}`}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}

      <Pressable onPress={onStart}>
        <LinearGradient colors={goldGradient} style={styles.replay}>
          <Ionicons name={withCam ? 'videocam' : 'play'} size={18} color={INK} />
          <Text style={styles.replayText}>
            {training ? 'Commencer l’entraînement' : realHost ? 'Ouvrir la partie en live' : withCam ? 'Je suis prêt, on commence !' : 'Lancer la partie'}
          </Text>
        </LinearGradient>
      </Pressable>
      <Pressable onPress={onClose} style={{ alignSelf: 'center', marginTop: 12, padding: 6 }}>
        <Text style={styles.quitText}>Annuler</Text>
      </Pressable>
    </Cover>
  );
}

function TrainEndCard({
  o,
  level,
  top,
  onReplay,
  onLevel,
  onClose,
}: {
  o: Overlay;
  level: Level;
  top: number;
  onReplay: () => void;
  onLevel: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, []);
  const won = !!o.who.me;
  return (
    <Cover top={top}>
      <Text style={{ fontSize: 44, textAlign: 'center' }}>{won ? '🏆' : '💪'}</Text>
      <Text style={styles.finalTitle}>{won ? 'Tu as gagné !' : `${o.who.name} gagne l’entraînement`}</Text>
      <Text style={styles.finalSub}>
        Niveau {LEVEL_LABEL[level]} · {won ? 'Bravo, tu as battu l’ordinateur !' : 'Entraîne-toi encore, tu vas y arriver !'}
      </Text>
      <RankList ranking={o.ranking} highlight={o.who.id} />
      <Pressable onPress={onReplay}>
        <LinearGradient colors={goldGradient} style={styles.replay}>
          <Ionicons name="refresh" size={18} color={INK} />
          <Text style={styles.replayText}>Rejouer</Text>
        </LinearGradient>
      </Pressable>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 24, marginTop: 12 }}>
        <Pressable onPress={onLevel} style={{ padding: 6 }}>
          <Text style={styles.quitText}>Changer de niveau</Text>
        </Pressable>
        <Pressable onPress={onClose} style={{ padding: 6 }}>
          <Text style={styles.quitText}>Quitter</Text>
        </Pressable>
      </View>
    </Cover>
  );
}

// ── Championnat : ta place et la table qui monte ensuite ──
function LeagueInfo({ status, next, note, onPress }: { status: string | null; next: Player[] | null; note: string | null; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress}>
      {!!status && (
        <Text style={styles.lgMe} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {status}
        </Text>
      )}
      {!!note && (
        <View style={styles.lgNext}>
          <Text style={styles.lgNextText}>{note}</Text>
          {next?.map((p, i) => (
            <Image key={p.id} source={p.photo} style={[styles.lgNextAv, i > 0 && { marginLeft: -7 }, p.me && { borderColor: GOLD }]} />
          ))}
          {!!next && (
            <Text style={styles.lgNextNames} numberOfLines={1}>
              {next.map(nameOf).join(', ')}
            </Text>
          )}
        </View>
      )}
    </Pressable>
  );
}

// ── Championnat : nombre de joueurs ──
function SizePicker({ top, onPick, onBack }: { top: number; onPick: (n: number) => void; onBack: () => void }) {
  return (
    <Cover top={top}>
      <Text style={styles.finalTitle}>Championnat</Text>
      <Text style={styles.finalSub}>Combien de joueurs dans le groupe ?</Text>
      {GROUP_SIZES.map((n) => (
        <Pressable key={n} onPress={() => onPick(n)}>
          <View style={[styles.modeRow, styles.modeRowOn]}>
            <Text style={styles.sizeNum}>{n}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.modeTitle}>{n} joueurs</Text>
              <Text style={styles.modeDesc}>
                {n / 4} tables de 4 · {RONDES[n]} rondes + finale · environ 1 h
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={GOLD} />
          </View>
        </Pressable>
      ))}
      <View style={styles.rulesBox}>
        <Text style={styles.rulesText}>
          {
            '• Chaque table joue 2 lettres + 1 chiffres.\n• Classement : 1er 4 pts, 2e 3, 3e 2, 4e 1.\n• Après chaque ronde, les tables sont refaites d’après le classement.\n• Les 4 premiers jouent la grande finale (égalité : le mieux classé gagne).'
          }
        </Text>
      </View>
      <Pressable onPress={onBack} style={{ alignSelf: 'center', marginTop: 8, padding: 6 }}>
        <Text style={styles.quitText}>Retour</Text>
      </Pressable>
    </Cover>
  );
}

// ── Championnat : inscriptions ──
function SignupCard({ top, size, players, onStart, onBack }: { top: number; size: number; players: Player[]; onStart: () => void; onBack: () => void }) {
  const full = players.length >= size;
  return (
    <Cover top={top}>
      <Text style={styles.finalTitle}>Inscriptions</Text>
      <Text style={styles.finalSub}>
        {full ? 'Le groupe est complet !' : 'Les spectateurs s’inscrivent…'} {Math.min(players.length, size)}/{size}
      </Text>
      <View style={styles.signGrid}>
        {Array.from({ length: size }).map((_, i) => {
          const p = players[i];
          return (
            <View key={i} style={styles.signCell}>
              {p ? (
                <Face p={p} style={[styles.signAv, p.me && { borderColor: GOLD, borderWidth: 2.5 }]} />
              ) : (
                <View style={[styles.signAv, styles.signEmpty]} />
              )}
              <Text style={styles.signName} numberOfLines={1}>
                {p ? nameOf(p) : ''}
              </Text>
            </View>
          );
        })}
      </View>
      <Pressable onPress={onStart} disabled={!full}>
        <LinearGradient colors={full ? goldGradient : ['#3A2E18', '#2A2010']} style={styles.replay}>
          <Text style={[styles.replayText, !full && { color: GOLD }]}>{full ? '🏁 Lancer le championnat' : 'En attente des joueurs…'}</Text>
        </LinearGradient>
      </Pressable>
      <Pressable onPress={onBack} style={{ alignSelf: 'center', marginTop: 12, padding: 6 }}>
        <Text style={styles.quitText}>Retour</Text>
      </Pressable>
    </Cover>
  );
}

// ── Championnat : le classement général ──
function StandingsList({ general, limit, highlight }: { general: Standing[]; limit?: number; highlight?: string[] }) {
  const meIdx = general.findIndex((x) => x.p.me);
  const rows = limit ? general.slice(0, limit) : general;
  const row = (x: Standing, i: number) => (
    <View key={x.p.id} style={[styles.stRow, highlight?.includes(x.p.id) && styles.stHi, x.p.me && styles.stMe]}>
      <Text style={[styles.stPos, i < 4 && { color: GOLD }]}>{i + 1}</Text>
      <Face p={x.p} style={styles.stAv} />
      <Text style={styles.stName} numberOfLines={1}>
        {nameOf(x.p)}
      </Text>
      {x.wins > 0 && <Text style={styles.stWins}>🥇 {x.wins}</Text>}
      <Text style={styles.stPts}>{pts(x.pts)}</Text>
    </View>
  );
  return (
    <>
      {rows.map(row)}
      {!!limit && meIdx >= limit && (
        <>
          <Text style={styles.stDots}>• • •</Text>
          {row(general[meIdx], meIdx)}
        </>
      )}
    </>
  );
}

// ── Championnat : fin d'une table ──
function TableEndCard({ t, general, top }: { t: TableEnd; general: Standing[]; top: number }) {
  useEffect(() => {
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, []);
  const w = t.ranking[0];
  return (
    <Cover top={top}>
      <Text style={styles.finalTitle}>{w.me ? 'Tu gagnes ta table !' : `${w.name} gagne la table`}</Text>
      <Text style={styles.finalSub}>{t.label}</Text>
      {t.ranking.map((p, i) => {
        const away = t.absent?.includes(p.id);
        return (
          <View key={p.id} style={[styles.rankRow, i === 0 && styles.rankWin, away && { opacity: 0.55 }]}>
            <Text style={styles.rankPos}>{i + 1}</Text>
            <Face p={p} style={styles.rankAv} />
            <Text style={styles.rankName}>
              {nameOf(p)} <Text style={styles.rankSmall}>{away ? 'absent' : `${pts(p.score)} de jeu`}</Text>
            </Text>
            <Text style={styles.rankScore}>+{away ? 0 : TABLE_POINTS[i]}</Text>
          </View>
        );
      })}
      <Text style={styles.sectionTitle}>📊 Classement général</Text>
      <StandingsList general={general} limit={5} highlight={t.ranking.map((p) => p.id)} />
      {!!t.note && <Text style={styles.outText}>{t.note}</Text>}
      <View style={styles.upBox}>
        <Text style={styles.upTitle}>🎤 {t.nextLabel}</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
          {t.next.map((p) => (
            <View key={p.id} style={{ alignItems: 'center', flex: 1 }}>
              <Face p={p} style={styles.upAv} />
              <Text style={styles.upName} numberOfLines={1}>
                {nameOf(p)}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </Cover>
  );
}

// ── Championnat : le champion ──
function LeagueEndCard({
  c,
  general,
  top,
  onRelaunch,
  onClose,
}: {
  c: { who: Player; ranking: Player[] };
  general: Standing[];
  top: number;
  onRelaunch: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, []);
  return (
    <Cover top={top}>
      <Text style={{ fontSize: 44, textAlign: 'center' }}>🏆</Text>
      <Text style={styles.finalTitle}>{c.who.me ? 'Tu remportes le championnat !' : `${c.who.name} remporte le championnat !`}</Text>
      <Text style={styles.finalSub}>Grande finale terminée · le titre pour le champion</Text>
      <RankList ranking={c.ranking} highlight={c.who.id} />
      <Text style={styles.sectionTitle}>📊 Classement des rondes</Text>
      <StandingsList general={general} limit={8} />
      <Pressable onPress={onRelaunch}>
        <LinearGradient colors={goldGradient} style={styles.replay}>
          <Ionicons name="refresh" size={18} color={INK} />
          <Text style={styles.replayText}>Nouveau championnat</Text>
        </LinearGradient>
      </Pressable>
      <Pressable onPress={onClose} style={{ alignSelf: 'center', marginTop: 12, padding: 6 }}>
        <Text style={styles.quitText}>Terminer le live</Text>
      </Pressable>
    </Cover>
  );
}

function RankList({ ranking, crowns, highlight, out }: { ranking: Player[]; crowns?: Crowns; highlight?: string; out?: string }) {
  return (
    <>
      {ranking.map((p, i) => (
        <View key={p.id} style={[styles.rankRow, p.id === highlight && styles.rankWin, p.id === out && { opacity: 0.55 }]}>
          <Text style={styles.rankPos}>{i + 1}</Text>
          <Face p={p} style={styles.rankAv} />
          <Text style={styles.rankName}>
            {nameOf(p)}
            {crowns?.[p.id] ? `  👑 ${crowns[p.id].n}` : ''}
          </Text>
          <Text style={styles.rankScore}>{p.score} pts</Text>
        </View>
      ))}
    </>
  );
}

function ElimCard({ o, top, amis }: { o: Overlay; top: number; amis?: boolean }) {
  useEffect(() => {
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  }, []);
  return (
    <Cover top={top}>
      <Text style={styles.finalTitle}>
        {amis ? `❌ ${o.who.me ? 'Tu es éliminé' : `${o.who.name} est éliminé`}` : `⬇ ${o.who.me ? 'Tu descends de la scène' : `${o.who.name} descend`}`}
      </Text>
      <Text style={styles.finalSub}>{amis ? 'Le moins de points au total. Il reste à l’écran et rejoue à la manche suivante !' : 'Le moins de points au total. Les autres continuent et gardent leurs points !'}</Text>
      <RankList ranking={o.ranking} out={o.who.id} />
    </Cover>
  );
}

function ChampionCard({ o, manche, crowns, top }: { o: Overlay; manche: number; crowns: Crowns; top: number }) {
  const n = crowns[o.who.id]?.n ?? 1;
  useEffect(() => {
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, []);
  return (
    <Cover top={top}>
      <Text style={{ fontSize: 44, textAlign: 'center' }}>👑</Text>
      <Text style={styles.finalTitle}>{o.who.me ? `Tu gagnes la manche ${manche} !` : `${o.who.name} gagne la manche ${manche}`}</Text>
      <Text style={styles.finalSub}>
        {n} couronne{n > 1 ? 's' : ''} · reste sur scène pour la manche suivante
      </Text>
      <RankList ranking={o.ranking} crowns={crowns} highlight={o.who.id} />
      {!!o.up?.length && (
        <View style={styles.upBox}>
          <Text style={styles.upTitle}>🙋 Montent sur scène</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            {o.up.map((p) => (
              <View key={p.id} style={{ alignItems: 'center', flex: 1 }}>
                <Face p={p} style={styles.upAv} />
                <Text style={styles.upName} numberOfLines={1}>
                  {nameOf(p)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </Cover>
  );
}

function EndCard({ o, crowns, top, host, onRelaunch, onClose }: { o: Overlay; crowns: Crowns; top: number; host: boolean; onRelaunch: () => void; onClose: () => void }) {
  // champion du tournoi : le plus de couronnes (en cas d'égalité, le dernier gagnant)
  const best = Math.max(0, ...Object.values(crowns).map((c) => c.n));
  const champ = (crowns[o.who.id]?.n ?? 0) === best ? o.who : (Object.values(crowns).find((c) => c.n === best)?.p ?? o.who);
  const champName = nameOf(champ);
  useEffect(() => {
    void hx.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, []);
  return (
    <Cover top={top}>
      <Text style={{ fontSize: 44, textAlign: 'center' }}>🏆</Text>
      <Text style={styles.finalTitle}>Fin du tournoi !</Text>
      <Text style={styles.finalSub}>
        {champ.me ? 'Tu remportes' : `${champName} remporte`} le tournoi avec {best} couronne{best > 1 ? 's' : ''}.
      </Text>
      <Text style={styles.outText}>{host ? 'Relance une partie avec les mêmes joueurs et les demandes acceptées, ou termine le live.' : 'L’hôte peut relancer une partie ou terminer le live.'}</Text>
      {host && (
        <Pressable onPress={onRelaunch}>
          <LinearGradient colors={goldGradient} style={styles.replay}>
            <Ionicons name="refresh" size={18} color={INK} />
            <Text style={styles.replayText}>Relancer une partie</Text>
          </LinearGradient>
        </Pressable>
      )}
      <Pressable onPress={onClose} style={{ alignSelf: 'center', marginTop: 12, padding: 6 }}>
        <Text style={styles.quitText}>{host ? 'Terminer le live' : 'Quitter'}</Text>
      </Pressable>
    </Cover>
  );
}

/** Hauteur d'un chiffre dans les rouleaux du nombre à trouver */
const REEL_CELL = 42;
/** La bande d'un rouleau : 0 à 9, trois fois (le rouleau descend : …3, 2, 1, 0, 9, 8…) */
const REEL_STRIP = Array.from({ length: 30 }, (_, i) => i % 10);
const REEL_FIRST = 1300; // le premier chiffre (les unités) se fixe
const REEL_STEP = 900; // puis un chiffre de plus toutes les 0,9 s, de droite à gauche

/**
 * Le nombre à trouver, façon machine à sous : chaque chiffre est un rouleau qui tourne,
 * puis ralentit et s'arrête sur le bon chiffre avec un petit rebond, de droite à gauche
 * (580 : le 0, puis le 8, puis le 5).
 */
function RollingTarget({ value, onLock }: { value: number; onLock: () => void }) {
  const digits = String(value).split('').map(Number);
  const n = digits.length;
  return (
    <View style={{ flexDirection: 'row' }}>
      {digits.map((d, i) => (
        <Reel key={i} digit={d} lockAt={REEL_FIRST + (n - 1 - i) * REEL_STEP} onLock={onLock} />
      ))}
    </View>
  );
}

function Reel({ digit, lockAt, onLock }: { digit: number; lockAt: number; onLock: () => void }) {
  // translateY = -i × hauteur : la case i de la bande est visible
  const y = useRef(new Animated.Value(-20 * REEL_CELL)).current;
  const [locked, setLocked] = useState(false);
  const lockRef = useRef(onLock);
  lockRef.current = onLock;
  useEffect(() => {
    // le rouleau tourne : de la case 20 à la case 10 (0, 9, 8 … 1, 0), en boucle
    y.setValue(-20 * REEL_CELL);
    const spin = Animated.loop(Animated.timing(y, { toValue: -10 * REEL_CELL, duration: 650, easing: Easing.linear, useNativeDriver: true }));
    spin.start();
    const t = setTimeout(() => {
      spin.stop();
      // il ralentit et s'arrête sur le bon chiffre (première bande), avec un petit rebond
      Animated.timing(y, { toValue: -digit * REEL_CELL, duration: 700, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }).start();
      setTimeout(() => {
        setLocked(true);
        lockRef.current();
      }, 450);
    }, lockAt);
    return () => {
      spin.stop();
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digit]);
  return (
    <View style={styles.reel}>
      <Animated.View style={{ transform: [{ translateY: y }] }}>
        {REEL_STRIP.map((v, i) => (
          <Text key={i} style={[styles.target, styles.reelDigit, !locked && styles.rollSpin, locked && i === digit && styles.reelLocked]}>
            {v}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
}

function SubmitBtn({ done, onPress, small }: { done: boolean; onPress: () => void; small?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={done} style={small ? { flex: 1 } : { width: 88 }}>
      <LinearGradient colors={done ? ['#3A2E18', '#2A2010'] : goldGradient} style={styles.submit}>
        <Ionicons name={done ? 'lock-closed' : 'checkmark'} size={16} color={done ? GOLD : INK} />
        <Text style={[styles.submitText, done && { color: GOLD }]}>{done ? 'Envoyé' : 'Valider'}</Text>
      </LinearGradient>
    </Pressable>
  );
}

export function RoundGold({ children, onPress }: { children: React.ReactNode; onPress: () => void }) {
  return (
    <Pressable onPress={onPress}>
      <LinearGradient colors={['#FFE89A', '#D9A43A', '#8E5C0E']} style={styles.roundGold}>
        <View style={styles.roundGoldInner}>{children}</View>
      </LinearGradient>
    </Pressable>
  );
}

const glow = {
  shadowColor: '#FFB347',
  shadowOpacity: 0.7,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 0 },
};
const purpleGlow = {
  shadowColor: PURPLE,
  shadowOpacity: 0.9,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 0 },
};

const styles = StyleSheet.create({
  hostWait: { position: 'absolute', left: 16, right: 16, zIndex: 60, padding: 12, borderRadius: 16, backgroundColor: 'rgba(20,14,4,0.94)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.6)', alignItems: 'center' },
  hostWaitTitle: { color: '#F3D27A', fontSize: 15, fontWeight: '900' },
  hostWaitSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12, textAlign: 'center', marginTop: 3 },
  // en-tête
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
  title: {
    color: GOLD,
    fontSize: 18,
    fontWeight: '900',
    fontStyle: 'italic',
    fontFamily: 'Georgia',
  },
  titleZembo: {
    color: '#fff',
    fontSize: 12,
    fontStyle: 'normal',
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  prize: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: GOLD2,
    backgroundColor: 'rgba(12,10,40,0.8)',
  },
  prizeText: { color: GOLD, fontSize: 11.5, fontWeight: '900' },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  liveBadge: {
    backgroundColor: '#FF2D55',
    paddingHorizontal: 9,
    height: 20,
    borderRadius: 6,
    justifyContent: 'center',
  },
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

  // manche (à gauche) et tour (à droite), posés sur le bord du plateau
  sideLeft: { flex: 1, alignItems: 'flex-start' },
  sideRight: { flex: 1, alignItems: 'flex-end' },
  sidePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '100%',
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: GOLD2,
    backgroundColor: '#15114A',
  },
  sideText: { color: '#fff', fontSize: 11.5, fontWeight: '900' },
  dots: { flexDirection: 'row', gap: 3 },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: 'rgba(255,255,255,0.3)',
  },

  // plateau
  boardWrap: { paddingHorizontal: 12, marginTop: 22 },
  board: {
    borderRadius: 22,
    borderWidth: 2,
    borderColor: GOLD2,
    backgroundColor: NAVY,
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 12,
    ...glow,
  },
  boardLabelWrap: {
    position: 'absolute',
    top: -16,
    left: 8,
    right: 8,
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  boardLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 6,
    paddingRight: 12,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: PURPLE,
    backgroundColor: '#15114A',
    ...purpleGlow,
  },
  boardLabelIcon: {
    width: 22,
    height: 22,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boardLabelIconText: { color: INK, fontSize: 10.5, fontWeight: '900' },
  boardLabelText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  tiles: { flexDirection: 'row', justifyContent: 'space-between' },
  tile: {
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,240,190,0.6)',
  },
  tileEmpty: {
    borderWidth: 1,
    borderColor: 'rgba(233,185,73,0.35)',
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  tileText: { color: INK, fontWeight: '900' },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 42,
    marginBottom: 6,
  },
  targetLabel: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.2,
  },
  target: {
    color: GOLD,
    fontSize: 34,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  plaques: { flexDirection: 'row', gap: 5, minHeight: 44 },
  rollDigit: { width: 28, textAlign: 'center', height: REEL_CELL, lineHeight: REEL_CELL },
  reel: { width: 28, height: REEL_CELL, overflow: 'hidden' },
  reelDigit: { width: 28, textAlign: 'center', height: REEL_CELL, lineHeight: REEL_CELL },
  reelLocked: { color: GOLD },
  rollSpin: { color: 'rgba(255,255,255,0.75)' },
  plaque: {
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1.5,
    borderColor: 'rgba(233,185,73,0.5)',
  },
  plaqueMade: { backgroundColor: GOLD, borderColor: GOLD },
  plaqueSel: { borderColor: '#fff', borderWidth: 2.5 },
  plaqueText: { color: '#fff', fontSize: 20, fontWeight: '900' },
  ringNum: { color: GOLD, fontSize: 28, fontWeight: '900' },
  hint: { color: 'rgba(255,255,255,0.85)', fontSize: 13 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  strip: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: 'rgba(139,92,246,0.7)',
    backgroundColor: 'rgba(25,20,80,0.7)',
  },
  stripPh: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5 },
  stripLetter: {
    color: GOLD,
    fontSize: 16,
    fontWeight: '900',
    paddingHorizontal: 1,
  },
  stripLen: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 11,
    fontWeight: '800',
    marginLeft: 4,
  },
  iconBtn: {
    width: 33,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  submit: {
    height: 42,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { color: INK, fontSize: 14, fontWeight: '900' },
  op: {
    width: 33,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(233,185,73,0.45)',
  },
  opOn: { backgroundColor: GOLD, borderColor: GOLD },
  opText: { color: '#fff', fontSize: 20, fontWeight: '900' },
  myCount: { color: GOLD, fontSize: 12, fontWeight: '800', marginTop: 4 },
  revealLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 42,
  },
  revealMsg: { color: '#fff', fontSize: 13, fontWeight: '700', lineHeight: 17 },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
    backgroundColor: GOLD,
  },
  nextText: { color: INK, fontSize: 13, fontWeight: '900' },
  introSmall: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 2,
  },
  introBig: {
    color: GOLD,
    fontSize: 21,
    fontWeight: '900',
    marginTop: 1,
    fontFamily: 'Georgia',
  },
  introSub: { color: '#fff', fontSize: 12.5, marginTop: 6 },

  // caméras
  players: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    marginTop: 14,
  },
  cam: {
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#9B6BFF',
    backgroundColor: '#15114A',
  },
  camMe: { borderColor: GOLD2 },
  camFlash: { borderColor: GOLD, borderWidth: 3 },
  camCrown: { position: 'absolute', top: 3, left: 5, fontSize: 22 },
  camDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#35D07F',
    borderWidth: 1.5,
    borderColor: 'rgba(0,0,0,0.4)',
  },
  camBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 7,
    alignItems: 'center',
  },
  camName: { color: '#fff', fontSize: 14, fontWeight: '900', maxWidth: '92%', textShadowColor: 'rgba(0,0,0,0.85)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  ptsPill: {
    marginTop: 4,
    paddingHorizontal: 12,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
  },
  ptsText: { color: INK, fontSize: 15, fontWeight: '900' },

  // réponses cachées
  answersWrap: { paddingHorizontal: 12, marginTop: 20 },
  answers: {
    borderRadius: 20,
    borderWidth: 2,
    borderColor: GOLD2,
    backgroundColor: NAVY,
    paddingTop: 18,
    paddingBottom: 10,
    paddingHorizontal: 4,
    ...glow,
  },
  answersLabelWrap: {
    position: 'absolute',
    top: -15,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  answersLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: PURPLE,
    backgroundColor: '#15114A',
    ...purpleGlow,
  },
  answersLabelText: { color: '#fff', fontSize: 14, fontWeight: '900' },
  slots: { flexDirection: 'row', justifyContent: 'space-around' },
  slot: {
    height: 50,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(110,130,255,0.45)',
    backgroundColor: 'rgba(20,28,90,0.75)',
    paddingHorizontal: 4,
  },
  slotDone: { borderColor: GOLD2 },
  slotWin: { borderColor: GOLD, backgroundColor: 'rgba(233,185,73,0.2)' },
  slotDots: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 2,
    marginTop: 1,
  },
  slotAnswer: {
    color: GOLD,
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  slotBad: { color: '#FF8A8A', textDecorationLine: 'line-through' },
  slotPts: { color: '#fff', fontSize: 11, fontWeight: '800', marginTop: 1 },

  // chat
  chatWrap: { flex: 1, paddingHorizontal: 12, marginTop: 10, marginBottom: 8 },
  chat: {
    flex: 1,
    paddingVertical: 4,
    paddingHorizontal: 2,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  msg: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 28 },
  msgWho: { flexDirection: 'row', alignItems: 'center', gap: 7, maxWidth: 120 },
  msgMention: { color: GOLD, fontWeight: '900' },
  sendBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
  msgAv: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: GOLD2,
  },
  msgName: { flexShrink: 1, color: '#C9B8FF', fontSize: 13.5, fontWeight: '900', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 3 },
  msgText: {
    flex: 1,
    color: '#fff',
    fontSize: 13.5,
    fontWeight: '600',
    marginRight: 44,
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowRadius: 3,
  },
  likeBubble: {
    position: 'absolute',
    right: 22,
    bottom: 8,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#2D6BFF',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // barre du bas
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 2,
  },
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
  roundGold: { width: 46, height: 46, borderRadius: 23, padding: 2 },
  roundGoldInner: {
    flex: 1,
    borderRadius: 21,
    backgroundColor: '#130E2E',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // fin
  finalCard: {
    borderRadius: 22,
    borderWidth: 2,
    borderColor: GOLD2,
    backgroundColor: 'rgba(14,16,52,0.97)',
    padding: 16,
    ...glow,
  },
  finalTitle: {
    color: GOLD,
    fontSize: 22,
    fontWeight: '900',
    textAlign: 'center',
    fontFamily: 'Georgia',
  },
  finalSub: {
    color: '#fff',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 12,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 9,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.06)',
    marginBottom: 6,
  },
  rankWin: {
    backgroundColor: 'rgba(233,185,73,0.18)',
    borderWidth: 1,
    borderColor: GOLD,
  },
  rankPos: {
    width: 26,
    textAlign: 'center',
    color: '#fff',
    fontSize: 16,
    fontWeight: '900',
  },
  rankAv: { width: 36, height: 36, borderRadius: 18 },
  rankName: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '800' },
  rankScore: { color: GOLD, fontSize: 16, fontWeight: '900' },
  outText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12.5,
    marginTop: 6,
    lineHeight: 18,
  },
  replay: {
    marginTop: 14,
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replayText: { color: INK, fontSize: 16, fontWeight: '900' },
  quitText: { color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: '800' },

  // tournoi : manche, choix des lettres, couronnes, file
  vcBtn: { height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  vcText: { color: INK, fontSize: 17, fontWeight: '900' },
  vcPressed: { transform: [{ scale: 0.95 }], opacity: 0.85 },
  tilePending: { borderWidth: 2, borderColor: GOLD, borderStyle: 'dashed', backgroundColor: 'rgba(243,210,122,0.12)', alignItems: 'center', justifyContent: 'center' },
  pickNote: { color: 'rgba(255,255,255,0.6)', fontSize: 11.5, fontWeight: '700', marginTop: 3 },
  choosingTag: { position: 'absolute', top: 6, left: 6, paddingHorizontal: 7, height: 20, borderRadius: 10, backgroundColor: GOLD, justifyContent: 'center' },
  choosingText: { color: INK, fontSize: 10, fontWeight: '900' },
  crownPill: {
    position: 'absolute',
    top: -12,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#15114A',
    borderWidth: 1.5,
    borderColor: GOLD,
  },
  crownText: { color: GOLD, fontSize: 12.5, fontWeight: '900' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#FF2D55',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 10.5, fontWeight: '900' },
  queueEmpty: { color: 'rgba(255,255,255,0.6)', fontSize: 13, textAlign: 'center', marginVertical: 14 },
  queueRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 },
  queuePos: { width: 22, textAlign: 'center', color: GOLD, fontSize: 14, fontWeight: '900' },
  queueName: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '800' },
  queueNext: { color: GREEN, fontSize: 11, fontWeight: '900' },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    backgroundColor: 'rgba(255,255,255,0.05)',
    marginBottom: 10,
  },
  formLabel: { color: GOLD, fontSize: 13, fontWeight: '900', letterSpacing: 0.5, marginBottom: 6 },
  formHint: { color: 'rgba(255,255,255,0.7)', fontSize: 12, textAlign: 'center', marginTop: -6, marginBottom: 12 },
  fChoice: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  fCard: {
    flex: 1,
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: GOLD2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    paddingVertical: 8,
  },
  fBtn: { flex: 1, height: 40, borderRadius: 20, borderWidth: 1.5, borderColor: GOLD2, alignItems: 'center', justifyContent: 'center' },
  fOn: { backgroundColor: GOLD },
  fText: { color: GOLD, fontSize: 13.5, fontWeight: '900' },
  fDesc: { color: 'rgba(255,255,255,0.7)', fontSize: 10.5, fontWeight: '700', textAlign: 'center', marginTop: 2 },
  fCam: {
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
  fCamText: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingVertical: 4,
    textAlign: 'center',
    color: '#fff',
    fontSize: 9.5,
    fontWeight: '800',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  fAv: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: PURPLE },
  modeRowTrain: { borderColor: '#3DDC97', backgroundColor: 'rgba(61,220,151,0.1)' },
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
  modeRowOn: { borderColor: GOLD, backgroundColor: 'rgba(233,185,73,0.14)' },
  modeTitle: { color: '#fff', fontSize: 16, fontWeight: '900' },
  modeDesc: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  soon: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '800' },

  // championnat
  lgMe: { color: '#FFE7A8', fontSize: 13.5, fontWeight: '900' },
  lgNext: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  lgNextText: { color: '#C9B8FF', fontSize: 12, fontWeight: '900', marginRight: 6 },
  lgNextAv: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#15114A' },
  lgNextNames: { flex: 1, color: 'rgba(255,255,255,0.7)', fontSize: 11.5, fontWeight: '700', marginLeft: 6 },
  camTools: { position: 'absolute', top: 24, right: 5, gap: 6 },
  camTool: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  camToolOff: { backgroundColor: '#E5484D', borderColor: '#E5484D' },
  checkCam: {
    alignSelf: 'center',
    width: 170,
    height: 230,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: GOLD2,
    backgroundColor: '#15114A',
    marginBottom: 12,
  },
  checkNote: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingVertical: 6, backgroundColor: 'rgba(0,0,0,0.6)' },
  checkNoteText: { color: '#fff', fontSize: 11, fontWeight: '800', textAlign: 'center' },
  micOff: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: GOLD,
    backgroundColor: 'rgba(14,16,52,0.98)',
    ...glow,
  },
  callCam: { width: 56, height: 76, borderRadius: 12, overflow: 'hidden', borderWidth: 2, borderColor: GOLD2, backgroundColor: '#15114A' },
  callCamText: { position: 'absolute', bottom: 3, alignSelf: 'center', fontSize: 12 },
  callTitle: { color: GOLD, fontSize: 17, fontWeight: '900', fontFamily: 'Georgia' },
  callSub: { color: '#fff', fontSize: 12.5, marginTop: 2 },
  callBtn: { height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  callBtnText: { color: INK, fontSize: 14, fontWeight: '900' },
  callSkip: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5, fontWeight: '800', textDecorationLine: 'underline' },
  sizeNum: { width: 44, textAlign: 'center', color: GOLD, fontSize: 28, fontWeight: '900', fontFamily: 'Georgia' },
  rulesBox: { marginTop: 4, padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)' },
  rulesText: { color: 'rgba(255,255,255,0.8)', fontSize: 12.5, lineHeight: 19 },
  signGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, marginBottom: 4 },
  signCell: { width: '20%', alignItems: 'center' },
  signAv: { width: 46, height: 46, borderRadius: 23, borderWidth: 1.5, borderColor: PURPLE },
  signEmpty: { borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.3)', backgroundColor: 'rgba(255,255,255,0.04)' },
  signName: { color: '#fff', fontSize: 11, fontWeight: '800', marginTop: 3, maxWidth: '92%' },
  sectionTitle: { color: GOLD, fontSize: 14, fontWeight: '900', marginTop: 10, marginBottom: 6 },
  rankSmall: { color: 'rgba(255,255,255,0.55)', fontSize: 11.5, fontWeight: '700' },
  stRow: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, paddingHorizontal: 8, borderRadius: 10, marginBottom: 3 },
  stHi: { backgroundColor: 'rgba(139,92,246,0.18)' },
  stMe: { backgroundColor: 'rgba(233,185,73,0.16)', borderWidth: 1, borderColor: 'rgba(233,185,73,0.6)' },
  stPos: { width: 22, textAlign: 'center', color: '#fff', fontSize: 14, fontWeight: '900' },
  stAv: { width: 26, height: 26, borderRadius: 13 },
  stName: { flex: 1, color: '#fff', fontSize: 13.5, fontWeight: '800' },
  stWins: { color: 'rgba(255,255,255,0.75)', fontSize: 11.5, fontWeight: '800' },
  stPts: { width: 54, textAlign: 'right', color: GOLD, fontSize: 14, fontWeight: '900' },
  stDots: { color: 'rgba(255,255,255,0.4)', textAlign: 'center', fontSize: 10, marginVertical: 1 },
  upBox: { marginTop: 8, padding: 12, borderRadius: 14, backgroundColor: 'rgba(61,220,151,0.1)', borderWidth: 1, borderColor: 'rgba(61,220,151,0.4)' },
  upTitle: { color: GREEN, fontSize: 13.5, fontWeight: '900' },
  upAv: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: GREEN },
  upName: { color: '#fff', fontSize: 12.5, fontWeight: '800', marginTop: 4 },
  joinPreview: { height: 230, borderRadius: 18, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.35)' },
  joinPreviewOff: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 10 },
  joinPreviewText: { color: 'rgba(255,255,255,0.85)', fontSize: 13, textAlign: 'center', lineHeight: 18 },
  camFree: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(243,210,122,0.6)', backgroundColor: 'rgba(255,255,255,0.05)' },
  camFreePlus: { color: GOLD, fontSize: 34, fontWeight: '700', lineHeight: 38 },
  camFreeText: { color: '#fff', fontSize: 13, fontWeight: '900', marginTop: 2 },
  lobbyBanner: { position: 'absolute', left: 16, right: 16, padding: 12, borderRadius: 16, backgroundColor: 'rgba(14,16,52,0.88)', borderWidth: 1, borderColor: 'rgba(243,210,122,0.45)', alignItems: 'center' },
  lobbyBannerTitle: { color: GOLD, fontSize: 15, fontWeight: '900' },
  lobbyBannerSub: { color: 'rgba(255,255,255,0.8)', fontSize: 12, textAlign: 'center', marginTop: 4 },
  quitPill: { alignSelf: 'stretch', marginTop: 5, paddingHorizontal: 6, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(229,72,77,0.18)', borderWidth: 1, borderColor: 'rgba(229,72,77,0.6)' },
  quitPillText: { color: '#FF8A8A', fontSize: 11, fontWeight: '900' },
  outShade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  outTag: { color: '#FF7A7A', fontSize: 10.5, fontWeight: '900' },
  lobbyGo: { height: 42, borderRadius: 21, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  lobbyGoText: { color: INK, fontSize: 14.5, fontWeight: '900' },
  camFriend: { borderStyle: 'solid', borderColor: GOLD, gap: 4 },
  camFriendTag: { color: GOLD, fontSize: 10.5, fontWeight: '900' },
  qBtn: { height: 30, paddingHorizontal: 11, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  qBtnOff: { backgroundColor: 'rgba(255,255,255,0.1)' },
  qBtnText: { color: INK, fontSize: 12, fontWeight: '900' },
  iaTitle: { color: GOLD, fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8, marginTop: 14, marginBottom: 4 },
  queueMine: { color: GREEN, fontSize: 13, fontWeight: '800', textAlign: 'center', marginTop: 10 },
  lobbySeats: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14, marginBottom: 6 },
  lobbySeat: { alignItems: 'center', width: '24%' },
  lobbyFace: { width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: GOLD },
  lobbyEmpty: { borderStyle: 'dashed', borderColor: 'rgba(243,210,122,0.5)', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.05)' },
  lobbyPlus: { color: GOLD, fontSize: 24, fontWeight: '700' },
  lobbyReq: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.12)' },
  lobbyReqFace: { width: 36, height: 36, borderRadius: 18 },
  lobbyReqName: { flex: 1, color: '#fff', fontSize: 14.5, fontWeight: '800' },
  lobbyNo: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)' },
  lobbyNoText: { color: 'rgba(255,255,255,0.8)', fontSize: 12.5, fontWeight: '800' },
  lobbyYes: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, backgroundColor: GOLD },
  lobbyYesText: { color: INK, fontSize: 12.5, fontWeight: '900' },

  // chiffres : plaques utilisées, résultats en vert, ligne de calcul
  plaqueUsed: { opacity: 0.3, borderStyle: 'dashed' },
  plaqueTextUsed: { textDecorationLine: 'line-through' },
  results: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 8 },
  resultsLabel: { color: GREEN, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.5, marginRight: 2 },
  resultChip: {
    minWidth: 46,
    height: 28,
    paddingHorizontal: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GREEN,
    borderWidth: 1.5,
    borderColor: '#B6F5DA',
    shadowColor: GREEN,
    shadowOpacity: 0.8,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  resultText: { color: '#06291B', fontSize: 15, fontWeight: '900' },
  calcBox: { marginTop: 8, padding: 8, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', gap: 6 },
  calcSlots: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  slot2: { minWidth: 52, height: 40, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.25)' },
  slot2On: { borderStyle: 'solid', borderColor: '#fff', backgroundColor: 'rgba(255,255,255,0.12)' },
  slot2Op: { minWidth: 40 },
  slot2OpOn: { borderStyle: 'solid', borderColor: GOLD, backgroundColor: GOLD },
  slot2Res: { minWidth: 60 },
  slot2ResOn: { borderStyle: 'solid', borderColor: '#B6F5DA', backgroundColor: GREEN },
  slot2Text: { color: '#fff', fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'] },
  slot2Ph: { color: 'rgba(255,255,255,0.25)', fontSize: 15 },
  slot2Eq: { color: '#fff', fontSize: 20, fontWeight: '900' },
  calcStep: { color: 'rgba(255,255,255,0.75)', fontSize: 12, textAlign: 'center' },
  resRow2: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 6, paddingTop: 2 },
  ansTag: { position: 'absolute', bottom: 1, color: GOLD, fontSize: 7.5, fontWeight: '900', letterSpacing: 0.3 },
  ansTagOut: { color: GOLD, fontSize: 8, fontWeight: '900', textAlign: 'center', marginTop: 2 },
  ansBox: { minWidth: 120, height: 46, paddingHorizontal: 10, borderRadius: 12, borderWidth: 2, borderColor: GOLD, backgroundColor: 'rgba(0,0,0,0.4)', flexDirection: 'row', alignItems: 'center', gap: 8 },
  ansBoxWin: { borderColor: GREEN },
  ansLabel: { color: GOLD, fontSize: 9, fontWeight: '900', width: 50, lineHeight: 11 },
  ansVal: { color: '#fff', fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
  ansGap: { color: GOLD, fontSize: 11.5, fontWeight: '900' },
  calcLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 6,
    height: 38,
    paddingLeft: 12,
    paddingRight: 5,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  calcExpr: { flexShrink: 1, color: '#fff', fontSize: 19, fontWeight: '900', fontVariant: ['tabular-nums'] },
  calcEq: { color: GREEN },
  calcQ: { color: 'rgba(255,255,255,0.4)' },
  calcHint: { color: 'rgba(255,255,255,0.65)', fontSize: 12.5 },
  calcHintInline: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '700' },
  calcGap: { position: 'absolute', right: 2, color: GOLD, fontSize: 12, fontWeight: '900' },
  myTurn: { color: GOLD, fontSize: 14, fontWeight: '900', marginBottom: 6 },
  nextUp: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '700' },
  pickBubble: { position: 'absolute', top: '32%', alignSelf: 'center', paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: 'center' },
  pickV: { backgroundColor: GOLD },
  pickC: { backgroundColor: PURPLE },
  pickBubbleText: { color: INK, fontSize: 12.5, fontWeight: '900' },
});
