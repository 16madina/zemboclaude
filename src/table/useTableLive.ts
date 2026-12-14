import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as Haptics from 'expo-haptics';
import { CHAT0, LIVE_LINES, QUEUE0, SPECTATORS, THROWS, initialSeats, now, throwOf, type ChatMsg, type Seat, type TableConfig, type ThrowEvent } from './data';
import type { LiveMedia } from '../live/media';
import type { InviteUp } from '../live/inviteUp';
import type { LiveReply } from '../live/onair';
import type { TrackRef } from '../live/media';

export type QueueItem = { id: string; name: string; real?: boolean; /** heure de la demande */ at?: number };

/** Ce que l'écran de la table utilise, que le live soit réel ou de démonstration */
export type TableLive = {
  /** salle du live (vraies tables) : pour les signalements */
  room?: string;
  /** la modération Zembo a arrêté ce live */
  stopped?: boolean;
  /** la salle vidéo (roses qui s'envolent chez tout le monde) */
  media?: Pick<LiveMedia, 'sendData' | 'subscribeData'>;
  config: TableConfig;
  /** table entre amis : seuls les invités s'assoient */
  friendsOnly?: boolean;
  /** je peux demander une place (table ouverte, ou je suis invité) */
  canRequest?: boolean;
  /** l'hôte a invité quelqu'un de plus (il pourra s'asseoir à une table entre amis) */
  addInvited?: (uid: string) => void;
  seats: Seat[];
  queue: QueueItem[];
  speaking: number | null;
  chat: ChatMsg[];
  viewers: number;
  occupied: number;
  freeSeats: number;
  /** `n` : la place à donner (sinon la première libre) */
  accept: (id: string, n?: number) => void;
  decline: (id: string) => void;
  removeFromTable: (n: number) => void;
  toggleMute: (n: number) => void;
  isMuted: (s: Seat) => boolean;
  say: (text: string, reply?: LiveReply) => void;
  post: (msg: Omit<ChatMsg, 'id' | 'time'>) => void;
  /** 'demo' : live de démonstration (mode test sans compte) */
  role: 'host' | 'stage' | 'requested' | 'viewer' | 'demo';
  real: boolean;
  /** spectateurs à afficher (null : seulement le nombre) */
  spectators: string[] | null;
  camera?: (s: Seat) => TrackRef | null;
  request?: () => Promise<void>;
  /** l'hôte m'a acceptée : je me vois d'abord (moi seule), puis je m'assois en direct */
  prepare?: { open: boolean; host: string; name: string; cam: boolean; onCam: () => void; onMic: () => void; onGo: () => void; onLeave: (late: boolean) => void };
  cancelRequest?: () => void;
  /** l'hôte invite une personne du public à s'asseoir */
  up?: InviteUp;
  /** spectateur : l'hôte m'invite à m'asseoir */
  callSheet?: ReactNode;
  leave?: () => void;
  myCam?: boolean;
  toggleCam?: () => void;
  flip?: () => void;
  ended?: boolean;
  status?: string;
  /** lancers en cours (marteau, âne, rose…) */
  throws: ThrowEvent[];
  /** lancer quelque chose sur la personne assise à la place n */
  throwAt: (n: number, kind: string) => void;
  /** l'hôte donne la parole : micro rallumé, main baissée */
  giveFloor?: (n: number) => void;
  /** une personne assise lève (ou baisse) la main */
  raiseHand?: () => void;
  myHand?: boolean;
  /** personnes assises absentes (appel, app fermée) : uid → heure (sur mon téléphone) où leur place sera perdue */
  awayEnds?: Record<string, number>;
};

// Un live autour d'une table : qui parle, micros, demandes pour monter, chat
export function useTableLive(config: TableConfig, host?: { name: string; photo?: string | number }) {
  const [seats, setSeats] = useState<Seat[]>(() => initialSeats(config.capacity, host));
  const [queue, setQueue] = useState(QUEUE0);
  const [muted, setMuted] = useState<Record<number, boolean>>({});
  const [speaking, setSpeaking] = useState<number | null>(0);
  const [chat, setChat] = useState<ChatMsg[]>(CHAT0);
  const [viewers, setViewers] = useState(SPECTATORS.length);
  const [hands, setHands] = useState<Record<number, boolean>>({});
  const [throws, setThrows] = useState<ThrowEvent[]>([]);

  const occupied = seats.filter((s) => s.name).length;
  const freeSeats = seats.length - occupied;

  // simulation de la parole : quelqu'un qui n'est pas en sourdine prend la parole
  useEffect(() => {
    const t = setInterval(() => {
      const candidates = seats.map((s, i) => (s.name && !muted[s.n] ? i : -1)).filter((i) => i >= 0);
      if (!candidates.length || Math.random() < 0.15) return setSpeaking(null);
      setSpeaking(candidates[Math.floor(Math.random() * candidates.length)]);
    }, 3800);
    return () => clearInterval(t);
  }, [seats, muted]);

  // le live vit : messages et spectateurs qui arrivent
  useEffect(() => {
    const t = setInterval(() => {
      const name = SPECTATORS[Math.floor(Math.random() * SPECTATORS.length)];
      const text = LIVE_LINES[Math.floor(Math.random() * LIVE_LINES.length)];
      setChat((c) => [...c.slice(-60), { id: `${Date.now()}`, name, time: now(), text }]);
      setViewers((v) => Math.max(5, v + Math.floor(Math.random() * 5) - 1));
    }, 4500);
    return () => clearInterval(t);
  }, []);

  const post = useCallback((msg: Omit<ChatMsg, 'id' | 'time'>) => {
    setChat((c) => [...c, { ...msg, id: `${Date.now()}-${Math.random()}`, time: now() }]);
  }, []);

  /** Un lancer vers la place n (il s'efface tout seul après l'animation) */
  const launch = useCallback(
    (n: number, kind: string, from: string) => {
      const seat = seats.find((s) => s.n === n);
      if (!seat?.name) return;
      const id = `t-${Date.now()}-${Math.random()}`;
      setThrows((t) => [...t.slice(-6), { id, n, kind, from }]);
      setTimeout(() => setThrows((t) => t.filter((x) => x.id !== id)), 3000);
      post({ name: from, text: `a lancé ${throwOf(kind).emoji} à ${seat.name}`, system: true });
    },
    [seats, post],
  );

  // démo : de temps en temps, un invité lève la main, et un spectateur lance quelque chose
  useEffect(() => {
    const t = setInterval(() => {
      const guests = seats.filter((s) => s.name && !s.host && !hands[s.n]);
      const up = Object.values(hands).filter(Boolean).length;
      if (guests.length && up < 2 && Math.random() < 0.6) {
        const g = guests[Math.floor(Math.random() * guests.length)];
        setHands((h) => ({ ...h, [g.n]: true }));
        // personne ne lui donne la parole : la main finit par redescendre
        setTimeout(() => setHands((h) => ({ ...h, [g.n]: false })), 30000);
      }
    }, 17000);
    return () => clearInterval(t);
  }, [seats, hands]);
  useEffect(() => {
    const t = setInterval(() => {
      const seated = seats.filter((s) => s.name);
      if (!seated.length) return;
      const target = seated[Math.floor(Math.random() * seated.length)];
      const kind = THROWS[Math.floor(Math.random() * THROWS.length)].kind;
      launch(target.n, kind, SPECTATORS[Math.floor(Math.random() * SPECTATORS.length)]);
    }, 23000);
    return () => clearInterval(t);
  }, [seats, launch]);

  /** L'hôte accepte une demande : la personne s'assoit à la première place libre */
  const accept = (name: string) => {
    const free = seats.findIndex((s) => !s.name);
    if (free < 0) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setSeats((ss) => ss.map((s, i) => (i === free ? { ...s, name } : s)));
    setQueue((q) => q.filter((x) => x !== name));
    post({ name, text: 'a rejoint la table 🎉', system: true });
  };

  const decline = (name: string) => {
    Haptics.selectionAsync();
    setQueue((q) => q.filter((x) => x !== name));
  };

  /** L'hôte fait descendre quelqu'un : il redevient spectateur */
  const removeFromTable = (n: number) => {
    const seat = seats.find((s) => s.n === n);
    if (!seat?.name || seat.host) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSeats((ss) => ss.map((s) => (s.n === n ? { ...s, name: null } : s)));
    setSpeaking(null);
    post({ name: seat.name, text: 'a quitté la table et rejoint les spectateurs', system: true });
  };

  const toggleMute = (n: number) => {
    Haptics.selectionAsync();
    setMuted((m) => ({ ...m, [n]: !m[n] }));
    setSpeaking((sp) => (sp !== null && seats[sp]?.n === n ? null : sp));
  };

  const say = (text: string) => post({ name: 'Deena', text });

  const isMuted = useCallback((s: Seat) => !!muted[s.n], [muted]);

  return useMemo<TableLive>(
    () => ({
      config,
      queue: queue.map((name) => ({ id: name, name })),
      speaking,
      chat,
      viewers,
      occupied,
      freeSeats,
      accept,
      decline,
      removeFromTable,
      toggleMute,
      isMuted,
      say,
      post,
      seats: seats.map((s) => (hands[s.n] ? { ...s, hand: true } : s)),
      throws,
      throwAt: (n: number, kind: string) => launch(n, kind, 'Deena'),
      giveFloor: (n: number) => {
        Haptics.selectionAsync();
        setHands((h) => ({ ...h, [n]: false }));
        setMuted((m) => ({ ...m, [n]: false }));
        const i = seats.findIndex((s) => s.n === n);
        if (i >= 0) setSpeaking(i);
        const name = seats[i]?.name;
        if (name) post({ name, text: 'a la parole 🎤', system: true });
      },
      role: 'demo',
      real: false,
      spectators: SPECTATORS,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config, seats, queue, speaking, chat, viewers, occupied, freeSeats, isMuted, hands, throws, launch],
  );
}

