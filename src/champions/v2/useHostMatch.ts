// La partie, côté hôte (téléphone de l'hôte, en démo ou en live) : le régisseur avance, les candidats virtuels
// jouent (démo), l'animateur parle, l'état est publié pour tout le live, les buzz et réponses des candidats arrivent.
// À l'étape 4, ce rôle d'arbitre passera sur le serveur ; le téléphone de l'hôte gardera la régie.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Category } from '../questionBank';
import type { HostEvent } from '../hosts';
import { check } from '../answer';
import { publishGame, useMoves } from '../../games/gameSync';
import { useBuzzWinner } from '../buzz';
import { botsTick, newBotMemory, type Bot } from './bots';
import { CATEGORY_LABEL, makeContent, serieTheme } from './content';
import { marked, step } from './director';
import {
  answerKey,
  cancelCurrent,
  dropPlayer,
  endMatch,
  lockedNow,
  newMatch,
  onBuzz,
  onSerieAnswer,
  onSpoke,
  onVerdict,
  openBuzzKey,
  setPaused,
  type Match,
  type Reign,
} from './match';
import { cues, type Vars } from './narration';
import { serieCurrent } from './serie';

export type HostCue = { say: (ev: HostEvent, vars?: Vars) => void; read: (text: string) => void; stop: (seat: number | null) => void };

type Params = {
  /** ce téléphone fait tourner la partie */
  active: boolean;
  demo: boolean;
  /** salle du live (null en démo) */
  liveRoom: string | null;
  category: Category | 'all';
  r1Kind: 'qcm' | 'oral';
  bots: Bot[];
  /** candidats sur scène (live) : un candidat qui la quitte sort de la partie */
  onStage: string[];
  nameOf: (id: string | null | undefined) => string;
  cue: HostCue;
  /** ce que l'hôte publie en plus de la partie (titre, animateur, sous-titre…) */
  extra: Record<string, unknown>;
};

/** Une réponse tapée « presque » juste : l'hôte tranche */
export type Pending = { uid: string; text: string };

export function useHostMatch(p: Params) {
  const [m, setM] = useState<Match | null>(null);
  const ref = useRef<Match | null>(null);
  ref.current = m;
  const content = useMemo(() => makeContent(p.category), [p.category]);
  const mem = useRef(newBotMemory());
  // les candidats virtuels (démo, ou montés par l'hôte en live pour tester)
  const botsRef = useRef(p.bots);
  botsRef.current = p.bots;
  const [pending, setPending] = useState<Pending | null>(null);

  /** applique une action à la partie (l'horloge du rythme repart si l'étape change) */
  const update = useCallback((f: (x: Match, now: number) => Match) => {
    setM((prev) => {
      if (!prev) return prev;
      const now = Date.now();
      return marked(prev, f(prev, now), now);
    });
  }, []);

  // ── le régisseur et les candidats virtuels, plusieurs fois par seconde ──
  useEffect(() => {
    if (!p.active || !m || m.stage === 'champion') return;
    let last = Date.now();
    const t = setInterval(() => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      setM((prev) => {
        if (!prev || prev.paused) return prev;
        const bots = botsRef.current;
        let next = bots.length ? botsTick(prev, bots, mem.current, content, now, dt) : prev;
        next = step(next, now, content);
        return next;
      });
    }, 150);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.active, p.demo, m?.game, m?.stage === 'champion', content]);

  // ── l'animateur réagit à ce qui vient de se passer ──
  const prev = useRef<Match | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const nameRef = useRef(p.nameOf);
  nameRef.current = p.nameOf;
  const cueRef = useRef(p.cue);
  cueRef.current = p.cue;
  useEffect(() => {
    if (!m) return;
    const before = prev.current;
    prev.current = m;
    const list = cues(before, m, nameRef.current, (x) => CATEGORY_LABEL[serieTheme(x, content.themes)]);
    // un changement d'étape annule les phrases encore en attente
    if (before && (before.stage !== m.stage || before.play?.phase !== m.play?.phase)) {
      for (const t of timers.current) clearTimeout(t);
      timers.current = [];
    }
    for (const c of list) {
      const run = () => {
        if (c.stop !== undefined) cueRef.current.stop(c.stop);
        if (c.ev) cueRef.current.say(c.ev, c.vars);
        if (c.read) cueRef.current.read(c.read);
      };
      if (c.delay) timers.current.push(setTimeout(run, c.delay));
      else run();
    }
  }, [m, content]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // ── live : publication de la partie, buzz arbitrés par le serveur, réponses des candidats ──
  const extraRef = useRef(p.extra);
  extraRef.current = p.extra;
  useEffect(() => {
    if (!p.active || !p.liveRoom || !m) return;
    const state = JSON.parse(JSON.stringify({ ...extraRef.current, m, buzzKey: openBuzzKey(m), locked: lockedNow(m), sentAt: Date.now(), v: 2 })) as Record<
      string,
      unknown
    >;
    void publishGame(p.liveRoom, state).catch(() => {});
  }, [p.active, p.liveRoom, m]);

  useBuzzWinner(p.active ? p.liveRoom : null, m ? openBuzzKey(m) : null, (uid) => update((x, now) => onBuzz(x, uid, now)));

  // ── les réponses ──
  const answerChoice = useCallback(
    (uid: string, choice: string) =>
      update((x, now) => {
        const pl = x.play;
        if (pl?.kind !== 'buzz' || pl.floor !== uid || !pl.q) return x;
        const item = content.questionById(pl.q.id);
        return item ? onVerdict(onSpoke(x), choice === item.answer, item, now, choice) : x;
      }),
    [update, content],
  );
  const answerText = useCallback(
    (uid: string, text: string) =>
      update((x, now) => {
        const pl = x.play;
        if (!pl || !text.trim()) return x;
        if (pl.kind === 'serie') {
          if (serieCurrent(pl) !== uid || !pl.q) return x;
          const item = content.questionById(pl.q.id);
          if (!item) return x;
          const v = check(text, item);
          return onSerieAnswer(x, v === 'no' ? 'no' : 'ok', item, content.serieQuestion(x), now, text);
        }
        if (pl.floor !== uid) return x;
        const item = pl.kind === 'buzz' ? (pl.q ? content.questionById(pl.q.id) : null) : pl.def ? content.definitionById(pl.def.id) : null;
        if (!item) return x;
        const v = check(text, item);
        // « presque » : l'hôte tranche (en démo, on accepte)
        if (v === 'close' && !p.demo) {
          setPending({ uid, text });
          return onSpoke(x);
        }
        return onVerdict(onSpoke(x), v !== 'no', item, now, text);
      }),
    [update, content, p.demo],
  );
  const pass = useCallback(
    (uid: string) =>
      update((x, now) => {
        const pl = x.play;
        if (pl?.kind !== 'serie' || serieCurrent(pl) !== uid || !pl.q) return x;
        const item = content.questionById(pl.q.id);
        return item ? onSerieAnswer(x, 'pass', item, content.serieQuestion(x), now) : x;
      }),
    [update, content],
  );
  /** l'hôte juge une réponse orale (en attendant la reconnaissance vocale) */
  const judge = useCallback(
    (ok: boolean) => {
      setPending(null);
      update((x, now) => {
        const pl = x.play;
        if (!pl) return x;
        if (pl.kind === 'serie') {
          if (pl.phase !== 'running' || !pl.q) return x;
          const item = content.questionById(pl.q.id);
          return item ? onSerieAnswer(x, ok ? 'ok' : 'no', item, content.serieQuestion(x), now) : x;
        }
        const item = pl.kind === 'buzz' ? (pl.q ? content.questionById(pl.q.id) : null) : pl.def ? content.definitionById(pl.def.id) : null;
        return item ? onVerdict(onSpoke(x), ok, item, now) : x;
      });
    },
    [update, content],
  );
  useEffect(() => setPending(null), [m?.play?.phase]);

  useMoves(p.active ? p.liveRoom : null, (mv) => {
    const x = ref.current;
    if (!x || mv.key !== answerKey(x)) return;
    if (typeof mv.choice === 'string') answerChoice(mv.uid, mv.choice);
    else if (mv.pass === true) pass(mv.uid);
    else if (typeof mv.text === 'string') answerText(mv.uid, mv.text.slice(0, 80));
  });

  // un candidat quitte la scène en pleine partie : il sort du jeu
  useEffect(() => {
    if (!p.active || p.demo || !m || m.stage === 'champion') return;
    for (const uid of m.players) if (!p.onStage.includes(uid)) update((x, now) => dropPlayer(x, uid, null, now));
  }, [p.active, p.demo, p.onStage, m, update]);

  // ── régie ──
  const start = useCallback(
    (players: string[], reign: Reign | null) => {
      mem.current = newBotMemory();
      prev.current = null;
      setM(newMatch(players, Date.now().toString(36), Date.now(), { reign, r1Kind: p.r1Kind }));
    },
    [p.r1Kind],
  );
  const pause = useCallback((paused: boolean) => update((x, now) => setPaused(x, paused, now)), [update]);
  const cancel = useCallback(() => update((x) => cancelCurrent(x)), [update]);
  const end = useCallback(() => update((x, now) => endMatch(x, now)), [update]);
  const reset = useCallback(() => setM(null), []);
  const buzz = useCallback((uid: string) => update((x, now) => onBuzz(x, uid, now)), [update]);

  return { m, setM, content, pending, start, pause, cancel, end, reset, buzz, answerChoice, answerText, pass, judge };
}
