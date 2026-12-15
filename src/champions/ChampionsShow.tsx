import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GiftFxLayer } from '../gifts/GiftFx';
import {
  Alert,
  Animated,
  Easing,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { useSession } from '../lib/session';
import { Avatar } from '../lib/profiles';
import { useFriendList } from '../games/GameSetup';
import { BOTS, type Bot as GameBot } from '../games/bots';
import { useSfx } from '../games/sfx';
import { sendMove, useGameState } from '../games/gameSync';
import { GuestPrepare, useGuestReady } from '../live/GuestPrepare';
import { useGhost } from '../live/essai/ghost';
import { AskRow } from '../live/inviteUp';
import { fakeOf, fakePhoto, fakeRoom, isFake } from '../live/essai/people';
import { GameThrowLayer, useGameThrows } from '../games/GameThrows';
import { PlayerSheet } from '../games/PlayerSheet';
import { STORE } from '../lib/edition';
import { VoiceConsent, useVoiceChoice } from './voiceConsent';
import { UserProfile, type ProfileTarget } from '../post/UserProfile';
import { CameraFeed, useLiveMedia } from '../live/media';
import { AVATAR_ID, HOST_TOPIC, sayCmd, type HostCmd } from './hostLink';
import {
  DEFAULT_RULES as LIVE_RULES,
  HOST_GONE_MS,
  sendLiveMessage,
  type LiveReply,
  setLiveComments,
  useHostOnAir,
  useHostSilence,
  useLiveChatFeed,
  useOnAirLive,
  useWatching,
  type CommentsMode,
  type OnAirLive,
} from '../live/onair';
import { BarButton, useChatMsgs, useLiveDock } from '../live/LiveDock';
import { WithReport, type LiveOver } from '../live/LiveReport';
import { LiveChat, TINTS, tap, type LiveMsg } from '../talk/LiveKit';
import { showMenu } from '../lib/safety';
import { LiveEndedScreen } from '../live/LiveEnded';
import { useStage } from '../live/stage';
import { DEFAULT_CONFIG, type ChampConfig, type HostId, type Mood } from './engine';
import { HOSTS, MOOD_OF, lineFor, type HostEvent } from './hosts';
import { useBuzzButton } from './buzz';
import { useNarrator, type Speech } from './narrator';
import { useSendSeatInvites } from '../games/GameSetup';
import { useSpokenAnswers } from './listen';
import { GOLD, StudioBackdrop, studioFraming } from './Studio';
import type { ChampStart } from './ChampionsSetup';
import { answerKey, clockOf, lockedNow, openBuzzKey, speaker, type Match, type Reign } from './v2/match';
import { serieCurrent, serieLeft, seriePicker, serieThemeOf } from './v2/serie';
import { CATEGORY_LABEL } from './v2/content';
import type { Category } from './questionBank';
import { useHostMatch } from './v2/useHostMatch';
import type { Vars } from './v2/narration';
import { frame, layoutBuzz, layoutDuel, layoutSerie, type Rect } from './v2/ui/layouts';
import { Tile } from './v2/ui/Tile';
import { boxHeight } from './v2/ui/BuzzBox';
import { Buzzer, type BuzzerState } from './v2/ui/Buzzer';
import { WallQuestion, buzzSecs } from './v2/ui/WallQuestion';
import { HeardBubble, NarratorPill, TimerBubble } from './v2/ui/Narrator';
import { SerieQuestion, SeriesRow, ThemePick, TimerRing } from './v2/ui/SeriePanel';
import { ELIMINATION, EliminationScene } from './v2/ui/Elimination';
import { DefinitionBox, DuelBuzz, HandBar, ScorePop, ZoneCases } from './v2/ui/DuelPanel';
import { ChampionOverlay, Lobby, RoundBar, RoundEndPanel, RoundIntro } from './v2/ui/Overlays';

// Le Défi des Champions en direct — trois manches : Le Grand Buzz, La Série d'Or, Le Face-à-face.
// - Le moteur (src/champions/v2) décide de tout : scores, qualifiés, éliminés, champion. L'animateur IA annonce.
// - Pour l'instant, le téléphone de l'hôte fait tourner la partie et la publie (lives/{salle}/game/state) ;
//   le buzzer est déjà arbitré par le serveur (buzz.ts). À l'étape 4, l'arbitre passera sur le serveur.
// - Les dispositions de chaque manche sont dans v2/ui/layouts.ts (d'après les maquettes).
// - Mode démo : tout se passe sur le téléphone, avec 3 candidats virtuels.

type Line = { text: string; mood: Mood; at: number };
type Cand = { id: string; name: string; photo?: number | string; bot?: GameBot };
/** Ce que l'hôte publie pour tout le live */
type Remote = {
  v: 2;
  m: Match | null;
  host: HostId;
  title: string;
  gifts: boolean;
  queue: boolean;
  /** Face-à-face : commentaires masqués aux finalistes pendant une définition */
  hideFinal?: boolean;
  /** l'hôte joue : les réponses sont tapées et vérifiées par l'app (il ne doit pas voir les réponses) */
  hostPlays?: boolean;
  /** heure de départ automatique de la partie (les 4 places sont prises) */
  startsAt?: number;
  seats: number;
  line: Line | null;
  /** la voix du narrateur : les dernières répliques à dire */
  speech?: Speech[];
  hostMuted: boolean;
  names: Record<string, string>;
  buzzKey: string | null;
  locked: string[];
  /** joueurs qui ont accepté la reconnaissance vocale */
  voiceOk?: string[];
  sentAt: number;
};

const LOGO = require('../../assets/brand/zembo-logo.png');
const DEMO_BOTS: GameBot[] = [BOTS.difficile[0], BOTS.facile[0], BOTS.difficile[3]];
/** En live, l'hôte peut faire monter ces mêmes candidats virtuels pour tester (son téléphone les fait jouer) */
const botOf = (uid: string): GameBot | undefined =>
  DEMO_BOTS.find((b) => b.id === uid) ?? (isFake(uid) ? { ...BOTS.facile[0], id: uid, name: fakeOf(uid)?.pseudo ?? '', photo: fakePhoto(uid), skill: 0.6 } : undefined);
const DEMO_CHAT = [
  'Allez allez ! 🔥',
  'Quelle ambiance 😍',
  'Je connais la réponse !!',
  'Trop fort 👏',
  'Le suspense…',
  'Bonne chance à tous 🍀',
  '{host} en forme ce soir 😂',
];
const DEMO_VIEWERS = ['Fatou', 'Steph', 'Bilal', 'Mariama', 'Ibrahim', 'Grace'];

export function ChampionsShow({ start, follow, onClose }: { start: ChampStart | null; follow?: OnAirLive | null; onClose: () => void }) {
  const open = !!start || !!follow;
  return (
    <Modal visible={open} animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>
        {open && <WithReport onClose={onClose}>{(end) => <Stage start={start} follow={follow ?? null} onClose={onClose} onEnd={end} />}</WithReport>}
        <GiftFxLayer />
      </SafeAreaProvider>
    </Modal>
  );
}

/** La partie elle-même, sans fenêtre autour (le formulaire de départ l'affiche à sa place, sans repasser par l'accueil) */
export function ChampionsStage({ start, onClose }: { start: ChampStart; onClose: () => void }) {
  return <WithReport onClose={onClose}>{(end) => <Stage start={start} follow={null} onClose={onClose} onEnd={end} />}</WithReport>;
}

/** Répétition en spectateur : l'émission d'un animateur fictif, jouée pour de vrai mais jamais affichée */
export function ChampionsGhost() {
  return <Stage start={{ ...DEFAULT_CONFIG, demo: false, play: 'tournoi', visibility: 'public', queue: true, hostPlays: false, seatPlan: [], autoBots: 0 }} follow={null} onClose={() => {}} onEnd={() => {}} />;
}

/** Un candidat virtuel (pas une personne du public fictif) : il complète, et cède sa place à une vraie personne */
const virtual = (uid: string) => !isFake(uid) && !!botOf(uid);

/** Une horloge qui avance (chronomètres, lecture mot à mot) */
function useNow(active: boolean, every = 200) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [active, every]);
  return now;
}

function Stage({ start, follow, onClose, onEnd }: { start: ChampStart | null; follow: OnAirLive | null; onClose: () => void; onEnd: (o: LiveOver) => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const session = useSession();
  const ghost = useGhost();
  const user = ghost ?? session.user;
  const profile = ghost ? { ...session.profile!, pseudo: ghost.pseudo, prenom: ghost.pseudo, nom: '' } : session.profile;
  const me = user?.uid ?? 'me';
  const pseudo = profile?.pseudo ?? '';
  const isHost = !follow;
  const demo = isHost && !!start?.demo;
  const cfg: ChampConfig = start ?? DEFAULT_CONFIG;

  // ── salle du live ──
  const liveRoom = isHost && !demo && user ? `champions-${user.uid}` : null;
  const followAir = useOnAirLive(follow?.room ?? null);
  const [pulse, setPulse] = useState(0);
  const silent = useHostSilence(follow ? followAir : null, pulse);
  const ended = !!follow && (followAir === null || silent > HOST_GONE_MS);
  const room = isHost ? liveRoom : ended ? null : follow!.room;
  useWatching(follow && !ended ? follow.room : null);

  // réglages que l'hôte change pendant le live (régie) : commentaires, cadeaux, places ouvertes aux spectateurs
  const [commentsMode, setCommentsMode] = useState<CommentsMode>(cfg.comments);
  const [giftsOn, setGiftsOn] = useState(cfg.gifts);
  const [seatsOpen, setSeatsOpen] = useState(cfg.queue);
  // anti-triche : les deux finalistes ne voient pas les commentaires pendant une définition
  const [hideFinal, setHideFinal] = useState(true);
  useEffect(() => {
    if (liveRoom) void setLiveComments(liveRoom, commentsMode).catch(() => {});
  }, [liveRoom, commentsMode]);
  const friends = useFriendList(isHost && cfg.visibility === 'amis');
  const invited = useMemo(() => friends.list.filter((u) => friends.friends.has(u)).slice(0, 20), [friends.list, friends.friends]);
  const st = useStage(room, {
    host: isHost,
    slots: 4,
    pseudo,
    seating: isHost ? { friends: cfg.visibility === 'amis', invited } : undefined,
    open: isHost ? seatsOpen : undefined,
  });
  // façon de jouer choisie au départ (Duo, Entre amis, Tournoi) : les amis choisis reçoivent une invitation ;
  // l'hôte prend la première place, et en Duo deux candidats virtuels s'installent aux places 3 et 4
  useSendSeatInvites(liveRoom, start?.seatPlan ?? [], isHost && !demo && !!liveRoom);
  // (on réessaie quelques fois tant qu'il n'est pas assis : la scène vient d'être ouverte, l'écriture peut arriver trop tôt)
  const seatedAtStart = useRef(false);
  const seatTries = useRef(0);
  const [seatTick, setSeatTick] = useState(0);
  const placeAt = st.placeAt;
  const stageKey = st.stage.join(',');
  useEffect(() => {
    if (!isHost || demo || !liveRoom || !st.ready || seatedAtStart.current || !start?.play) return;
    const people = [
      ...(start.hostPlays ? [{ slot: 0, uid: me, pseudo: pseudo || 'Hôte' }] : []),
      ...DEMO_BOTS.slice(0, start.autoBots ?? 0).map((b, i) => ({ slot: 2 + i, uid: b.id, pseudo: b.name })),
    ].filter((x) => !st.stage.includes(x.uid));
    if (!people.length || seatTries.current >= 6) {
      seatedAtStart.current = true;
      return;
    }
    const t = setTimeout(
      () => {
        seatTries.current += 1;
        void placeAt(people)
          .catch((e) => {
            if (__DEV__) console.log('[scène] place refusée', String(e));
          })
          .finally(() => setSeatTick((n) => n + 1));
      },
      seatTries.current ? 1200 : 0,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, demo, liveRoom, st.ready, stageKey, seatTick, start, me, pseudo]);

  // ── état publié par l'hôte (candidats et spectateurs) ──
  const remote = useGameState<Remote>(follow && !ended ? follow.room : null);
  const skew = useRef(0);
  useEffect(() => {
    if (!remote) return;
    skew.current = Date.now() - (remote.sentAt || Date.now());
    setPulse((n) => n + 1);
  }, [remote]);

  // ── candidats ──
  const cands: Cand[] = useMemo(() => {
    if (demo) return [{ id: me, name: 'Toi' }, ...DEMO_BOTS.map((b) => ({ id: b.id, name: b.name, photo: b.photo, bot: b }))];
    const names = isHost ? st.names : (remote?.names ?? st.names);
    return st.stage.filter(Boolean).map((uid) => {
      const bot = botOf(uid);
      return { id: uid, name: names[uid] || bot?.name || 'Candidat', photo: bot?.photo, bot };
    });
  }, [demo, me, isHost, st.stage, st.names, remote?.names]);
  const candOf = (id: string | null | undefined) => cands.find((c) => c.id === id);
  const nameOf = useCallback(
    (id: string | null | undefined) =>
      id === me && demo ? 'Toi' : (cands.find((c) => c.id === id)?.name ?? (isHost ? st.names : remote?.names)?.[id ?? ''] ?? 'Candidat'),
    [me, demo, cands, isHost, st.names, remote?.names],
  );

  // ── l'animateur : sous-titres + ordres à l'avatar 3D ──
  const [line, setLine] = useState<Line | null>(null);
  const [hostMuted, setHostMuted] = useState(false);
  const hostCmd = useRef<(c: HostCmd) => void>(() => {});
  const host: HostId = isHost ? cfg.host : (remote?.host ?? 'yves');
  // la voix du narrateur : les dernières répliques à dire (publiées avec la partie, jouées sur chaque téléphone)
  const [speech, setSpeech] = useState<Speech[]>([]);
  const speechSeq = useRef(0);
  // la partie attend le narrateur : dernière réplique demandée, et où en est sa voix (branché plus bas)
  const askedSeq = useRef(0);
  const voiceSettled = useRef<() => number>(() => 0);
  const lineTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => lineTimers.current.forEach(clearTimeout), []);
  const cue = useMemo(() => {
    const speak = (text: string, cut = false, extra: Pick<Speech, 'startAt' | 'wps' | 'read'> = {}) => {
      const seq = ++speechSeq.current;
      if (text) askedSeq.current = seq;
      setSpeech((list) => [...list.slice(-7), { seq, text, at: Date.now(), ...(cut ? { cut: true } : {}), ...extra }]);
    };
    return {
      say: (ev: HostEvent, vars: Vars = {}, delay = 0) => {
        const text = lineFor(cfg.host, ev, vars);
        // « Question ! » n'est pas dit : la voix lit directement la question, en même temps que le texte à l'écran
        if (ev !== 'question') speak(text);
        // le sous-titre d'une deuxième phrase s'affiche un peu après (la voix, elle, enchaîne dans l'ordre)
        const show = () => {
          setLine({ text, mood: MOOD_OF[ev], at: Date.now() });
          hostCmd.current(sayCmd(text, MOOD_OF[ev]));
        };
        if (delay) lineTimers.current.push(setTimeout(show, delay));
        else show();
      },
      read: (text: string, at?: number, wps?: number) => {
        speak(text, false, { read: true, ...(at ? { startAt: at } : {}), ...(wps ? { wps } : {}) });
        hostCmd.current({ type: 'read', text });
      },
      // buzz : la voix se tait net
      stop: (seat: number | null) => {
        lineTimers.current.forEach(clearTimeout);
        lineTimers.current = [];
        speak('', true);
        hostCmd.current({ type: 'stop', seat: seat ?? undefined });
      },
    };
  }, [cfg.host]);

  // ── l'accord pour la voix (voiceConsent.tsx) : sans un « oui », ni la voix ni le pseudo d'une vraie personne ne partent ──
  const myVoice = useVoiceChoice(demo || ghost ? null : me);
  const [voiceOk, setVoiceOk] = useState<Record<string, boolean>>({});
  const mayHear = (uid: string) => (uid === me ? myVoice.value === 'yes' : voiceOk[uid] === true);
  const seatNo = useRef(new Map<string, number>());
  const spokenName = (id: string | null | undefined) =>
    !id || demo || botOf(id) || isFake(id) || mayHear(id) ? nameOf(id) : `Candidat ${seatNo.current.get(id) ?? ''}`.trim();

  // ── la partie (côté hôte) ──
  const [reign, setReign] = useState<Reign | null>(null);
  // l'hôte assis sur scène joue comme les autres ; départ automatique quand les 4 places sont prises
  const hostSeated = isHost && !demo && st.stage.includes(me);
  const [autoAt, setAutoAt] = useState(0);
  const names = useMemo(() => Object.fromEntries(cands.map((c) => [c.id, c.name])), [cands]);
  const g = useHostMatch({
    active: isHost,
    demo,
    liveRoom,
    category: cfg.category,
    r1Kind: cfg.mode === 'oral' ? 'oral' : 'qcm',
    // démo : les 3 candidats virtuels ; live : ceux que l'hôte a fait monter
    bots: (demo ? DEMO_BOTS : st.stage.map(botOf).filter((b): b is GameBot => !!b)).map((b) => ({ id: b.id, skill: Math.min(1, b.skill * 0.85) })),
    onStage: st.stage.filter(Boolean) as string[],
    // l'hôte qui joue ne tranche pas les réponses « presque » justes (il est candidat)
    autoJudge: hostSeated,
    nameOf: spokenName,
    onVoice: (uid, ok) => setVoiceOk((v) => (v[uid] === ok ? v : { ...v, [uid]: ok })),
    cue,
    // tant que le narrateur n'a pas fini sa phrase (ou commencé à lire la question), la partie attend
    busy: () => askedSeq.current > voiceSettled.current(),
    speechSeq: speech.length ? speech[speech.length - 1].seq : 0,
    extra: { host: cfg.host, title: cfg.title, gifts: giftsOn, queue: seatsOpen, hideFinal, hostPlays: hostSeated, startsAt: autoAt, seats: 4, line, speech, hostMuted, names, voiceOk: Object.keys(voiceOk).filter((u) => voiceOk[u]) },
  });
  const m: Match | null = isHost ? g.m : (remote?.m ?? null);
  const muteAi = isHost ? hostMuted : !!remote?.hostMuted;
  // répétition en spectateur : c'est l'animateur fictif, sur ce même téléphone, qui fait parler le narrateur
  // la voix du narrateur (sans avatar) ; coupée quand l'hôte coupe l'animateur
  // ailleurs que chez l'hôte : la lecture d'une question part quand son texte part (null : la partie attend encore)
  const mRef = useRef<Match | null>(null);
  mRef.current = m;
  const readGate = useCallback(() => {
    const x = mRef.current;
    if (!x) return 0;
    if (x.hold || x.paused) return null;
    return x.play?.kind === 'buzz' && x.play.phase === 'reading' ? x.play.readAt : 0;
  }, []);
  const narrator = useNarrator(isHost ? speech : remote?.speech, host, muteAi || (!isHost && fakeRoom(follow?.room)), () => (isHost ? 0 : skew.current), isHost ? undefined : readGate);
  voiceSettled.current = narrator.settled;
  const narrating = narrator.speaking;
  const gifts = isHost ? giftsOn : (remote?.gifts ?? true);
  const queueOn = isHost ? seatsOpen : st.open;
  const playing = !!m && (m.stage === 'play' || m.stage === 'tiebreak');
  const now = useNow(!!m && m.stage !== 'champion', 150);
  const hostNow = isHost ? now : now - skew.current;
  // l'heure du jeu : elle s'arrête pendant une pause, et pendant que le narrateur parle
  const clock = m ? clockOf(m, hostNow) : hostNow;

  // les éliminés redescendent parmi les spectateurs (live) ; après la Série d'Or, une fois sa vidéo tombée
  const removed = useRef(new Set<string>());
  const stRef = useRef(st);
  stRef.current = st;
  useEffect(() => {
    if (!isHost || !liveRoom || !m) return;
    const wait = m.stage === 'roundEnd' && m.round === 2 ? ELIMINATION.removeAfter : 0;
    for (const uid of m.justOut) {
      if (removed.current.has(`${m.game}-${uid}`)) continue;
      removed.current.add(`${m.game}-${uid}`);
      setTimeout(() => void stRef.current.remove(uid).catch(() => {}), wait);
    }
  }, [isHost, liveRoom, m]);

  // ── buzzer et réponses du candidat (moi) ──
  // l'hôte peut s'asseoir et jouer comme les autres candidats
  const onStageMe = !demo && st.stage.includes(me);
  const hostPlays = isHost && onStageMe;
  const amPlayer = !!m?.players.includes(me);
  const buzzKeyNow = m ? (isHost ? openBuzzKey(m) : (remote?.buzzKey ?? null)) : null;
  const lockedList = m ? (isHost ? lockedNow(m) : (remote?.locked ?? [])) : [];
  const buzzBtn = useBuzzButton(room, buzzKeyNow, me);
  const canBuzz = !!m && amPlayer && !m.paused && !!buzzKeyNow && !lockedList.includes(me) && (demo || buzzBtn.canPress);
  const pressBuzz = async () => {
    if (!canBuzz) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    if (demo) return g.buzz(me);
    const r = await buzzBtn.press();
    if (r === 'late') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  };
  const seq = useRef(0);
  // (le numéro suit l'heure : quelqu'un qui quitte puis revient continue d'être entendu)
  const nextSeq = () => (seq.current = Math.max(seq.current + 1, Date.now()));
  const voiceFlag = myVoice.value ? { voice: myVoice.value === 'yes' } : {};
  const send = (move: Record<string, unknown>) => {
    if (follow && m) void sendMove(follow.room, { seq: nextSeq(), key: answerKey(m), ...voiceFlag, ...move });
  };
  // mon choix est dit à l'hôte dès que je suis sur scène, et redit tant que sa partie ne le montre pas
  const followRoom = follow?.room ?? null;
  const told = (remote?.voiceOk ?? []).includes(me);
  useEffect(() => {
    if (!followRoom || !onStageMe || !myVoice.value || (remote && told === (myVoice.value === 'yes'))) return;
    const say = () => void sendMove(followRoom, { seq: nextSeq(), voice: myVoice.value === 'yes' }).catch(() => {});
    say();
    const t = setInterval(say, 10000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followRoom, onStageMe, myVoice.value, told, !remote]);
  /** je commence à taper ma réponse : je garde la parole */
  const typing = useRef('');
  const startTyping = () => {
    const k = m ? answerKey(m) : '';
    if (!k || typing.current === k) return;
    typing.current = k;
    if (isHost) g.markSpoke(me);
    else send({ typing: true });
  };
  // l'hôte (démo, ou hôte qui joue) fait tourner la partie sur son téléphone : ses réponses y vont directement
  const answerChoice = (c: string) => (isHost ? g.answerChoice(me, c) : send({ choice: c }));
  const answerText = (t: string) => {
    if (!t.trim()) return;
    if (isHost) g.answerText(me, t);
    else send({ text: t.slice(0, 80) });
  };
  const pickTheme = (c: Category) => (isHost ? g.choose(me, c) : send({ pick: c }));
  const chooseHand = (take: boolean) => (isHost ? g.chooseHand(me, take) : send({ hand: take ? 'take' : 'leave' }));
  /** L'hôte touche une place libre : il s'assoit pour jouer, ou fait monter un candidat virtuel */
  const hostSeat = (slot?: number) => {
    tap();
    showMenu('Qui prend cette place ?', [
      ...(onStageMe ? [] : [{ label: 'Moi : je m’assois et je joue', onPress: () => void st.accept(me, pseudo || 'Hôte', { slot }).catch(() => {}) }]),
      ...(st.requests.length ? [{ label: `Quelqu’un qui demande (${st.requests.length})`, onPress: () => setDeck(true) }] : []),
      { label: 'Inviter un ami', onPress: () => setTimeout(dock.openInvite, 350) },
      { label: 'Un candidat virtuel', onPress: () => setDeck(true) },
    ]);
  };
  /** Monter sur scène : une place libre si l'hôte les a ouvertes (avant la partie), sinon une demande à l'hôte.
   *  Dans les deux cas, je me vois d'abord : ma caméra s'allumera quand je monterai. */
  const freeSeat = !m && st.open && st.stage.some((x) => !x) && st.canRequest;
  const wanted = useRef<number | undefined>(undefined);
  const joinStage = (slot?: number) => {
    if (isHost || onStageMe) return;
    wanted.current = slot;
    dock.openAsk();
  };
  const [myAnswer, setMyAnswer] = useState('');
  const turnKey = m ? answerKey(m) : '';
  useEffect(() => setMyAnswer(''), [turnKey]);

  // ── régie ──
  const startGame = () => {
    const ids = cands.slice(0, 4).map((c) => c.id);
    // le champion en titre garde sa place
    if (reign && !ids.includes(reign.uid) && cands.some((c) => c.id === reign.uid)) ids.splice(0, 1, reign.uid);
    // une partie se joue toujours à 4, à partir de la manche 1
    if (ids.length < 4)
      return Alert.alert(
        'Il faut 4 joueurs',
        `${ids.length}/4 sur scène. Touche une place libre pour inviter quelqu’un ou ajouter un candidat virtuel.`,
      );
    ids.forEach((id, i) => seatNo.current.set(id, i + 1));
    hostCmd.current({ type: 'enter' });
    g.start(ids, reign && ids.includes(reign.uid) ? reign : null);
  };
  // les 4 places sont prises : la partie démarre toute seule après un court compte à rebours
  const startRef = useRef(startGame);
  startRef.current = startGame;
  const full = isHost && !demo && !m && cands.length >= 4;
  useEffect(() => setAutoAt(full ? Date.now() + 5000 : 0), [full]);
  useEffect(() => {
    if (!autoAt) return;
    const t = setTimeout(() => startRef.current(), Math.max(0, autoAt - Date.now()));
    return () => clearTimeout(t);
  }, [autoAt]);
  const lobbyNow = useNow(!m, 250);
  const startsIn = (at: number) => (at ? Math.max(0, Math.ceil((at - lobbyNow) / 1000)) : 0);
  const newGame = () => {
    if (m?.champion) setReign({ uid: m.champion, streak: m.streak });
    g.reset();
    setLine(null);
  };
  // l'animateur fictif : il fait monter ceux qui demandent avant la partie, et relance l'émission
  const again = useRef(newGame);
  useEffect(() => {
    again.current = newGame;
  });
  const over = m?.stage === 'champion';
  useEffect(() => {
    if (!ghost || !over) return;
    const t = setTimeout(() => again.current(), 9000);
    return () => clearTimeout(t);
  }, [ghost, over]);
  // avant la partie, places ouvertes à tous : ceux qui attendent montent d'eux-mêmes, dans l'ordre ; un candidat virtuel leur cède sa place
  const firstAsk = st.requests[0];
  useEffect(() => {
    if (!isHost || demo || m || !firstAsk || !seatsOpen) return;
    const instead = st.stage.includes('') ? undefined : st.stage.find(virtual);
    if (st.stage.includes('') || instead) void st.accept(firstAsk.uid, firstAsk.pseudo, { instead }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, demo, !m, firstAsk?.uid, stageKey, seatsOpen]);
  const endGame = () =>
    Alert.alert('Terminer la partie ?', 'Le mieux placé de la manche en cours est déclaré champion. Le live continue.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Terminer', onPress: g.end },
    ]);
  // (démo : on laisse la régie se fermer d'abord ; deux fenêtres fermées au même instant laissent un écran noir sur iPhone)
  const leave = () => (demo ? void setTimeout(onClose, 450) : dock.quit());

  // ── live : mise à l'antenne, caméras, micros ──
  const onAir = useHostOnAir('champions', {
    active: !!liveRoom,
    title: cfg.title,
    pseudo,
    name: [profile?.prenom, profile?.nom].filter(Boolean).join(' '),
    config: { description: '', comments: cfg.comments, rules: LIVE_RULES },
  });
  useEffect(() => {
    if (onAir.stopped) onClose();
  }, [onAir.stopped, onClose]);
  const [hostMic, setHostMic] = useState(true);
  const talker = m ? speaker(m) : null;
  const [seatMic, setSeatMic] = useState(true);
  const guest = useGuestReady(false, !isHost && onStageMe);
  const media = useLiveMedia(room, {
    publish: isHost || (onStageMe && guest.ready),
    camera: onStageMe && (isHost || guest.cam),
    // pendant le jeu, seul le candidat qui a la parole (ou qui joue sa série) a son micro ouvert
    mic: isHost && !onStageMe ? hostMic : onStageMe && (isHost ? hostMic : seatMic) && !st.muted.includes(me) && (!playing || talker === me),
    name: pseudo,
  });
  const hostMutedRef = useRef(hostMuted);
  hostMutedRef.current = hostMuted;
  useEffect(() => {
    hostCmd.current = (c) => {
      if (isHost && liveRoom && !hostMutedRef.current) media.sendData(HOST_TOPIC, c, true);
    };
  });
  const aiStage = demo ? null : media.cameraOf(AVATAR_ID);

  // ── réponses dites à voix haute : l'agent écoute le joueur qui a la parole, le jeu compare à la bonne réponse ──
  const pl = m?.play ?? null;
  const listenTarget = (() => {
    // pendant que le narrateur parle (« Awa ? »), on n'écoute pas : sa voix ne doit pas être prise pour une réponse
    if (!isHost || demo || !liveRoom || !m || !pl || m.hold || m.paused) return null;
    // les réponses possibles de la question (la bonne, ses variantes, les propositions) : indices pour la reconnaissance
    const item = pl.kind === 'duel' ? (pl.def ? g.content.definitionById(pl.def.id) : null) : pl.q ? g.content.questionById(pl.q.id) : null;
    const hints = item
      ? [item.answer, ...item.accept, ...(pl.kind === 'buzz' && pl.q?.kind === 'qcm' ? (pl.q.choices ?? []) : [])].filter((t, i, all) => t && all.indexOf(t) === i).slice(0, 10)
      : [];
    if ((pl.kind === 'buzz' || pl.kind === 'duel') && pl.phase === 'answer' && pl.floor && !botOf(pl.floor) && mayHear(pl.floor)) {
      return { u: pl.floor, k: `${m.game}-${pl.kind}-${pl.kind === 'buzz' ? pl.qNo : pl.defNo}-${pl.attempt}-${pl.floor}`, hints };
    }
    if (pl.kind === 'serie' && pl.phase === 'running' && pl.q) {
      const u = serieCurrent(pl);
      if (u && !botOf(u) && mayHear(u)) return { u, k: `${m.game}-serie-${pl.turn}-${pl.qNo}`, hints };
    }
    return null;
  })();
  const spoken = useSpokenAnswers({
    media,
    hostLive: isHost && !ghost && !demo && !!liveRoom && !!m,
    target: listenTarget,
    onHeard: (h) => {
      // la même réponse écrite autrement (« 11 » / « onze ») : une seule bonne suffit
      if (h.f) for (const a of Array.isArray(h.alt) ? h.alt : []) if (typeof a === 'string') g.answerSpoken(h.u, a, false);
      g.answerSpoken(h.u, h.t, h.f);
    },
  });
  // sa voix est détectée dans le live : il a commencé à répondre, il garde la parole le temps que la reconnaissance suive
  const floorTalking = !!listenTarget && pl?.kind !== 'serie' && media.speakers().has(listenTarget.u === me ? 'me' : listenTarget.u);
  const markSpoke = g.markSpoke;
  useEffect(() => {
    if (floorTalking && listenTarget) markSpoke(listenTarget.u);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floorTalking, listenTarget?.k, markSpoke]);
  // ce qui vient d'être entendu, affiché quelques secondes pour tout le live
  const heardNow = spoken.heard && now - spoken.heard.at < 5000 ? spoken.heard : null;

  // ── chat, cadeaux, partage ──
  const feed = useLiveChatFeed(room, 20);
  const [demoChat, setDemoChat] = useState<{ id: string; pseudo: string; text: string }[]>([]);
  useEffect(() => {
    if (!demo) return;
    const t = setInterval(() => {
      const x = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        pseudo: DEMO_VIEWERS[Math.floor(Math.random() * DEMO_VIEWERS.length)],
        text: DEMO_CHAT[Math.floor(Math.random() * DEMO_CHAT.length)].replace('{host}', HOSTS[cfg.host].name),
      };
      setDemoChat((c) => (c[c.length - 1]?.text === x.text ? c : [...c.slice(-6), x]));
    }, 5200);
    return () => clearInterval(t);
  }, [demo, cfg.host]);
  const realMsgs = useChatMsgs(feed);
  const msgs: LiveMsg[] = demo ? demoChat.map((x, i) => ({ id: x.id, user: x.pseudo, text: x.text, tint: TINTS[i % TINTS.length] })) : realMsgs;
  const hideFinalNow = isHost ? hideFinal : (remote?.hideFinal ?? true);
  const chatHidden =
    hideFinalNow &&
    (demo || onStageMe) &&
    m?.play?.kind === 'duel' &&
    m.play.players.includes(me) &&
    ['top', 'clue', 'answer', 'handover'].includes(m.play.phase);
  const sendChat = (t: string, reply?: LiveReply) => {
    if (demo) setDemoChat((c) => [...c.slice(-6), { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, pseudo: pseudo || 'Toi', text: t }]);
    else if (room) void sendLiveMessage(room, pseudo, t, reply).catch(() => {});
  };
  const throws = useGameThrows(room, me, pseudo);
  const tiles = useRef(new Map<string, React.ComponentRef<typeof View>>());
  // la photo touchée : cadeau, lancer, applaudir, profil
  const [focus, setFocus] = useState<string | null>(null);
  const [profileOf, setProfileOf] = useState<ProfileTarget | null>(null);
  const [deck, setDeck] = useState(false);
  const [hearts, setHearts] = useState(0);
  const lastChat = msgs[msgs.length - 1]?.id;
  useEffect(() => {
    if (lastChat) setHearts((n) => n + 1);
  }, [lastChat]);

  // ── effets : son, éclair, vibration ──
  const sfx = useSfx(!ghost);
  const [flash, setFlash] = useState<'good' | 'wrong' | 'buzz' | null>(null);
  const fxPrev = useRef<Match | null>(null);
  useEffect(() => {
    const a = fxPrev.current?.play;
    fxPrev.current = m;
    const b = m?.play;
    if (!a || !b || a.kind !== b.kind) return;
    let fx: typeof flash = null;
    if ((b.kind === 'buzz' || b.kind === 'duel') && a.phase !== 'answer' && b.phase === 'answer') {
      sfx('turn');
      fx = 'buzz';
      if (b.floor === me) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else if ((b.kind === 'buzz' || b.kind === 'duel') && a.phase !== 'reveal' && b.phase === 'reveal' && b.result?.ok) {
      sfx('ok');
      fx = 'good';
    } else if (b.kind === 'buzz' && a.phase === 'answer' && b.phase === 'reading') {
      sfx('no');
      fx = 'wrong';
    } else if (a.kind === 'serie' && b.kind === 'serie' && b.last && a.last !== b.last) sfx(b.last.verdict === 'ok' ? 'ok' : 'no');
    if (fx) {
      setFlash(fx);
      const t = setTimeout(() => setFlash(null), 1000);
      return () => clearTimeout(t);
    }
  }, [m, me, sfx]);
  useEffect(() => {
    if (m?.stage === 'champion') sfx('win');
  }, [m?.stage, sfx]);

  // ── mise en page (v2/ui/layouts.ts) ──
  const kb = useKeyboardHeight();
  const screen = { W: width, H: height, top: insets.top, bottom: insets.bottom };
  const f = frame(screen);
  const boxW = width - 24;
  const p = m?.play ?? null;
  const round = m?.round ?? 1;
  // la disposition suit la manche : en annonce, celle de la manche qui commence ; en bilan, celle qui vient de finir
  // avant la partie : l'encadré d'attente est posé dans le grand écran du fond, là où s'afficheront les questions
  const lobbyWall = studioFraming(width, height, { wallTop: layoutBuzz(screen, 4).wallTop }).wall;
  const lobbyRect = { left: Math.max(8, lobbyWall.left + 4), top: lobbyWall.top + 4, width: Math.min(width - 16, lobbyWall.width - 8), height: lobbyWall.height - 8 };
  const view: 'buzz' | 'serie' | 'duel' = !m
    ? 'buzz'
    : p && (m.stage === 'play' || m.stage === 'tiebreak' || m.stage === 'roundEnd')
      ? p.kind
      : round === 2
        ? 'serie'
        : round === 3
          ? 'duel'
          : 'buzz';
  const viewers = isHost ? onAir.viewers : (followAir?.viewers ?? 0);
  const amCandidate = demo || onStageMe;

  /** ma place dans la partie : « Monter », « Participer », ou ma demande envoyée */
  const buzzing = amPlayer && playing && p?.kind === 'buzz' && (demo || onStageMe);
  const dock = useLiveDock({
    room: demo ? null : room,
    isHost,
    hostUid: isHost ? me : (follow?.uid ?? ''),
    hostName: isHost ? pseudo : (follow?.pseudo ?? ''),
    title: isHost ? cfg.title || 'Le Défi des Champions' : follow?.title || 'Le Défi des Champions',
    start: follow,
    media,
    onSend: sendChat,
    onClose,
    onEnd,
    inviteText: 'à jouer au Défi des Champions',
    // Grand Buzz et départages : le gros bouton BUZZ du candidat prend la place des cadeaux
    tight: buzzing,
    noGifts: !gifts,
    ask:
      !isHost && !onStageMe
        ? {
            title: 'Demander à jouer au Défi des Champions',
            cta: freeSeat ? 'Monter sur scène' : 'Demander à jouer',
            free: m ? 0 : st.stage.filter((x) => !x || virtual(x)).length,
            when: m ? 'Tu montes à la prochaine partie, si l’hôte t’accepte.' : 'Tu montes dès que l’hôte t’accepte.',
            asked: st.role === 'requested',
            closed: queueOn || st.role === 'requested' ? null : 'L’hôte a fermé les places pour le moment.',
            instant: freeSeat,
            send: async () => {
              if (!freeSeat) return st.request(pseudo);
              // quelqu'un a été plus rapide : je rejoins la file
              if (!(await st.sit(pseudo, wanted.current))) await st.request(pseudo);
            },
            cancel: st.cancelRequest,
          }
        : null,
    tools: buzzing ? (
      p.floor === me ? null : (
        <BuzzButton state={canBuzz ? 'open' : lockedList.includes(me) ? 'locked' : buzzBtn.state === 'late' ? 'late' : 'closed'} onPress={() => void pressBuzz()} />
      )
    ) : (
      <>
        {isHost && !demo && <BarButton icon="people-outline" label="Demandes et places" badge={st.requests.length} onPress={() => setDeck(true)} />}
      </>
    ),
  });

  if (ended) return <LiveEndedScreen host={follow?.pseudo} onClose={onClose} />;

  // qui est sur la scène : les candidats en course (et, au bilan, ceux qui viennent d'être éliminés)
  const lobbyIds = cands.slice(0, 4).map((c) => c.id);
  const onScene = !m ? lobbyIds : m.stage === 'roundEnd' ? [...m.players, ...m.justOut] : m.stage === 'champion' ? [] : m.players;
  const score = (id: string) => (p && (p.kind !== 'buzz' || m?.stage !== 'tiebreak') ? (p.scores[id] ?? 0) : 0);

  const tileFor = (id: string, rect: Rect, extra: Partial<React.ComponentProps<typeof Tile>> = {}) => (
    <Slot key={id} rect={rect}>
      {tileEl(id, rect.width, rect.height, extra)}
    </Slot>
  );
  function tileEl(id: string, w: number, h: number, extra: Partial<React.ComponentProps<typeof Tile>> = {}) {
    const c = candOf(id);
    return (
        <Tile
          refFn={(v) => {
            if (v) tiles.current.set(id, v);
          }}
          width={w}
          height={h}
          name={nameOf(id)}
          uid={c?.bot ? undefined : id}
          photo={c?.photo}
          track={!demo ? media.cameraOf(id === me ? 'me' : id) : null}
          mirror={id === me}
          score={score(id)}
          muted={st.muted.includes(id)}
          speaking={demo ? talker === id : media.speakers().has(id === me ? 'me' : id)}
          crown={!!reign && reign.uid === id}
          dim={!!m && m.stage === 'roundEnd' && m.justOut.includes(id)}
          onPress={id === me ? undefined : () => (tap(), setFocus(id))}
          {...extra}
        />
    );
  }

  // ── manche 1 et départages (maquette du Grand Buzz) : les candidats en haut avec leur buzzer, la question sur le mur ──
  const renderBuzz = () => {
    const ids = onScene;
    const L = layoutBuzz(screen, Math.max(ids.length, 4));
    const fr = studioFraming(width, height, { wallTop: L.wallTop });
    const b = p?.kind === 'buzz' ? p : null;
    const buzzerOf = (id: string): BuzzerState => {
      if (b?.purpose === 'main' && b.qualified.includes(id)) return 'qualified';
      if (m?.stage === 'tiebreak' && b && !b.players.includes(id)) return 'qualified';
      if (b && ((b.phase === 'answer' && b.floor === id) || (b.phase === 'reveal' && b.result?.ok && b.result.uid === id))) return 'buzzed';
      if (b && (b.phase === 'reading' || b.phase === 'answer') && lockedList.includes(id)) return 'locked';
      return 'open';
    };
    const rowTop = Math.min(fr.stageY + 8, L.playBottom - 50);
    const timerSize = 54;
    return (
      <>
        {ids.map((id, i) =>
          tileFor(id, L.tiles[i], {
            highlight: b?.phase === 'answer' && b.floor === id ? 'floor' : null,
            dim:
              (!!b && (b.phase === 'reading' || b.phase === 'answer') && lockedList.includes(id) && !(b.purpose === 'main' && b.qualified.includes(id))) ||
              (m?.stage === 'roundEnd' && m.justOut.includes(id)),
          }),
        )}
        {ids.map((id, i) => {
          const r = L.buzzers[i];
          if (!r) return null;
          // ton propre buzzer se touche pour buzzer
          const mine = id === me && amCandidate && amPlayer && playing && !!b && canBuzz;
          return (
            <View key={`bz${id}`} style={[styles.abs, { left: r.left, top: r.top, zIndex: 12 }]}>
              <Buzzer state={b ? buzzerOf(id) : 'open'} width={r.width} height={r.height} onPress={mine ? () => void pressBuzz() : undefined} />
            </View>
          );
        })}
        {!m &&
          Array.from({ length: Math.max(0, 4 - ids.length) }).map((_, i) => (
            <Pressable
              key={`e${i}`}
              // l'hôte ouvre la régie (candidats virtuels) ; un spectateur monte à cette place
              onPress={() => (isHost ? !demo && hostSeat(nthFree(st.stage, i)) : joinStage(nthFree(st.stage, i)))}
              style={[styles.empty, L.tiles[ids.length + i]]}
              accessibilityLabel="Place libre"
            >
              <Ionicons name="person-add-outline" size={22} color="rgba(243,210,122,0.6)" />
              <Text style={styles.emptyText}>Place libre</Text>
              {!isHost && queueOn && !onStageMe && <Text style={styles.emptySub}>Touche pour monter</Text>}
              {isHost && !demo && <Text style={styles.emptySub}>Touche pour choisir</Text>}
            </Pressable>
          ))}
        {b && b.q && <WallQuestion b={b} wall={fr.wall} now={clock} me={me} target={m!.rules.buzz.target} nameOf={nameOf} onChoice={answerChoice} />}
        {heardNow && (
          <View style={[styles.abs, styles.heard, { top: fr.wall.top + fr.wall.height - 22 }]} pointerEvents="none">
            <HeardBubble name={nameOf(heardNow.u)} text={heardNow.t} />
          </View>
        )}
        {m && m.stage !== 'roundIntro' && m.stage !== 'roundEnd' && m.stage !== 'champion' && (
          <View style={[styles.abs, styles.narrRow, { left: 12, right: 12, top: rowTop, zIndex: 25 }]} pointerEvents="none">
            <NarratorPill speaking={narrating && !muteAi} width={Math.min(250, width * 0.6)} />
            {b && b.q && <TimerBubble secs={b.phase === 'reveal' ? '✓' : `${buzzSecs(b, clock)}s`} size={timerSize} urgent={b.phase === 'answer' && buzzSecs(b, clock) <= 3} />}
          </View>
        )}
      </>
    );
  };

  // ── manche 2 ──
  const renderSerie = () => {
    const L = layoutSerie(screen);
    const s = p?.kind === 'serie' ? p : null;
    const ids = onScene;
    // fin de la manche : les trois vidéos, les deux finalistes, la chute de l'éliminé
    if (s && m?.stage === 'roundEnd') {
      return (
        <EliminationScene
          ids={s.order.filter((x) => ids.includes(x))}
          out={m.justOut}
          area={{ left: 10, top: f.playTop, width: width - 20, height: f.playBottom - f.playTop }}
          scoreOf={(id) => s.scores[id] ?? 0}
          nameOf={nameOf}
          renderTile={(id, w, h, extra) => tileEl(id, w, h, extra)}
        />
      );
    }
    // le choix des thèmes (et un instant après, le temps que l'animateur annonce les choix)
    const picking =
      !!s && (s.phase === 'pick' || (s.phase === 'ready' && s.turn === 0 && s.offer.length > 1 && clock - (m?.since ?? 0) < m!.rules.pace.picksShown * 1000));
    const picker = s ? seriePicker(s) : null;
    const current = s
      ? picking
        ? (picker ?? s.pickOrder[s.pickOrder.length - 1] ?? ids[0])
        : (serieCurrent(s) ?? (s.phase === 'done' ? (s.qualified[0] ?? ids[0]) : ids[0]))
      : ids[0];
    const others = ids.filter((x) => x !== current);
    const order: [string | undefined, string | undefined, string | undefined] = [others[0], current, others[1]];
    const theme = s ? serieThemeOf(s) : null;
    const themeOfTile = (id: string) => (s?.picks[id] && s.offer.length > 1 ? CATEGORY_LABEL[s.picks[id]] : null);
    return (
      <>
        {order.map((id, i) =>
          id
            ? tileFor(id, L.slots[i], {
                highlight: (i === 1 && s?.phase === 'running') || (picking && id === picker) ? 'active' : null,
                dim: i !== 1 && s?.phase === 'running',
                badge: picking ? themeOfTile(id) : null,
              })
            : null,
        )}
        {s && picking && (
          <ThemePick s={s} rect={{ left: 12, top: L.ring.top, width: width - 24 }} now={clock} me={me} nameOf={nameOf} onPick={pickTheme} />
        )}
        {s && !picking && (
          <>
            <TimerRing rect={L.ring} left={serieLeft(s, clock)} total={s.seconds * 1000} />
            <SeriesRow s={s} rect={L.series} />
            <SerieQuestion s={s} theme={theme ? CATEGORY_LABEL[theme] : '…'} top={L.theme.top} rect={L.question} nameOf={nameOf} />
          </>
        )}
      </>
    );
  };

  // ── manche 3 (maquette du Face-à-face) ──
  const renderDuel = () => {
    const L = layoutDuel(screen);
    const d = p?.kind === 'duel' ? p : null;
    const ids = (d ? d.players : onScene).slice(0, 2);
    const reading = !!d && (d.phase === 'clue' || d.phase === 'answer' || d.phase === 'handover');
    // bonne réponse : le score ne change qu'une fois la case arrivée sur lui
    const won = d?.phase === 'reveal' && d.result?.ok && d.move?.kind === 'win' ? d.move : null;
    const flying = !!won && hostNow - won.at < 1100;
    const shownScore = (id: string) => (d ? (d.scores[id] ?? 0) - (flying && won?.to === id ? (d.result?.points ?? 0) : 0) : score(id));
    const handNow = !d ? null : d.phase === 'answer' ? d.floor : reading ? d.hand : null;
    const iPlay = amCandidate && !!d && d.players.includes(me);
    const myHand = !!d && d.phase === 'clue' && d.hand === me && !d.blocked.includes(me) && canBuzz;
    const handText = !d
      ? ' '
      : d.phase === 'choose'
        ? `${nameOf(d.chooser)} choisit la main`
        : d.phase === 'top'
          ? `Main à ${nameOf(d.starter)}`
          : d.phase === 'answer'
            ? `${nameOf(d.floor)} répond…`
            : d.phase === 'reveal' || d.phase === 'done'
              ? d.result?.ok
                ? `Bravo ${nameOf(d.result.uid)} !`
                : 'Personne n’a trouvé'
              : iPlay
                ? d.blocked.includes(me)
                  ? 'Bloqué pour cette définition'
                  : handNow === me
                    ? 'À toi de jouer !'
                    : 'Main à l’adversaire'
                : `Main à ${nameOf(handNow)}`;
    const winSide = won ? (d!.players.indexOf(won.to) === 1 ? 1 : 0) : 0;
    return (
      <>
        {ids.map((id, i) =>
          tileFor(id, L.tiles[i], {
            frame: 'gold',
            score: shownScore(id),
            highlight: d?.phase === 'answer' && d.floor === id ? 'floor' : handNow === id ? 'hand' : null,
            badge: d?.phase === 'answer' && d.floor === id ? 'BUZZ !' : null,
            note: d && reading && d.blocked.includes(id) ? 'Bloqué pour cette définition' : null,
          }),
        )}
        {d && <ZoneCases d={d} rules={m!.rules.duel} tiles={L.tiles} area={L.cases} now={clock} />}
        {won && d?.result?.points && (
          <ScorePop
            key={won.at}
            x={L.tiles[winSide].left + L.tiles[winSide].width / 2}
            y={L.tiles[winSide].top + L.tiles[winSide].height - 20}
            points={d.result.points}
            at={won.at}
          />
        )}
        {d && <DefinitionBox d={d} rules={m!.rules.duel} rect={L.panel} now={clock} me={amCandidate ? me : ''} nameOf={nameOf} onChoose={chooseHand} />}
        {iPlay ? (
          <>
            <HandBar rect={L.hand} text={handText} lit={myHand} />
            <DuelBuzz rect={L.buzz} active={myHand} onPress={() => void pressBuzz()} />
          </>
        ) : (
          d && <HandBar rect={L.handWide} text={handText} lit={false} />
        )}
      </>
    );
  };

  // ── ce que je dois faire (réponse tapée) ──
  const typedOnly = isHost ? hostPlays : !!remote?.hostPlays;
  const myTurnText =
    amCandidate &&
    !!p &&
    playing &&
    ((p.kind === 'serie' && p.phase === 'running' && serieCurrent(p) === me) ||
      (p.kind === 'buzz' && p.phase === 'answer' && p.floor === me && p.q?.kind === 'oral') ||
      (p.kind === 'duel' && p.phase === 'answer' && p.floor === me));
  // l'hôte arbitre les réponses orales (en attendant la reconnaissance vocale de l'étape 4)
  // (pas quand l'hôte joue : il verrait les réponses ; les réponses sont alors tapées et vérifiées par l'app)
  const hostJudges =
    isHost &&
    !demo &&
    !hostPlays &&
    !!p &&
    playing &&
    ((p.kind === 'serie' && p.phase === 'running') ||
      (p.kind === 'buzz' && p.phase === 'answer' && p.q?.kind === 'oral') ||
      (p.kind === 'duel' && p.phase === 'answer'));
  const expected = (() => {
    if (!hostJudges || !p) return null;
    if (p.kind === 'serie') return p.q ? g.content.questionById(p.q.id)?.answer : null;
    if (p.kind === 'buzz') return p.q ? g.content.questionById(p.q.id)?.answer : null;
    return p.def ? g.content.definitionById(p.def.id)?.answer : null;
  })();
  // pas de sous-titre du narrateur (« Yves : … ») : sa voix suffit (décision de Madina)

  return (
    <View style={styles.root}>
      {aiStage ? (
        <CameraFeed trackRef={aiStage} style={StyleSheet.absoluteFill} />
      ) : (
        <StudioBackdrop flash={flash} floorY={f.playBottom - boxHeight(boxW)} wallTop={view === 'buzz' ? layoutBuzz(screen, 4).wallTop : undefined} tone={view} />
      )}
      {/* toucher le décor envoie un cœur. Surtout pas de zIndex : cette couche doit rester DERRIÈRE la scène,
          sinon elle prend les touches des thèmes (Série d'Or) et de « Prendre la main » (Face-à-face) */}
      <Pressable
        style={[styles.abs, { left: 0, top: f.playTop, width, height: Math.max(0, f.playBottom - f.playTop - 10) }]}
        onPress={() => (setHearts((n) => n + 1), dock.liked())}
      />


      {/* ── en haut : logo, titre, LIVE, menu ── */}
      <View style={[styles.top, { top: insets.top - 6 }]} pointerEvents="box-none">
        <Image source={LOGO} style={styles.zembo} contentFit="contain" accessibilityLabel="Zembo" />
        <View style={styles.titleBlock} pointerEvents="none">
          <MaterialCommunityIcons name="crown" size={24} color={GOLD} style={styles.titleCrown} />
          <View style={styles.titleRow}>
            <Laurel />
            <View style={{ alignItems: 'center' }}>
              <Text style={styles.logoSmall}>Le Défi des</Text>
              <Text style={styles.logo}>Champions</Text>
            </View>
            <Laurel flip />
          </View>
        </View>
        <View style={styles.topRight}>
          <View style={[styles.liveBadge, demo && { backgroundColor: '#5B5BD6' }]}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>{demo ? 'DÉMO' : 'LIVE'}</Text>
          </View>
          {!demo && (
            <View style={styles.viewersPill}>
              <Ionicons name="eye-outline" size={12} color="#fff" />
              <Text style={styles.viewers}>{viewers.toLocaleString('fr-FR')}</Text>
            </View>
          )}
          <Pressable
            onPress={() =>
              isHost
                ? setDeck(true)
                : dock.openMore()
            }
            hitSlop={8}
            style={styles.more}
            accessibilityLabel={isHost ? 'Régie' : 'Menu'}
          >
            <Ionicons name="ellipsis-horizontal" size={16} color="#fff" />
            {isHost && st.requests.length > 0 && (
              <View style={styles.dot}>
                <Text style={styles.dotText}>{st.requests.length}</Text>
              </View>
            )}
          </Pressable>
        </View>
      </View>

      {/* ── barre de manche ── */}
      {m && m.stage !== 'champion' && (
        <RoundBar
          rect={f.roundBar}
          round={m.round}
          tiebreak={m.stage === 'tiebreak'}
          sub={m.round === 1 && m.stage !== 'tiebreak' ? `Objectif ${m.rules.buzz.target} ${m.rules.buzz.target > 1 ? 'points' : 'point'}` : undefined}
        />
      )}

      {/* ── la scène de la manche ── */}
      {view === 'buzz' ? renderBuzz() : view === 'serie' ? renderSerie() : renderDuel()}

      {/* ── avant la partie ── */}
      {!m && (
        <Lobby
          inWall
          rect={lobbyRect}
          title={
            startsIn(isHost ? autoAt : (remote?.startsAt ?? 0)) > 0
              ? `La partie commence dans ${startsIn(isHost ? autoAt : (remote?.startsAt ?? 0))}…`
              : isHost
                ? demo
                  ? 'Prêt pour la démo ?'
                  : `${cands.length}/4 joueurs sur scène`
                : 'L’émission va commencer'
          }
          text={
            isHost
              ? demo
                ? 'Tu joues contre 3 candidats virtuels. Trois manches : Le Grand Buzz, La Série d’Or, Le Face-à-face.'
                : `La partie commence dès que les 4 places sont prises${
                    reign ? ` (le champion ${nameOf(reign.uid)} garde la sienne)` : ''
                  }. ${seatsOpen ? 'Les spectateurs peuvent monter.' : 'Places fermées aux spectateurs.'} Il manque du monde ? Touche une place libre : invite un ami ou ajoute un candidat virtuel.`
              : queueOn
                ? 'Touche une place libre pour monter sur scène et jouer.'
                : 'L’hôte choisit les joueurs.'
          }
          action={!isHost ? undefined : demo || cands.length >= 4 ? 'Lancer la partie' : `Encore ${4 - cands.length} joueur${cands.length < 3 ? 's' : ''}`}
          onAction={startGame}
          secondary={isHost && !demo ? `Régie${st.requests.length ? ` (${st.requests.length})` : ''}` : undefined}
          onSecondary={() => setDeck(true)}
        />
      )}

      {/* ── annonces ── */}
      {m?.stage === 'roundIntro' && <RoundIntro round={m.round} rules={m.rules} players={m.players} nameOf={nameOf} />}
      {m?.stage === 'roundEnd' && !(m.round === 2 && p?.kind === 'serie') && <RoundEndPanel m={m} nameOf={nameOf} />}
      {m?.stage === 'champion' && <ChampionOverlay m={m} nameOf={nameOf} isHost={isHost} onNew={newGame} onEnd={leave} />}
      {m?.paused && (
        <View style={styles.paused} pointerEvents="none">
          <Ionicons name="pause-circle" size={54} color={GOLD} />
          <Text style={styles.pausedText}>Pause</Text>
        </View>
      )}

      {/* ── ce que le joueur vient de dire (Série d'Or, Face-à-face) ── */}
      {heardNow && view !== 'buzz' && (
        <View style={[styles.abs, styles.heard, { bottom: f.chatBottom + f.chatH + 8 }]} pointerEvents="none">
          <HeardBubble name={nameOf(heardNow.u)} text={heardNow.t} />
        </View>
      )}

      {/* ── répondre (tapé) ou juger (hôte) : au-dessus des commentaires, ou du clavier ── */}
      {(myTurnText || hostJudges) && (
        <View style={[styles.actionZone, { bottom: kb ? kb + 8 : f.chatBottom + 4 }]}>
          {myTurnText ? (
            <View style={styles.answerBox}>
              <Text style={styles.answerTitle}>{p?.kind === 'serie' ? 'Réponds vite !' : demo || typedOnly || myVoice.value !== 'yes' ? 'Tape ta réponse' : 'Réponds à voix haute (ou tape-la)'}</Text>
              <View style={styles.answerRow}>
                <TextInput
                  value={myAnswer}
                  onChangeText={(t) => {
                    setMyAnswer(t);
                    if (t) startTyping();
                  }}
                  autoFocus
                  placeholder="Ta réponse…"
                  placeholderTextColor="rgba(255,255,255,0.45)"
                  style={styles.answerInput}
                  returnKeyType="send"
                  blurOnSubmit={false}
                  onSubmitEditing={() => {
                    answerText(myAnswer);
                    setMyAnswer('');
                  }}
                />
                <Pressable
                  onPress={() => {
                    answerText(myAnswer);
                    setMyAnswer('');
                  }}
                  style={styles.answerSend}
                >
                  <Ionicons name="send" size={16} color="#1D1405" />
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.judge}>
              <Text style={styles.judgeTitle}>{nameOf(talker)} répond…</Text>
              <Text style={styles.judgeAnswer}>
                Réponse : <Text style={{ color: GOLD }}>{expected ?? '—'}</Text>
              </Text>
              {g.pending && <Text style={styles.judgeAlso}>Réponse donnée : « {g.pending.text} »</Text>}
              <View style={styles.judgeRow}>
                <Pressable onPress={() => g.judge(false)} style={[styles.judgeBtn, { backgroundColor: 'rgba(240,80,80,0.9)' }]}>
                  <Ionicons name="close" size={20} color="#fff" />
                  <Text style={styles.judgeBtnText}>Mauvaise</Text>
                </Pressable>
                <Pressable onPress={() => g.judge(true)} style={[styles.judgeBtn, { backgroundColor: '#2BB673' }]}>
                  <Ionicons name="checkmark" size={20} color="#fff" />
                  <Text style={styles.judgeBtnText}>Bonne</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      )}

      {/* ── commentaires ── */}
      <View style={[styles.chat, { bottom: f.chatBottom, height: f.chatH, width: width - 96 }]} pointerEvents="box-none">
        {chatHidden ? (
          <Text style={styles.chatHidden}>💬 Commentaires masqués pendant la définition</Text>
        ) : (
          <>
            {dock.mod.notice}
            <View style={{ flexShrink: 1, overflow: 'hidden', justifyContent: 'flex-end' }}>
              <LiveChat msgs={msgs} max={4} {...dock.chat} style={{ width: '100%', paddingHorizontal: 0, paddingLeft: 0, marginBottom: 0 }} />
            </View>
          </>
        )}
      </View>
      <Hearts beat={hearts} style={{ right: 18, bottom: insets.bottom + 70 }} />

      {/* ── barre du bas, commune à tous les lives ── */}
      <View style={[styles.bar, { bottom: kb ? kb - insets.bottom + 8 : 0 }]}>{dock.bar}</View>

      <GameThrowLayer events={throws.events} tileOf={(uid) => tiles.current.get(uid)} />
      <PlayerSheet
        player={focus ? { name: nameOf(focus), photo: candOf(focus)?.photo, uid: candOf(focus)?.bot ? undefined : focus } : null}
        stats={focus && m ? [`${score(focus)} ${score(focus) > 1 ? 'points' : 'point'} dans cette manche`, 'Sur scène en direct'] : ['Sur scène en direct']}
        about="Candidat du Défi des Champions"
        onClose={() => setFocus(null)}
        canGift={gifts && !demo}
        onThrow={focus && gifts ? (kind) => throws.throwAt(focus, kind) : undefined}
        onApplaud={() => [0, 1, 2, 3, 4].forEach((k) => setTimeout(() => dock.fly('👏'), k * 110))}
        onOpenProfile={(uid, name) => setProfileOf({ uid, pseudo: name, name })}
      />
      <UserProfile target={profileOf} onClose={() => setProfileOf(null)} overLive />
      {dock.layer}
      <GuestPrepare
        open={guest.open && !ended}
        title="Ta place est prête"
        host={follow?.pseudo ?? 'L’hôte'}
        name={pseudo}
        cam={guest.cam}
        mic={seatMic}
        onCam={() => guest.setCam((v) => !v)}
        onMic={() => setSeatMic((v) => !v)}
        onGo={guest.go}
        onLeave={() => {
          guest.refuse();
          st.leave().catch(() => {});
        }}
      />
      {/* avant la première réponse à voix haute : l'accord de la personne */}
      <VoiceConsent open={!demo && !ghost && onStageMe && !ended && myVoice.value === null && (isHost || guest.ready)} onChoose={myVoice.choose} />
      {isHost && (
        <Deck
          open={deck}
          onClose={() => setDeck(false)}
          demo={demo}
          m={m}
          names={nameOf}
          requests={st.requests}
          stage={st.stage.filter(Boolean) as string[]}
          muted={st.muted}
          seatsFree={st.stage.filter((x) => !x || (!m && virtual(x))).length}
          hostMuted={hostMuted}
          hostMic={hostMic}
          onAccept={(uid, ps) => void st.accept(uid, ps, { instead: !m && !botOf(uid) && !st.stage.includes('') ? st.stage.find(virtual) : undefined })}
          onDecline={(uid) => void st.decline(uid)}
          onMute={(uid) => void st.toggleMute(uid)}
          onKick={(uid) => void st.remove(uid)}
          bots={DEMO_BOTS}
          onStart={startGame}
          onPause={() => g.pause(!m?.paused)}
          onCancelQ={g.cancel}
          onEndGame={endGame}
          onNewGame={newGame}
          onMuteHost={() => {
            if (!hostMuted && liveRoom) media.sendData(HOST_TOPIC, { type: 'stop' }, true);
            setHostMuted((x) => !x);
          }}
          onHostMic={() => setHostMic((x) => !x)}
          comments={commentsMode}
          onComments={setCommentsMode}
          gifts={giftsOn}
          onGifts={setGiftsOn}
          seatsOpen={seatsOpen}
          onSeatsOpen={setSeatsOpen}
          hideFinal={hideFinal}
          onHideFinal={setHideFinal}
          onEndLive={leave}
        />
      )}
    </View>
  );
}

// ── morceaux de l'écran ──

/** L'indice de la n-ième place libre (les places libres sont affichées après les candidats) */
const nthFree = (stage: string[], n: number) => {
  const free = stage.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
  return free[n] ?? free[0];
};

/** Une place sur la scène : quand la disposition change (nouvelle manche), la vignette glisse vers sa nouvelle place */
function Slot({ rect, children }: { rect: Rect; children: React.ReactNode }) {
  const x = useRef(new Animated.Value(rect.left)).current;
  const y = useRef(new Animated.Value(rect.top)).current;
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 450, useNativeDriver: false }).start();
  }, [fade]);
  useEffect(() => {
    Animated.parallel([
      Animated.timing(x, { toValue: rect.left, duration: 550, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
      Animated.timing(y, { toValue: rect.top, duration: 550, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
    ]).start();
  }, [rect.left, rect.top, x, y]);
  return (
    <Animated.View style={{ position: 'absolute', left: x, top: y, width: rect.width, height: rect.height, opacity: fade, zIndex: 15 }}>
      {children}
    </Animated.View>
  );
}

/** Une branche de laurier dorée, de part et d'autre du titre */
function Laurel({ flip }: { flip?: boolean }) {
  return (
    <View style={[styles.laurel, flip && { transform: [{ scaleX: -1 }] }]}>
      {[0, 1, 2, 3, 4].map((i) => {
        const t = i / 4;
        return (
          <MaterialCommunityIcons
            key={i}
            name="leaf"
            size={11}
            color={GOLD}
            style={{ position: 'absolute', left: 1 + 7 * Math.sin(t * Math.PI * 0.9), top: 2 + t * 36, transform: [{ rotate: `${-80 + t * 70}deg` }] }}
          />
        );
      })}
    </View>
  );
}

/** Les cœurs qui montent au-dessus du cadeau : un nouveau cœur à chaque changement de `beat` */
function Hearts({ beat, style }: { beat: number; style: StyleProp<ViewStyle> }) {
  const [list, setList] = useState<{ id: number; v: Animated.Value; x: number; s: number }[]>([]);
  useEffect(() => {
    if (!beat) return;
    const h = { id: Date.now() + Math.random(), v: new Animated.Value(0), x: Math.random() * 30 - 15, s: 26 + Math.random() * 14 };
    setList((l) => [...l.slice(-6), h]);
    Animated.timing(h.v, { toValue: 1, duration: 2600, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() =>
      setList((l) => l.filter((x) => x.id !== h.id)),
    );
  }, [beat]);
  return (
    <View style={[styles.hearts, style]} pointerEvents="none">
      {list.map((h) => (
        <Animated.View
          key={h.id}
          style={{
            position: 'absolute',
            bottom: 0,
            left: 20 + h.x,
            opacity: h.v.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateY: h.v.interpolate({ inputRange: [0, 1], outputRange: [0, -170] }) },
              { translateX: h.v.interpolate({ inputRange: [0, 0.33, 0.66, 1], outputRange: [0, 10, -8, 6] }) },
              { scale: h.v.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.4, 1, 0.9] }) },
            ],
          }}
        >
          <Ionicons name="heart" size={h.s} color="#FF2D55" />
        </Animated.View>
      ))}
    </View>
  );
}

/** Hauteur du clavier quand il est ouvert (0 sinon) */
function useKeyboardHeight() {
  const [h, setH] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setH(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setH(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return h;
}

function BuzzButton({ state, onPress }: { state: 'open' | 'closed' | 'locked' | 'late'; onPress: () => void }) {
  const beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (state !== 'open') return void beat.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(beat, { toValue: 1, duration: 520, useNativeDriver: true }),
        Animated.timing(beat, { toValue: 0, duration: 520, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [state, beat]);
  const on = state === 'open';
  const label = state === 'locked' ? 'Bloqué' : state === 'late' ? 'Trop tard' : 'BUZZ';
  return (
    <Animated.View style={[styles.buzzWrap, { transform: [{ scale: beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }] }]}>
      <Pressable onPress={onPress} disabled={!on} accessibilityLabel="Buzzer">
        <LinearGradient colors={on ? ['#FFE9A3', '#F3C246', '#B8862B'] : ['#4A4A58', '#2C2C36']} style={styles.buzz}>
          <Ionicons name="flash" size={26} color={on ? '#1D1405' : 'rgba(255,255,255,0.6)'} />
          <Text style={[styles.buzzText, !on && { color: 'rgba(255,255,255,0.7)', fontSize: 13 }]}>{label}</Text>
        </LinearGradient>
      </Pressable>
    </Animated.View>
  );
}

/** La régie de l'hôte : un tiroir à droite, sans quitter le live */
function Deck(p: {
  open: boolean;
  onClose: () => void;
  demo: boolean;
  m: Match | null;
  names: (id: string) => string;
  requests: { uid: string; pseudo: string; at: number }[];
  stage: string[];
  muted: string[];
  seatsFree: number;
  hostMuted: boolean;
  hostMic: boolean;
  onAccept: (uid: string, pseudo: string) => void;
  onDecline: (uid: string) => void;
  onMute: (uid: string) => void;
  onKick: (uid: string) => void;
  /** candidats virtuels que l'hôte peut faire monter pour tester */
  bots: GameBot[];
  onStart: () => void;
  onPause: () => void;
  onCancelQ: () => void;
  onEndGame: () => void;
  onNewGame: () => void;
  onMuteHost: () => void;
  onHostMic: () => void;
  /** réglages du live, changeables à tout moment */
  comments: CommentsMode;
  onComments: (c: CommentsMode) => void;
  gifts: boolean;
  onGifts: (on: boolean) => void;
  seatsOpen: boolean;
  onSeatsOpen: (on: boolean) => void;
  hideFinal: boolean;
  onHideFinal: (on: boolean) => void;
  onEndLive: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const m = p.m;
  const act = (fn: () => void) => () => {
    fn();
    p.onClose();
  };
  const reqs = [...p.requests].sort((a, b) => a.at - b.at);
  const playing = !!m && (m.stage === 'play' || m.stage === 'tiebreak');
  const pl = m?.play;
  const scores = pl ? Object.entries(pl.scores).sort((a, b) => b[1] - a[1]) : [];
  return (
    <Modal visible={p.open} transparent animationType="fade" onRequestClose={p.onClose}>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} onPress={p.onClose} />
        <View style={[styles.deck, { width: Math.min(380, width * 0.86), paddingTop: insets.top + 10, paddingBottom: insets.bottom + 10 }]}>
          <View style={styles.deckHead}>
            <Text style={styles.deckTitle}>Régie</Text>
            <Pressable onPress={p.onClose} hitSlop={10} style={styles.round}>
              <Ionicons name="close" size={20} color="#fff" />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
            <Text style={styles.deckSection}>ÉMISSION</Text>
            {!m && <DeckRow icon="play" text="Lancer la partie" onPress={act(p.onStart)} />}
            {m && m.stage !== 'champion' && (
              <DeckRow icon={m.paused ? 'play' : 'pause'} text={m.paused ? 'Reprendre' : 'Mettre en pause'} onPress={act(p.onPause)} />
            )}
            {playing && pl?.kind !== 'serie' && <DeckRow icon="close-circle-outline" text="Annuler la question (incident)" onPress={act(p.onCancelQ)} />}
            {m && m.stage !== 'champion' && <DeckRow icon="flag-outline" text="Terminer la partie" onPress={act(p.onEndGame)} />}
            {m && <DeckRow icon="refresh" text="Nouvelle partie" onPress={act(p.onNewGame)} />}

            <Text style={styles.deckSection}>ANIMATEUR IA</Text>
            <DeckRow
              icon={p.hostMuted ? 'volume-high' : 'volume-mute'}
              text={p.hostMuted ? 'Rendre la parole à l’animateur' : 'Couper l’animateur'}
              onPress={p.onMuteHost}
            />
            {!p.demo && (
              <DeckRow icon={p.hostMic ? 'mic-off' : 'mic'} text={p.hostMic ? 'Couper mon micro' : 'Allumer mon micro (intervenir)'} onPress={p.onHostMic} />
            )}

            {scores.length > 0 && (
              <>
                <Text style={styles.deckSection}>SCORES · MANCHE {m?.round}</Text>
                {scores.map(([id, s], i) => (
                  <View key={id} style={styles.rankRow}>
                    <Text style={styles.rankN}>{i + 1}</Text>
                    <Text style={styles.rankName}>{p.names(id)}</Text>
                    <Text style={styles.rankPts}>{s} {s > 1 ? 'pts' : 'pt'}</Text>
                  </View>
                ))}
              </>
            )}

            {!p.demo && (
              <>
                <Text style={styles.deckSection}>CANDIDATS SUR SCÈNE</Text>
                {p.stage.length === 0 && <Text style={styles.deckEmpty}>Personne pour l’instant.</Text>}
                {p.stage.map((uid) => (
                  <View key={uid} style={styles.person}>
                    {botOf(uid) ? (
                      <Image source={botOf(uid)!.photo} style={styles.botPhoto} contentFit="cover" />
                    ) : (
                      <Avatar uid={uid} name={p.names(uid)} size={36} />
                    )}
                    <Text style={styles.personName} numberOfLines={1}>
                      {p.names(uid)}
                    </Text>
                    <Pressable onPress={() => p.onMute(uid)} style={styles.small}>
                      <Ionicons name={p.muted.includes(uid) ? 'mic-off' : 'mic'} size={16} color={p.muted.includes(uid) ? '#F7A49B' : '#fff'} />
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        Alert.alert(`Exclure ${p.names(uid)} ?`, 'Il redescend parmi les spectateurs.', [
                          { text: 'Annuler', style: 'cancel' },
                          { text: 'Exclure', style: 'destructive', onPress: () => p.onKick(uid) },
                        ])
                      }
                      style={styles.small}
                    >
                      <Ionicons name="exit-outline" size={16} color="#F7A49B" />
                    </Pressable>
                  </View>
                ))}

                <Text style={styles.deckSection}>CANDIDATS VIRTUELS (TEST)</Text>
                <Text style={styles.deckEmpty}>Ils jouent tout seuls, depuis ton téléphone. Fais-les monter pour tester la partie.</Text>
                {p.bots.map((b) => {
                  const up = p.stage.includes(b.id);
                  return (
                    <View key={b.id} style={styles.person}>
                      <Image source={b.photo} style={styles.botPhoto} contentFit="cover" />
                      <Text style={styles.personName} numberOfLines={1}>
                        {b.name}
                      </Text>
                      {up ? (
                        <Pressable onPress={() => p.onKick(b.id)} style={[styles.accept, styles.down]}>
                          <Text style={[styles.acceptText, { color: '#fff' }]}>Descendre</Text>
                        </Pressable>
                      ) : (
                        <Pressable
                          onPress={() => p.onAccept(b.id, b.name)}
                          disabled={p.seatsFree === 0}
                          style={[styles.accept, p.seatsFree === 0 && { opacity: 0.4 }]}
                        >
                          <Text style={styles.acceptText}>Monter</Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })}

                <Text style={styles.deckSection}>DEMANDES POUR MONTER ({reqs.length})</Text>
                {reqs.length === 0 && <Text style={styles.deckEmpty}>Aucune demande. Partage ton live pour attirer des candidats !</Text>}
                {reqs.map((r) => (
                  <AskRow key={r.uid} uid={r.uid} name={r.pseudo || 'Invité'} at={r.at} what="veut jouer" off={p.seatsFree === 0} onAccept={() => p.onAccept(r.uid, r.pseudo)} onDecline={() => p.onDecline(r.uid)} />
                ))}
              </>
            )}

            {!p.demo && (
              <>
                <Text style={styles.deckSection}>COMMENTAIRES</Text>
                <View style={styles.chipsRow}>
                  {(
                    [
                      ['all', 'Tout le monde'],
                      ['followers', 'Mes abonnés'],
                      ['none', 'Aucun'],
                    ] as [CommentsMode, string][]
                  ).map(([id, label]) => (
                    <Pressable key={id} onPress={() => p.onComments(id)} style={[styles.chipSm, p.comments === id && styles.chipSmOn]}>
                      <Text style={[styles.chipSmText, p.comments === id && { color: '#1D1405' }]}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
                <DeckSwitch label={STORE ? 'Roses et lancers' : 'Cadeaux et réactions'} value={p.gifts} onChange={p.onGifts} />
                <DeckSwitch label="Permettre à d’autres utilisateurs de monter" value={p.seatsOpen} onChange={p.onSeatsOpen} />
                <DeckSwitch label="Face-à-face : masquer les commentaires aux finalistes pendant les définitions" value={p.hideFinal} onChange={p.onHideFinal} />
              </>
            )}

            <Text style={styles.deckSection}>LIVE</Text>
            <DeckRow icon="power" text={p.demo ? 'Quitter la démo' : 'Fermer le live'} danger onPress={act(p.onEndLive)} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function DeckSwitch({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.deckRow}>
      <Text style={[styles.deckRowText, { flex: 1 }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: GOLD, false: 'rgba(255,255,255,0.2)' }} thumbColor="#fff" />
    </View>
  );
}

function DeckRow({ icon, text, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; text: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.deckRow, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={20} color={danger ? '#F7A49B' : GOLD} />
      <Text style={[styles.deckRowText, danger && { color: '#F7A49B' }]}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#05061A' },
  abs: { position: 'absolute' },
  narrRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heard: { left: 16, right: 16, alignItems: 'center', zIndex: 60 },
  top: { position: 'absolute', left: 0, right: 0, height: 72, zIndex: 20 },
  zembo: { position: 'absolute', left: 8, top: 18, width: 84, height: 26 },
  titleBlock: { position: 'absolute', left: 0, right: 0, top: -4, alignItems: 'center' },
  titleCrown: { marginBottom: -6, textShadowColor: 'rgba(243,210,122,0.8)', textShadowRadius: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  laurel: { width: 16, height: 48 },
  logoSmall: {
    color: '#fff',
    fontSize: 13.5,
    fontWeight: '800',
    fontStyle: 'italic',
    marginBottom: -6,
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowRadius: 4,
  },
  logo: {
    color: GOLD,
    fontSize: 25,
    fontWeight: '900',
    fontStyle: 'italic',
    textShadowColor: 'rgba(243,210,122,0.7)',
    textShadowRadius: 12,
    textShadowOffset: { width: 0, height: 0 },
  },
  topRight: { position: 'absolute', right: 8, top: 14, flexDirection: 'row', alignItems: 'center', gap: 4 },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, height: 24, borderRadius: 12, backgroundColor: '#FF2D55' },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' },
  liveText: { color: '#fff', fontSize: 11.5, fontWeight: '900' },
  viewersPill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.45)' },
  viewers: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  more: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  dot: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: '#FF2D55',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  dotText: { color: '#fff', fontSize: 10, fontWeight: '900' },
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  empty: {
    position: 'absolute',
    borderRadius: 16,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(243,210,122,0.7)',
    backgroundColor: 'rgba(17,20,58,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    zIndex: 15,
  },
  emptyText: { color: 'rgba(243,210,122,0.7)', fontSize: 11, fontWeight: '800' },
  emptySub: { color: 'rgba(255,255,255,0.55)', fontSize: 9.5, fontWeight: '700', marginTop: 1, textAlign: 'center' },
  chatHidden: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, fontWeight: '800', fontStyle: 'italic' },
  chatClosed: { flex: 1, color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '700' },
  actionZone: { position: 'absolute', left: 12, right: 12, zIndex: 45 },
  answerBox: { padding: 12, borderRadius: 18, backgroundColor: '#06071C', borderWidth: 1.5, borderColor: GOLD },
  answerTitle: { color: GOLD, fontSize: 14, fontWeight: '900', marginBottom: 8 },
  answerRow: { flexDirection: 'row', gap: 8 },
  answerInput: { flex: 1, height: 44, borderRadius: 22, paddingHorizontal: 14, color: '#fff', fontSize: 16, backgroundColor: 'rgba(255,255,255,0.1)' },
  answerSend: { width: 44, height: 44, borderRadius: 22, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  judge: { padding: 12, borderRadius: 18, backgroundColor: 'rgba(5,6,26,0.95)', borderWidth: 1.5, borderColor: GOLD },
  judgeTitle: { color: '#fff', fontSize: 15, fontWeight: '900' },
  judgeAnswer: { color: '#fff', fontSize: 14, fontWeight: '700', marginTop: 4 },
  judgeAlso: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  judgeRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  judgeBtn: { flex: 1, height: 46, borderRadius: 23, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  judgeBtnText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  chat: { position: 'absolute', left: 12, gap: 4, zIndex: 10, justifyContent: 'flex-end' },
  chatRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chatLine: {
    flex: 1,
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowRadius: 4,
    textShadowOffset: { width: 0, height: 1 },
  },
  chatWho: { color: GOLD, fontWeight: '900' },
  hearts: { position: 'absolute', width: 60, height: 190, zIndex: 34 },
  bar: { position: 'absolute', left: 0, right: 0, paddingTop: 8, zIndex: 35 },
  barBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.45)',
  },
  input: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    borderRadius: 22,
    paddingLeft: 16,
    paddingRight: 10,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.45)',
  },
  inputText: { flex: 1, color: '#fff', fontSize: 14.5 },
  send: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  joinBtn: { height: 42, paddingHorizontal: 12, borderRadius: 21, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  joinText: { color: '#1D1405', fontSize: 13, fontWeight: '900' },
  gift: { width: 62, height: 62, marginTop: -10 },
  giftIn: {
    flex: 1,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: GOLD,
    shadowColor: GOLD,
    shadowOpacity: 0.9,
    shadowRadius: 12,
  },
  buzzWrap: { marginTop: -22 },
  buzz: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: 'rgba(255,243,196,0.9)',
    shadowColor: GOLD,
    shadowOpacity: 0.9,
    shadowRadius: 16,
  },
  buzzText: { color: '#1D1405', fontSize: 20, fontWeight: '900', letterSpacing: 1 },
  paused: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 55,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  pausedText: { color: GOLD, fontSize: 24, fontWeight: '900', marginTop: 6 },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  rankN: { width: 22, color: GOLD, fontSize: 15, fontWeight: '900', textAlign: 'center' },
  rankName: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
  rankPts: { color: GOLD, fontSize: 14, fontWeight: '900' },
  deck: { backgroundColor: '#0B0E2E', borderLeftWidth: 1, borderColor: 'rgba(243,210,122,0.35)', paddingHorizontal: 14 },
  deckHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  deckTitle: { color: '#fff', fontSize: 22, fontWeight: '900' },
  deckSection: { color: GOLD, fontSize: 12, fontWeight: '900', letterSpacing: 1.2, marginTop: 18, marginBottom: 6 },
  deckRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  deckRowText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  deckEmpty: { color: colors.textDim, fontSize: 13 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4, marginBottom: 4 },
  chipSm: { paddingHorizontal: 12, height: 32, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(243,210,122,0.4)', justifyContent: 'center' },
  chipSmOn: { backgroundColor: GOLD, borderColor: GOLD },
  chipSmText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  personName: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '800' },
  order: { width: 18, color: GOLD, fontWeight: '900', textAlign: 'center' },
  small: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  accept: { height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  acceptText: { color: '#1D1405', fontSize: 13, fontWeight: '900' },
  down: { backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  botPhoto: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderColor: GOLD },
});
