import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Alert, AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { addCameraListener, addScreenListener, floatAvailable, lookAvailable, screenShareAvailable, showScreenPicker } from '../../modules/zembo-face';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { auth } from '../lib/firebase';
import { useKeyboardOpen } from '../lib/keyboard';
import { Avatar } from '../lib/profiles';
import { silenceRow, useMessageMenu, useSafety } from '../lib/safety';
import { useSession } from '../lib/session';
import { AwayBadge } from '../games/presence';
import { FILTERS } from '../post/edit';
import { setFollow, useFollows } from '../post/social';
import { UserProfile, type ProfileTarget } from '../post/UserProfile';
import { ChatInput, LiveBadge, LiveChat, LiveSlide, OptionRow, Pill, Sheet, TINTS, Toast, liveStyles as L, tap, useFloaters, useToast, type LiveMsg } from '../talk/LiveKit';
import { useTalkAbsences } from '../talk/TalkExtras';
import { useChatAccess } from './chatAccess';
import { InviteSheet } from './InviteSheet';
import { LiveEndedScreen } from './LiveEnded';
import { LiveReport, type LiveOver } from './LiveReport';
import { LiveShareSheet } from './LiveShareSheet';
import { AUDIO_SEATS, AudioStage } from './AudioStage';
import { duoAct, duoError, useDuoAsks, useDuoRepair } from './duo';
import { DuoAskSheet, DuoInviteSheet } from './DuoSheets';
import { DuoStage, type DuoSide } from './DuoStage';
import { GiftDrawer } from './GiftDrawer';
import { LiveCountdown } from './LiveCountdown';
import { GuestHead, type LivePerson } from './GuestCard';
import { GuestPrepare } from './GuestPrepare';
import {
  ASK_TOPIC,
  floorAction,
  guestActions,
  makeAskLimit,
  mayPublish,
  raisedHands,
  readAsk,
  readReply,
  REPLY_TOPIC,
  type AskWhat,
  type GuestAction,
  type RaisedHand,
} from './guestAsk';
import { useHostCalls, useMyCall } from './calls';
import { CallSheet } from './CallSheet';
import { openCommentsMenu } from './commentsMenu';
import { useSilenced } from './hostTools';
import { DEFAULT_LAYOUT, FRAME_RATIO, LAYOUT_TOPIC, LayoutPicker, MAX_GUESTS, fitLayout, layoutCells, readLayout, seatsOf, type LiveLayout } from './LiveLayout';
import { LOOK_TOPIC, LookColors, LookEffect, NO_LOOK, readLook, type Look } from './LiveLook';
import { LivePrepare, type LiveConfig } from './LivePrepare';
import { LookPanel, LookTools, type LookTool } from './LookTools';
import { MY_LOOK, seenAsPublic, useMyLook, type MyLook } from './nativeLook';
import { FloatCam, MyScreen, ScreenStage } from './ScreenStage';
import { CameraFeed, mediaAvailable, useLiveMedia } from './media';
import { HOST_GONE_MS, roomOf, sendLiveMessage, useHostOnAir, useHostSilence, useLiveChatFeed, useOnAirLive, useWatching, type LiveReply, type OnAirLive } from './onair';
import { useReacts } from './reacts';
import { useStage } from './stage';

// « Lancer un live » : le live normal, comme sur TikTok.
// 1. l'hôte se prépare (LivePrepare : titre, catégorie, audience…) ;
// 2. il passe en direct : sa caméra remplit l'écran, les commentaires montent en bas ;
// 3. les spectateurs demandent à monter (ou sont invités) : jusqu'à 6 personnes, caméra et micro ouverts,
//    dans la disposition choisie par l'hôte (LiveLayout).

const VIDEO_SEATS = MAX_GUESTS;
/** une rose envoyée : elle s'envole sur tous les téléphones du live (gratuit, rien n'est enregistré) */
const ROSE_TOPIC = 'zembo-rose';
/** Micro et caméra d'un invité : couper tout de suite, ou demander (rallumer à sa place n'est pas possible) */
const GUEST_ROWS: Record<GuestAction, { emoji: string; title: string; sub: string }> = {
  mute: { emoji: '🔇', title: 'Couper son micro', sub: 'Personne ne l’entend plus' },
  unmute: { emoji: '🎙', title: 'Rendre son micro', sub: 'La personne peut de nouveau parler' },
  askMic: { emoji: '🎙', title: 'Demander d’ouvrir son micro', sub: 'Elle l’a coupé : elle peut accepter ou refuser' },
  camOff: { emoji: '📷', title: 'Couper sa caméra', sub: 'On voit sa photo à la place' },
  camBack: { emoji: '🎥', title: 'Rendre sa caméra', sub: 'On lui demande de la rallumer' },
  askCam: { emoji: '🎥', title: 'Demander d’allumer sa caméra', sub: 'Elle peut accepter ou refuser' },
};

/** Côté hôte : la préparation, puis le live */
export type GameId = 'game' | 'motdor' | 'champions';
/** `onGame` : l'hôte a choisi « Gaming » et un jeu, l'app l'ouvre à la place du live */
export function SimpleLive({ open, onClose, onGame }: { open: boolean; onClose: () => void; onGame: (g: GameId) => void }) {
  return (
    <LiveSlide open={open}>
      <HostFlow onClose={onClose} onGame={onGame} />
    </LiveSlide>
  );
}

function HostFlow({ onClose, onGame }: { onClose: () => void; onGame: (g: GameId) => void }) {
  const [config, setConfig] = useState<LiveConfig | null>(null);
  // terminé : le live se ferme pour de bon (salle quittée, retiré de l'accueil), et son bilan prend sa place
  const [over, setOver] = useState<LiveOver | null>(null);
  if (over) return <LiveReport live={over} onClose={onClose} />;
  return config ? <SimpleLiveRoom config={config} onClose={onClose} onCancel={() => setConfig(null)} onEnd={setOver} /> : <LivePrepare onClose={onClose} onStart={setConfig} onGame={onGame} />;
}

// ───────────────────────── Le live (hôte, invité ou spectateur) ─────────────────────────

/** `hostRoom` : j'entre dans le live de quelqu'un ; sans lui, c'est mon live (réglé par `config`) */
/** `onCancel` : l'hôte annule pendant le décompte et revient à sa préparation ; `onEnd` : il a terminé son live */
export function SimpleLiveRoom({ onClose, onCancel, onEnd, hostRoom, start, config }: { onClose: () => void; onCancel?: () => void; onEnd?: (o: LiveOver) => void; hostRoom?: string; start?: OnAirLive; config?: LiveConfig }) {
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const T = insets.top;
  const fly = useFloaters();
  const toast = useToast();
  const kbOpen = useKeyboardOpen();
  const safety = useSafety();
  const { profile } = useSession();
  const me = auth.currentUser?.uid ?? '';
  const pseudo = profile?.pseudo ?? '';
  const isHost = !hostRoom;
  const room = hostRoom ?? (me ? roomOf('live', me) : null);

  // ── à l'antenne, et la scène partagée ──
  // répétition : la vidéo marche, mais rien n'est écrit dans les lives en cours (aucune notification, personne ne le voit)
  const rehearsal = !!config?.rehearsal;
  // l'hôte passe à l'antenne à la fin du décompte (3, 2, 1) : avant, personne n'est prévenu et le live n'apparaît nulle part
  const [live, setLive] = useState(!isHost);
  const [liveFrom, setLiveFrom] = useState(0);
  const hostAir = useHostOnAir('live', {
    active: isHost && !rehearsal && live,
    title: config?.title ?? '',
    pseudo,
    name: [profile?.prenom, profile?.nom].filter(Boolean).join(' '),
    config: {
      description: '',
      comments: config?.comments ?? 'all',
      rules: '',
      audience: config?.audience,
      category: config?.category,
      cover: config?.cover,
      mode: config?.mode === 'audio' ? 'audio' : 'video',
    },
  });
  useEffect(() => {
    if (hostAir.stopped) onClose();
  }, [hostAir.stopped, onClose]);
  const air = useOnAirLive(room);
  const silent = useHostSilence(isHost ? null : air);
  const ended = !isHost && (air === null || silent > HOST_GONE_MS);
  // salon audio : pas de caméra, huit places en ronds (AudioStage) ; le reste du live est le même
  const audio = isHost ? config?.mode === 'audio' : (air ?? start)?.mode === 'audio';
  const SLOTS = audio ? AUDIO_SEATS : VIDEO_SEATS;
  const stage = useStage(room, { host: isHost, slots: SLOTS, pseudo, capacity: SLOTS + 1 });
  const role = stage.role === 'host' ? 'host' : stage.role === 'stage' ? 'guest' : 'viewer';
  const asked = stage.role === 'requested';
  // invité accepté : il se prépare d'abord (aperçu pour lui seul) ; `ready` quand il a touché « Monter en direct »
  const [ready, setReady] = useState(false);
  if (role !== 'guest' && ready) setReady(false);
  const onAir = mayPublish(role, ready);
  const mutedByHost = stage.muted.includes(me);
  const camBlocked = stage.camOff.includes(me);

  // live à deux (sans battle) : l'autre créateur, dans sa propre salle, envoyé ici par le serveur
  const duo = audio ? null : ((ended ? null : air?.duo) ?? null);

  const [sharing, setSharing] = useState(false);
  const [away, setAway] = useState(false);
  // l'iPhone a coupé ma caméra pendant que je suis hors de Zembo (mini lecteur fermé, autre app qui la prend)
  const [cut, setCut] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const app = AppState.addEventListener('change', (st) => {
      setAway(st === 'background');
      if (st !== 'active') return;
      clearTimeout(t);
      setCut(false);
    });
    const cam = addCameraListener((on) => {
      clearTimeout(t);
      // elle peut être coupée un court instant, le temps que le mini lecteur s'ouvre
      if (on) setCut(false);
      else t = setTimeout(() => setCut(true), 1500);
    });
    return () => {
      clearTimeout(t);
      app.remove();
      cam?.remove();
    };
  }, []);
  useEffect(() => {
    if (sharing) toast.show('Ton écran est en direct : tes messages se voient aussi');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing]);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(config?.mode !== 'audio');
  // live réservé aux abonnés : on entre dès qu'on est abonné (l'abonnement doit d'abord être enregistré)
  const following = useFollows(me, stage.hostUid);
  const [followBusy, setFollowBusy] = useState(false);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), 1200);
    return () => clearTimeout(t);
  }, []);
  const allowed = isHost || (air ?? start)?.audience !== 'followers' || (following && !followBusy);
  const follow = (on: boolean) => {
    tap();
    setFollowBusy(true);
    setFollow(me, stage.hostUid, on)
      .catch(() => toast.show('Action impossible pour le moment'))
      .finally(() => setFollowBusy(false));
  };
  useWatching(isHost || ended || !allowed ? null : room);
  // mes likes et mes partages, comptés dans le bilan de l'hôte
  const reacts = useReacts(rehearsal || ended || !allowed ? null : room);
  const media = useLiveMedia(ended || !allowed ? null : room, {
    publish: onAir,
    // pendant un partage d'écran, ma caméra continue hors de Zembo dans le mini lecteur ; si l'iPhone la coupe,
    // ma photo plutôt qu'une image figée
    camera: !audio && camOn && !camBlocked && !(sharing && away && (cut || !floatAvailable)),
    mic: micOn && !mutedByHost,
    name: pseudo,
    hush: duo?.hush ? duo.uid : null,
    screen: sharing,
    onScreenFail: () => setSharing(false),
  });
  useDuoRepair(isHost && duo ? duo.uid : null, duo ? media.present(duo.uid) : null);

  // ── partage d'écran (hôte) ; l'iPhone prévient quand la diffusion commence ou s'arrête ──
  useEffect(() => {
    if (!isHost || audio) return;
    const sub = addScreenListener(setSharing);
    return () => sub?.remove();
  }, [isHost, audio]);
  const shareScreen = () => {
    if (sharing) return setSharing(false);
    if (!screenShareAvailable) return toast.show('Le partage d’écran demande la nouvelle version de l’app');
    if (duo) return toast.show('Arrête d’abord le live à deux pour partager ton écran');
    if (Platform.OS === 'android') return setSharing(true);
    showScreenPicker()
      .then((ok) => !ok && toast.show('Action impossible pour le moment'))
      .catch(() => toast.show('Action impossible pour le moment'));
  };
  // « Écran » choisi avant le live : la fenêtre s'ouvre dès que le live est prêt
  const screenAsked = useRef(config?.mode !== 'screen');
  useEffect(() => {
    if (screenAsked.current || !live || media.status !== 'on') return;
    screenAsked.current = true;
    const t = setTimeout(shareScreen, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.status, live]);

  // ── ma beauté et mon arrière-plan : retouchés dans mon téléphone, avant l'envoi ──
  const [myLook, setMyLook] = useState<MyLook>(MY_LOOK);
  useMyLook(media, myLook, () => toast.show('Cette image n’a pas pu être utilisée'));
  // caméra avant : je me vois comme dans un miroir ; devant un décor à moi, c'est la retouche qui me retourne (décor à l'endroit)
  const selfMirror = media.facing === 'user' && !(lookAvailable && seenAsPublic(myLook));
  /** écran vert : ma photo ou ma vidéo derrière moi */
  const pickGreen = async (kind: 'image' | 'video') => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: [kind === 'video' ? 'videos' : 'images'], quality: 0.8 }).catch(() => null);
    const uri = res && !res.canceled ? res.assets[0]?.uri : undefined;
    if (uri) setMyLook((l) => ({ ...l, background: 'vert', green: { kind, uri } }));
  };
  const pickLook = async (next: MyLook) => {
    // « Ma photo » : on la choisit la première fois, ou en touchant de nouveau le même choix pour la changer
    if (next.background !== 'photo' || next.beauty !== myLook.beauty || (myLook.background !== 'photo' && myLook.photo)) return setMyLook(next);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 }).catch(() => null);
    const photo = res && !res.canceled ? res.assets[0]?.uri : undefined;
    if (photo) setMyLook({ ...next, photo });
  };

  // l'apparence et la disposition choisies par l'hôte, envoyées à tout le live (et redite, pour ceux qui arrivent)
  const [look, setLook] = useState<Look>(NO_LOOK);
  const [layout, setLayout] = useState<LiveLayout>(config?.mode === 'multi' ? { id: 'side', big: '' } : DEFAULT_LAYOUT);
  const [tool, setTool] = useState<LookTool | null>(null);
  const [bottomH, setBottomH] = useState(200);
  const sendData = useRef(media.sendData);
  useEffect(() => {
    sendData.current = media.sendData;
  });
  useEffect(() => {
    if (!isHost || media.status !== 'on') return;
    const say = () => {
      sendData.current(LOOK_TOPIC, look, true);
      sendData.current(LAYOUT_TOPIC, layout, true);
    };
    say();
    const t = setInterval(say, 4000);
    return () => clearInterval(t);
  }, [isHost, media.status, look, layout]);
  const hostUid = useRef('');
  useEffect(() => {
    hostUid.current = stage.hostUid;
  }, [stage.hostUid]);
  const subscribe = media.subscribeData;
  useEffect(() => {
    if (isHost) return;
    const offLayout = subscribe(LAYOUT_TOPIC, (data, from) => {
      if (from !== hostUid.current) return;
      const next = readLayout(data);
      if (next) setLayout((l) => (l.id === next.id && l.big === next.big ? l : next));
    });
    const offLook = subscribe(LOOK_TOPIC, (data, from) => {
      if (from !== hostUid.current) return;
      const next = readLook(data, FILTERS);
      if (next) setLook((l) => (l.filter === next.filter && l.light === next.light && l.effect === next.effect ? l : next));
    });
    return () => {
      offLayout();
      offLook();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost]);
  const addFloater = useRef(fly.add);
  useEffect(() => {
    addFloater.current = fly.add;
  });
  useEffect(() => subscribe(ROSE_TOPIC, () => addFloater.current('🌹')), []); // eslint-disable-line react-hooks/exhaustive-deps
  const lastRose = useRef(0);
  const sendRose = () => {
    if (Date.now() - lastRose.current < 250) return;
    lastRose.current = Date.now();
    fly.add('🌹');
    media.sendData(ROSE_TOPIC, 1);
  };
  const speakers = media.speakers();
  const hostName = stage.names[stage.hostUid] || air?.pseudo || start?.pseudo || 'Hôte';
  // l'écran partagé par l'hôte (le live à deux passe devant)
  const screenTrack = audio || duo ? null : media.screenOf(isHost ? 'me' : stage.hostUid);
  const hostCam = role === 'host' ? media.cameraOf('me') : media.cameraOf(stage.hostUid);
  const title = (isHost ? config?.title : air?.title || start?.title) || 'Live';

  const guests = stage.stage.filter(Boolean).map((uid) => ({
    uid,
    me: uid === me,
    name: stage.names[uid] || 'Invité',
    mic: !stage.muted.includes(uid) && (uid === me ? micOn : media.status !== 'on' || media.micOn(uid)),
    speaking: speakers.has(uid === me ? 'me' : uid),
  }));
  const free = SLOTS - guests.length;

  // ── commentaires ──
  const feed = useLiveChatFeed(room, 30);
  const msgMenu = useMessageMenu(room, isHost);
  const silenced = useSilenced(room, isHost);
  const access = useChatAccess(air ?? start, isHost);
  const msgs: LiveMsg[] = useMemo(
    () =>
      feed.map((m, i) => ({
        id: m.id,
        uid: m.uid,
        user: m.pseudo,
        text: m.text,
        tint: m.uid === me ? colors.gold : TINTS[(i + 1) % TINTS.length],
        me: m.uid === me,
        real: true,
        reply: m.reply && { user: m.reply.uid === me ? 'toi' : m.reply.pseudo, text: m.reply.text },
      })),
    [feed, me],
  );
  const send = (t: string, reply?: LiveReply) => {
    if (rehearsal) return toast.show('Répétition : les commentaires sont coupés');
    if (room && pseudo) sendLiveMessage(room, pseudo, t, reply).catch(() => toast.show('Message non envoyé'));
  };
  // répondre à un commentaire : le champ s'ouvre avec le commentaire choisi au-dessus
  const [replyTo, setReplyTo] = useState<LiveReply | null>(null);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const startReply = (r: LiveReply) => {
    setReplyTo(r);
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  // un invité qui perd le réseau ou prend un appel garde sa place 2 minutes
  const awayEnds = useTalkAbsences({
    isHost,
    room,
    hostUid: stage.hostUid,
    media,
    people: guests.map((g) => ({ id: g.uid, name: g.name })),
    onStage: role === 'guest',
    say: send,
    remove: (uid) => void stage.remove(uid).catch(() => {}),
  });

  // quelqu'un demande à monter : l'hôte le voit tout de suite (sauf si c'est lui qui l'a invité)
  const calledRef = useRef<ReadonlyMap<string, string>>(new Map());
  const waitingCount = useRef(0);
  const lastRequest = stage.requests[stage.requests.length - 1];
  useEffect(() => {
    if (isHost && !audio && stage.requests.length > waitingCount.current && lastRequest && !calledRef.current.has(lastRequest.uid))
      toast.show(`${lastRequest.pseudo || 'Quelqu’un'} veut monter : touche « Invités »`);
    waitingCount.current = stage.requests.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.requests.length]);

  // arrivées sur scène
  const before = useRef<string[] | null>(null);
  const stageKey = stage.stage.filter(Boolean).join(',');
  useEffect(() => {
    const cur = stageKey ? stageKey.split(',') : [];
    const old = before.current;
    before.current = cur;
    const up = old && cur.find((u) => !old.includes(u));
    if (up && up !== me) toast.show(`${stage.names[up] || 'Un invité'} rejoint le live`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageKey]);

  const [sheet, setSheet] = useState<'guests' | 'guest' | 'invite' | 'more' | 'gifts' | 'duo' | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const close = () => setSheet(null);
  // en répétition, personne ne peut entrer : ni invitation, ni partage
  const alone = () => {
    if (rehearsal) toast.show('Répétition : tu es hors antenne, personne ne peut entrer');
    return rehearsal;
  };
  /** depuis le menu « Plus » : il se ferme, puis l'action se fait (`cam` : il faut que la caméra soit allumée) */
  const fromMore = (action: () => void, cam = false) => {
    close();
    setTimeout(() => (cam && !camOn ? toast.show('Allume d’abord ta caméra') : action()), 260);
  };
  const openInvite = () => {
    if (!alone()) setSheet('invite');
  };
  const openShare = () => {
    if (!alone()) setShareOpen(true);
  };
  const run = (p: Promise<unknown>) => void p.catch(() => toast.show('Action impossible pour le moment'));

  const promote = (uid: string, name: string) => {
    if (!free) return toast.show(`Les ${SLOTS} places sont prises : fais descendre quelqu’un d’abord`);
    run(stage.accept(uid, name));
  };
  // ── live à deux : invitations, début et fin ──
  const duoAsks = useDuoAsks(isHost && !rehearsal && !audio && !duo);
  const duoDo = (action: 'stop' | 'hush', on?: boolean) => void duoAct(action, { on }).catch((e) => toast.show(duoError(e)));
  const stopDuo = () =>
    Alert.alert('Arrêter le live à deux ?', 'Vos deux lives continuent, chacun de son côté.', [
      { text: 'Continuer', style: 'cancel' },
      { text: 'Arrêter', style: 'destructive', onPress: () => duoDo('stop') },
    ]);
  const openDuo = () => {
    if (alone()) return;
    if (sharing) return toast.show('Arrête d’abord le partage d’écran');
    if (config?.audience === 'followers') return toast.show('Ton live est réservé à tes abonnés : le live à deux demande un live ouvert à tous');
    setSheet('duo');
  };
  const duoName = duo?.pseudo ?? '';
  const duoBefore = useRef<string | null>(null);
  useEffect(() => {
    if (duoName && duoBefore.current === '') {
      setSheet(null);
      toast.show(`${duoName} rejoint le live à deux`);
    } else if (!duoName && duoBefore.current) {
      setSheet(null);
      toast.show('Le live à deux est terminé');
    }
    // `air` pas encore lu : on arrive peut-être au milieu d'un live à deux
    if (air) duoBefore.current = duoName;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duoName, !air]);
  const refusedKey = duoAsks.refused.join(',');
  useEffect(() => {
    if (refusedKey) toast.show('Invitation refusée : ce créateur n’est pas disponible');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refusedKey]);
  const followsDuo = useFollows(me, duo?.uid ?? '');
  const followDuo = () => {
    if (!duo) return;
    tap();
    setFollow(me, duo.uid, true)
      .then(() => toast.show(`Tu suis ${duo.pseudo}`))
      .catch(() => toast.show('Action impossible pour le moment'));
  };
  // ── une personne touchée : sa fiche (profil, suivre, cadeau), et pour l'hôte ce qu'il peut faire ──
  const [picked, setPicked] = useState<LivePerson | null>(null);
  const openPerson = (uid: string, name: string, said?: LivePerson['said']) => {
    if (!uid || uid === me) return;
    tap();
    setPicked({ uid, name, said });
    setSheet('guest');
  };
  // ── « Inviter à monter » : l'hôte appelle une personne du public ; elle accepte ou refuse ──
  const calls = useHostCalls(room, isHost && !rehearsal, (name) => toast.show(`${name} préfère ne pas monter`));
  useEffect(() => {
    calledRef.current = calls.called;
  });
  const myCall = useMyCall(room, me, role === 'viewer' && !ended && !duo);
  const callUp = (uid: string, name: string) => {
    if (alone()) return;
    if (!free) return toast.show(`Les ${SLOTS} places sont prises : fais descendre quelqu’un d’abord`);
    if (media.present(uid) === false) return toast.show(`${name} n’est plus dans le live`);
    toast.show(`Invitation envoyée à ${name}`);
    run(calls.call(uid, name));
  };
  const answerCall = async (yes: boolean) => {
    try {
      if (!yes) return await myCall.refuse();
      if (!asked) await stage.request(pseudo);
      myCall.accepted();
    } catch {
      toast.show('Action impossible pour le moment');
    }
  };
  // la personne que j'ai appelée a dit oui : elle monte tout de suite (elle passe d'abord par son aperçu)
  const saidYes = isHost && !duo ? stage.requests.find((r) => calls.called.has(r.uid)) : undefined;
  useEffect(() => {
    if (!saidYes) return;
    calls.endCall(saidYes.uid);
    promote(saidYes.uid, saidYes.pseudo || 'Invité');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saidYes?.uid]);
  const [profileOf, setProfileOf] = useState<ProfileTarget | null>(null);
  // à qui va le cadeau : la personne touchée, sinon l'hôte
  const [giftFor, setGiftFor] = useState<{ name: string; gift?: string } | null>(null);
  const [mayAsk] = useState(() => makeAskLimit());
  const ask = (uid: string, name: string, what: AskWhat) => {
    if (!mayAsk(uid, what)) return toast.show(`Tu viens de demander à ${name} : laisse-lui un instant`);
    const sent = media.sendData(ASK_TOPIC, { what }, true, uid);
    toast.show(sent ? `Demande envoyée à ${name}` : `${name} n’est pas connecté(e) pour le moment`);
  };
  const doGuest = (uid: string, name: string, a: GuestAction) => {
    if (a === 'askMic') return ask(uid, name, 'mic');
    if (a === 'askCam') return ask(uid, name, 'cam');
    if (a === 'unmute' && audio) run(stage.lowerHand(uid));
    if (a === 'mute' || a === 'unmute') return run(stage.toggleMute(uid));
    run(stage.toggleCam(uid));
    // rendue, mais toujours éteinte : c'est à l'invité de l'allumer
    if (a === 'camBack') ask(uid, name, 'cam');
  };

  // côté invité : l'hôte me demande d'allumer ; je choisis
  const mine = useRef({ guest: false, cam: camOn, mic: micOn });
  useEffect(() => {
    mine.current = { guest: role === 'guest' && ready, cam: camOn && !camBlocked, mic: micOn && !mutedByHost };
  });
  const asking = useRef(false);
  useEffect(() => {
    if (isHost) return;
    return subscribe(ASK_TOPIC, (data, from) => {
      const what = readAsk(data);
      if (!what || from !== hostUid.current || !mine.current.guest || asking.current) return;
      const reply = (ok: boolean) => {
        asking.current = false;
        if (ok) (what === 'cam' ? setCamOn : setMicOn)(true);
        sendData.current(REPLY_TOPIC, { what, ok }, true, from);
      };
      if (mine.current[what]) return reply(true);
      asking.current = true;
      const thing = what === 'cam' ? 'ta caméra' : 'ton micro';
      Alert.alert(`L’hôte te demande d’allumer ${thing}`, 'Tu peux refuser.', [
        { text: 'Pas maintenant', style: 'cancel', onPress: () => reply(false) },
        { text: 'Allumer', onPress: () => reply(true) },
      ]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost]);
  // caméra coupée par l'hôte : elle ne se rallume pas toute seule quand il la rend
  const [wasBlocked, setWasBlocked] = useState(false);
  if (camBlocked !== wasBlocked) {
    setWasBlocked(camBlocked);
    if (camBlocked) setCamOn(false);
  }
  useEffect(() => {
    if (camBlocked && role === 'guest') toast.show('L’hôte a coupé ta caméra');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camBlocked]);

  // côté hôte : la réponse de l'invité
  const nameOf = useRef<(uid: string) => string | undefined>(() => undefined);
  useEffect(() => {
    nameOf.current = (uid) => guests.find((g) => g.uid === uid)?.name;
  });
  useEffect(() => {
    if (!isHost) return;
    return subscribe(REPLY_TOPIC, (data, from) => {
      const r = readReply(data);
      const name = nameOf.current(from);
      if (r && name)
        toast.show(r.ok ? `${name} allume ${r.what === 'cam' ? 'sa caméra' : 'son micro'}` : `${name} préfère ne pas allumer ${r.what === 'cam' ? 'sa caméra' : 'son micro'}`);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost]);

  // salon audio : qui lève la main (parmi les personnes montées)
  const hands = audio ? stage.hands.filter((u) => stage.stage.includes(u)) : [];
  const handUp = hands.includes(me);
  // l'hôte : toutes les mains levées, sur scène ou dans le public, et « Donner la parole »
  const raised = audio && isHost ? raisedHands(hands, guests, stage.requests) : [];
  const giveFloor = (h: RaisedHand) => {
    tap();
    const a = floorAction({ seated: h.seated, muted: stage.muted.includes(h.uid), micOn: media.status !== 'on' || media.micOn(h.uid) });
    if (a === 'rise') return promote(h.uid, h.name);
    run(stage.lowerHand(h.uid));
    if (a === 'askMic') return ask(h.uid, h.name, 'mic');
    if (a === 'unmute') run(stage.toggleMute(h.uid));
    toast.show(`${h.name} a la parole`);
  };
  const dismissHand = (h: RaisedHand) => (tap(), run(h.seated ? stage.lowerHand(h.uid) : stage.decline(h.uid)));
  const bringDown = (uid: string) => {
    if (hands.includes(uid)) run(stage.lowerHand(uid));
    run(stage.remove(uid));
  };
  // l'invité : l'hôte lui rend le micro
  const wasMuted = useRef(false);
  useEffect(() => {
    if (audio && role === 'guest' && wasMuted.current && !mutedByHost) toast.show('L’hôte te donne la parole');
    wasMuted.current = mutedByHost;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutedByHost]);

  const askRise = () => {
    if (asked) {
      run(stage.cancelRequest());
      return toast.show(audio ? 'Main baissée' : 'Demande annulée');
    }
    run(stage.request(pseudo));
    toast.show(audio ? 'Main levée : l’hôte peut te donner la parole' : 'Demande envoyée : l’hôte doit accepter');
  };
  const leaveStage = () => {
    if (handUp) run(stage.raiseHand(false));
    run(stage.leave());
    toast.show(audio ? 'Tu écoutes maintenant' : 'Tu n’es plus à l’écran');
  };
  const askClose = () => {
    if (!isHost) return onClose();
    if (rehearsal) return onClose();
    Alert.alert('Terminer le live ?', 'Le live s’arrête pour tout le monde.', [
      { text: 'Continuer', style: 'cancel' },
      {
        text: 'Terminer',
        style: 'destructive',
        onPress: () => {
          if (!onEnd || !room || !liveFrom) return onClose();
          // `startedAt` : l'heure posée par le serveur, pour retrouver le bilan de ce live
          onEnd({ room, title: config?.title || (audio ? 'Live audio' : 'Live'), startedAt: air?.startedAt ?? 0, from: liveFrom, to: Date.now() });
        },
      },
    ]);
  };

  // ── qui est affiché où (disposition choisie par l'hôte) ──
  type Person = { uid: string; me: boolean; name: string; mic: boolean; speaking: boolean; host: boolean };
  const hostPerson: Person = {
    uid: stage.hostUid || (isHost ? me : ''),
    me: isHost,
    name: hostName,
    mic: isHost ? micOn : !audio || media.status !== 'on' || media.micOn(stage.hostUid),
    speaking: speakers.has(isHost ? 'me' : stage.hostUid),
    host: true,
  };
  const others: Person[] = guests.map((g) => ({ ...g, host: false }));
  const big = others.find((p) => p.uid === layout.big) ?? null;
  // un invité agrandi depuis une grille passe en plein écran (« Latéral droit » et « Moi en haut » gardent leur forme)
  const shown = big && layout.id !== 'side' && layout.id !== 'top' ? 'solo' : fitLayout(layout.id, others.length);
  // la hauteur entre le haut et la barre du bas est partagée : les commentaires ont toujours leur place, les cadres prennent le reste
  const avail = H - T - 62 - bottomH;
  const gridH = Math.max(190, Math.min(avail - Math.max(130, Math.min(H * 0.22, 190)) - 14, W * FRAME_RATIO[shown]));
  const cells = layoutCells(shown, W - 20, gridH, 6);
  const grid = !!cells;
  // clavier ouvert : les commentaires montent sur un fond sombre, bien séparés des cadres
  const [audioH, setAudioH] = useState(H < 740 ? 300 : 390);
  // salon audio et live à deux : leur propre scène en haut, les commentaires prennent le reste
  // le public voit l'écran partagé en grand ; l'hôte garde son live entier, avec son écran dans un petit carré
  const shownScreen = isHost ? null : screenTrack;
  const own = audio || !!duo || !!shownScreen;
  const ownH = shownScreen ? Math.round(Math.min(avail - 120, avail * 0.7)) : duo ? Math.min(Math.round(W * 0.82), avail - 120) : audioH;
  const chatH = kbOpen ? 120 : own ? Math.max(100, avail - ownH - 8) : cells ? Math.max(110, Math.min(avail - gridH - 14, H * 0.32)) : H * 0.32;
  const main = big ?? hostPerson;
  const mainCam = big ? media.cameraOf(big.me ? 'me' : big.uid) : hostCam;
  const rest = big ? [hostPerson, ...others.filter((p) => p !== big)] : others;
  // les cases vides : toutes celles de la disposition ; « Moi en grand » garde une seule case « Inviter » sous les invités
  const empty = shown === 'solo' ? (isHost && others.length && free ? 1 : 0) : Math.max(0, seatsOf(shown) - others.length);
  // « Latéral droit » : six cases, un peu plus petites pour laisser voir l'hôte
  const tileW = shown === 'side' ? 87 : 92;
  const tileH = Math.min(shown === 'side' ? 92 : 124, Math.floor((avail - 10) / Math.max(1, rest.length + empty)) - 8);
  const note =
    media.status === 'error'
      ? (media.why ?? 'Connexion à la vidéo impossible pour le moment')
      : media.status === 'connecting'
        ? 'Connexion…'
        : !mediaAvailable
          ? 'La vidéo marche dans l’app installée'
          : null;

  /** une place vide touchée : l'hôte invite (ou voit les demandes), un spectateur demande à monter */
  const touchEmpty = (first: boolean) => {
    tap();
    if (role === 'guest') return;
    if (isHost) return stage.requests.length ? setSheet('guests') : openInvite();
    if ((asked && first) || (!asked && stage.canRequest)) return askRise();
    toast.show(asked ? 'Ta demande est déjà envoyée' : 'L’hôte n’accepte pas de demande pour le moment');
  };
  const duoSide = (p: Person, cam: DuoSide['cam']): DuoSide => ({
    uid: p.uid,
    name: p.name,
    me: p.me,
    cam,
    mirror: p.me && selfMirror,
    mic: p.me ? micOn : media.status !== 'on' || media.micOn(p.uid),
    speaking: p.speaking,
    note: note ?? undefined,
  });
  const toggleMic = () => (mutedByHost ? toast.show('L’hôte a coupé ton micro') : setMicOn((v) => !v));
  /** l'hôte, pendant un live à deux */
  const duoRows = [
    duo?.hush
      ? { emoji: '🔊', title: 'Remettre son son', sub: `Ton public entend de nouveau ${duoName}`, action: () => duoDo('hush', false), danger: false }
      : { emoji: '🔇', title: 'Couper son son', sub: `Seulement dans ton live : ${duoName} garde son micro dans le sien`, action: () => duoDo('hush', true), danger: false },
    { emoji: '⏹', title: 'Arrêter le live à deux', sub: 'Vos deux lives continuent séparément', action: stopDuo, danger: true },
  ];
  /** l'hôte : les commentaires de la personne touchée */
  const chatRows = (p: LivePerson) => {
    const until = silenced.get(p.uid) ?? 0;
    const said = p.said;
    return [
      ...(said && room ? [{ emoji: '🗑', title: 'Supprimer ce commentaire', sub: 'Il disparaît chez tout le monde', action: () => safety.eraseMessage(room, said.id) }] : []),
      {
        ...silenceRow(until),
        action: () => room && safety.hush(room, p.uid, p.name, until),
      },
    ];
  };
  /** l'hôte touche quelqu'un du public */
  const outsideRows = (p: LivePerson) => {
    const waits = stage.requests.some((r) => r.uid === p.uid);
    const called = calls.called.has(p.uid);
    return [
      ...(duo
        ? []
        : [
            called
              ? { emoji: '⏳', title: 'Invitation envoyée', sub: 'Touche pour l’annuler', action: () => calls.endCall(p.uid), danger: false }
              : waits
                ? {
                    emoji: '✋',
                    title: audio ? 'Donner la parole' : 'Accepter sa demande',
                    sub: 'Cette personne a demandé à monter',
                    action: () => promote(p.uid, p.name),
                    danger: false,
                  }
                : { emoji: '🎤', title: audio ? 'Inviter à parler' : 'Inviter à monter', sub: 'La personne accepte ou refuse', action: () => callUp(p.uid, p.name), danger: false },
          ]),
      { emoji: '🚫', title: 'Exclure du live', sub: 'Elle sort et ne peut pas revenir avant la fin', action: () => room && safety.exclude(room, p.uid, p.name), danger: true },
    ];
  };
  // à droite du champ (maquette) : invités, rose, cadeau, partage, trois points
  const buttons = (
    <View style={styles.buttons}>
      {audio && onAir && (
        <BarButton
          icon={micOn && !mutedByHost ? 'mic' : 'mic-off'}
          label={micOn && !mutedByHost ? 'Couper mon micro' : 'Ouvrir mon micro'}
          on={micOn && !mutedByHost}
          off={!micOn || mutedByHost}
          onPress={toggleMic}
        />
      )}
      {role === 'host' && <BarButton icon="people-outline" label="Invités" badge={audio ? raised.length : stage.requests.length} onPress={() => setSheet('guests')} />}
      {role === 'viewer' && stage.canRequest && !duo && (
        <BarButton
          icon={audio ? (asked ? 'hand-left' : 'hand-left-outline') : asked ? 'time-outline' : 'person-add-outline'}
          label={audio ? (asked ? 'Baisser la main' : 'Lever la main pour parler') : asked ? 'Annuler ma demande' : 'Demander à monter'}
          on={asked}
          onPress={askRise}
        />
      )}
      {role === 'guest' && !audio && <BarButton icon="log-out-outline" label="Descendre" onPress={leaveStage} />}
      {role === 'guest' && audio && (
        <BarButton
          icon={handUp ? 'hand-left' : 'hand-left-outline'}
          label={handUp ? 'Baisser la main' : 'Lever la main'}
          on={handUp}
          onPress={() => run(stage.raiseHand(!handUp))}
        />
      )}
      {!audio && <BarButton emoji="🌹" label="Envoyer une rose" onPress={sendRose} />}
      <BarButton emoji="🎁" label="Cadeaux" onPress={() => (setGiftFor(null), setSheet('gifts'))} />
      <BarButton icon="arrow-redo-outline" label="Partager" onPress={openShare} />
      <BarButton icon="ellipsis-horizontal" label="Plus d’options" onPress={() => setSheet('more')} />
    </View>
  );

  return (
    <View style={styles.root}>
      {/* en grand : l'hôte, ou l'invité agrandi ; en grille, chacun a sa case */}
      <LinearGradient colors={['#3A2B10', '#120D06', '#0A0806']} style={StyleSheet.absoluteFill} />
      {grid || own ? null : mainCam ? (
        <CameraFeed trackRef={mainCam} mirror={main.me && selfMirror} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.center, { gap: 12, paddingBottom: 120, paddingRight: rest.length + empty ? 90 : 0 }]}>
          <Avatar uid={main.uid} name={main.name} size={110} />
          <Text style={styles.note}>{note ?? (main.me ? (camOn ? 'Ta caméra s’allume…' : 'Ta caméra est coupée') : `${main.name} est en direct, sans caméra`)}</Text>
        </View>
      )}
      {!own && !grid && !big && !!mainCam && <LookColors look={look} />}
      <LinearGradient
        colors={['rgba(0,0,0,0.5)', 'transparent', 'transparent', 'rgba(0,0,0,0.65)']}
        locations={[0, 0.18, 0.55, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {/* toucher l'écran : un cœur */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={(e) => {
          tap();
          fly.add('❤️', e.nativeEvent.locationX, e.nativeEvent.locationY);
          if (!isHost) reacts.add('likes');
        }}
      />

      {/* en haut : l'hôte, les spectateurs, fermer */}
      <View style={[styles.top, { top: T + 6 }]} pointerEvents="box-none">
        <View style={styles.hostChip}>
          {/* un spectateur touche l'hôte : sa fiche */}
          <Pressable
            disabled={isHost}
            onPress={() => openPerson(stage.hostUid, hostName)}
            style={styles.hostWho}
            accessibilityRole="button"
            accessibilityLabel={`Fiche de ${hostName}`}
          >
            <Avatar uid={stage.hostUid || (isHost ? me : '')} name={hostName} size={34} />
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.hostName} numberOfLines={1}>
                {hostName}
              </Text>
              <Text style={styles.liveTitle} numberOfLines={1}>
                {title}
              </Text>
            </View>
          </Pressable>
          {!isHost && !!me && !!stage.hostUid && (
            <Pressable onPress={() => follow(!following)} style={following ? L.followOn : L.followOff}>
              <Text style={following ? L.followTextOn : L.followTextOff}>{following ? 'Suivi' : 'Suivre'}</Text>
            </Pressable>
          )}
        </View>
        <View style={{ flex: 1 }} />
        {rehearsal ? (
          <View style={styles.rehearsal}>
            <Text style={styles.rehearsalText}>RÉPÉTITION</Text>
          </View>
        ) : duo ? (
          <View style={styles.rehearsal}>
            <Text style={styles.rehearsalText}>LIVE À DEUX</Text>
          </View>
        ) : (
          <LiveBadge />
        )}
        {audio && (
          <Pill>
            <Ionicons name="mic" size={12} color={colors.goldLight} />
            <Text style={L.pillText}>Audio</Text>
          </Pill>
        )}
        <Pill>
          <Ionicons name="eye" size={12} color={colors.text} />
          <Text style={L.pillText}>{air?.viewers ?? 0}</Text>
        </Pill>
        <Pressable onPress={askClose} style={L.round} hitSlop={8} accessibilityRole="button" accessibilityLabel={isHost ? 'Terminer le live' : 'Quitter le live'}>
          <Ionicons name="close" size={19} color={colors.text} />
        </Pressable>
      </View>

      {/* je sors de Zembo pendant le partage : ma caméra me suit dans un mini lecteur */}
      {isHost && sharing && !!hostCam && floatAvailable && <FloatCam track={hostCam} top={T + 62} mirror={selfMirror} />}
      {isHost && !!screenTrack && <MyScreen track={screenTrack} top={T + 62} onStop={() => setSharing(false)} />}
      {!!shownScreen && (
        <ScreenStage
          track={shownScreen}
          top={T + 62}
          height={ownH}
          onPerson={openPerson}
          people={[hostPerson, ...others].map((p) => ({
            uid: p.uid,
            name: p.name,
            me: p.me,
            mic: p.mic,
            cam: media.cameraOf(p.me ? 'me' : p.uid),
            mirror: p.me && selfMirror,
          }))}
        />
      )}
      {audio && (
        <AudioStage
          host={hostPerson}
          people={others}
          hands={hands}
          empty={free}
          emptyLabel={isHost ? 'Inviter' : role === 'guest' ? 'Libre' : 'Demander'}
          waiting={asked}
          compact={H < 740}
          onPerson={(p) => openPerson(p.uid, p.name)}
          onEmpty={touchEmpty}
          onHeight={setAudioH}
          top={T + 62}
        />
      )}
      {/* les personnes dans le live : en cases à droite (panneau) ou en grille */}
      {!!duo && (
        <DuoStage
          left={duoSide(hostPerson, hostCam)}
          right={{
            uid: duo.uid,
            name: duo.pseudo,
            me: false,
            cam: media.cameraOf(duo.uid),
            mirror: false,
            mic: media.status !== 'on' || media.micOn(duo.uid),
            speaking: speakers.has(duo.uid),
            note: media.status === 'on' && !media.present(duo.uid) ? 'Connexion…' : undefined,
          }}
          top={T + 62}
          height={ownH}
          hushed={duo.hush}
          onPerson={openPerson}
          onFollow={!isHost && me !== duo.uid && !followsDuo ? followDuo : null}
          over={<LookColors look={look} />}
        />
      )}
      {!own && (
        <View style={[grid ? styles.grid : styles.guests, { top: T + 62 }]} pointerEvents="box-none">
          {(grid ? [main, ...rest] : rest).map((p, i) => {
            const cam = media.cameraOf(p.me ? 'me' : p.uid);
            return (
              <Pressable
                key={p.uid || 'hote'}
                disabled={p.me && !(p.host && big)}
                onPress={() => (p.host && isHost ? (tap(), setLayout((l) => ({ ...l, big: '' }))) : openPerson(p.uid, p.name))}
                style={[styles.tile, cells ? cells[i] : { width: tileW, height: tileH }, p.speaking && p.mic && styles.tileOn]}
                accessibilityLabel={`${p.name}, dans le live${p.mic ? '' : ', micro coupé'}`}
              >
                {cam ? (
                  <CameraFeed trackRef={cam} mirror={p.me && selfMirror} style={StyleSheet.absoluteFill} />
                ) : (
                  <View style={[StyleSheet.absoluteFill, styles.center]}>
                    <Avatar uid={p.uid} name={p.name} size={cells ? Math.min(64, cells[i].height * 0.45) : Math.min(46, tileH * 0.5)} />
                  </View>
                )}
                {p.host && !!cam && <LookColors look={look} />}
                {!!awayEnds[p.uid] && !p.me && <AwayBadge endsAt={awayEnds[p.uid]} compact />}
                <View style={styles.tileFoot}>
                  {!p.mic && <Ionicons name="mic-off" size={11} color="#FF8A80" />}
                  <Text style={styles.tileName} numberOfLines={1}>
                    {p.me ? 'Toi' : p.name}
                  </Text>
                </View>
              </Pressable>
            );
          })}
          {/* les cases vides : l'hôte invite, un spectateur demande à monter */}
          {Array.from({ length: empty }, (_, i) => {
            const waiting = asked && i === 0;
            return (
              <Pressable
                key={`vide-${i}`}
                disabled={role === 'guest'}
                onPress={() => touchEmpty(i === 0)}
                style={[styles.tile, styles.inviteTile, cells ? cells[1 + others.length + i] : { width: tileW, height: tileH }]}
                accessibilityRole="button"
                accessibilityLabel={isHost ? 'Case vide : inviter quelqu’un' : waiting ? 'Demande envoyée, toucher pour annuler' : 'Case vide : demander à monter'}
              >
                <Ionicons name={waiting ? 'time-outline' : 'add'} size={cells ? 28 : 22} color={waiting ? colors.goldLight : '#fff'} />
                <Text style={styles.inviteText}>{isHost ? 'Inviter' : waiting ? 'En attente' : role === 'guest' ? 'Libre' : 'Demander'}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {!audio && <LookEffect look={look} />}

      {/* en bas : les commentaires, les boutons, la saisie */}
      <KeyboardAvoidingView behavior="padding" style={[styles.bottom, kbOpen && (own || !!cells || rest.length + empty > 0) && styles.bottomDark]} pointerEvents="box-none">
        <View style={[styles.comments, { height: chatH }, !own && !kbOpen && !cells && rest.length + empty > 0 && { marginRight: tileW + 18 }]} pointerEvents="box-none">
          <LiveChat msgs={msgs} max={8} stacked style={styles.chat} onLongPress={msgMenu} onPress={(m) => m.uid && openPerson(m.uid, m.user, { id: String(m.id), text: m.text })} />
        </View>
        <View onLayout={(e) => setBottomH(e.nativeEvent.layout.height)}>
          {!kbOpen && !!tool && (
            <View style={{ paddingHorizontal: 12, paddingBottom: 10 }}>
              <LookPanel look={look} mine={myLook} tool={tool} onLook={setLook} onMine={(l) => void pickLook(l)} onGreen={(k) => void pickGreen(k)} onClose={() => setTool(null)} />
            </View>
          )}
          {!kbOpen && !!raised.length && (
            <View style={styles.hand} accessibilityLiveRegion="polite">
              <Text style={{ fontSize: 22 }}>✋</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.handName} numberOfLines={1}>
                  {raised[0].name}
                </Text>
                <Text style={L.sub} numberOfLines={1}>
                  {raised.length > 1 ? `lève la main · +${raised.length - 1}` : 'lève la main'}
                </Text>
              </View>
              <Pressable onPress={() => giveFloor(raised[0])} accessibilityRole="button" accessibilityLabel={`Donner la parole à ${raised[0].name}`}>
                <LinearGradient colors={goldGradient} style={styles.handGo}>
                  <Text style={styles.handGoText}>Donner la parole</Text>
                </LinearGradient>
              </Pressable>
              <Pressable onPress={() => dismissHand(raised[0])} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Baisser la main de ${raised[0].name}`}>
                <Ionicons name="close" size={20} color="rgba(255,255,255,0.7)" />
              </Pressable>
            </View>
          )}
          {media.lost && (
            <View style={styles.muted} accessibilityRole="alert">
              <Ionicons name="cloud-offline-outline" size={14} color={colors.goldLight} />
              <Text style={[styles.mutedText, { color: colors.goldLight }]}>Connexion perdue, on te reconnecte…</Text>
            </View>
          )}
          {!kbOpen && onAir && (!micOn || mutedByHost) && (
            <Pressable onPress={() => (tap(), toggleMic())} style={styles.muted} accessibilityRole="button">
              <Ionicons name="mic-off" size={14} color="#FF8A80" />
              <Text style={styles.mutedText}>
                {mutedByHost ? (audio ? 'L’hôte a coupé ton micro · lève la main pour parler' : 'L’hôte a coupé ton micro') : 'Micro coupé · touche pour le rouvrir'}
              </Text>
            </Pressable>
          )}
          {access.canChat ? (
            <>
              {!!replyTo && (
                <View style={styles.reply}>
                  <Ionicons name="arrow-undo" size={15} color={colors.goldLight} />
                  <Text style={styles.replyText} numberOfLines={1}>
                    <Text style={{ color: colors.goldLight, fontWeight: '800' }}>{`Réponse à ${replyTo.pseudo}  `}</Text>
                    {replyTo.text}
                  </Text>
                  <Pressable onPress={() => setReplyTo(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Ne plus répondre">
                    <Ionicons name="close" size={18} color="rgba(255,255,255,0.75)" />
                  </Pressable>
                </View>
              )}
              <ChatInput
                ref={inputRef}
                onSend={(t) => {
                  send(t, replyTo ?? undefined);
                  setReplyTo(null);
                }}
                placeholder={replyTo ? 'Ta réponse…' : 'Commenter…'}
                smileyEnd
                right={kbOpen ? null : buttons}
              />
            </>
          ) : (
            <View style={[styles.closedRow, { paddingBottom: Math.max(insets.bottom, 10) }]}>
              <Text style={styles.closed} numberOfLines={2}>
                {access.note}
              </Text>
              {buttons}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>

      {fly.layer}
      <GiftDrawer open={sheet === 'gifts'} onClose={close} to={`@${giftFor?.name ?? hostName}`} first={giftFor?.gift} />
      <Toast text={toast.text} top={own ? T + 62 + ownH - (audio ? 8 : -10) : T + 70} />

      <DuoInviteSheet open={sheet === 'duo'} onClose={close} guests={guests.length} waiting={duoAsks.waiting} refused={duoAsks.refused} say={toast.show} />
      <DuoAskSheet ask={duoAsks.ask} left={duoAsks.left} guests={guests.length} say={toast.show} />
      {/* pendant un live à deux : ce que l'hôte peut faire */}
      <Sheet open={sheet === 'guests' && !!duo} onClose={close} title="Live à deux" subtitle={`Avec @${duoName}. Les invités pourront remonter après.`}>
        {duoRows.map((it) => (
          <OptionRow key={it.title} emoji={it.emoji} title={it.title} sub={it.sub} danger={it.danger} onPress={() => (close(), setTimeout(it.action, 240))} />
        ))}
      </Sheet>
      {/* l'hôte : qui veut monter, qui est déjà là */}
      <Sheet open={sheet === 'guests' && !duo} onClose={close} title="Invités" subtitle={free ? `${free} place(s) libre(s) sur ${SLOTS}` : `Les ${SLOTS} places sont prises`}>
        {!audio && (
          <Pressable onPress={() => (close(), setTimeout(openDuo, 260))} style={[L.rowCard, styles.duoRow]} accessibilityRole="button">
            <Ionicons name="people" size={22} color={colors.goldLight} />
            <View style={{ flex: 1 }}>
              <Text style={L.name}>Live à deux</Text>
              <Text style={L.sub}>Invite un créateur qui est aussi en direct</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.goldLight} />
          </Pressable>
        )}
        {!audio && (
          <LayoutPicker
            layout={layout}
            guests={guests.length}
            onPick={(id, fits) => {
              close();
              if (!fits) return toast.show(`Vous êtes trop nombreux pour cette disposition : ${guests.length} invités en ce moment`);
              setLayout({ id, big: '' });
            }}
          />
        )}
        <ScrollView style={{ maxHeight: H * (audio ? 0.4 : 0.26) }}>
          {stage.requests.map((r) => (
            <View key={r.uid} style={L.rowCard}>
              <Avatar uid={r.uid} name={r.pseudo || 'Invité'} size={38} />
              <View style={{ flex: 1 }}>
                <Text style={L.name}>{r.pseudo || 'Invité'}</Text>
                <Text style={L.sub}>{audio ? 'lève la main pour parler' : 'veut monter'}</Text>
              </View>
              <Pressable onPress={() => (tap(), run(stage.decline(r.uid)))} style={[L.smallBtn, styles.refuse]}>
                <Text style={L.smallDimText}>Refuser</Text>
              </Pressable>
              <Pressable onPress={() => (tap(), promote(r.uid, r.pseudo || 'Invité'))}>
                <LinearGradient colors={goldGradient} style={L.smallBtn}>
                  <Text style={L.smallGoldText}>{audio ? 'Donner la parole' : 'Accepter'}</Text>
                </LinearGradient>
              </Pressable>
            </View>
          ))}
          {guests.map((g) => (
            <View key={g.uid} style={L.rowCard}>
              <Avatar uid={g.uid} name={g.name} size={38} />
              <View style={{ flex: 1 }}>
                <Text style={L.name}>{g.name}</Text>
                <Text style={L.sub}>{hands.includes(g.uid) ? 'lève la main pour parler' : g.mic ? 'dans le live' : 'dans le live · micro coupé'}</Text>
              </View>
              {hands.includes(g.uid) ? (
                <Pressable onPress={() => giveFloor({ uid: g.uid, name: g.name, seated: true })}>
                  <LinearGradient colors={goldGradient} style={L.smallBtn}>
                    <Text style={L.smallGoldText}>Donner la parole</Text>
                  </LinearGradient>
                </Pressable>
              ) : (
                <Pressable onPress={() => (tap(), bringDown(g.uid))} style={[L.smallBtn, styles.refuse]}>
                  <Text style={L.smallDimText}>Faire descendre</Text>
                </Pressable>
              )}
            </View>
          ))}
          {!stage.requests.length && !guests.length && (
            <Text style={[L.sub, { marginBottom: 10 }]}>
              {audio
                ? 'Personne ne lève la main pour le moment. Ceux qui écoutent touchent la main pour demander la parole.'
                : 'Personne n’a encore demandé à monter. Les spectateurs touchent une case vide pour demander.'}
            </Text>
          )}
        </ScrollView>
        <Pressable
          onPress={() => {
            close();
            setTimeout(openInvite, 260);
          }}
          style={{ marginTop: 8 }}
        >
          <LinearGradient colors={goldGradient} style={[styles.go, { height: 48 }]}>
            <Ionicons name="person-add" size={18} color="#1D1405" />
            <Text style={[styles.goText, { fontSize: 15 }]}>Inviter des amis</Text>
          </LinearGradient>
        </Pressable>
      </Sheet>
      {/* une personne du live touchée : sa fiche ; pour l'hôte, ses actions en dessous */}
      <Sheet open={sheet === 'guest'} onClose={close}>
        {!!picked && (
          <GuestHead
            key={picked.uid}
            person={picked}
            onProfile={() => {
              close();
              setTimeout(() => setProfileOf({ uid: picked.uid, pseudo: picked.name, name: picked.name }), 240);
            }}
            onGift={(gift) => {
              close();
              setGiftFor({ name: picked.name, gift });
              setTimeout(() => setSheet('gifts'), 260);
            }}
          />
        )}
        {!!picked?.said && access.canChat && (
          <OptionRow
            emoji="💬"
            title="Répondre"
            sub={`« ${picked.said.text.length > 60 ? `${picked.said.text.slice(0, 59).trimEnd()}…` : picked.said.text} »`}
            onPress={() => {
              const { uid, name, said } = picked;
              close();
              if (said) setTimeout(() => startReply({ id: said.id, uid, pseudo: name, text: said.text }), 260);
            }}
          />
        )}
        {!!picked &&
          isHost &&
          !!room &&
          picked.uid !== duo?.uid &&
          chatRows(picked).map((it) => <OptionRow key={it.title} emoji={it.emoji} title={it.title} sub={it.sub} onPress={() => (close(), setTimeout(it.action, 240))} />)}
        {!!picked &&
          isHost &&
          (!stage.stage.includes(picked.uid) && picked.uid !== duo?.uid
            ? outsideRows(picked)
            : duo
              ? picked.uid === duo.uid
                ? duoRows
                : []
              : [
                  ...(audio
                    ? []
                    : [
                        layout.big === picked.uid
                          ? { emoji: '↩️', title: 'Me remettre en grand', sub: 'Tu reprends la grande place', action: () => setLayout((l) => ({ ...l, big: '' })), danger: false }
                          : {
                              emoji: '🔍',
                              title: 'Agrandir',
                              sub: 'Cette personne prend la grande place',
                              action: () => setLayout((l) => ({ ...l, big: picked.uid })),
                              danger: false,
                            },
                      ]),
                  ...guestActions({
                    muted: stage.muted.includes(picked.uid),
                    micOn: media.status !== 'on' || media.micOn(picked.uid),
                    camBlocked: stage.camOff.includes(picked.uid),
                    camOn: !!media.cameraOf(picked.uid),
                  })
                    .slice(0, audio ? 1 : 2)
                    .map((a) => ({ ...GUEST_ROWS[a], action: () => doGuest(picked.uid, picked.name, a), danger: false })),
                  { emoji: '⬇️', title: 'Faire descendre', sub: 'La personne redevient spectatrice', action: () => bringDown(picked.uid), danger: false },
                  {
                    emoji: '🚫',
                    title: 'Exclure du live',
                    sub: 'Elle sort et ne peut pas revenir avant la fin',
                    action: () => room && safety.exclude(room, picked.uid, picked.name),
                    danger: true,
                  },
                ]
          ).map((it) => (
            <OptionRow
              key={it.title}
              emoji={it.emoji}
              title={it.title}
              sub={it.sub}
              danger={it.danger}
              onPress={() => {
                close();
                setTimeout(it.action, 240);
              }}
            />
          ))}
      </Sheet>
      <CallSheet left={role === 'viewer' && !duo ? myCall.left : 0} host={hostName} hostUid={stage.hostUid} audio={audio} onAnswer={answerCall} />
      <GuestPrepare
        audio={audio}
        open={role === 'guest' && !ready && !ended}
        host={hostName}
        name={pseudo}
        cam={camOn && !camBlocked}
        mic={micOn && !mutedByHost}
        onCam={() => (camBlocked ? toast.show('L’hôte a coupé ta caméra') : setCamOn((v) => !v))}
        onMic={toggleMic}
        onGo={() => {
          setReady(true);
          toast.show(`Tu es en direct${audio || (camOn && !camBlocked) ? '' : ', sans caméra'}${micOn && !mutedByHost ? '' : ', micro coupé'}`);
        }}
        onLeave={(late) => {
          run(stage.leave());
          toast.show(late ? 'Ta place a été rendue : tu peux redemander à monter' : 'Tu restes spectateur');
        }}
      />
      <UserProfile target={profileOf} onClose={() => setProfileOf(null)} overLive />
      <InviteSheet room={room} open={sheet === 'invite'} onClose={close} onInvited={() => reacts.add('shares')} what={isHost ? 'à ton live' : 'à ce live'} />
      <Sheet open={sheet === 'more'} onClose={close} title="Options du live">
        {onAir && !audio && (
          <LookTools
            look={look}
            host={isHost}
            mic={micOn && !mutedByHost}
            cam={camOn && !camBlocked}
            onMic={toggleMic}
            onCam={() => (camBlocked ? fromMore(() => toast.show('L’hôte a coupé ta caméra')) : setCamOn((v) => !v))}
            onTool={(t) =>
              (t === 'beauty' || t === 'background' || t === 'green') && !lookAvailable
                ? fromMore(() => toast.show(Platform.OS === 'ios' ? 'Cette retouche demande la nouvelle version de l’app' : 'Cette retouche arrive bientôt sur Android'))
                : fromMore(() => setTool(t), true)
            }
            onFlip={() => fromMore(() => void media.flipCamera().then((ok) => !ok && toast.show('L’autre caméra n’a pas pu s’ouvrir')), true)}
            mine={myLook}
            sharing={sharing}
            onScreen={() => fromMore(shareScreen)}
          />
        )}
        {(isHost
          ? [
              { emoji: '💬', title: 'Commentaires', sub: 'Choisir qui peut écrire pendant le live', action: () => !alone() && room && void openCommentsMenu(room, toast.show), danger: false },
              { emoji: '🚫', title: 'Comptes bloqués', sub: 'Voir et débloquer les comptes que tu as bloqués', action: safety.openBlockedList, danger: false },
              { emoji: '⏹', title: 'Terminer le live', sub: 'Il s’arrête pour tout le monde', action: askClose, danger: true },
            ]
          : [
              ...(audio && role === 'guest' ? [{ emoji: '⬇️', title: 'Descendre', sub: 'Tu restes dans le live pour écouter', action: leaveStage, danger: false }] : []),
              { emoji: '👋', title: 'Inviter des amis', sub: 'Ils reçoivent ton invitation et arrivent dans le live', action: openInvite, danger: false },
              {
                emoji: '🚩',
                title: 'Signaler le live',
                sub: 'Prévenir la modération Zembo',
                action: () => safety.report({ type: 'live', ref: room ?? 'live', uid: stage.hostUid, pseudo: hostName }),
                danger: false,
              },
              { emoji: '🚪', title: 'Quitter', sub: 'Sortir du live', action: onClose, danger: true },
            ]
        ).map((it) => (
          <OptionRow
            key={it.title}
            emoji={it.emoji}
            title={it.title}
            sub={it.sub}
            danger={it.danger}
            onPress={() => {
              close();
              setTimeout(it.action, 240);
            }}
          />
        ))}
      </Sheet>
      <LiveShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        room={room}
        hostUid={stage.hostUid || (isHost ? me : '')}
        hostPseudo={hostName}
        title={title}
        gold={colors.gold}
        onShared={() => reacts.add('shares')}
      />

      {!ended && !allowed && settled && (
        <View style={styles.gate}>
          <Avatar uid={stage.hostUid || start?.uid} name={hostName} size={84} />
          <Text style={styles.gateTitle}>Live réservé aux abonnés</Text>
          <Text style={styles.gateText}>Abonne-toi à @{hostName} pour entrer dans ce live.</Text>
          <Pressable
            onPress={() => follow(true)}
            disabled={followBusy || !stage.hostUid}
            style={{ alignSelf: 'stretch', opacity: followBusy ? 0.6 : 1 }}
            accessibilityRole="button"
          >
            <LinearGradient colors={goldGradient} style={styles.go}>
              <Text style={styles.goText}>S’abonner et entrer</Text>
            </LinearGradient>
          </Pressable>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={styles.gateText}>Retour</Text>
          </Pressable>
        </View>
      )}
      {ended && <LiveEndedScreen host={hostName} onClose={onClose} />}
      {isHost && (
        <LiveCountdown
          rehearsal={rehearsal}
          onCancel={onCancel ?? onClose}
          onLive={() => {
            setLiveFrom(Date.now());
            setLive(true);
            // « Multi-invités » : le panneau des invités s'ouvre une fois en direct
            if (config?.mode === 'multi' && !rehearsal) setTimeout(() => setSheet('guests'), 1500);
          }}
        />
      )}
    </View>
  );
}

function BarButton({
  icon,
  emoji,
  label,
  onPress,
  on,
  off,
  badge,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  emoji?: string;
  label: string;
  onPress: () => void;
  on?: boolean;
  /** coupé : en rouge */ off?: boolean;
  badge?: number;
}) {
  return (
    <Pressable
      onPress={() => (tap(), onPress())}
      hitSlop={4}
      style={({ pressed }) => [styles.barBtn, pressed && { transform: [{ scale: 0.88 }] }]}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label}, ${badge} demande(s)` : label}
    >
      {emoji ? <Text style={styles.barEmoji}>{emoji}</Text> : <Ionicons name={icon} size={25} color={off ? '#FF8A80' : on ? colors.goldLight : '#fff'} style={styles.barIcon} />}
      {!!badge && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 12,
    marginBottom: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: 'rgba(29,20,5,0.95)',
    borderWidth: 1,
    borderColor: colors.gold,
  },
  handName: { color: '#fff', fontSize: 14, fontWeight: '800' },
  duoRow: { borderWidth: 1, borderColor: 'rgba(212,175,55,0.5)', marginBottom: 12 },
  reply: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(29,20,5,0.95)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.5)',
  },
  replyText: { flex: 1, color: 'rgba(255,255,255,0.8)', fontSize: 13 },
  handGo: { height: 36, borderRadius: 18, paddingHorizontal: 14, justifyContent: 'center' },
  handGoText: { color: '#1D1405', fontSize: 13, fontWeight: '900' },
  root: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  note: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, fontWeight: '700', textAlign: 'center', paddingHorizontal: 40 },

  go: { height: 54, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  goText: { color: '#1D1405', fontSize: 17, fontWeight: '900' },

  top: { position: 'absolute', left: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  hostChip: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 3,
    paddingRight: 10,
    paddingVertical: 3,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  hostWho: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
  hostName: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
  liveTitle: { color: 'rgba(255,255,255,0.8)', fontSize: 11, fontWeight: '600' },

  guests: { position: 'absolute', right: 10, gap: 8 },
  grid: { position: 'absolute', left: 10, right: 10, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tile: { width: 92, borderRadius: 14, overflow: 'hidden', backgroundColor: '#1A1410', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)' },
  tileOn: { borderColor: colors.gold },
  tileFoot: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 4,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  tileName: { flex: 1, color: '#fff', fontSize: 11, fontWeight: '800' },

  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  bottomDark: { backgroundColor: 'rgba(12,9,5,0.95)', borderTopWidth: 1, borderTopColor: 'rgba(243,210,122,0.35)', paddingTop: 8 },
  comments: { justifyContent: 'flex-end', overflow: 'hidden' },
  chat: { width: '100%', paddingRight: 12, gap: 8, marginBottom: 10 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  barBtn: { width: 35, height: 42, alignItems: 'center', justifyContent: 'center' },
  barIcon: { textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 3 },
  barEmoji: { fontSize: 24 },
  muted: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginLeft: 12,
    marginBottom: 8,
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  mutedText: { color: '#FF8A80', fontSize: 12, fontWeight: '800' },
  closedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  badge: {
    position: 'absolute',
    top: 0,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#FF2D55',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 10.5, fontWeight: '900' },
  inviteTile: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)', borderColor: 'rgba(243,210,122,0.7)' },
  inviteText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  rehearsal: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: colors.gold },
  rehearsalText: { color: '#1D1405', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.5 },
  gate: { ...StyleSheet.absoluteFill, zIndex: 90, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 34, backgroundColor: 'rgba(8,6,4,0.95)' },
  gateTitle: { color: '#fff', fontSize: 21, fontWeight: '900', textAlign: 'center' },
  gateText: { color: 'rgba(255,255,255,0.75)', fontSize: 14, textAlign: 'center' },
  refuse: { backgroundColor: 'rgba(255,255,255,0.08)' },
  closed: { color: 'rgba(255,255,255,0.85)', fontSize: 12.5, fontWeight: '700', flex: 1 },
});
