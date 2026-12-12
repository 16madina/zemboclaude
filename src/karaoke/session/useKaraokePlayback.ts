import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MusicCatalogService } from '../catalog/MusicCatalogService';
import { KaraokeCatalogError } from '../catalog/KaraokeProvider';
import { createKaraokeMixer, setKaraokeAudioMode } from '../audio/KaraokeAudioMixer';
import { KaraokePlayer, type PlayerSnapshot } from '../player/KaraokePlayer';
import { makeExpoBackend } from '../player/expoAudioBackend';
import { DEFAULT_AUDIO_SETTINGS, type SingerAudioSettings, type SyncPoint, type SyncedLyrics } from '../types';
import { COUNTDOWN_MS, isOver } from './performance';
import { BEACON_EVERY_MS, DriftMonitor, FollowerClock, beacon, correctionFor } from './sync';
import type { KaraokeSession } from './useKaraokeSession';

// La musique et les paroles d'une performance, sur chaque téléphone.
//
// Chanteur : son lecteur est l'horloge de la chanson. Il charge la musique et les paroles, fait le décompte,
// joue l'instrumental (dans ses écouteurs) et envoie chaque seconde un repère de position à tout le live.
//
// Spectateur : il charge la même chanson, puis cale son lecteur sur ce qu'il ENTEND du chanteur (repères reçus,
// retards compensés). Ses paroles lisent la position de SON lecteur : elles suivent donc le son qu'il reçoit.
// Il arrive en cours de chanson ? Le premier repère suffit, sans repartir du début.

const TOPIC = 'zembo-karaoke';

type Media = {
  status: string;
  sendData: (topic: string, data: unknown, reliable?: boolean) => void;
  subscribeData: (topic: string, cb: (data: unknown, from: string) => void) => () => void;
};

/** Repère tel qu'il circule entre téléphones (noms courts : il part chaque seconde) */
type Wire = { perf: string; p: number; a: number; s: number; r: number; pl: boolean; lat: number };

export type PrepState = 'idle' | 'loading' | 'ready' | 'error';

export function useKaraokePlayback(opts: {
  session: KaraokeSession;
  media: Media;
  catalog: MusicCatalogService;
  me: string;
  /** le spectateur a coupé la musique pour lui (les paroles continuent) */
  muted: boolean;
}) {
  const { session, media, catalog, me, muted } = opts;
  const state = session.state;
  const perf = state?.performance ?? null;
  const active = !!perf && !isOver(perf.status);
  const amSinger = active && perf!.singer.uid === me;
  const perfId = active ? perf!.id : null;
  const songId = active ? `${perf!.id}|${perf!.song.provider}|${perf!.song.providerSongId}` : null;

  const player = useMemo(() => new KaraokePlayer(makeExpoBackend), []);
  const mixer = useMemo(() => createKaraokeMixer(), []);
  const follower = useMemo(() => new FollowerClock(), []);
  const drift = useMemo(() => new DriftMonitor(), []);
  const [snap, setSnap] = useState<PlayerSnapshot>(player.snapshot);
  // ce qui a été chargé, avec la chanson concernée : ce qui reste d'une autre chanson n'est jamais affiché
  const [loaded, setLoaded] = useState<{ id: string; lyrics: SyncedLyrics | null; state: PrepState; error: string | null } | null>(null);
  const [settings, setSettingsState] = useState<SingerAudioSettings>(DEFAULT_AUDIO_SETTINGS);
  const [lostFor, setLostFor] = useState<string | null>(null);
  const settingsRef = useRef(settings);

  // ce que les minuteurs doivent lire « maintenant » (sans se réabonner à chaque rendu)
  const live = useRef({ perf, amSinger, session, media, muted, sync: state?.sync });
  useEffect(() => {
    settingsRef.current = settings;
    live.current = { perf, amSinger, session, media, muted, sync: state?.sync };
  });

  /** fin du décompte sur le téléphone du chanteur (0 = pas de décompte en cours) */
  const countdownEnds = useRef(0);
  const countdownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** dernière action faite ici par le chanteur : pendant un court instant on n'écoute pas l'état qui revient */
  const localActionAt = useRef(0);
  const seq = useRef(0);
  const beaconLat = useRef(0);
  const nudging = useRef(false);
  const seeking = useRef(false);

  useEffect(() => player.subscribe(setSnap), [player]);
  useEffect(
    () => () => {
      if (countdownTimer.current) clearTimeout(countdownTimer.current);
      player.unload();
      void mixer.end();
    },
    [player, mixer],
  );

  // ── session audio : lecture + micro pour le chanteur, lecture seule sinon ──
  useEffect(() => {
    if (amSinger) {
      void mixer.begin(player).then(() => mixer.apply(settingsRef.current));
      return () => void mixer.end();
    }
    void setKaraokeAudioMode(false);
  }, [amSinger, mixer, player]);

  const setSettings = useCallback(
    (patch: Partial<SingerAudioSettings>) => {
      setSettingsState((s) => {
        const next = { ...s, ...patch };
        if (live.current.amSinger) mixer.apply(next);
        return next;
      });
    },
    [mixer],
  );

  // ── chargement de la chanson (musique + paroles), pour le chanteur comme pour les spectateurs ──
  const needLoad = !!songId && perf!.status !== 'ERROR';
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    follower.reset(perfId);
    drift.reset();
    nudging.current = false;
    countdownEnds.current = 0;
    if (countdownTimer.current) clearTimeout(countdownTimer.current);
    if (!songId || !needLoad || !perf) {
      if (!songId) player.unload();
      return;
    }
    const p = perf;
    const singing = amSinger;
    let off = false;
    void (async () => {
      try {
        const ready = await catalog.prepare(p.song, { room: state?.room, performanceId: p.id });
        if (off) return;
        setLoaded({ id: songId, lyrics: ready.lyrics, state: 'loading', error: null });
        const ok = await player.load(ready.playback);
        if (off) return;
        if (!ok) throw new Error(player.snapshot.error ?? 'La musique n’a pas pu être chargée.');
        setLoaded({ id: songId, lyrics: ready.lyrics, state: 'ready', error: null });
        if (singing) {
          mixer.apply(settingsRef.current);
          live.current.session.report(p.id, 'READY');
        } else player.setVolume(live.current.muted ? 0 : 0.85);
      } catch (e) {
        if (off) return;
        const message = e instanceof KaraokeCatalogError || e instanceof Error ? e.message : 'La chanson n’a pas pu être préparée.';
        setLoaded({ id: songId, lyrics: null, state: 'error', error: message });
        if (singing) live.current.session.report(p.id, 'ERROR', message);
      }
    })();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songId, needLoad, attempt, amSinger]);

  // spectateur : couper ou remettre la musique pour soi
  useEffect(() => {
    if (!amSinger) player.setVolume(muted ? 0 : 0.85);
  }, [muted, amSinger, player]);

  // ── chanteur : décompte, lecture, pause, fin ──
  const sendBeacon = useCallback(() => {
    const { perf: p, amSinger: singing, media: m, session: s } = live.current;
    if (!p || !singing) return;
    const now = Date.now();
    const counting = countdownEnds.current > now;
    const pos = counting ? -(countdownEnds.current - now) : player.positionMs();
    const playing = counting || player.snapshot.state === 'playing';
    seq.current += 1;
    const point: SyncPoint = beacon(pos, playing, 1, seq.current, now);
    const lat = settingsRef.current.outputLatencyMs;
    const wire: Wire = { perf: p.id, p: point.positionMs, a: point.atMs, s: point.seq, r: 1, pl: playing, lat };
    m.sendData(TOPIC, wire, false);
    // l'hôte qui chante garde le repère dans l'état de la salle (arrivées en cours de chanson)
    if (s.isHost && seq.current % 3 === 1) s.keepSync(point, lat);
  }, [player]);

  const startCountdown = useCallback(
    (reportIt: boolean) => {
      const p = live.current.perf;
      if (!p || !live.current.amSinger || countdownEnds.current || player.snapshot.state !== 'ready') return;
      countdownEnds.current = Date.now() + COUNTDOWN_MS;
      localActionAt.current = Date.now();
      if (reportIt) live.current.session.report(p.id, 'COUNTDOWN');
      sendBeacon();
      countdownTimer.current = setTimeout(() => {
        countdownEnds.current = 0;
        const cur = live.current.perf;
        if (!cur || cur.id !== p.id || !live.current.amSinger) return;
        player.play();
        localActionAt.current = Date.now();
        live.current.session.report(p.id, 'PLAYING');
        sendBeacon();
      }, COUNTDOWN_MS);
    },
    [player, sendBeacon],
  );

  /** Le chanteur lance sa chanson (décompte de trois secondes) */
  const begin = useCallback(() => startCountdown(true), [startCountdown]);

  const pause = useCallback(() => {
    const p = live.current.perf;
    if (!p || !live.current.amSinger || player.snapshot.state !== 'playing') return;
    player.pause();
    localActionAt.current = Date.now();
    live.current.session.report(p.id, 'PAUSED');
    sendBeacon();
  }, [player, sendBeacon]);

  const resume = useCallback(() => {
    const p = live.current.perf;
    if (!p || !live.current.amSinger || player.snapshot.state !== 'paused') return;
    player.resume();
    localActionAt.current = Date.now();
    live.current.session.report(p.id, 'PLAYING');
    sendBeacon();
  }, [player, sendBeacon]);

  /** Fin de la chanson : arrivée au bout (COMPLETED) ou arrêtée par le chanteur (CANCELLED) */
  const finish = useCallback(
    (how: 'COMPLETED' | 'CANCELLED') => {
      const p = live.current.perf;
      if (!p || !live.current.amSinger) return;
      const played = how === 'COMPLETED' ? player.snapshot.durationMs : player.positionMs();
      if (countdownTimer.current) clearTimeout(countdownTimer.current);
      countdownEnds.current = 0;
      void player.stop();
      live.current.session.finish(p.id, how, played);
    },
    [player],
  );

  useEffect(
    () =>
      player.onEnded(() => {
        if (live.current.amSinger) finish('COMPLETED');
      }),
    [player, finish],
  );

  /** Nouvel essai après une erreur de chargement */
  const retry = useCallback(() => {
    const p = live.current.perf;
    if (p && live.current.amSinger) live.current.session.report(p.id, 'LOADING');
    setAttempt((n) => n + 1);
  }, []);

  // le chanteur suit aussi les ordres de l'hôte (lancer, pause, reprise), qui passent par l'état de la salle
  const status = perf?.status;
  useEffect(() => {
    if (!amSinger || !status) return;
    if (Date.now() - localActionAt.current < 1500) return;
    if (status === 'COUNTDOWN' && !countdownEnds.current && player.snapshot.state === 'ready') startCountdown(false);
    else if (status === 'PAUSED' && player.snapshot.state === 'playing') {
      player.pause();
      sendBeacon();
    } else if (status === 'PLAYING' && player.snapshot.state === 'paused' && !countdownEnds.current) {
      player.resume();
      sendBeacon();
    }
  }, [amSinger, status, player, startCountdown, sendBeacon]);

  // repères du chanteur, une fois par seconde
  useEffect(() => {
    if (!amSinger) return;
    const t = setInterval(sendBeacon, BEACON_EVERY_MS);
    return () => clearInterval(t);
  }, [amSinger, sendBeacon]);

  // ── spectateur : recevoir les repères ──
  useEffect(() => {
    return media.subscribeData(TOPIC, (data, from) => {
      const w = data as Partial<Wire>;
      const { perf: p, amSinger: singing, session: s } = live.current;
      if (singing || !p || w.perf !== p.id || from !== p.singer.uid) return;
      if (typeof w.p !== 'number' || typeof w.s !== 'number') return;
      const point: SyncPoint = { positionMs: w.p, atMs: Number(w.a) || 0, seq: w.s, rate: Number(w.r) || 1, playing: !!w.pl };
      if (!follower.accept(point, Date.now())) return;
      beaconLat.current = Math.max(0, Math.min(1000, Number(w.lat) || 0));
      // l'hôte garde le repère dans l'état de la salle, pour ceux qui arrivent sans vidéo ou avant le premier repère
      if (s.isHost && point.seq % 3 === 1) s.keepSync(point, beaconLat.current);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.status, follower]);

  // arrivée en cours de chanson : en attendant le premier repère direct, on part du dernier repère gardé par l'hôte.
  // (Les horloges de deux téléphones peuvent différer : c'est une approximation, corrigée dès le premier repère reçu.)
  const kept = state?.sync.last;
  useEffect(() => {
    if (amSinger || !kept || !perfId || follower.hasPoint) return;
    const age = Math.max(0, Math.min(15_000, Date.now() - kept.atMs));
    follower.accept(kept, Date.now() - age);
    beaconLat.current = state?.sync.singerOutputLatencyMs ?? 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amSinger, kept, perfId]);

  const lagNow = useCallback(() => ({ voiceLagMs: live.current.sync?.voiceLagMs ?? 0, singerOutputLatencyMs: beaconLat.current }), []);

  // ── spectateur : caler son lecteur sur ce qu'il entend ──
  useEffect(() => {
    if (amSinger || !perfId) return;
    const tick = () => {
      const now = Date.now();
      const st = player.snapshot.state;
      const target = follower.position(now, lagNow(), player.snapshot.durationMs || undefined);
      const lost = follower.lost(now);
      setLostFor((v) => (lost ? perfId : v === perfId ? null : v));
      if (target === null || seeking.current || (st !== 'ready' && st !== 'playing' && st !== 'paused' && st !== 'ended')) return;
      const shouldPlay = follower.playing && !lost && target >= 0 && target < (player.snapshot.durationMs || Infinity) - 50;
      if (!shouldPlay) {
        if (st === 'playing') player.pause();
        if (nudging.current) {
          player.setRate(1);
          nudging.current = false;
        }
        return;
      }
      const jump = (to: number, thenPlay: boolean) => {
        seeking.current = true;
        void player
          .seek(to)
          .then(() => thenPlay && player.play())
          .finally(() => (seeking.current = false));
      };
      if (st !== 'playing') return jump(target, true);
      const d = player.positionMs() - target;
      const c = correctionFor(d, target, nudging.current);
      drift.push(d);
      drift.count(c);
      if (c.kind === 'seek') {
        nudging.current = false;
        player.setRate(1);
        jump(c.toMs, false);
      } else if (c.kind === 'rate') {
        nudging.current = c.rate !== 1;
        player.setRate(c.rate);
      }
    };
    const t = setInterval(tick, 250);
    return () => {
      clearInterval(t);
      player.setRate(1);
      nudging.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amSinger, perfId, player]);

  /**
   * Position de la musique sur CE téléphone (ms), pour les paroles et la barre de progression.
   * Négative pendant le décompte. Chanteur : son lecteur. Spectateur : son lecteur quand il joue
   * (c'est ce qu'il entend), sinon la position déduite des repères reçus.
   */
  const position = useCallback((): number => {
    const now = Date.now();
    if (live.current.amSinger) return countdownEnds.current > now ? -(countdownEnds.current - now) : player.positionMs();
    if (player.snapshot.state === 'playing') return player.positionMs();
    return follower.position(now, lagNow(), player.snapshot.durationMs || undefined) ?? 0;
  }, [player, follower, lagNow]);

  const mine = songId && loaded?.id === songId ? loaded : null;
  const prep: { state: PrepState; error: string | null } = !songId ? { state: 'idle', error: null } : mine ? { state: mine.state, error: mine.error } : { state: 'loading', error: null };
  const lyrics = mine?.lyrics ?? null;
  const singerLost = !!perfId && lostFor === perfId;

  return {
    amSinger,
    player: snap,
    hasGuide: player.hasGuide,
    lyrics,
    prep,
    position,
    capabilities: mixer.capabilities,
    settings,
    setSettings,
    /** le chanteur ne donne plus de nouvelles (coupure réseau) */
    singerLost,
    /** écarts mesurés entre ce lecteur et la position voulue (contrôle sur téléphones réels) */
    drift,
    begin,
    pause,
    resume,
    finish,
    retry,
  };
}

export type KaraokePlayback = ReturnType<typeof useKaraokePlayback>;
