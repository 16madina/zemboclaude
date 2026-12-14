// La partie, côté hôte (téléphone de l'hôte, en démo ou en live) : le régisseur avance, les candidats virtuels
// jouent (démo), l'animateur parle, l'état est publié pour tout le live, les buzz et réponses des candidats arrivent.
// À l'étape 4, ce rôle d'arbitre passera sur le serveur ; le téléphone de l'hôte gardera la régie.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Category } from '../questionBank';
import type { HostEvent } from '../hosts';
import { check } from '../answer';
import { publishGame, useMoves } from '../../games/gameSync';
import { useBuzzWinner } from '../buzz';
import { botsTick, newBotMemory, shiftBotMemory, type Bot } from './bots';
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
  onSerieChoose,
  onDuelChoose,
  onSpoke,
  onVerdict,
  openBuzzKey,
  setHold,
  setPaused,
  type Match,
  type Reign,
} from './match';
import { cues, type Vars } from './narration';
import { MATCH_RULES, REJOIN_GRACE_SEC } from './rules';
import { serieCurrent } from './serie';

/** `delay` : le sous-titre s'affiche un peu plus tard (la voix, elle, enchaîne les phrases dans l'ordre) */
export type HostCue = { say: (ev: HostEvent, vars?: Vars, delay?: number) => void; read: (text: string, at?: number, wps?: number) => void; stop: (seat: number | null) => void };

type Params = {
  /** ce téléphone fait tourner la partie */
  active: boolean;
  demo: boolean;
  /** salle du live (null en démo) */
  liveRoom: string | null;
  category: Category | 'all';
  r1Kind: 'qcm' | 'oral';
  bots: Bot[];
  /** l'hôte joue : il ne peut pas trancher les réponses « presque » justes, l'app les accepte */
  autoJudge?: boolean;
  /** candidats sur scène (live) : un candidat qui la quitte sort de la partie */
  onStage: string[];
  /** le nom que le narrateur prononce (envoyé au service de voix) : jamais le pseudo de quelqu'un qui n'a pas accepté */
  nameOf: (id: string | null | undefined) => string;
  /** un joueur dit s'il accepte que sa voix et son pseudo passent par le service d'intelligence artificielle */
  onVoice?: (uid: string, ok: boolean) => void;
  cue: HostCue;
  /** le narrateur a encore quelque chose à dire : la partie attend (chronomètres, lecture, candidats virtuels) */
  busy?: () => boolean;
  /** numéro de la dernière réplique du narrateur : publiée dès qu'elle change */
  speechSeq?: number;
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
  const busyRef = useRef(p.busy);
  busyRef.current = p.busy;
  const busySince = useRef(0);

  /** applique une action à la partie (l'horloge du rythme repart si l'étape change) */
  /** fin d'une attente du narrateur : les chronomètres (et les candidats virtuels) repartent d'où ils étaient */
  const release = useCallback((x: Match, now: number) => {
    if (!x.hold) return x;
    shiftBotMemory(mem.current, Math.max(0, now - x.hold), `${x.hold}-${now}`);
    return setHold(x, false, now);
  }, []);
  const update = useCallback(
    (f: (x: Match, now: number) => Match) => {
      const now = Date.now();
      setM((prev) => {
        if (!prev) return prev;
        // pendant que le narrateur parle, un buzz ou une réponse compte quand même : l'attente repart de maintenant
        const base = release(prev, now);
        const next = f(base, now);
        if (next === base) return prev;
        const out = marked(base, next, now);
        return prev.hold && !out.paused && out.stage !== 'champion' ? { ...out, hold: now } : out;
      });
    },
    [release],
  );

  // ── le régisseur et les candidats virtuels, plusieurs fois par seconde ──
  useEffect(() => {
    if (!p.active || !m || m.stage === 'champion') return;
    let last = Date.now();
    const t = setInterval(() => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      // le narrateur parle : tout attend qu'il ait fini (au plus 30 s, si sa voix restait bloquée)
      let busy = !!busyRef.current?.();
      if (!busy) busySince.current = 0;
      else {
        if (!busySince.current) busySince.current = now;
        if (now - busySince.current > 30000) busy = false;
      }
      setM((prev) => {
        if (!prev || prev.paused) return prev;
        if (busy) return prev.hold ? prev : { ...prev, hold: now };
        const base = release(prev, now);
        const bots = botsRef.current;
        let next = bots.length ? botsTick(base, bots, mem.current, content, now, dt) : base;
        next = step(next, now, content);
        return next;
      });
    }, 150);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.active, p.demo, m?.game, m?.stage === 'champion', content, release]);

  // ── l'animateur réagit à ce qui vient de se passer ──
  // (développement) journal : quand la partie attend le narrateur, quand elle repart, et chaque changement d'étape
  const dbg = useRef('');
  useEffect(() => {
    if (!__DEV__ || !m) return;
    const k = `${m.stage} ${m.play?.kind ?? ''} ${m.play?.phase ?? ''} ${m.hold ? 'ATTEND' : 'joue'}`;
    if (k !== dbg.current) console.log('[jeu]', k);
    dbg.current = k;
  }, [m]);
  const prev = useRef<Match | null>(null);
  const nameRef = useRef(p.nameOf);
  nameRef.current = p.nameOf;
  const cueRef = useRef(p.cue);
  cueRef.current = p.cue;
  useEffect(() => {
    if (!m) return;
    const before = prev.current;
    prev.current = m;
    const list = cues(before, m, nameRef.current, (x) => CATEGORY_LABEL[serieTheme(x, content.themes)]);
    // les phrases partent tout de suite, dans l'ordre : la voix les enchaîne et la partie attend qu'elle ait fini
    for (const c of list) {
      if (c.stop !== undefined) cueRef.current.stop(c.stop);
      if (c.ev) cueRef.current.say(c.ev, c.vars, c.delay);
      if (c.read) cueRef.current.read(c.read, c.readAt, c.wps);
    }
  }, [m, content]);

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
  }, [p.active, p.liveRoom, m, p.speechSeq]);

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
        // « presque » : l'hôte tranche (en démo, ou quand l'hôte joue lui-même, on accepte)
        if (v === 'close' && !p.demo && !p.autoJudge) {
          setPending({ uid, text });
          return onSpoke(x);
        }
        return onVerdict(onSpoke(x), v !== 'no', item, now, text);
      }),
    [update, content, p.demo, p.autoJudge],
  );
  /**
   * Réponse dite à voix haute, reconnue par l'agent (texte provisoire, puis `final`).
   * Juste : le point tombe tout de suite. Faux ou « presque » : on attend la fin de la phrase ; alors l'hôte tranche
   * (il voit ce qui a été dit), ou l'app tranche quand l'hôte joue lui-même.
   */
  const answerSpoken = useCallback(
    (uid: string, text: string, final: boolean) =>
      update((x, now) => {
        const pl = x.play;
        if (!pl || !text.trim()) return x;
        if (pl.kind === 'serie') {
          if (pl.phase !== 'running' || serieCurrent(pl) !== uid || !pl.q) return x;
          const item = content.questionById(pl.q.id);
          if (!item) return x;
          const v = check(text, item);
          if (v !== 'ok' && !final) return x;
          return onSerieAnswer(x, v === 'no' ? 'no' : 'ok', item, content.serieQuestion(x), now, text);
        }
        if (pl.phase !== 'answer' || pl.floor !== uid) return x;
        const item = pl.kind === 'buzz' ? (pl.q ? content.questionById(pl.q.id) : null) : pl.def ? content.definitionById(pl.def.id) : null;
        if (!item) return x;
        const v = check(text, item);
        if (v === 'ok') return onVerdict(onSpoke(x), true, item, now, text);
        if (!final) return x;
        if (!p.demo && !p.autoJudge) {
          setPending({ uid, text });
          return onSpoke(x);
        }
        return onVerdict(onSpoke(x), v === 'close', item, now, text);
      }),
    [update, content, p.demo, p.autoJudge],
  );
  /** La voix du candidat qui a la parole est détectée dans le live : il a commencé à répondre (la reconnaissance suit) */
  const markSpoke = useCallback(
    (uid: string) =>
      update((x) => {
        const pl = x.play;
        if (!pl || (pl.kind !== 'buzz' && pl.kind !== 'duel') || pl.phase !== 'answer' || pl.floor !== uid || pl.spoke) return x;
        return onSpoke(x);
      }),
    [update],
  );
  /** Face-à-face : le candidat désigné prend ou laisse la main */
  const chooseHand = useCallback((uid: string, take: boolean) => update((x, now) => onDuelChoose(x, uid, take, now)), [update]);
  /** Série d'Or : un candidat choisit son thème */
  const choose = useCallback((uid: string, theme: Category) => update((x, now) => onSerieChoose(x, uid, theme, now)), [update]);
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
    if (typeof mv.voice === 'boolean') p.onVoice?.(mv.uid, mv.voice);
    const x = ref.current;
    if (!x || mv.key !== answerKey(x)) return;
    // il commence à taper : il garde la parole, comme s'il avait commencé à parler
    if (mv.typing === true) return markSpoke(mv.uid);
    if (typeof mv.choice === 'string') answerChoice(mv.uid, mv.choice);
    else if (typeof mv.pick === 'string' && mv.pick in CATEGORY_LABEL) choose(mv.uid, mv.pick as Category);
    else if (mv.hand === 'take' || mv.hand === 'leave') chooseHand(mv.uid, mv.hand === 'take');
    else if (typeof mv.text === 'string') answerText(mv.uid, mv.text.slice(0, 80));
  });

  // Un candidat quitte la scène en pleine partie : il sort du jeu, mais pas à la première coupure de réseau.
  // On lui laisse REJOIN_GRACE_SEC secondes pour revenir ; pendant ce temps la partie continue sans lui.
  const onStageRef = useRef(p.onStage);
  useEffect(() => {
    onStageRef.current = p.onStage;
  }, [p.onStage]);
  const missingSince = useRef(new Map<string, number>());
  const playingOn = p.active && !p.demo && !!m && m.stage !== 'champion';
  useEffect(() => {
    if (!playingOn) {
      missingSince.current.clear();
      return;
    }
    const check = () => {
      const x = ref.current;
      if (!x) return;
      const now = Date.now();
      const seen = missingSince.current;
      for (const uid of [...seen.keys()]) if (!x.players.includes(uid) || onStageRef.current.includes(uid)) seen.delete(uid);
      for (const uid of x.players) {
        if (onStageRef.current.includes(uid)) continue;
        const since = seen.get(uid) ?? now;
        seen.set(uid, since);
        if (now - since >= REJOIN_GRACE_SEC * 1000) {
          seen.delete(uid);
          update((y, at) => dropPlayer(y, uid, null, at));
        }
      }
    };
    const t = setInterval(check, 1000);
    return () => clearInterval(t);
  }, [playingOn, update]);

  // ── régie ──
  const start = useCallback(
    (players: string[], reign: Reign | null) => {
      mem.current = newBotMemory();
      prev.current = null;
      // démo : les réponses du Face-à-face sont tapées, pas dites : le délai pour commencer est celui de toute la réponse
      const rules = p.demo ? { ...MATCH_RULES, duel: { ...MATCH_RULES.duel, startSec: MATCH_RULES.duel.answerSec } } : MATCH_RULES;
      setM(newMatch(players, Date.now().toString(36), Date.now(), { reign, r1Kind: p.r1Kind, rules }));
    },
    [p.r1Kind, p.demo],
  );
  const pause = useCallback((paused: boolean) => update((x, now) => setPaused(x, paused, now)), [update]);
  const cancel = useCallback(() => update((x) => cancelCurrent(x)), [update]);
  const end = useCallback(() => update((x, now) => endMatch(x, now)), [update]);
  const reset = useCallback(() => setM(null), []);
  const buzz = useCallback((uid: string) => update((x, now) => onBuzz(x, uid, now)), [update]);

  return { m, setM, content, pending, start, pause, cancel, end, reset, buzz, answerChoice, answerText, answerSpoken, markSpoke, choose, chooseHand, judge };
}
