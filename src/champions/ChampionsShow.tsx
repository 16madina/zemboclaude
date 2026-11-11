import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { colors, goldGradient } from '../theme';
import { useSession } from '../lib/session';
import { Avatar } from '../lib/profiles';
import { useFriendList } from '../games/GameSetup';
import { BOTS, type Bot as GameBot } from '../games/bots';
import { useSfx } from '../games/sfx';
import { sendMove, useGameState } from '../games/gameSync';
import { GameThrowLayer, ThrowPicker, useGameThrows } from '../games/GameThrows';
import { CameraFeed, useLiveMedia } from '../live/media';
import { AVATAR_ID, HOST_TOPIC, sayCmd, type HostCmd } from './hostLink';
import {
  DEFAULT_RULES as LIVE_RULES,
  HOST_GONE_MS,
  sendLiveMessage,
  useHostOnAir,
  useHostSilence,
  useLiveChatFeed,
  useOnAirLive,
  useWatching,
  type OnAirLive,
} from '../live/onair';
import { LiveShareSheet } from '../live/LiveShareSheet';
import { EmojiSheet, dropLast } from '../live/EmojiSheet';
import { LiveEndedScreen, confirmEndLive } from '../live/LiveEnded';
import { useStage } from '../live/stage';
import { DEFAULT_CONFIG, type ChampConfig, type HostId, type Mood } from './engine';
import { HOSTS, MOOD_OF, lineFor, type HostEvent } from './hosts';
import { useBuzzButton } from './buzz';
import { GOLD, HostCaption, StudioBackdrop } from './Studio';
import type { ChampStart } from './ChampionsSetup';
import { answerKey, lockedNow, openBuzzKey, speaker, type Match, type Reign } from './v2/match';
import { serieCurrent, serieLeft } from './v2/serie';
import { CATEGORY_LABEL, serieTheme } from './v2/content';
import { useHostMatch } from './v2/useHostMatch';
import type { Vars } from './v2/narration';
import { frame, layoutBuzz, layoutDuel, layoutSerie, type Rect } from './v2/ui/layouts';
import { Tile } from './v2/ui/Tile';
import { BuzzBox, boxHeight } from './v2/ui/BuzzBox';
import { SerieQuestion, SeriesRow, TimerRing } from './v2/ui/SeriePanel';
import { DefinitionPanel, DuelBuzz, Podium, VersusMark } from './v2/ui/DuelPanel';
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
  seats: number;
  line: Line | null;
  hostMuted: boolean;
  names: Record<string, string>;
  buzzKey: string | null;
  locked: string[];
  sentAt: number;
};

const LOGO = require('../../assets/brand/zembo-logo.png');
const DEMO_BOTS: GameBot[] = [BOTS.difficile[0], BOTS.facile[0], BOTS.difficile[3]];
/** En live, l'hôte peut faire monter ces mêmes candidats virtuels pour tester (son téléphone les fait jouer) */
const botOf = (uid: string) => DEMO_BOTS.find((b) => b.id === uid);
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
      <SafeAreaProvider>{open && <Stage start={start} follow={follow ?? null} onClose={onClose} />}</SafeAreaProvider>
    </Modal>
  );
}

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

function Stage({ start, follow, onClose }: { start: ChampStart | null; follow: OnAirLive | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { user, profile } = useSession();
  const me = user?.uid ?? 'me';
  const pseudo = profile?.pseudo ?? '';
  const isHost = !follow;
  const demo = isHost && !!start?.demo;
  const cfg: ChampConfig = start ?? DEFAULT_CONFIG;

  // ── salle du live ──
  const [hostEnded, setHostEnded] = useState(false);
  const liveRoom = isHost && !demo && user && !hostEnded ? `champions-${user.uid}` : null;
  const followAir = useOnAirLive(follow?.room ?? null);
  const [pulse, setPulse] = useState(0);
  const silent = useHostSilence(follow ? followAir : null, pulse);
  const ended = !!follow && (followAir === null || silent > HOST_GONE_MS);
  const room = isHost ? liveRoom : ended ? null : follow!.room;
  useWatching(follow && !ended ? follow.room : null);

  const friends = useFriendList(isHost && cfg.visibility === 'amis');
  const invited = useMemo(() => friends.list.filter((u) => friends.friends.has(u)).slice(0, 20), [friends.list, friends.friends]);
  const st = useStage(room, { host: isHost, slots: 4, pseudo, seating: isHost ? { friends: cfg.visibility === 'amis', invited } : undefined });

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
  const cue = useMemo(
    () => ({
      say: (ev: HostEvent, vars: Vars = {}) => {
        const text = lineFor(cfg.host, ev, vars);
        setLine({ text, mood: MOOD_OF[ev], at: Date.now() });
        hostCmd.current(sayCmd(text, MOOD_OF[ev]));
      },
      read: (text: string) => hostCmd.current({ type: 'read', text }),
      stop: (seat: number | null) => hostCmd.current({ type: 'stop', seat: seat ?? undefined }),
    }),
    [cfg.host],
  );

  // ── la partie (côté hôte) ──
  const [reign, setReign] = useState<Reign | null>(null);
  const names = useMemo(() => Object.fromEntries(cands.map((c) => [c.id, c.name])), [cands]);
  const g = useHostMatch({
    active: isHost,
    demo,
    liveRoom,
    category: cfg.category,
    r1Kind: cfg.mode === 'oral' ? 'oral' : 'qcm',
    // démo : les 3 candidats virtuels ; live : ceux que l'hôte a fait monter
    bots: (demo ? DEMO_BOTS : DEMO_BOTS.filter((b) => st.stage.includes(b.id))).map((b) => ({ id: b.id, skill: Math.min(1, b.skill * 0.85) })),
    onStage: st.stage.filter(Boolean) as string[],
    nameOf,
    cue,
    extra: { host: cfg.host, title: cfg.title, gifts: cfg.gifts, queue: cfg.queue, seats: 4, line, hostMuted, names },
  });
  const m: Match | null = isHost ? g.m : (remote?.m ?? null);
  const shownLine = isHost ? line : (remote?.line ?? null);
  const muteAi = isHost ? hostMuted : !!remote?.hostMuted;
  const gifts = isHost ? cfg.gifts : (remote?.gifts ?? true);
  const queueOn = isHost ? cfg.queue : (remote?.queue ?? true);
  const playing = !!m && (m.stage === 'play' || m.stage === 'tiebreak');
  const now = useNow(!!m && m.stage !== 'champion', 150);
  const hostNow = isHost ? now : now - skew.current;

  // les éliminés redescendent parmi les spectateurs (live)
  const removed = useRef(new Set<string>());
  useEffect(() => {
    if (!isHost || !liveRoom || !m) return;
    for (const uid of m.justOut) {
      if (removed.current.has(`${m.game}-${uid}`)) continue;
      removed.current.add(`${m.game}-${uid}`);
      void st.remove(uid).catch(() => {});
    }
  }, [isHost, liveRoom, m, st]);

  // ── buzzer et réponses du candidat (moi) ──
  const onStageMe = !!follow && st.stage.includes(me);
  const amPlayer = !!m?.players.includes(me);
  const buzzKeyNow = m ? (isHost ? openBuzzKey(m) : (remote?.buzzKey ?? null)) : null;
  const lockedList = m ? (isHost ? lockedNow(m) : (remote?.locked ?? [])) : [];
  const buzzBtn = useBuzzButton(follow && !ended ? follow.room : null, buzzKeyNow, me);
  const canBuzz = !!m && amPlayer && !m.paused && !!buzzKeyNow && !lockedList.includes(me) && (demo || buzzBtn.canPress);
  const pressBuzz = async () => {
    if (!canBuzz) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    if (demo) return g.buzz(me);
    const r = await buzzBtn.press();
    if (r === 'late') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  };
  const seq = useRef(0);
  const send = (move: Record<string, unknown>) => {
    if (follow && m) void sendMove(follow.room, { seq: ++seq.current, key: answerKey(m), ...move });
  };
  const answerChoice = (c: string) => (demo ? g.answerChoice(me, c) : send({ choice: c }));
  const answerText = (t: string) => {
    if (!t.trim()) return;
    if (demo) g.answerText(me, t);
    else send({ text: t.slice(0, 80) });
  };
  const passMe = () => (demo ? g.pass(me) : send({ pass: true }));
  const [myAnswer, setMyAnswer] = useState('');
  const turnKey = m ? answerKey(m) : '';
  useEffect(() => setMyAnswer(''), [turnKey]);

  // ── régie ──
  const startGame = () => {
    const ids = cands.slice(0, 4).map((c) => c.id);
    // le champion en titre garde sa place
    if (reign && !ids.includes(reign.uid) && cands.some((c) => c.id === reign.uid)) ids.splice(0, 1, reign.uid);
    if (ids.length < 2) return Alert.alert('Pas assez de candidats', 'Il faut au moins 2 candidats sur scène pour lancer la partie.');
    hostCmd.current({ type: 'enter' });
    g.start(ids, reign && ids.includes(reign.uid) ? reign : null);
  };
  const newGame = () => {
    if (m?.champion) setReign({ uid: m.champion, streak: m.streak });
    g.reset();
    setLine(null);
  };
  const endGame = () =>
    Alert.alert('Terminer la partie ?', 'Le mieux placé de la manche en cours est déclaré champion. Le live continue.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Terminer', onPress: g.end },
    ]);
  const leave = () => (isHost && liveRoom ? confirmEndLive(() => setHostEnded(true)) : onClose());
  useEffect(() => {
    if (hostEnded) onClose();
  }, [hostEnded, onClose]);

  // ── live : mise à l'antenne, caméras, micros ──
  const onAir = useHostOnAir('champions', {
    active: !!liveRoom,
    title: cfg.title,
    pseudo,
    name: [profile?.prenom, profile?.nom].filter(Boolean).join(' '),
    config: { description: cfg.description, comments: cfg.comments, rules: LIVE_RULES },
  });
  useEffect(() => {
    if (onAir.stopped) onClose();
  }, [onAir.stopped, onClose]);
  const [hostMic, setHostMic] = useState(true);
  const talker = m ? speaker(m) : null;
  const media = useLiveMedia(room, {
    publish: isHost || onStageMe,
    camera: onStageMe,
    // pendant le jeu, seul le candidat qui a la parole (ou qui joue sa série) a son micro ouvert
    mic: isHost ? hostMic : onStageMe && !st.muted.includes(me) && (!playing || talker === me),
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
  const chat = (demo ? demoChat : feed).slice(-3);
  const [draft, setDraft] = useState('');
  const [emoji, setEmoji] = useState(false);
  const sendChat = () => {
    const t = draft.trim();
    if (!t) return;
    setDraft('');
    if (demo) setDemoChat((c) => [...c.slice(-6), { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, pseudo: pseudo || 'Toi', text: t }]);
    else if (room) void sendLiveMessage(room, pseudo, t).catch(() => {});
  };
  const throws = useGameThrows(room, me, pseudo);
  const tiles = useRef(new Map<string, React.ComponentRef<typeof View>>());
  const [giftOpen, setGiftOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [deck, setDeck] = useState(false);
  const [hearts, setHearts] = useState(0);
  const lastChat = chat[chat.length - 1]?.id;
  useEffect(() => {
    if (lastChat) setHearts((n) => n + 1);
  }, [lastChat]);

  // ── effets : son, éclair, vibration ──
  const sfx = useSfx(true);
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

  if (ended) return <LiveEndedScreen host={follow?.pseudo} onClose={onClose} />;

  // qui est sur la scène : les candidats en course (et, au bilan, ceux qui viennent d'être éliminés)
  const lobbyIds = cands.slice(0, 4).map((c) => c.id);
  const onScene = !m ? lobbyIds : m.stage === 'roundEnd' ? [...m.players, ...m.justOut] : m.stage === 'champion' ? [] : m.players;
  const score = (id: string) => (p && (p.kind !== 'buzz' || m?.stage !== 'tiebreak') ? (p.scores[id] ?? 0) : 0);

  const tileFor = (id: string, rect: Rect, extra: Partial<React.ComponentProps<typeof Tile>> = {}) => {
    const c = candOf(id);
    return (
      <Slot key={id} rect={rect}>
        <Tile
          refFn={(v) => {
            if (v) tiles.current.set(id, v);
          }}
          width={rect.width}
          height={rect.height}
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
          {...extra}
        />
      </Slot>
    );
  };

  // ── manche 1 et départages ──
  const renderBuzz = () => {
    const ids = onScene;
    const L = layoutBuzz(screen, Math.max(ids.length, !m ? 4 : ids.length), boxHeight(boxW));
    const b = p?.kind === 'buzz' ? p : null;
    return (
      <>
        {ids.map((id, i) =>
          tileFor(id, L.tiles[i], {
            highlight: b?.phase === 'answer' && b.floor === id ? 'floor' : null,
            badge:
              b?.phase === 'answer' && b.floor === id
                ? 'BUZZ !'
                : b?.purpose === 'main' && b.qualified.includes(id)
                  ? 'QUALIFIÉ'
                  : m?.stage === 'tiebreak' && b && !b.players.includes(id)
                    ? 'QUALIFIÉ'
                    : null,
            dim:
              (!!b && (b.phase === 'reading' || b.phase === 'answer') && lockedList.includes(id) && !(b.purpose === 'main' && b.qualified.includes(id))) ||
              (m?.stage === 'roundEnd' && m.justOut.includes(id)),
          }),
        )}
        {!m &&
          Array.from({ length: Math.max(0, 4 - ids.length) }).map((_, i) => (
            <View key={`e${i}`} style={[styles.empty, L.tiles[ids.length + i]]}>
              <Ionicons name="person-add-outline" size={22} color="rgba(243,210,122,0.6)" />
              <Text style={styles.emptyText}>Place libre</Text>
            </View>
          ))}
        {b && b.q && (
          <View style={[styles.abs, { left: L.box.left, top: L.box.top, zIndex: 30 }]}>
            <BuzzBox b={b} width={boxW} now={hostNow} me={me} target={m!.rules.buzz.target} nameOf={nameOf} onChoice={answerChoice} />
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
    const current = s ? (serieCurrent(s) ?? (s.phase === 'done' ? (s.qualified[0] ?? ids[0]) : ids[0])) : ids[0];
    const others = ids.filter((x) => x !== current);
    const order: [string | undefined, string | undefined, string | undefined] = [others[0], current, others[1]];
    const theme = m ? CATEGORY_LABEL[serieTheme(m, isHost ? g.content.themes : [])] : '';
    const themeShown = s?.q ? CATEGORY_LABEL[s.q.category] : isHost ? theme : '';
    return (
      <>
        {order.map((id, i) =>
          id ? tileFor(id, L.slots[i], { highlight: i === 1 && s?.phase === 'running' ? 'active' : null, dim: i !== 1 && s?.phase === 'running' }) : null,
        )}
        {s && (
          <>
            <TimerRing rect={L.ring} left={serieLeft(s, hostNow)} total={s.seconds * 1000} />
            <SeriesRow s={s} rect={L.series} />
            <SerieQuestion s={s} theme={themeShown || '…'} top={L.theme.top} rect={L.question} nameOf={nameOf} />
          </>
        )}
      </>
    );
  };

  // ── manche 3 ──
  const renderDuel = () => {
    const L = layoutDuel(screen);
    const d = p?.kind === 'duel' ? p : null;
    const ids = (d ? d.players : onScene).slice(0, 2);
    const handSide: 0 | 1 | null =
      d && (d.phase === 'clue' || d.phase === 'answer') ? (ids.indexOf(d.phase === 'answer' && d.floor ? d.floor : d.hand) as 0 | 1) : null;
    const myHand = !!d && d.phase === 'clue' && d.hand === me && canBuzz;
    return (
      <>
        {ids.map((id, i) => (
          <React.Fragment key={id}>
            <Podium rect={L.tiles[i]} side={i as 0 | 1} lit={handSide === i} />
            {tileFor(id, L.tiles[i], {
              frame: i === 0 ? 'blue' : 'red',
              highlight: d?.phase === 'answer' && d.floor === id ? 'floor' : handSide === i ? 'hand' : null,
              badge: d?.phase === 'answer' && d.floor === id ? 'BUZZ !' : null,
            })}
          </React.Fragment>
        ))}
        <VersusMark rect={L.vs} handSide={handSide} />
        {d && d.def && <DefinitionPanel d={d} rect={L.panel} now={hostNow} points={m!.rules.duel.points} handSide={handSide} />}
        {d && (
          <DuelBuzz
            rect={L.buzz}
            active={myHand}
            onPress={() => void pressBuzz()}
            label={
              d.phase === 'clue'
                ? d.hand === me
                  ? 'Tu as la main !'
                  : `La main est à ${nameOf(d.hand)}`
                : d.phase === 'answer'
                  ? `${nameOf(d.floor)} répond…`
                  : ' '
            }
          />
        )}
      </>
    );
  };

  // ── ce que je dois faire (réponse tapée, « Je passe ») ──
  const myTurnText =
    amCandidate &&
    !!p &&
    playing &&
    ((p.kind === 'serie' && p.phase === 'running' && serieCurrent(p) === me) ||
      (p.kind === 'buzz' && p.phase === 'answer' && p.floor === me && p.q?.kind === 'oral') ||
      (p.kind === 'duel' && p.phase === 'answer' && p.floor === me));
  // l'hôte arbitre les réponses orales (en attendant la reconnaissance vocale de l'étape 4)
  const hostJudges =
    isHost &&
    !demo &&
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
  const captionBottom =
    view === 'buzz' && playing && p?.kind === 'buzz'
      ? height - layoutBuzz(screen, 4, boxHeight(boxW)).box.top + 8
      : // Série d'Or et Face-à-face : l'écran est plein, la bulle passe un instant sur les commentaires
        view !== 'buzz' && playing
        ? f.chatBottom + 6
        : f.chatBottom + f.chatH + 4;

  return (
    <View style={styles.root}>
      {aiStage ? (
        <CameraFeed trackRef={aiStage} style={StyleSheet.absoluteFill} />
      ) : (
        <StudioBackdrop flash={flash} floorY={f.playBottom - boxHeight(boxW)} tone={view} />
      )}
      <Pressable
        style={[styles.abs, { left: 0, top: f.playTop, width, height: Math.max(0, f.playBottom - f.playTop - 10), zIndex: 5 }]}
        onPress={() => setHearts((n) => n + 1)}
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
                : Alert.alert('Le Défi des Champions', undefined, [
                    { text: 'Partager le live', onPress: () => setShareOpen(true) },
                    { text: 'Quitter le live', style: 'destructive', onPress: onClose },
                    { text: 'Annuler', style: 'cancel' },
                  ])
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
          sub={m.round === 3 ? '(La Définition)' : m.round === 1 && m.stage !== 'tiebreak' ? `Objectif ${m.rules.buzz.target} ${m.rules.buzz.target > 1 ? 'points' : 'point'}` : undefined}
        />
      )}

      {/* ── la scène de la manche ── */}
      {view === 'buzz' ? renderBuzz() : view === 'serie' ? renderSerie() : renderDuel()}

      {/* ── avant la partie ── */}
      {!m && (
        <Lobby
          rect={{ left: 12, top: f.playBottom - 170, width: width - 24, height: 170 }}
          title={isHost ? (demo ? 'Prêt pour la démo ?' : 'Accueille tes candidats') : 'L’émission va commencer'}
          text={
            isHost
              ? demo
                ? `Tu joues contre 3 candidats virtuels, présentés par ${HOSTS[host].name}. Trois manches : Le Grand Buzz, La Série d’Or, Le Face-à-face.`
                : `${cands.length}/4 candidats sur scène${reign ? ` (dont le champion ${nameOf(reign.uid)})` : ''}. Accepte les demandes dans la régie.`
              : 'Appuie sur « Participer » pour demander à jouer.'
          }
          action={isHost ? 'Lancer la partie' : undefined}
          onAction={startGame}
          secondary={isHost && !demo ? `File d’attente${st.requests.length ? ` (${st.requests.length})` : ''}` : undefined}
          onSecondary={() => setDeck(true)}
        />
      )}

      {/* ── annonces ── */}
      {m?.stage === 'roundIntro' && <RoundIntro round={m.round} rules={m.rules} players={m.players} nameOf={nameOf} />}
      {m?.stage === 'roundEnd' && <RoundEndPanel m={m} nameOf={nameOf} />}
      {m?.stage === 'champion' && <ChampionOverlay m={m} nameOf={nameOf} isHost={isHost} onNew={newGame} onEnd={leave} />}
      {m?.paused && (
        <View style={styles.paused} pointerEvents="none">
          <Ionicons name="pause-circle" size={54} color={GOLD} />
          <Text style={styles.pausedText}>Pause</Text>
        </View>
      )}

      {/* ── ce que dit l'animateur ── */}
      {m && m.stage !== 'champion' && m.stage !== 'roundIntro' && m.stage !== 'roundEnd' && (
        <View style={[styles.caption, { bottom: captionBottom, width: view === 'buzz' ? width - 150 : width - 96 }]} pointerEvents="none">
          <HostCaption host={host} text={shownLine?.text ?? null} at={shownLine?.at ?? 0} muted={muteAi} />
        </View>
      )}

      {/* ── répondre (tapé) ou juger (hôte) : au-dessus des commentaires, ou du clavier ── */}
      {(myTurnText || hostJudges) && (
        <View style={[styles.actionZone, { bottom: kb ? kb + 8 : f.chatBottom + 4 }]}>
          {myTurnText ? (
            <View style={styles.answerBox}>
              <Text style={styles.answerTitle}>{p?.kind === 'serie' ? 'Réponds vite !' : demo ? 'Tape ta réponse' : 'Réponds à voix haute (ou tape-la)'}</Text>
              <View style={styles.answerRow}>
                <TextInput
                  value={myAnswer}
                  onChangeText={setMyAnswer}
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
                {p?.kind === 'serie' && (
                  <Pressable onPress={passMe} style={styles.passBtn}>
                    <Text style={styles.passText}>Je passe</Text>
                  </Pressable>
                )}
              </View>
            </View>
          ) : (
            <View style={styles.judge}>
              <Text style={styles.judgeTitle}>{nameOf(talker)} répond…</Text>
              <Text style={styles.judgeAnswer}>
                Réponse : <Text style={{ color: GOLD }}>{expected ?? '—'}</Text>
              </Text>
              {g.pending && <Text style={styles.judgeAlso}>Réponse tapée : « {g.pending.text} » (presque)</Text>}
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
      <View style={[styles.chat, { bottom: f.chatBottom, height: f.chatH, width: width - 96 }]} pointerEvents="none">
        {chat.map((x) => (
          <View key={x.id} style={styles.chatRow}>
            <Avatar uid={'uid' in x ? (x.uid as string) : undefined} name={x.pseudo || '?'} size={24} />
            <Text style={styles.chatLine} numberOfLines={1}>
              <Text style={styles.chatWho}>{x.pseudo} </Text> {x.text}
            </Text>
          </View>
        ))}
      </View>
      <Hearts beat={hearts} style={{ right: 18, bottom: insets.bottom + 70 }} />

      {/* ── barre du bas ── */}
      <View style={[styles.bar, { bottom: kb, paddingBottom: kb ? 8 : insets.bottom + 6 }]}>
        <Pressable onPress={() => setShareOpen(true)} style={styles.barBtn} accessibilityLabel="Partager">
          <Ionicons name="arrow-redo-outline" size={22} color="#fff" />
        </Pressable>
        <View style={styles.input}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Écrire un commentaire…"
            placeholderTextColor="rgba(255,255,255,0.6)"
            style={styles.inputText}
            onSubmitEditing={sendChat}
            returnKeyType="send"
          />
          {draft.trim() ? (
            <Pressable onPress={sendChat} hitSlop={6}>
              <LinearGradient colors={goldGradient} style={styles.send}>
                <Ionicons name="send" size={14} color="#1D1405" />
              </LinearGradient>
            </Pressable>
          ) : (
            <Pressable onPress={() => setEmoji(true)} hitSlop={6} accessibilityLabel="Émojis">
              <Ionicons name="happy-outline" size={23} color="rgba(255,255,255,0.85)" />
            </Pressable>
          )}
        </View>
        {!isHost && queueOn && !onStageMe && (
          <Pressable
            onPress={() => (st.role === 'requested' ? void st.cancelRequest() : void st.request(pseudo))}
            style={[styles.joinBtn, st.role === 'requested' && { backgroundColor: 'rgba(255,255,255,0.15)' }]}
          >
            <Text style={[styles.joinText, st.role === 'requested' && { color: '#fff' }]}>{st.role === 'requested' ? 'Demande envoyée' : 'Participer'}</Text>
          </Pressable>
        )}
        {/* Grand Buzz et départages : le gros bouton BUZZ du candidat, à la place du cadeau */}
        {amCandidate && amPlayer && playing && p?.kind === 'buzz' ? (
          p.floor === me ? null : (
            <BuzzButton
              state={canBuzz ? 'open' : lockedList.includes(me) ? 'locked' : buzzBtn.state === 'late' ? 'late' : 'closed'}
              onPress={() => void pressBuzz()}
            />
          )
        ) : (
          gifts && (
            <Pressable onPress={() => setGiftOpen(true)} style={styles.gift} accessibilityLabel="Cadeaux">
              <LinearGradient colors={['#2A2F7A', '#10133F']} style={styles.giftIn}>
                <Ionicons name="gift" size={30} color={GOLD} />
              </LinearGradient>
            </Pressable>
          )
        )}
      </View>

      <GameThrowLayer events={throws.events} tileOf={(uid) => tiles.current.get(uid)} />
      <ThrowPicker
        open={giftOpen}
        onClose={() => setGiftOpen(false)}
        gold={GOLD}
        targets={onScene.map((id) => ({ id, uid: id, name: nameOf(id), photo: candOf(id)?.photo ?? '', real: !candOf(id)?.bot }))}
        onThrow={(uid, kind) => throws.throwAt(uid, kind)}
      />
      <EmojiSheet
        open={emoji}
        draft={draft}
        gold={GOLD}
        onClose={() => setEmoji(false)}
        onPick={(e) => setDraft((d) => d + e)}
        onBack={() => setDraft((d) => dropLast(d))}
        onSend={() => (sendChat(), setEmoji(false))}
      />
      <LiveShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        room={room}
        hostUid={isHost ? me : (follow?.uid ?? '')}
        hostPseudo={isHost ? pseudo : (follow?.pseudo ?? '')}
        title="Le Défi des Champions"
        gold={GOLD}
      />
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
          seatsFree={st.stage.filter((x) => !x).length}
          hostMuted={hostMuted}
          hostMic={hostMic}
          onAccept={(uid, ps) => void st.accept(uid, ps)}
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
          onEndLive={leave}
        />
      )}
    </View>
  );
}

// ── morceaux de l'écran ──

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

                <Text style={styles.deckSection}>FILE D’ATTENTE ({reqs.length})</Text>
                {reqs.length === 0 && <Text style={styles.deckEmpty}>Aucune demande. Partage ton live pour attirer des candidats !</Text>}
                {reqs.map((r, i) => (
                  <View key={r.uid} style={styles.person}>
                    <Text style={styles.order}>{i + 1}</Text>
                    <Avatar uid={r.uid} name={r.pseudo} size={36} />
                    <Text style={styles.personName} numberOfLines={1}>
                      @{r.pseudo}
                    </Text>
                    <Pressable onPress={() => p.onDecline(r.uid)} style={styles.small}>
                      <Ionicons name="close" size={16} color="#fff" />
                    </Pressable>
                    <Pressable
                      onPress={() => p.onAccept(r.uid, r.pseudo)}
                      disabled={p.seatsFree === 0}
                      style={[styles.accept, p.seatsFree === 0 && { opacity: 0.4 }]}
                    >
                      <Text style={styles.acceptText}>Accepter</Text>
                    </Pressable>
                  </View>
                ))}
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
  caption: { position: 'absolute', left: 12, zIndex: 31 },
  actionZone: { position: 'absolute', left: 12, right: 12, zIndex: 45 },
  answerBox: { padding: 12, borderRadius: 18, backgroundColor: '#06071C', borderWidth: 1.5, borderColor: GOLD },
  answerTitle: { color: GOLD, fontSize: 14, fontWeight: '900', marginBottom: 8 },
  answerRow: { flexDirection: 'row', gap: 8 },
  answerInput: { flex: 1, height: 44, borderRadius: 22, paddingHorizontal: 14, color: '#fff', fontSize: 16, backgroundColor: 'rgba(255,255,255,0.1)' },
  answerSend: { width: 44, height: 44, borderRadius: 22, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  passBtn: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.5)',
  },
  passText: { color: '#fff', fontSize: 13, fontWeight: '900' },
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
  bar: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingTop: 8, zIndex: 35 },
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
  person: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  personName: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '800' },
  order: { width: 18, color: GOLD, fontWeight: '900', textAlign: 'center' },
  small: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  accept: { height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  acceptText: { color: '#1D1405', fontSize: 13, fontWeight: '900' },
  down: { backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
  botPhoto: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderColor: GOLD },
});
