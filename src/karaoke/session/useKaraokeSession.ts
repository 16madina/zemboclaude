import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, collection, serverTimestamp } from '../../live/db';
import { essaiOn } from '../../live/essai/mode';
import { db } from '../../lib/firebase';
import { publishGame, sendMove, useGameState, useMoves, type Move } from '../../games/gameSync';
import type { KaraokeRoomConfig, KaraokeSessionState, PerformanceStatus, Singer, SongRef, SyncPoint } from '../types';
import { castVote, type Votes } from './battle';
import * as S from './session';

// L'état d'une salle de karaoké, en direct.
// - Hôte : son téléphone est l'arbitre. Il tient l'état, applique les demandes des participants et le publie
//   dans lives/{salle}/game/state (comme les jeux Mot d'Or et Lettres d'Or).
// - Participants : ils lisent cet état et envoient leurs actions (demander à chanter, voter, « je suis prêt »…)
//   dans lives/{salle}/moves/{leur uid}, que seul l'hôte lit.
// Aucune parole ni aucun fichier audio ne passe par la base : seulement des références de chansons.

type Reported = Extract<PerformanceStatus, 'LOADING' | 'READY' | 'COUNTDOWN' | 'PLAYING' | 'PAUSED' | 'ERROR'>;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Une référence de chanson reçue d'un autre téléphone : on ne garde que ce qui a la bonne forme */
function toSongRef(v: unknown): SongRef | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const provider = o.provider;
  if (provider !== 'mock' && provider !== 'zembo-originals' && provider !== 'karafun' && provider !== 'stingray') return null;
  const ref: SongRef = {
    key: str(o.key, 200),
    provider,
    providerSongId: str(o.providerSongId, 120),
    title: str(o.title, 120),
    artist: str(o.artist, 120),
    durationMs: Math.max(0, Math.min(3_600_000, Number(o.durationMs) || 0)),
  };
  return ref.key && ref.providerSongId && ref.title ? ref : null;
}

const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export function useKaraokeSession(opts: {
  room: string | null;
  isHost: boolean;
  me: string;
  pseudo: string;
  /** réglages choisis par l'hôte avant d'ouvrir la salle */
  config?: KaraokeRoomConfig;
  /** nombre de spectateurs (pour le journal d'utilisation) */
  viewers: number;
  /** pays du live (pour le journal d'utilisation) */
  territory: string;
}) {
  const { room, isHost, me, pseudo, config, territory } = opts;
  const remote = useGameState<KaraokeSessionState>(isHost ? null : room);
  const [local, setLocal] = useState<KaraokeSessionState | null>(() =>
    isHost && room ? S.newSession(room, me, { mode: config?.mode ?? 'party', join: config?.join ?? 'all' }) : null,
  );
  const ref = useRef(local);
  const votes = useRef<Votes>({});
  const dirty = useRef(false);
  /** début réel de la musique et pic de spectateurs de la performance en cours (journal d'utilisation) */
  const meter = useRef({ perfId: '', startedAtMs: 0, peak: 0 });

  const publish = useCallback(
    (s: KaraokeSessionState) => {
      if (!room) return;
      dirty.current = false;
      // JSON : retire les champs indéfinis, que la base refuse
      void publishGame(room, JSON.parse(JSON.stringify(s)) as Record<string, unknown>).catch(() => {});
    },
    [room],
  );

  /** Hôte : applique un changement et le publie. `quiet` : changement fréquent (compteurs), publié par lots. */
  const apply = useCallback(
    (f: (s: KaraokeSessionState) => KaraokeSessionState, quiet = false) => {
      const cur = ref.current;
      if (!isHost || !cur) return;
      const next = f(cur);
      if (next === cur) return;
      ref.current = next;
      setLocal(next);
      if (quiet) dirty.current = true;
      else publish(next);
    },
    [isHost, publish],
  );

  // ouverture de la salle par l'hôte, puis publication par lots des changements fréquents
  useEffect(() => {
    if (!isHost || !room || !ref.current) return;
    publish(ref.current);
    const t = setInterval(() => {
      if (dirty.current && ref.current) publish(ref.current);
    }, 2500);
    return () => clearInterval(t);
  }, [isHost, room, publish]);

  const state = isHost ? local : remote && remote.v === 1 ? remote : null;
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);
  const perf = state?.performance ?? null;

  // pic de spectateurs pendant la performance
  useEffect(() => {
    if (!isHost || !perf) return;
    if (meter.current.perfId !== perf.id) meter.current = { perfId: perf.id, startedAtMs: 0, peak: opts.viewers };
    meter.current.peak = Math.max(meter.current.peak, opts.viewers);
    if (perf.status === 'PLAYING' && !meter.current.startedAtMs) meter.current.startedAtMs = Date.now();
  }, [isHost, perf, opts.viewers]);

  /** Hôte : clôt une performance et écrit la ligne du journal d'utilisation (rapports de redevances) */
  const finishAs = useCallback(
    (perfId: string, how: 'COMPLETED' | 'CANCELLED', playedMs: number) => {
      const before = ref.current?.performance;
      if (!before || before.id !== perfId) return;
      apply((s) => S.finishPerformance(s, perfId, how, playedMs, Date.now()));
      const after = ref.current;
      const done = after?.last;
      if (!after || !done || done.id !== perfId) return;
      const entry = S.usageEntry(after, done, { startedAtMs: meter.current.startedAtMs || Date.now() - done.playedMs, territory, peakViewers: meter.current.peak });
      if (entry && !essaiOn()) void addDoc(collection(db, 'karaokeUsage'), { ...entry, hostUid: me, createdAt: serverTimestamp() }).catch(() => {});
    },
    [apply, me, territory],
  );

  // ── hôte : actions des participants ──
  useMoves(isHost ? room : null, (m: Move) => {
    const s = ref.current;
    if (!s || m.uid === me) return;
    const who: Singer = { uid: m.uid, pseudo: str(m.pseudo, 40) || 'Invité' };
    switch (m.t) {
      case 'ask': {
        const song = toSongRef(m.song);
        // salle sur invitation : seules les personnes invitées par l'hôte entrent dans la file
        if (song && (s.join !== 'invite' || s.queue.some((e) => e.uid === m.uid))) apply((x) => S.askToSing(x, who, song, Date.now()));
        break;
      }
      case 'song': {
        const song = toSongRef(m.song);
        if (!song) break;
        if (s.battle?.phase === 'setup' && s.battle.singers.some((x) => x.uid === m.uid)) apply((x) => S.pickBattleSong(x, m.uid, song));
        else apply((x) => S.chooseQueueSong(x, m.uid, song));
        break;
      }
      case 'leave':
        apply((x) => S.removeFromQueue(x, m.uid));
        break;
      case 'ready':
        apply((x) => S.confirmReady(x, m.uid));
        break;
      case 'vote': {
        const choice = m.choice === 0 || m.choice === 1 ? m.choice : null;
        if (choice === null || m.battle !== s.battle?.id) break;
        votes.current = castVote(votes.current, s.battle, m.uid, choice, Date.now());
        apply((x) => S.updateTally(x, votes.current), true);
        break;
      }
      case 'perf': {
        // seul le chanteur de la performance en cours peut en changer l'état
        const p = s.performance;
        if (!p || p.id !== m.perf || p.singer.uid !== m.uid) break;
        const st = m.status as Reported;
        if (['LOADING', 'READY', 'COUNTDOWN', 'PLAYING', 'PAUSED', 'ERROR'].includes(st)) {
          apply((x) => S.setPerformanceStatus(x, p.id, st, st === 'ERROR' ? { error: str(m.error, 160) || 'Un problème est survenu.' } : {}));
        }
        break;
      }
      case 'end': {
        const p = s.performance;
        if (!p || p.id !== m.perf || p.singer.uid !== m.uid) break;
        finishAs(p.id, m.how === 'COMPLETED' ? 'COMPLETED' : 'CANCELLED', Math.max(0, Math.min(p.song.durationMs + 5000, Number(m.playedMs) || 0)));
        break;
      }
    }
  });

  // ── hôte : fin du vote d'une battle ──
  const votePhase = state?.battle?.phase;
  const voteEnds = state?.battle?.voteEndsAtMs ?? 0;
  const battleId = state?.battle?.id;
  useEffect(() => {
    votes.current = {};
  }, [battleId]);
  useEffect(() => {
    if (!isHost || votePhase !== 'voting') return;
    const t = setTimeout(() => apply((s) => S.endVote(s, votes.current)), Math.max(0, voteEnds - Date.now()) + 400);
    return () => clearTimeout(t);
  }, [isHost, votePhase, voteEnds, apply]);

  // ── participants : envoyer une action à l'hôte ──
  const send = useCallback(
    (move: Record<string, unknown>) => {
      if (!room || isHost) return Promise.resolve();
      return sendMove(room, { ...move, pseudo, seq: Date.now() });
    },
    [room, isHost, pseudo],
  );

  const actions = useMemo(
    () => ({
      // ── tout le monde ──
      /** « Je veux chanter » avec cette chanson (l'hôte entre directement dans sa file) */
      askToSing: (song: SongRef) => (isHost ? apply((s) => S.inviteToSing(s, { uid: me, pseudo }, Date.now(), song)) : void send({ t: 'ask', song })),
      /** Choisir sa chanson (personne invitée par l'hôte, ou chanteur d'une battle) */
      chooseSong: (song: SongRef) =>
        isHost ? apply((s) => (s.battle?.phase === 'setup' ? S.pickBattleSong(s, me, song) : S.chooseQueueSong(s, me, song))) : void send({ t: 'song', song }),
      leaveQueue: () => (isHost ? apply((s) => S.removeFromQueue(s, me)) : void send({ t: 'leave' })),
      confirmReady: () => (isHost ? apply((s) => S.confirmReady(s, me)) : void send({ t: 'ready' })),
      vote: (choice: 0 | 1) => {
        const b = latest.current?.battle;
        if (!b) return;
        if (isHost) {
          votes.current = castVote(votes.current, b, me, choice, Date.now());
          apply((s) => S.updateTally(s, votes.current));
        } else void send({ t: 'vote', choice, battle: b.id });
      },
      // ── le chanteur ──
      /** Le téléphone du chanteur signale où il en est (chargé, décompte, lecture, pause, erreur) */
      report: (perfId: string, status: Reported, error?: string) =>
        isHost ? apply((s) => S.setPerformanceStatus(s, perfId, status, status === 'ERROR' ? { error: error ?? null } : {})) : void send({ t: 'perf', perf: perfId, status, ...(error ? { error } : {}) }),
      /** Fin de la chanson (terminée, ou arrêtée par le chanteur) */
      finish: (perfId: string, how: 'COMPLETED' | 'CANCELLED', playedMs: number) =>
        isHost ? finishAs(perfId, how, playedMs) : void send({ t: 'end', perf: perfId, how, playedMs: Math.round(playedMs) }),
      // ── l'hôte ──
      /** L'hôte chante lui-même, ou fait chanter quelqu'un tout de suite */
      sing: (singer: Singer, song: SongRef) => apply((s) => S.startPerformance(S.clearLast(s), newId('p'), singer, song)),
      accept: (uid: string) => apply((s) => S.acceptRequest(s, uid)),
      removeFromQueue: (uid: string) => apply((s) => S.removeFromQueue(s, uid)),
      invite: (who: Singer) => apply((s) => S.inviteToSing(s, who, Date.now())),
      move: (uid: string, dir: -1 | 1) => apply((s) => S.moveInQueue(s, uid, dir)),
      callNext: (uid?: string) => apply((s) => S.callNext(s, uid)),
      /** Fait monter la prochaine personne (ou celle-ci) */
      startNext: (uid?: string) => apply((s) => S.startNextFromQueue(S.clearLast(s), newId('p'), uid)),
      /** L'hôte lance, met en pause ou reprend la performance en cours */
      setStatus: (status: 'COUNTDOWN' | 'PLAYING' | 'PAUSED' | 'LOADING') => apply((s) => (s.performance ? S.setPerformanceStatus(s, s.performance.id, status) : s)),
      /** L'hôte arrête la performance en cours */
      cancel: (playedMs = 0) => {
        const p = ref.current?.performance;
        if (p) finishAs(p.id, 'CANCELLED', playedMs);
      },
      clearLast: () => apply(S.clearLast),
      openBattle: (a: Singer, b: Singer) => apply((s) => S.openBattle(s, newId('b'), a, b)),
      startBattleTurn: () => apply((s) => S.startBattleTurn(s, newId('p'))),
      closeBattle: () => apply(S.closeBattle),
      applaud: (n = 1, gifts = 0) => apply((s) => S.addApplause(s, n, gifts), true),
      /** Dernier repère du chanteur, gardé pour les spectateurs qui arrivent en cours */
      keepSync: (point: SyncPoint, latencyMs: number) =>
        apply((s) => {
          const x = S.withSyncPoint(s, point);
          return x.sync.singerOutputLatencyMs === latencyMs ? x : S.withLatency(x, { singerOutputLatencyMs: latencyMs });
        }, true),
    }),
    [isHost, me, pseudo, apply, send, finishAs],
  );

  return { state, isHost, ...actions };
}

export type KaraokeSession = ReturnType<typeof useKaraokeSession>;
