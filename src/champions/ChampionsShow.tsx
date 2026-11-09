import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, goldGradient } from '../theme';
import { useSession } from '../lib/session';
import { Avatar } from '../lib/profiles';
import { useFriendList } from '../games/GameSetup';
import { BOTS, type Bot } from '../games/bots';
import { useSfx } from '../games/sfx';
import { publishGame, sendMove, useGameState, useMoves } from '../games/gameSync';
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
import {
  DEFAULT_CONFIG,
  afterReveal,
  askQuestion,
  cancelQuestion,
  dropPlayer,
  giveFloor,
  isFinal,
  judge,
  newShow,
  nextRound,
  pickQuestion,
  ranking,
  readEndsAt,
  setPaused,
  tick,
  wordsAt,
  wordsOf,
  type ChampConfig,
  type HostId,
  type Mood,
  type Show,
} from './engine';
import { HOSTS, MOOD_OF, lineFor, type HostEvent } from './hosts';
import { QUESTIONS, type Question } from './questionBank';
import { check } from './answer';
import { useBuzzButton, useBuzzWinner } from './buzz';
import { GOLD, HostAvatar, HostCaption, StudioBackdrop } from './Studio';
import type { ChampStart } from './ChampionsSetup';

// Le Défi des Champions en direct.
// - L'hôte (celui qui a lancé le live) fait tourner le moteur de jeu sur son téléphone et publie l'état
//   (lives/{salle}/game/state). Il accepte les candidats, met en pause, annule une question, juge les réponses orales.
// - Le buzzer est arbitré par le serveur (buzz.ts) : le téléphone de l'hôte ne fait qu'apprendre qui a gagné.
// - Les candidats voient leur gros bouton BUZZ ; les spectateurs regardent, commentent, envoient des cadeaux,
//   et peuvent demander à participer.
// - Mode démo : tout se passe sur le téléphone, avec 3 candidats virtuels (non diffusé, pour essayer le jeu).
// Animateur IA : en phase 1, ses répliques sont écrites à l'avance et affichées en sous-titres (pas encore de voix).

type Line = { text: string; mood: Mood; at: number };
type Cand = { id: string; name: string; photo?: number | string; bot?: Bot };
/** Ce que l'hôte publie pour tout le live */
type Remote = {
  show: Show | null;
  host: HostId;
  rounds: number;
  perRound: number;
  answerSec: number;
  title: string;
  gifts: boolean;
  queue: boolean;
  seats: number;
  line: Line | null;
  hostMuted: boolean;
  names: Record<string, string>;
  /** champs lus par les règles du serveur pour le buzzer */
  buzzKey: string | null;
  locked: string[];
  sentAt: number;
};

const DEMO_BOTS: Bot[] = [BOTS.difficile[0], BOTS.facile[0], BOTS.difficile[3]];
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

/** Une horloge qui avance (pour les chronomètres et la lecture mot à mot) */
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

  // amis seulement : les amis (abonnés dans les deux sens) peuvent demander à participer
  const friends = useFriendList(isHost && cfg.visibility === 'amis');
  const invited = useMemo(() => friends.list.filter((u) => friends.friends.has(u)).slice(0, 20), [friends.list, friends.friends]);
  const st = useStage(room, { host: isHost, slots: cfg.seats, pseudo, seating: isHost ? { friends: cfg.visibility === 'amis', invited } : undefined });

  // ── état publié par l'hôte (côté candidats et spectateurs) ──
  const remote = useGameState<Remote>(follow && !ended ? follow.room : null);
  const skew = useRef(0);
  useEffect(() => {
    if (!remote) return;
    skew.current = Date.now() - (remote.sentAt || Date.now());
    setPulse((n) => n + 1);
  }, [remote]);

  // ── côté hôte : la partie ──
  const [show, setShow] = useState<Show | null>(null);
  const showRef = useRef<Show | null>(null);
  showRef.current = show;
  const qRef = useRef<Question | null>(null);
  const used = useRef(new Set<string>());
  const [line, setLine] = useState<Line | null>(null);
  const [hostMuted, setHostMuted] = useState(false);
  // ordres envoyés à l'animateur 3D du plateau (s'il est dans le live) ; branché plus bas, une fois la salle vidéo prête
  const hostCmd = useRef<(c: HostCmd) => void>(() => {});
  const say = useCallback(
    (ev: HostEvent, vars: Parameters<typeof lineFor>[2] = {}) => {
      const text = lineFor(cfg.host, ev, vars);
      setLine({ text, mood: MOOD_OF[ev], at: Date.now() });
      hostCmd.current(sayCmd(text, MOOD_OF[ev]));
    },
    [cfg.host],
  );

  // candidats : moi + 3 virtuels (démo), ou les personnes sur scène (live)
  const cands: Cand[] = useMemo(() => {
    if (demo) return [{ id: me, name: 'Toi' }, ...DEMO_BOTS.map((b) => ({ id: b.id, name: b.name, photo: b.photo, bot: b }))];
    const names = isHost ? st.names : (remote?.names ?? st.names);
    return st.stage.filter(Boolean).map((uid) => ({ id: uid, name: names[uid] || 'Candidat' }));
  }, [demo, me, isHost, st.stage, st.names, remote?.names]);
  const candOf = (id: string | null | undefined) => cands.find((c) => c.id === id);
  const nameOf = (id: string | null | undefined) =>
    id === me && demo ? 'Toi' : (candOf(id)?.name ?? (isHost ? st.names : remote?.names)?.[id ?? ''] ?? 'Candidat');

  // ce qui s'affiche : ma partie (hôte) ou celle publiée par l'hôte
  const view: Show | null = isHost ? show : (remote?.show ?? null);
  const shownLine = isHost ? line : (remote?.line ?? null);
  const muteAi = isHost ? hostMuted : !!remote?.hostMuted;
  const host: HostId = isHost ? cfg.host : (remote?.host ?? 'yves');
  const rounds = isHost ? cfg.rounds : (remote?.rounds ?? 3);
  const perRound = isHost ? cfg.perRound : (remote?.perRound ?? 5);
  const gifts = isHost ? cfg.gifts : (remote?.gifts ?? true);
  const queueOn = isHost ? cfg.queue : (remote?.queue ?? true);
  const running = !!view && view.phase !== 'champion';
  const now = useNow(!!view && (view.phase === 'reading' || view.phase === 'answer'));
  const hostNow = isHost ? now : now - skew.current;

  // ── publication (live) ──
  useEffect(() => {
    if (!isHost || !liveRoom) return;
    const names = Object.fromEntries(cands.map((c) => [c.id, c.name]));
    const r: Remote = {
      show,
      host: cfg.host,
      rounds: cfg.rounds,
      perRound: cfg.perRound,
      answerSec: cfg.answerSec,
      title: cfg.title,
      gifts: cfg.gifts,
      queue: cfg.queue,
      seats: cfg.seats,
      line,
      hostMuted,
      names,
      buzzKey: show?.buzzKey ?? null,
      locked: show?.locked ?? [],
      sentAt: Date.now(),
    };
    void publishGame(liveRoom, r as unknown as Record<string, unknown>).catch(() => {});
  }, [isHost, liveRoom, show, line, hostMuted, cands, cfg]);

  // ── le déroulé de l'émission (hôte) : une seule action en attente, mise de côté pendant une pause ──
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const later = useCallback((fn: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    pending.current = fn;
    timer.current = setTimeout(() => {
      pending.current = null;
      timer.current = null;
      fn();
    }, ms);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const ask = useCallback(
    (base: Show) => {
      const q = pickQuestion(QUESTIONS, cfg, base.round, used.current);
      if (!q) {
        // plus de questions dans la catégorie : on recommence la banque
        used.current.clear();
      }
      const qq = q ?? pickQuestion(QUESTIONS, cfg, base.round, used.current);
      if (!qq) return;
      used.current.add(qq.id);
      qRef.current = qq;
      setShow(askQuestion(base, qq, cfg, Date.now()));
      // l'animateur lit la question (il sera coupé net si quelqu'un buzze)
      hostCmd.current({ type: 'read', text: qq.text });
      say('question');
    },
    [cfg, say],
  );

  const startGame = () => {
    const ids = cands.slice(0, cfg.seats).map((c) => c.id);
    if (ids.length < 2) return Alert.alert('Pas assez de candidats', 'Il faut au moins 2 candidats sur scène pour lancer la partie.');
    const s = newShow(ids, Date.now().toString(36));
    setShow(s);
    // l'animateur entre sur scène, marche jusqu'au centre et salue
    hostCmd.current({ type: 'enter' });
    say('intro');
    later(() => {
      say('welcome', { names: ids.map(nameOf) });
      later(() => {
        say('start', { round: 1 });
        later(() => {
          const cur = showRef.current;
          if (cur) ask(cur);
        }, 2200);
      }, 3400);
    }, 3200);
  };

  // le temps passe : fin de lecture, délais de buzz et de réponse
  useEffect(() => {
    if (!isHost || !show || show.paused || (show.phase !== 'reading' && show.phase !== 'answer')) return;
    const t = setInterval(() => setShow((s) => (s ? tick(s, qRef.current, cfg, Date.now()) : s)), 200);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, show?.phase, show?.paused, cfg]);

  // ce qui vient de changer : l'animateur réagit, et l'émission enchaîne
  const prev = useRef<Show | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = show;
    if (!isHost || !show || !p || show.paused) return;
    const q = qRef.current;
    if (show.phase === 'answer' && p.phase !== 'answer') {
      // buzz : l'animateur se tait tout de suite et se tourne vers le candidat
      hostCmd.current({ type: 'stop', seat: Math.max(0, show.players.indexOf(show.floor ?? '')) });
      say('buzz', { name: nameOf(show.floor) });
    } else if (show.phase === 'reading' && p.phase === 'answer' && show.result && !show.result.ok) {
      const timedOut = p.floorEndsAt <= Date.now() + 50;
      say(timedOut ? 'timeout' : 'wrong', { name: nameOf(show.result.uid) });
    } else if (show.phase === 'reveal' && p.phase !== 'reveal') {
      if (show.result?.ok) say('good', { name: nameOf(show.result.uid), answer: q?.answer });
      else if (show.result?.answer === '—') say('cancel');
      else say('nobody', { answer: q?.answer });
      later(
        () => {
          const cur = showRef.current;
          if (!cur) return;
          const n = afterReveal(cur, cfg);
          if (n.phase === 'reading' && !n.q) ask(n);
          else setShow(n);
        },
        show.result?.fact ? 4200 : 3200,
      );
    } else if (show.phase === 'roundEnd' && p.phase !== 'roundEnd') {
      say('roundEnd', { round: show.round });
      // les éliminés redescendent parmi les spectateurs
      if (liveRoom) for (const uid of show.justOut) void st.remove(uid).catch(() => {});
      later(() => {
        if (show.justOut.length) say('out', { names: show.justOut.map(nameOf) });
        later(() => {
          const cur = showRef.current;
          if (!cur) return;
          const n = nextRound(cur);
          setShow(n);
          if (isFinal(n, cfg)) say('final', { names: n.players.map(nameOf) });
          else say('start', { round: n.round });
          later(() => ask(showRef.current ?? n), 2600);
        }, 3200);
      }, 3000);
    } else if (show.phase === 'champion' && p.phase !== 'champion') {
      hostCmd.current({ type: 'celebrate' });
      say('champion', { name: nameOf(show.champion) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  // ── le buzzer ──
  // live : le serveur désigne le premier buzz, l'hôte donne la parole
  useBuzzWinner(isHost ? liveRoom : null, show?.buzzKey ?? null, (uid) => setShow((s) => (s ? giveFloor(s, uid, cfg, Date.now()) : s)));
  // candidat (live)
  const onStageMe = !!follow && st.stage.includes(me);
  const amPlayer = !!view?.players.includes(me);
  const buzzBtn = useBuzzButton(follow && !ended ? follow.room : null, view?.buzzKey ?? null, me);
  const canBuzz = !!view && view.phase === 'reading' && !view.paused && !!view.buzzKey && amPlayer && !view.locked.includes(me) && (demo || buzzBtn.canPress);
  const pressBuzz = async () => {
    if (!canBuzz) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    // démo : pas de serveur, le premier appui sur ce téléphone gagne
    if (demo) return setShow((s) => (s ? giveFloor(s, me, cfg, Date.now()) : s));
    const r = await buzzBtn.press();
    if (r === 'late') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  };

  // réponses tapées ou QCM des candidats (live) : l'hôte les reçoit et le moteur tranche
  const [typed, setTyped] = useState<{ uid: string; text: string; verdict: string } | null>(null);
  useMoves(isHost ? liveRoom : null, (m) => {
    const s = showRef.current;
    const q = qRef.current;
    if (!s || !q || s.phase !== 'answer' || m.uid !== s.floor || m.key !== `${s.game}-${s.round}-${s.qNo}-${s.attempt}`) return;
    if (typeof m.choice === 'string') return setShow(judge(s, m.choice === q.answer, q, cfg, Date.now(), m.choice));
    if (typeof m.text === 'string') {
      const v = check(m.text, q);
      if (v === 'close') return setTyped({ uid: m.uid, text: m.text, verdict: 'presque' });
      setShow(judge(s, v === 'ok', q, cfg, Date.now(), m.text));
    }
  });
  useEffect(() => setTyped(null), [show?.floor, show?.qNo]);
  const answerKey = view ? `${view.game}-${view.round}-${view.qNo}-${view.attempt}` : '';
  const seq = useRef(0);
  const answerChoice = (choice: string) => {
    if (!view || view.floor !== me) return;
    const q = qRef.current;
    if (demo && q) return setShow((s) => (s ? judge(s, choice === q.answer, q, cfg, Date.now(), choice) : s));
    if (follow) void sendMove(follow.room, { seq: ++seq.current, key: answerKey, choice });
  };
  const answerText = (text: string) => {
    if (!view || view.floor !== me || !text.trim()) return;
    const q = qRef.current;
    if (demo && q) {
      const v = check(text, q);
      return setShow((s) => (s ? judge(s, v !== 'no', q, cfg, Date.now(), text) : s));
    }
    if (follow) void sendMove(follow.room, { seq: ++seq.current, key: answerKey, text: text.slice(0, 80) });
  };

  // ── candidats virtuels (démo seulement) : ils buzzent et répondent avec plus ou moins de réussite ──
  useEffect(() => {
    const show = showRef.current;
    if (!demo || !show || show.phase !== 'reading' || show.paused || !show.buzzKey || !qRef.current) return;
    const q = qRef.current;
    const total = wordsOf(q.text).length;
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const b of DEMO_BOTS) {
      if (!show.players.includes(b.id) || show.locked.includes(b.id)) continue;
      const knows = Math.random() < 0.55 + 0.12 * b.skill - 0.1 * q.difficulty;
      if (!knows && Math.random() < 0.7) continue;
      // il buzze après avoir entendu une bonne partie de la question
      const at = show.readFrom + Math.ceil(total * (0.45 + Math.random() * 0.6));
      const ms = Math.max(900, ((at - show.readFrom) / 2.6) * 1000 + Math.random() * 1800);
      timers.push(setTimeout(() => setShow((s) => (s && s.buzzKey === show.buzzKey ? giveFloor(s, b.id, cfg, Date.now()) : s)), ms));
    }
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, show?.buzzKey, show?.paused, cfg]);
  useEffect(() => {
    const show = showRef.current;
    if (!demo || !show || show.phase !== 'answer' || show.paused || !show.floor || show.floor === me) return;
    const q = qRef.current;
    const bot = DEMO_BOTS.find((b) => b.id === show.floor);
    if (!q || !bot) return;
    const t = setTimeout(
      () => {
        const ok = Math.random() < 0.5 + 0.15 * bot.skill - 0.08 * q.difficulty;
        const wrong = q.choices.filter((c) => c !== q.answer)[Math.floor(Math.random() * 3)];
        setShow((s) => (s && s.floor === bot.id ? judge(s, ok, q, cfg, Date.now(), ok ? q.answer : wrong) : s));
      },
      1500 + Math.random() * 1500,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, show?.floor, show?.phase, show?.paused, me, cfg]);

  // un candidat quitte la scène en pleine partie (exclu, parti) : il sort du jeu
  useEffect(() => {
    if (!isHost || demo || !show || show.phase === 'champion') return;
    for (const uid of show.players) if (!st.stage.includes(uid)) setShow((s) => (s ? dropPlayer(s, uid, cfg, qRef.current, Date.now()) : s));
  }, [isHost, demo, st.stage, show, cfg]);

  // ── commandes de l'hôte ──
  const togglePause = () =>
    setShow((s) => {
      if (!s) return s;
      const paused = !s.paused;
      if (paused) {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        say('paused');
      } else if (pending.current) later(pending.current, 1200);
      return setPaused(s, paused, Date.now());
    });
  const cancelQ = () => setShow((s) => (s && (s.phase === 'reading' || s.phase === 'answer') ? cancelQuestion(s) : s));
  const judgeOral = (ok: boolean) => {
    const q = qRef.current;
    if (q) setShow((s) => (s ? judge(s, ok, q, cfg, Date.now()) : s));
  };
  const endGame = () =>
    Alert.alert('Terminer la partie ?', 'Le classement actuel désigne le champion. Le live continue.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Terminer',
        onPress: () => {
          if (timer.current) clearTimeout(timer.current);
          setShow((s) => (s ? { ...s, phase: 'champion', q: null, buzzKey: null, champion: ranking(s)[0] ?? null } : s));
        },
      },
    ]);
  const newGame = () => {
    if (timer.current) clearTimeout(timer.current);
    pending.current = null;
    setShow(null);
    setLine(null);
  };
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
  const phase = view?.phase;
  const media = useLiveMedia(room, {
    // l'hôte parle s'il le veut, sans obligation de caméra ; un candidat a sa caméra
    publish: isHost || onStageMe,
    camera: onStageMe,
    // pendant la lecture, les micros des candidats sont coupés ; celui qui a buzzé a la parole
    mic: isHost ? hostMic : onStageMe && !st.muted.includes(me) && (!running || (phase !== 'reading' && phase !== 'answer') || view?.floor === me),
    name: pseudo,
  });
  // l'animateur 3D (participant « animateur » de la salle) : on lui envoie les ordres, et on affiche son plateau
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
      const m = {
        id: String(Date.now()),
        pseudo: DEMO_VIEWERS[Math.floor(Math.random() * DEMO_VIEWERS.length)],
        text: DEMO_CHAT[Math.floor(Math.random() * DEMO_CHAT.length)].replace('{host}', HOSTS[cfg.host].name),
      };
      setDemoChat((c) => (c[c.length - 1]?.text === m.text ? c : [...c.slice(-6), m]));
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
    if (demo) setDemoChat((c) => [...c.slice(-6), { id: String(Date.now()), pseudo: pseudo || 'Toi', text: t }]);
    else if (room) void sendLiveMessage(room, pseudo, t).catch(() => {});
  };
  const throws = useGameThrows(room, me, pseudo);
  const tiles = useRef(new Map<string, React.ComponentRef<typeof View>>());
  const [giftOpen, setGiftOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [deck, setDeck] = useState(false);
  const [myAnswer, setMyAnswer] = useState('');
  useEffect(() => setMyAnswer(''), [view?.floor]);

  // ── effets (chez tout le monde) : son, éclair, vibration ──
  const sfx = useSfx(true);
  const [flash, setFlash] = useState<'good' | 'wrong' | 'buzz' | null>(null);
  const fxPrev = useRef<Show | null>(null);
  useEffect(() => {
    const p = fxPrev.current;
    fxPrev.current = view;
    if (!view || !p) return;
    if (view.phase === 'answer' && p.phase !== 'answer') {
      sfx('turn');
      setFlash('buzz');
      if (view.floor === me) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else if (view.phase === 'reveal' && p.phase !== 'reveal' && view.result?.ok) {
      sfx('ok');
      setFlash('good');
    } else if (view.phase === 'reading' && p.phase === 'answer') {
      sfx('no');
      setFlash('wrong');
    } else if (view.phase === 'champion' && p.phase !== 'champion') sfx('win');
    else if (view.phase === 'reading' && p.qNo !== view.qNo) sfx('tick');
    const t = setTimeout(() => setFlash(null), 1000);
    return () => clearTimeout(t);
  }, [view, me, sfx]);

  // ── mise en page ──
  const talking = !!shownLine && Date.now() - shownLine.at < 2600;
  // Disposition : les candidats sur toute la hauteur à droite (jamais recouverts) ;
  // à gauche, une zone réservée pour ce que dit l'animateur et la question (sa taille suit la longueur du texte) ;
  // l'animateur au milieu de la scène ; commentaires en bas à gauche, BUZZ en bas à droite.
  const stageTop = insets.top + 92;
  const barTop = height - insets.bottom - 58;
  const tileW = Math.min(118, width * 0.28);
  const tileH = Math.min(tileW * 1.3, (barTop - 44 - stageTop - 3 * 8) / 4);
  const leftW = width - tileW - 8 - 8 - 10;
  const chatBottom = insets.bottom + 62;
  const zoneBottom = chatBottom + 66;
  const players = view ? view.players : cands.slice(0, isHost ? cfg.seats : (remote?.seats ?? 4)).map((c) => c.id);
  const seatsN = isHost ? cfg.seats : (remote?.seats ?? 4);
  const amCandidate = demo || onStageMe;
  const viewers = isHost ? onAir.viewers : (followAir?.viewers ?? 0);

  if (ended) return <LiveEndedScreen host={follow?.pseudo} onClose={onClose} />;

  return (
    <View style={styles.root}>
      {aiStage ? (
        // le plateau 3D en direct (rendu sur le serveur) : l'animateur entre, marche, parle, réagit
        <CameraFeed trackRef={aiStage} style={StyleSheet.absoluteFill} />
      ) : (
        <StudioBackdrop flash={flash} />
      )}
      {!aiStage && <HostAvatar host={host} mood={shownLine?.mood ?? 'neutral'} talking={talking && !muteAi} top={stageTop - 20} width={width - tileW - 4} />}

      {/* ── en haut : logo, animateur, LIVE, régie ── */}
      <View style={[styles.top, { paddingTop: insets.top + 4 }]}>
        <Pressable onPress={leave} hitSlop={10} style={styles.round} accessibilityLabel={isHost && liveRoom ? 'Terminer le live' : 'Fermer'}>
          <Ionicons name="close" size={22} color="#fff" />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={styles.logoSmall}>Le Défi des</Text>
          <Text style={styles.logo}>Champions</Text>
        </View>
        {demo ? (
          <View style={[styles.liveBadge, { backgroundColor: '#5B5BD6' }]}>
            <Text style={styles.liveText}>DÉMO</Text>
          </View>
        ) : (
          <View style={styles.liveRow}>
            <View style={styles.liveBadge}>
              <Text style={styles.liveText}>LIVE</Text>
            </View>
            <Ionicons name="eye" size={13} color="#fff" />
            <Text style={styles.viewers}>{viewers}</Text>
          </View>
        )}
        {isHost && (
          <Pressable onPress={() => setDeck(true)} hitSlop={8} style={[styles.round, { marginLeft: 6 }]} accessibilityLabel="Régie">
            <Ionicons name="options" size={20} color="#fff" />
            {st.requests.length > 0 && (
              <View style={styles.dot}>
                <Text style={styles.dotText}>{st.requests.length}</Text>
              </View>
            )}
          </Pressable>
        )}
      </View>
      <View style={[styles.hostChip, { top: insets.top + 56 }]}>
        <Ionicons name="trophy" size={14} color={GOLD} />
        <Text style={styles.hostChipText}>
          {HOSTS[host].name} <Text style={{ fontWeight: '600', color: 'rgba(255,255,255,0.75)' }}>({HOSTS[host].role})</Text>
        </Text>
        {muteAi ? <Ionicons name="volume-mute" size={14} color="#F7A49B" /> : talking ? <Ionicons name="pulse" size={14} color={GOLD} /> : null}
      </View>

      {/* ── les candidats, à droite ── */}
      <View style={[styles.column, { top: stageTop, width: tileW }]} pointerEvents="box-none">
        {/* pendant une partie : seulement les candidats encore en jeu (les éliminés redescendent) ; avant : les places */}
        {Array.from({ length: view ? view.players.length : seatsN }).map((_, i) => {
          const id = players[i];
          if (!id) return <EmptySeat key={`e${i}`} w={tileW} h={tileH} />;
          const c = candOf(id);
          return (
            <Tile
              key={id}
              refFn={(v) => {
                if (v) tiles.current.set(id, v);
              }}
              w={tileW}
              h={tileH}
              name={nameOf(id)}
              uid={c?.bot ? undefined : id}
              photo={c?.photo}
              track={!demo ? media.cameraOf(id === me ? 'me' : id) : null}
              mirror={id === me}
              score={view?.scores[id] ?? 0}
              floor={view?.floor === id}
              locked={!!view?.locked.includes(id) && view.phase !== 'reveal'}
              muted={st.muted.includes(id)}
              speaking={!demo && media.speakers().has(id === me ? 'me' : id)}
              crown={!!view && ranking(view)[0] === id && (view.scores[id] ?? 0) > 0}
            />
          );
        })}
      </View>

      {/* ── zone réservée à gauche : ce que dit l'animateur, puis la question (ou l'accueil, la fin de manche) ── */}
      <View style={[styles.zone, { left: 10, width: leftW, top: stageTop + 40, bottom: zoneBottom }]} pointerEvents="box-none">
        <HostCaption host={host} text={shownLine?.text ?? null} at={shownLine?.at ?? 0} muted={muteAi} />
        {view && view.q && (view.phase === 'reading' || view.phase === 'answer' || view.phase === 'reveal') && (
          <QuestionCard
            show={view}
            now={hostNow}
            rounds={rounds}
            perRound={perRound}
            floorName={nameOf(view.floor)}
            resultName={nameOf(view.result?.uid)}
            mine={view.floor === me}
            onChoice={answerChoice}
          />
        )}
        {!view && (
          <Lobby
            isHost={isHost}
            demo={demo}
            count={players.filter(Boolean).length}
            seats={seatsN}
            requests={st.requests.length}
            onStart={startGame}
            onQueue={() => setDeck(true)}
            host={HOSTS[host].name}
          />
        )}
        {view?.phase === 'roundEnd' && <RoundEnd show={view} nameOf={nameOf} rounds={rounds} />}
        {/* j'ai la parole sur une question orale : je réponds à voix haute (ou je tape, en démo c'est obligatoire) */}
        {amCandidate && view?.phase === 'answer' && view.floor === me && view.q?.kind === 'oral' && (
          <View style={styles.answerBox}>
            <Text style={styles.answerTitle}>{demo ? 'Tape ta réponse' : 'Réponds à voix haute !'}</Text>
            <View style={styles.answerRow}>
              <TextInput
                value={myAnswer}
                onChangeText={setMyAnswer}
                autoFocus={demo}
                placeholder={demo ? 'Ta réponse…' : 'ou tape-la ici…'}
                placeholderTextColor="rgba(255,255,255,0.45)"
                style={styles.answerInput}
                returnKeyType="send"
                onSubmitEditing={() => {
                  answerText(myAnswer);
                  Keyboard.dismiss();
                }}
              />
              <Pressable
                onPress={() => {
                  answerText(myAnswer);
                  Keyboard.dismiss();
                }}
                style={styles.answerSend}
              >
                <Ionicons name="send" size={16} color="#1D1405" />
              </Pressable>
            </View>
          </View>
        )}

        {/* ── hôte : juger une réponse orale (la réponse officielle n'est visible que de l'hôte) ── */}
        {isHost && !demo && show?.phase === 'answer' && show.floor && show.q?.kind === 'oral' && qRef.current && (
          <View style={styles.judge}>
            <Text style={styles.judgeTitle}>{nameOf(show.floor)} répond…</Text>
            <Text style={styles.judgeAnswer}>
              Réponse : <Text style={{ color: GOLD }}>{qRef.current.answer}</Text>
              {qRef.current.accept.length ? <Text style={styles.judgeAlso}> (aussi : {qRef.current.accept.slice(0, 3).join(', ')})</Text> : null}
            </Text>
            {typed?.uid === show.floor && (
              <Text style={styles.judgeAlso}>
                Réponse tapée : « {typed.text} » ({typed.verdict})
              </Text>
            )}
            <View style={styles.judgeRow}>
              <Pressable onPress={() => judgeOral(false)} style={[styles.judgeBtn, { backgroundColor: 'rgba(240,80,80,0.9)' }]}>
                <Ionicons name="close" size={20} color="#fff" />
                <Text style={styles.judgeBtnText}>Mauvaise</Text>
              </Pressable>
              <Pressable onPress={() => judgeOral(true)} style={[styles.judgeBtn, { backgroundColor: '#2BB673' }]}>
                <Ionicons name="checkmark" size={20} color="#fff" />
                <Text style={styles.judgeBtnText}>Bonne</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {view?.phase === 'champion' && <Champion name={nameOf(view.champion)} show={view} nameOf={nameOf} isHost={isHost} onNew={newGame} onEnd={leave} />}
      {view?.paused && (
        <View style={styles.paused} pointerEvents="none">
          <Ionicons name="pause-circle" size={54} color={GOLD} />
          <Text style={styles.pausedText}>Pause</Text>
        </View>
      )}

      {/* ── commentaires ── */}
      <View style={[styles.chat, { bottom: chatBottom, width: leftW }]} pointerEvents="none">
        {chat.map((m) => (
          <Text key={m.id} style={styles.chatLine} numberOfLines={1}>
            <Text style={styles.chatWho}>{m.pseudo} </Text>
            {m.text}
          </Text>
        ))}
      </View>

      {/* ── barre du bas : partager, commenter, cadeaux, participer ── */}
      <View style={[styles.bar, { paddingBottom: insets.bottom + 8 }]}>
        <Pressable onPress={() => setShareOpen(true)} style={styles.barBtn} accessibilityLabel="Partager">
          <Ionicons name="arrow-redo-outline" size={22} color="#fff" />
        </Pressable>
        <View style={styles.input}>
          <Pressable onPress={() => setEmoji(true)} hitSlop={6} accessibilityLabel="Émojis">
            <Ionicons name="happy-outline" size={21} color="rgba(255,255,255,0.8)" />
          </Pressable>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Écrire un commentaire…"
            placeholderTextColor="rgba(255,255,255,0.55)"
            style={styles.inputText}
            onSubmitEditing={sendChat}
            returnKeyType="send"
          />
          {!!draft.trim() && (
            <Pressable onPress={sendChat} hitSlop={6}>
              <LinearGradient colors={goldGradient} style={styles.send}>
                <Ionicons name="send" size={14} color="#1D1405" />
              </LinearGradient>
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
        {/* candidat en jeu : le gros bouton BUZZ, à la place des cadeaux (jamais caché par le clavier ou les commentaires) */}
        {amCandidate && amPlayer && running ? (
          // j'ai la parole : plus besoin du bouton (il cacherait la proposition D)
          view?.floor === me ? null : (
            <BuzzButton
              state={view?.floor === me ? 'mine' : canBuzz ? 'open' : view?.locked.includes(me) ? 'locked' : buzzBtn.state === 'late' ? 'late' : 'closed'}
              onPress={() => void pressBuzz()}
            />
          )
        ) : (
          gifts && (
            <Pressable onPress={() => setGiftOpen(true)} style={styles.gift} accessibilityLabel="Cadeaux">
              <LinearGradient colors={goldGradient} style={styles.giftIn}>
                <Ionicons name="gift" size={22} color="#1D1405" />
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
        targets={players.filter(Boolean).map((id) => ({ id, uid: id, name: nameOf(id), photo: candOf(id)?.photo ?? '', real: !candOf(id)?.bot }))}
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
          show={show}
          names={nameOf}
          requests={st.requests}
          stage={st.stage.filter(Boolean)}
          muted={st.muted}
          seatsFree={st.stage.filter((x) => !x).length}
          hostMuted={hostMuted}
          hostMic={hostMic}
          onAccept={(uid, p) => void st.accept(uid, p)}
          onDecline={(uid) => void st.decline(uid)}
          onMute={(uid) => void st.toggleMute(uid)}
          onKick={(uid) => void st.remove(uid)}
          onStart={startGame}
          onPause={togglePause}
          onCancelQ={cancelQ}
          onEndGame={endGame}
          onNewGame={newGame}
          onMuteHost={() => {
            // couper l'animateur : il se tait tout de suite
            if (!hostMuted && liveRoom) media.sendData(HOST_TOPIC, { type: 'stop' }, true);
            setHostMuted((m) => !m);
          }}
          onHostMic={() => setHostMic((m) => !m)}
          onEndLive={leave}
        />
      )}
    </View>
  );
}

// ── morceaux de l'écran ──

function Tile(p: {
  refFn: (v: React.ComponentRef<typeof View> | null) => void;
  w: number;
  h: number;
  name: string;
  uid?: string;
  photo?: number | string;
  track: ReturnType<ReturnType<typeof useLiveMedia>['cameraOf']>;
  mirror: boolean;
  score: number;
  floor: boolean;
  locked: boolean;
  muted: boolean;
  speaking: boolean;
  crown: boolean;
}) {
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!p.floor) return void glow.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 420, useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0.4, duration: 420, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [p.floor, glow]);
  return (
    <Animated.View
      ref={p.refFn}
      style={[styles.tile, { width: p.w, height: p.h, opacity: p.locked ? 0.45 : 1, transform: [{ scale: p.floor ? 1.08 : 1 }] }, p.floor && styles.tileFloor]}
    >
      {p.track ? (
        <CameraFeed trackRef={p.track} mirror={p.mirror} style={StyleSheet.absoluteFill} />
      ) : p.photo ? (
        <Image source={typeof p.photo === 'string' ? { uri: p.photo } : p.photo} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#1A1F4A' }]}>
          <Avatar uid={p.uid} name={p.name} size={Math.min(p.w, p.h) * 0.62} />
        </View>
      )}
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.85)']} locations={[0.55, 1]} style={StyleSheet.absoluteFill} />
      {p.crown && <Text style={styles.crown}>👑</Text>}
      <View style={styles.tileMic}>
        <Ionicons name={p.muted ? 'mic-off' : 'mic'} size={12} color={p.muted ? '#F7A49B' : p.speaking ? GOLD : '#fff'} />
      </View>
      {p.floor && (
        <View style={styles.buzzTag}>
          <Text style={styles.buzzTagText}>BUZZ !</Text>
        </View>
      )}
      <View style={styles.tileFoot}>
        <Text style={styles.tileName} numberOfLines={1}>
          {p.name}
        </Text>
        <View style={styles.pts}>
          <Text style={styles.ptsText}>{p.score} pts</Text>
        </View>
      </View>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.tileGlow, { opacity: glow }]} />
    </Animated.View>
  );
}

function EmptySeat({ w, h }: { w: number; h: number }) {
  return (
    <View style={[styles.tile, styles.empty, { width: w, height: h }]}>
      <Ionicons name="person-add-outline" size={22} color="rgba(243,210,122,0.6)" />
      <Text style={styles.emptyText}>Place libre</Text>
    </View>
  );
}

function QuestionCard({
  show,
  now,
  rounds,
  perRound,
  floorName,
  resultName,
  mine,
  onChoice,
}: {
  show: Show;
  now: number;
  rounds: number;
  perRound: number;
  floorName: string;
  resultName: string;
  mine: boolean;
  onChoice: (c: string) => void;
}) {
  const q = show.q!;
  const words = wordsOf(q.text);
  const n = wordsAt(show, now);
  const read = words.slice(0, n).join(' ');
  const rest = words.slice(n).join(' ');
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: 450, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }).start();
  }, [q.id, enter]);
  const allRead = n >= words.length;
  // la taille du texte suit sa longueur (la carte reste dans la zone de gauche)
  const size = q.text.length < 50 ? 20 : q.text.length < 90 ? 18 : q.text.length < 130 ? 16.5 : 15;
  const showChoices = q.kind === 'qcm' && (allRead || show.phase !== 'reading');
  // chrono : réponse en cours, ou dernières secondes pour buzzer
  const left =
    show.phase === 'answer'
      ? show.floorEndsAt - now
      : show.phase === 'reading' && show.openEndsAt
        ? show.openEndsAt - now
        : show.phase === 'reading'
          ? readEndsAt(show) - now
          : 0;
  const secs = Math.max(0, Math.ceil(left / 1000));
  const r = show.result;
  return (
    <Animated.View style={[styles.qWrap, { opacity: enter, transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }]}>
      <LinearGradient colors={['rgba(24,30,90,0.92)', 'rgba(10,12,40,0.94)']} style={styles.qCard}>
        <View style={styles.qHead}>
          <View style={styles.roundPill}>
            <Text style={styles.roundText}>{show.round >= rounds ? 'Finale' : `Manche ${show.round}/${rounds}`}</Text>
          </View>
          <View style={styles.dots}>
            {Array.from({ length: perRound }).map((_, i) => (
              <View key={i} style={[styles.qDot, i < show.qNo - 1 && styles.qDotDone, i === show.qNo - 1 && styles.qDotNow]} />
            ))}
          </View>
          <View style={[styles.timer, show.phase === 'answer' && secs <= 3 && { borderColor: '#FF6B6B' }]}>
            <Text style={styles.timerText}>{show.phase === 'reveal' ? '✓' : `${secs}s`}</Text>
          </View>
        </View>
        {show.phase === 'answer' && (
          <Text style={styles.floorLine}>
            <Ionicons name="flash" size={13} color={GOLD} /> {mine ? 'À toi de répondre !' : `${floorName} a la parole`}
          </Text>
        )}
        <Text style={[styles.qText, { fontSize: size, lineHeight: Math.round(size * 1.3) }]}>
          {read}
          {!!rest && <Text style={{ color: 'transparent' }}> {rest}</Text>}
          {show.phase === 'reading' && !allRead && <Text style={{ color: GOLD }}> …</Text>}
        </Text>
        {q.kind === 'oral' && show.phase !== 'reveal' && <Text style={styles.oralHint}>Question orale · buzze pour répondre</Text>}
        {showChoices && (
          <View style={styles.choices}>
            {q.choices!.map((c, i) => {
              const good = show.phase === 'reveal' && r?.answer === c;
              const bad = r?.given === c && !r.ok;
              return (
                <Pressable
                  key={c}
                  disabled={!mine || show.phase !== 'answer'}
                  onPress={() => onChoice(c)}
                  style={[styles.choice, good && styles.choiceGood, bad && styles.choiceBad, mine && show.phase === 'answer' && styles.choiceLive]}
                >
                  <View style={styles.letter}>
                    <Text style={styles.letterText}>{'ABCD'[i]}</Text>
                  </View>
                  <Text style={[styles.choiceText, good && { color: '#1D1405' }]} numberOfLines={2}>
                    {c}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
        {show.phase === 'reveal' && r && (
          <View style={styles.reveal}>
            <Text style={[styles.revealTitle, { color: r.ok ? '#6EE7A8' : GOLD }]}>
              {r.ok ? `✓ ${resultName} : bonne réponse !` : r.answer === '—' ? 'Question annulée' : `Réponse : ${r.answer}`}
            </Text>
            {/* QCM : la bonne proposition est déjà en or ; question orale : la réponse en grand et l'anecdote */}
            {r.ok && q.kind === 'oral' && <Text style={styles.revealAnswer}>{r.answer}</Text>}
            {!!r.fact && q.kind === 'oral' && (
              <Text style={styles.fact} numberOfLines={2}>
                {r.fact}
              </Text>
            )}
          </View>
        )}
      </LinearGradient>
    </Animated.View>
  );
}

function BuzzButton({ state, onPress }: { state: 'open' | 'closed' | 'locked' | 'late' | 'mine'; onPress: () => void }) {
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
  const label = state === 'mine' ? 'À TOI !' : state === 'locked' ? 'Bloqué' : state === 'late' ? 'Trop tard' : 'BUZZ';
  return (
    <Animated.View style={[styles.buzzWrap, { transform: [{ scale: beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) }] }]}>
      <Pressable onPress={onPress} disabled={state !== 'open'} accessibilityLabel="Buzzer">
        <LinearGradient
          colors={state === 'open' || state === 'mine' ? ['#FFE9A3', '#F3C246', '#B8862B'] : ['#4A4A58', '#2C2C36']}
          style={[styles.buzz, state === 'mine' && { borderColor: '#fff' }]}
        >
          <Ionicons name="flash" size={26} color={state === 'open' || state === 'mine' ? '#1D1405' : 'rgba(255,255,255,0.6)'} />
          <Text style={[styles.buzzText, !(state === 'open' || state === 'mine') && { color: 'rgba(255,255,255,0.7)', fontSize: 13 }]}>{label}</Text>
        </LinearGradient>
      </Pressable>
    </Animated.View>
  );
}

function Lobby(p: { isHost: boolean; demo: boolean; count: number; seats: number; requests: number; onStart: () => void; onQueue: () => void; host: string }) {
  return (
    <View style={styles.lobby}>
      <Text style={styles.lobbyTitle}>{p.isHost ? (p.demo ? 'Prêt pour la démo ?' : 'Accueille tes candidats') : 'L’émission va commencer'}</Text>
      <Text style={styles.lobbySub}>
        {p.isHost
          ? p.demo
            ? `Tu joues contre 3 candidats virtuels, présentés par ${p.host}. Buzze dès que tu connais la réponse !`
            : `${p.count}/${p.seats} candidats sur scène. Les spectateurs demandent à participer ; accepte-les dans la régie.`
          : 'Appuie sur « Participer » pour demander à jouer.'}
      </Text>
      {p.isHost && (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          {!p.demo && (
            <Pressable onPress={p.onQueue} style={styles.lobbyGhost}>
              <Text style={styles.lobbyGhostText}>File d’attente{p.requests ? ` (${p.requests})` : ''}</Text>
            </Pressable>
          )}
          <Pressable onPress={p.onStart} style={{ flex: 1 }}>
            <LinearGradient colors={goldGradient} style={[styles.lobbyBtn, p.count < 2 && !p.demo && { opacity: 0.5 }]}>
              <Text style={styles.lobbyBtnText}>Lancer la partie</Text>
            </LinearGradient>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function RoundEnd({ show, nameOf, rounds }: { show: Show; nameOf: (id: string) => string; rounds: number }) {
  const all = [...show.players, ...show.justOut].sort((a, b) => (show.scores[b] ?? 0) - (show.scores[a] ?? 0));
  return (
    <View style={styles.lobby}>
      <Text style={styles.lobbyTitle}>Fin de la manche {show.round}</Text>
      {all.map((id, i) => (
        <View key={id} style={styles.rankRow}>
          <Text style={styles.rankN}>{i + 1}</Text>
          <Text style={[styles.rankName, show.justOut.includes(id) && { color: 'rgba(255,255,255,0.45)', textDecorationLine: 'line-through' }]}>
            {nameOf(id)}
          </Text>
          <Text style={styles.rankPts}>{show.scores[id] ?? 0} pts</Text>
        </View>
      ))}
      {show.justOut.length > 0 && (
        <Text style={styles.lobbySub}>
          {show.justOut.map(nameOf).join(', ')} retourne{show.justOut.length > 1 ? 'nt' : ''} parmi les spectateurs.
        </Text>
      )}
      {show.round + 1 >= rounds && <Text style={[styles.lobbySub, { color: GOLD }]}>Prochaine étape : la finale !</Text>}
    </View>
  );
}

function Champion({
  name,
  show,
  nameOf,
  isHost,
  onNew,
  onEnd,
}: {
  name: string;
  show: Show;
  nameOf: (id: string) => string;
  isHost: boolean;
  onNew: () => void;
  onEnd: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const fall = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, friction: 5, useNativeDriver: true }).start();
    Animated.loop(Animated.timing(fall, { toValue: 1, duration: 3600, easing: Easing.linear, useNativeDriver: true })).start();
  }, [fall, pop]);
  const bits = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => ({
        x: Math.random() * width,
        d: Math.random(),
        s: 6 + Math.random() * 8,
        r: Math.random() * 360,
        c: i % 3 === 0 ? '#FFFFFF' : i % 2 ? GOLD : '#E9B949',
      })),
    [width],
  );
  const rank = ranking(show);
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 60 }]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(3,4,18,0.72)' }]} />
      {bits.map((b, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: b.x,
            top: -20,
            width: b.s,
            height: b.s * 0.5,
            backgroundColor: b.c,
            transform: [
              { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [-40 - b.d * height, height * 1.1 - b.d * height] }) },
              { rotate: `${b.r}deg` },
            ],
          }}
        />
      ))}
      <Animated.View style={[styles.champ, { transform: [{ scale: pop }] }]}>
        <Text style={{ fontSize: 64 }}>👑</Text>
        <Text style={styles.champLabel}>CHAMPION</Text>
        <Text style={styles.champName}>{name}</Text>
        <Text style={styles.champPts}>{show.scores[show.champion ?? ''] ?? 0} points</Text>
        <View style={{ marginTop: 14, alignSelf: 'stretch' }}>
          {rank.slice(1).map((id, i) => (
            <View key={id} style={styles.rankRow}>
              <Text style={styles.rankN}>{i + 2}</Text>
              <Text style={styles.rankName}>{nameOf(id)}</Text>
              <Text style={styles.rankPts}>{show.scores[id] ?? 0} pts</Text>
            </View>
          ))}
        </View>
        {isHost && (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 18, alignSelf: 'stretch' }}>
            <Pressable onPress={onEnd} style={styles.lobbyGhost}>
              <Text style={styles.lobbyGhostText}>Terminer</Text>
            </Pressable>
            <Pressable onPress={onNew} style={{ flex: 1 }}>
              <LinearGradient colors={goldGradient} style={styles.lobbyBtn}>
                <Text style={styles.lobbyBtnText}>Nouvelle partie</Text>
              </LinearGradient>
            </Pressable>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

/** La régie de l'hôte : un tiroir à droite, sans quitter le live */
function Deck(p: {
  open: boolean;
  onClose: () => void;
  demo: boolean;
  show: Show | null;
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
  const s = p.show;
  const act = (fn: () => void) => () => {
    fn();
    p.onClose();
  };
  const reqs = [...p.requests].sort((a, b) => a.at - b.at);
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
            {!s && <DeckRow icon="play" text="Lancer la partie" onPress={act(p.onStart)} />}
            {s && s.phase !== 'champion' && (
              <DeckRow icon={s.paused ? 'play' : 'pause'} text={s.paused ? 'Reprendre' : 'Mettre en pause'} onPress={act(p.onPause)} />
            )}
            {s && (s.phase === 'reading' || s.phase === 'answer') && (
              <DeckRow icon="close-circle-outline" text="Annuler la question (incident)" onPress={act(p.onCancelQ)} />
            )}
            {s && s.phase !== 'champion' && <DeckRow icon="flag-outline" text="Terminer la partie" onPress={act(p.onEndGame)} />}
            {s && <DeckRow icon="refresh" text="Nouvelle partie" onPress={act(p.onNewGame)} />}

            <Text style={styles.deckSection}>ANIMATEUR IA</Text>
            <DeckRow
              icon={p.hostMuted ? 'volume-high' : 'volume-mute'}
              text={p.hostMuted ? 'Rendre la parole à l’animateur' : 'Couper l’animateur'}
              onPress={p.onMuteHost}
            />
            {!p.demo && (
              <DeckRow icon={p.hostMic ? 'mic-off' : 'mic'} text={p.hostMic ? 'Couper mon micro' : 'Allumer mon micro (intervenir)'} onPress={p.onHostMic} />
            )}

            {s && (
              <>
                <Text style={styles.deckSection}>SCORES</Text>
                {ranking(s).map((id, i) => (
                  <View key={id} style={styles.rankRow}>
                    <Text style={styles.rankN}>{i + 1}</Text>
                    <Text style={styles.rankName}>{p.names(id)}</Text>
                    <Text style={styles.rankPts}>{s.scores[id] ?? 0} pts</Text>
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
                    <Avatar uid={uid} name={p.names(uid)} size={36} />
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
  top: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, zIndex: 20 },
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  logoSmall: { color: '#fff', fontSize: 12, fontWeight: '800', fontStyle: 'italic', marginBottom: -4 },
  logo: {
    color: GOLD,
    fontSize: 26,
    fontWeight: '900',
    fontStyle: 'italic',
    textShadowColor: 'rgba(243,210,122,0.6)',
    textShadowRadius: 10,
    textShadowOffset: { width: 0, height: 0 },
  },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 8, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.4)' },
  liveBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, backgroundColor: '#FF2D55' },
  liveText: { color: '#fff', fontSize: 11.5, fontWeight: '900' },
  viewers: { color: '#fff', fontSize: 12, fontWeight: '800' },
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
  hostChip: {
    position: 'absolute',
    left: 12,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(5,6,26,0.7)',
    borderWidth: 1,
    borderColor: 'rgba(243,210,122,0.55)',
  },
  hostChipText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  column: { position: 'absolute', right: 8, gap: 8, zIndex: 15 },
  tile: { borderRadius: 14, overflow: 'hidden', borderWidth: 1.5, borderColor: 'rgba(243,210,122,0.7)', backgroundColor: '#11143A' },
  tileFloor: { borderColor: GOLD, borderWidth: 3, shadowColor: GOLD, shadowOpacity: 1, shadowRadius: 14 },
  tileGlow: { borderWidth: 3, borderColor: '#FFF3C4', borderRadius: 13 },
  tileMic: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  crown: { position: 'absolute', left: 5, top: 3, fontSize: 16 },
  buzzTag: { position: 'absolute', left: 0, right: 0, top: '38%', alignItems: 'center' },
  buzzTagText: {
    color: '#1D1405',
    backgroundColor: GOLD,
    fontWeight: '900',
    fontSize: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  tileFoot: { position: 'absolute', left: 6, right: 6, bottom: 5 },
  tileName: { color: '#fff', fontSize: 13, fontWeight: '900' },
  pts: { alignSelf: 'flex-start', marginTop: 2, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 8, backgroundColor: GOLD },
  ptsText: { color: '#1D1405', fontSize: 11, fontWeight: '900' },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 4, borderStyle: 'dashed', backgroundColor: 'rgba(17,20,58,0.6)' },
  emptyText: { color: 'rgba(243,210,122,0.7)', fontSize: 11, fontWeight: '800' },
  zone: { position: 'absolute', zIndex: 30, justifyContent: 'flex-end', gap: 8 },
  qWrap: {},
  qCard: { borderRadius: 18, padding: 12, borderWidth: 2, borderColor: 'rgba(243,210,122,0.85)', shadowColor: GOLD, shadowOpacity: 0.5, shadowRadius: 16 },
  qHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  roundPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(243,210,122,0.6)',
  },
  roundText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  dots: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 4, justifyContent: 'center' },
  qDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)' },
  qDotDone: { backgroundColor: 'rgba(243,210,122,0.55)' },
  qDotNow: { backgroundColor: GOLD, transform: [{ scale: 1.25 }] },
  timer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 3,
    borderColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  timerText: { color: '#fff', fontSize: 13.5, fontWeight: '900' },
  floorLine: { color: GOLD, fontSize: 13.5, fontWeight: '900', textAlign: 'center', marginTop: 8 },
  qText: { color: '#fff', fontSize: 21, fontWeight: '900', textAlign: 'center', lineHeight: 28, marginTop: 10 },
  oralHint: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontWeight: '700', textAlign: 'center', marginTop: 6 },
  choices: { gap: 6, marginTop: 10 },
  choice: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
    paddingHorizontal: 6,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: 'rgba(243,210,122,0.6)',
    backgroundColor: 'rgba(30,40,120,0.6)',
  },
  choiceLive: { borderColor: '#fff', backgroundColor: 'rgba(60,70,170,0.75)' },
  choiceGood: { backgroundColor: GOLD, borderColor: GOLD },
  choiceBad: { backgroundColor: 'rgba(220,60,60,0.75)', borderColor: '#FF8A8A' },
  letter: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  letterText: { color: GOLD, fontSize: 14, fontWeight: '900' },
  choiceText: { flex: 1, color: '#fff', fontSize: 13.5, fontWeight: '800' },
  reveal: { marginTop: 10, alignItems: 'center' },
  revealTitle: { fontSize: 15, fontWeight: '900', textAlign: 'center' },
  revealAnswer: { color: '#fff', fontSize: 20, fontWeight: '900', marginTop: 2 },
  fact: { color: 'rgba(255,255,255,0.75)', fontSize: 12.5, textAlign: 'center', marginTop: 6, lineHeight: 17 },
  chat: { position: 'absolute', left: 12, width: '62%', gap: 3, zIndex: 10 },
  chatLine: {
    color: '#fff',
    fontSize: 13.5,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowRadius: 4,
    textShadowOffset: { width: 0, height: 1 },
  },
  chatWho: { color: GOLD, fontWeight: '900' },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingTop: 8,
    zIndex: 35,
  },
  barBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  input: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    borderRadius: 21,
    paddingLeft: 12,
    paddingRight: 5,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  inputText: { flex: 1, color: '#fff', fontSize: 14.5 },
  send: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  joinBtn: { height: 42, paddingHorizontal: 12, borderRadius: 21, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  joinText: { color: '#1D1405', fontSize: 13, fontWeight: '900' },
  gift: { width: 46, height: 46 },
  giftIn: { flex: 1, borderRadius: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFF3C4' },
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
  answerBox: {
    padding: 12,
    borderRadius: 18,
    backgroundColor: 'rgba(5,6,26,0.92)',
    borderWidth: 1.5,
    borderColor: GOLD,
  },
  answerTitle: { color: GOLD, fontSize: 14, fontWeight: '900', marginBottom: 8 },
  answerRow: { flexDirection: 'row', gap: 8 },
  answerInput: { flex: 1, height: 44, borderRadius: 22, paddingHorizontal: 14, color: '#fff', fontSize: 16, backgroundColor: 'rgba(255,255,255,0.1)' },
  answerSend: { width: 44, height: 44, borderRadius: 22, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  judge: {
    padding: 12,
    borderRadius: 18,
    backgroundColor: 'rgba(5,6,26,0.95)',
    borderWidth: 1.5,
    borderColor: GOLD,
  },
  judgeTitle: { color: '#fff', fontSize: 15, fontWeight: '900' },
  judgeAnswer: { color: '#fff', fontSize: 14, fontWeight: '700', marginTop: 4 },
  judgeAlso: { color: 'rgba(255,255,255,0.6)', fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  judgeRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  judgeBtn: { flex: 1, height: 46, borderRadius: 23, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  judgeBtnText: { color: '#fff', fontSize: 15, fontWeight: '900' },
  lobby: {
    padding: 14,
    borderRadius: 22,
    backgroundColor: 'rgba(8,10,40,0.9)',
    borderWidth: 1.5,
    borderColor: 'rgba(243,210,122,0.7)',
  },
  lobbyTitle: { color: GOLD, fontSize: 20, fontWeight: '900', textAlign: 'center' },
  lobbySub: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, textAlign: 'center', marginTop: 6, lineHeight: 19 },
  lobbyBtn: { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  lobbyBtnText: { color: '#1D1405', fontSize: 16, fontWeight: '900' },
  lobbyGhost: {
    height: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(243,210,122,0.6)',
  },
  lobbyGhostText: { color: GOLD, fontSize: 14, fontWeight: '900' },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  rankN: { width: 22, color: GOLD, fontSize: 15, fontWeight: '900', textAlign: 'center' },
  rankName: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '800' },
  rankPts: { color: GOLD, fontSize: 14, fontWeight: '900' },
  champ: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: '18%',
    alignItems: 'center',
    padding: 22,
    borderRadius: 26,
    backgroundColor: 'rgba(8,10,40,0.92)',
    borderWidth: 2,
    borderColor: GOLD,
  },
  champLabel: { color: GOLD, fontSize: 15, fontWeight: '900', letterSpacing: 4, marginTop: 4 },
  champName: { color: '#fff', fontSize: 32, fontWeight: '900', marginTop: 2 },
  champPts: { color: 'rgba(255,255,255,0.8)', fontSize: 15, fontWeight: '800' },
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
});
