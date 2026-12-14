import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { useSession } from '../lib/session';
import { useLiveMedia } from '../live/media';
import { mayPublish } from '../live/guestAsk';
import { roomOf, sendLiveMessage, type LiveReply, useHostOnAir, useLiveChatFeed, useOnAirLive, useWatching } from '../live/onair';
import { useStage } from '../live/stage';
import { useInviteUp } from '../live/inviteUp';
import { addDoc, collection, limit, onSnapshot, orderBy, query, serverTimestamp, Timestamp } from '../live/db';
import { auth, db } from '../lib/firebase';
import { now, throwOf, type ChatMsg, type Seat, type TableConfig, type ThrowEvent } from './data';
import type { TableLive } from './useTableLive';
import { useSendSeatInvites } from '../games/GameSetup';
import { useMoves } from '../games/gameSync';
import { awayEndsFromShare, awayEndsLocal, awayForShare, forgetSeat, useAbsences, useAwaySignal } from '../games/presence';

const SHIRTS = ['#8C6A2E', '#5B2335', '#2F4A3A', '#B9B2A4', '#7A3B1E', '#2C3A55', '#4B3B63', '#6E5A2A'];

/**
 * Zembo Table en vrai : les places, les caméras et les micros sont partagés par tout le monde.
 * - hôte (`hostRoom` absent) : ouvre sa table, la met sur l'accueil, accepte les demandes ;
 * - spectateur (`hostRoom` = la salle de l'hôte) : regarde, demande à monter, parle une fois assis.
 */
export function useRealTable(config: TableConfig, hostRoom?: string): TableLive {
  const { profile } = useSession();
  const me = auth.currentUser?.uid ?? '';
  const isHost = !hostRoom;
  const room = hostRoom ?? (me ? roomOf('table', me) : null);
  const pseudo = profile?.pseudo ?? '';
  // entre amis : les invités du départ, plus ceux que l'hôte invite pendant le live
  const [extraInvited, setExtraInvited] = useState<string[]>([]);
  const invited = useMemo(() => [...new Set([...(config.invited ?? []).map((f) => f.uid), ...extraInvited])], [config.invited, extraInvited]);
  const stage = useStage(room, {
    host: isHost,
    slots: config.capacity - 1,
    pseudo,
    capacity: config.capacity,
    seating: isHost ? { friends: !!config.friends, invited } : undefined,
  });
  // les amis choisis au départ reçoivent leur invitation
  useSendSeatInvites(isHost ? room : null, config.invited ?? [], isHost);
  const onAirNow = useOnAirLive(room);

  // côté hôte : la table apparaît sur l'accueil
  const hostAir = useHostOnAir('table', {
    active: isHost,
    title: config.title,
    pseudo,
    name: [profile?.prenom, profile?.nom].filter(Boolean).join(' '),
  });
  // côté spectateur : je compte parmi les spectateurs
  useWatching(isHost ? null : room);

  const [myCam, setMyCam] = useState(true);
  const [myMic, setMyMic] = useState(true);
  const mutedByHost = stage.muted.includes(me);
  // acceptée : rien n'est envoyé tant qu'elle n'a pas touché « Monter en direct » (comme dans le live normal)
  const [ready, setReady] = useState(false);
  if (stage.role !== 'stage' && ready) setReady(false);
  const onStage = mayPublish(stage.role === 'host' ? 'host' : stage.role === 'stage' ? 'guest' : 'viewer', ready);
  const media = useLiveMedia(room, { publish: onStage, camera: myCam, mic: myMic && !mutedByHost, name: pseudo });

  // ── places : l'hôte en tête de table, puis les places de la scène ──
  const seats: Seat[] = useMemo(() => {
    const hostName = stage.names[stage.hostUid] || onAirNow?.pseudo || 'Hôte';
    const head: Seat = { n: 1, name: hostName, uid: stage.hostUid, host: true, you: stage.hostUid === me, real: true, shirt: SHIRTS[0] };
    return [
      head,
      ...stage.stage.map((uid, i) => ({
        n: i + 2,
        name: uid ? stage.names[uid] || 'Invité' : null,
        uid: uid || undefined,
        hand: !!uid && stage.hands.includes(uid),
        you: !!uid && uid === me,
        real: true,
        shirt: SHIRTS[(i + 1) % SHIRTS.length],
      })),
    ];
  }, [stage.stage, stage.names, stage.hostUid, stage.hands, me, onAirNow?.pseudo]);

  const speakers = media.speakers();
  const speakingIdx = seats.findIndex((s) => s.uid && (s.you ? speakers.has('me') : speakers.has(s.uid)));

  // ── chat : vrais messages + annonces (arrivées, départs) ──
  const feed = useLiveChatFeed(room, 60);
  const [notes, setNotes] = useState<ChatMsg[]>([]);
  const post = useCallback((m: Omit<ChatMsg, 'id' | 'time'>) => {
    setNotes((n) => [...n.slice(-20), { ...m, id: `n-${Date.now()}-${Math.random()}`, time: now(), at: Date.now() }]);
  }, []);

  // ── lancers (marteau, âne, rose…) : lives/{salle}/throws, vus par tout le monde ──
  const [throws, setThrows] = useState<ThrowEvent[]>([]);
  const seatsRef = useRef(seats);
  seatsRef.current = seats;
  const openedAt = useRef(Date.now());
  const seenThrows = useRef(new Set<string>());
  useEffect(() => {
    if (!room) return;
    return onSnapshot(
      query(collection(db, 'lives', room, 'throws'), orderBy('createdAt', 'desc'), limit(8)),
      (snap) => {
        for (const d of [...snap.docs].reverse()) {
          if (seenThrows.current.has(d.id)) continue;
          seenThrows.current.add(d.id);
          const t = d.data() as { to?: string; kind?: string; pseudo?: string; createdAt?: Timestamp };
          const at = t.createdAt instanceof Timestamp ? t.createdAt.toMillis() : Date.now();
          if (at < openedAt.current - 2000) continue; // les anciens lancers ne rejouent pas
          const seat = seatsRef.current.find((x) => x.uid === t.to);
          if (!seat?.name || !t.kind) continue;
          setThrows((l) => [...l.slice(-6), { id: d.id, n: seat.n, kind: t.kind!, from: t.pseudo || 'Quelqu’un' }]);
          setTimeout(() => setThrows((l) => l.filter((x) => x.id !== d.id)), 3000);
          post({ name: t.pseudo || 'Quelqu’un', text: `a lancé ${throwOf(t.kind).emoji} à ${seat.name}`, system: true });
        }
      },
      () => {},
    );
  }, [room, post]);
  const lastThrow = useRef(0);
  const prevStage = useRef<string[] | null>(null);
  useEffect(() => {
    // tant que la scène n'est pas lue, on ne sait pas qui était déjà là : pas de fausse arrivée
    if (!stage.exists) return;
    const cur = stage.stage.filter(Boolean);
    const prev = prevStage.current;
    prevStage.current = cur;
    if (!prev) return;
    cur.filter((u) => !prev.includes(u)).forEach((u) => post({ name: stage.names[u] || 'Invité', text: 'a rejoint la table 🎉', system: true }));
    prev.filter((u) => !cur.includes(u)).forEach((u) => post({ name: stage.names[u] || 'Invité', text: 'a quitté la table et rejoint les spectateurs', system: true }));
  }, [stage.exists, stage.stage, stage.names, post]);
  const chat: ChatMsg[] = useMemo(
    () =>
      [
        ...feed.map((m) => ({ id: m.id, uid: m.uid, name: m.pseudo, text: m.text, time: '', real: true, at: m.at, reply: m.reply })),
        ...notes,
      ].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)),
    [feed, notes],
  );

  const say = useCallback(
    (text: string, reply?: LiveReply) => {
      if (room && pseudo) sendLiveMessage(room, pseudo, text, reply).catch(() => {});
    },
    [room, pseudo],
  );

  const seatOf = (n: number) => seats.find((s) => s.n === n);
  const tick = () => Haptics.selectionAsync().catch(() => {});

  const occupied = seats.filter((s) => s.name).length;

  // un ami invité demande sa place : il s'assoit tout de suite, micro ouvert (on est entre amis)
  const autoSeated = useRef(new Set<string>());
  useEffect(() => {
    if (!isHost) return;
    for (const r of stage.requests) {
      if (!invited.includes(r.uid) || autoSeated.current.has(r.uid) || stage.stage.includes(r.uid)) continue;
      autoSeated.current.add(r.uid);
      stage.accept(r.uid, r.pseudo || 'Invité', { muted: !config.friends }).catch(() => autoSeated.current.delete(r.uid));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, stage.requests, invited]);
  // ── une personne assise s'absente (appel, app fermée) : bulle « Absent », sa place l'attend 2 min ──
  const absences = useAbsences({
    active: isHost && !!room,
    players: stage.stage.filter(Boolean).map((uid) => ({ id: uid, name: stage.names[uid] || 'Invité', real: true })),
    present: media.status === 'on' ? (id) => media.present(id) ?? true : null,
    onAway: (p) => post({ name: p.name, text: 's’est absenté. Sa place l’attend 2 minutes 📵', system: true }),
    onBack: (p) => post({ name: p.name, text: 'est de retour ✅', system: true }),
    onGone: (p) => {
      stage.remove(p.id).catch(() => {});
      post({ name: p.name, text: 'n’est pas revenu à temps : sa place est libérée ⏱️', system: true });
    },
  });
  // son téléphone prévient l'hôte quand il quitte l'app et quand il revient
  useMoves(isHost ? room : null, (m) => {
    if (typeof m.away === 'boolean') absences.flag(m.uid, m.away);
  });
  useAwaySignal(isHost ? null : room, stage.role === 'stage');
  useEffect(
    () => () => {
      if (!isHost) forgetSeat();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // l'hôte dit à toute la table qui est absent (par la vidéo du live), toutes les 5 s et à chaque changement
  const awayKey = Object.keys(absences.away).sort().join(',');
  useEffect(() => {
    if (!isHost || media.status !== 'on') return;
    const tell = () => media.sendData('away', awayForShare(absences.away));
    tell();
    const t = setInterval(tell, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, media.status, awayKey]);
  const [awayShared, setAwayShared] = useState<Record<string, number>>({});
  useEffect(() => {
    if (isHost || media.status !== 'on') return;
    return media.subscribeData('away', (data, from) => {
      if (from !== stage.hostUid || !data || typeof data !== 'object') return;
      setAwayShared(awayEndsFromShare(data as Record<string, number>, Date.now()));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, media.status, stage.hostUid]);
  const awayEnds = isHost ? awayEndsLocal(absences.away) : awayShared;

  const ended = !isHost && onAirNow === null;
  // l'hôte invite une personne du public à s'asseoir (à une table entre amis, elle devient une invitée)
  const addInvited = (uid: string) => setExtraInvited((l) => (l.includes(uid) ? l : [...l, uid]));
  const up = useInviteUp({
    room,
    stage,
    pseudo,
    hostName: stage.names[stage.hostUid] || onAirNow?.pseudo || 'Hôte',
    ended,
    say: (text) => post({ name: 'Zembo', text, system: true }),
    seat: (uid, name) => void stage.accept(uid, name, { muted: true }).catch(() => {}),
  });
  const status = !room
    ? 'Connecte-toi pour rejoindre la table.'
    : media.status === 'error'
      ? 'Connexion à la vidéo impossible pour le moment.'
      : media.status === 'connecting'
        ? 'Connexion au live…'
        : undefined;

  return {
    room: room ?? undefined,
    stopped: hostAir.stopped,
    media,
    config: { title: config.title, capacity: (stage.stage.length + 1) as TableConfig['capacity'] },
    friendsOnly: stage.seating.friends,
    canRequest: isHost || stage.canRequest,
    addInvited,
    up: isHost ? {
      called: up.called,
      toggle: (uid, name) => {
        if (config.friends) addInvited(uid);
        up.toggle(uid, name);
      },
    } : undefined,
    callSheet: up.sheet,
    seats,
    queue: stage.requests.map((r) => ({ id: r.uid, name: r.pseudo || 'Invité', real: true })),
    speaking: speakingIdx >= 0 ? speakingIdx : null,
    chat,
    viewers: isHost ? hostAir.viewers : (onAirNow?.viewers ?? 0),
    occupied,
    freeSeats: seats.length - occupied,
    accept: (id, n) => {
      const r = stage.requests.find((x) => x.uid === id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // on s'assoit micro coupé : on lève la main, l'hôte donne la parole chacun son tour
      stage.accept(id, r?.pseudo ?? 'Invité', { muted: true, ...(n ? { slot: n - 2 } : {}) }).catch(() => {});
    },
    decline: (id) => {
      tick();
      stage.decline(id).catch(() => {});
    },
    removeFromTable: (n) => {
      const s = seatOf(n);
      if (!s?.uid || s.host) return;
      tick();
      stage.remove(s.uid).catch(() => {});
    },
    toggleMute: (n) => {
      const s = seatOf(n);
      if (!s?.uid) return;
      tick();
      if (s.you) setMyMic((v) => !v);
      else if (isHost) stage.toggleMute(s.uid).catch(() => {});
    },
    isMuted: (s) => !!s.uid && (stage.muted.includes(s.uid) || (!!s.you && !myMic)),
    say,
    post,
    role: stage.role,
    real: true,
    spectators: null,
    camera: (s) => (!s.uid ? null : s.you ? media.cameraOf('me') : media.cameraOf(s.uid)),
    request: () => {
      tick();
      if (!stage.canRequest) {
        post({ name: 'Zembo', text: 'Table entre amis : seuls les invités de l’hôte s’assoient. Tu peux regarder et commenter.', system: true });
        return;
      }
      stage
        .request(pseudo)
        .then(() =>
          post({
            name: 'Zembo',
            text: seats.length > occupied ? 'Ta demande est envoyée. L’hôte va te répondre.' : 'Ta demande est envoyée. La table est complète : l’hôte pourra te faire monter dès qu’une place se libère.',
            system: true,
          }),
        )
        .catch(() => {});
    },
    prepare: {
      open: stage.role === 'stage' && !ready && !ended,
      host: stage.names[stage.hostUid] || onAirNow?.pseudo || 'Hôte',
      name: pseudo,
      cam: myCam,
      onCam: () => setMyCam((v) => !v),
      onMic: () => post({ name: 'Zembo', text: 'À la Table, on s’assoit micro coupé : lève la main, l’hôte te donnera la parole.', system: true }),
      onGo: () => setReady(true),
      onLeave: (late) => {
        stage.leave().catch(() => {});
        post({ name: 'Zembo', text: late ? 'Ta place a été rendue : tu peux redemander à monter.' : 'Tu restes spectateur.', system: true });
      },
    },
    cancelRequest: () => {
      tick();
      stage.cancelRequest().catch(() => {});
    },
    leave: () => {
      tick();
      stage.leave().catch(() => {});
    },
    myCam,
    toggleCam: () => {
      tick();
      setMyCam((v) => !v);
    },
    flip: () => void media.flipCamera(),
    throws,
    throwAt: (n, kind) => {
      const s = seatOf(n);
      if (!room || !s?.uid || !me) return;
      // un lancer toutes les 2 secondes au plus
      if (Date.now() - lastThrow.current < 2000) return;
      lastThrow.current = Date.now();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      addDoc(collection(db, 'lives', room, 'throws'), { uid: me, pseudo, to: s.uid, kind, createdAt: serverTimestamp() }).catch(() => {});
    },
    giveFloor: (n) => {
      const s = seatOf(n);
      if (!s?.uid || !isHost) return;
      tick();
      if (stage.muted.includes(s.uid)) stage.toggleMute(s.uid).catch(() => {});
      stage.lowerHand(s.uid).catch(() => {});
      post({ name: s.name ?? 'Invité', text: 'a la parole 🎤', system: true });
    },
    raiseHand: () => {
      tick();
      stage.raiseHand(!stage.hands.includes(me)).catch(() => {});
    },
    myHand: stage.hands.includes(me),
    awayEnds,
    ended,
    status,
  };
}
