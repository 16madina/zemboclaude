// L'arbitre du Million d'Or sur un téléphone (prototype sans live).
// Il fait avancer la partie avec le moteur (engine.ts), garde la bonne réponse pour lui (elle n'est pas dans `game`),
// tire les questions, fait parler l'animateur et attend sa voix avant de lancer le chronomètre ou la question suivante.
// Quand le jeu passera en live, ce rôle ira au serveur : l'écran, lui, ne changera pas (il ne lit que `game`).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNarrator, type Speech } from '../champions/narrator';
import {
  afterReveal,
  ask,
  cancelHelp,
  canJoker,
  confirm,
  declined,
  endHelp,
  halve,
  hold,
  invite,
  joined,
  newGame,
  openChoices,
  openHelp,
  readDone,
  reachedSafe,
  seat,
  select,
  setReady,
  start,
  startReading,
  statusOf,
  tick,
  walkAway,
  type Game,
  type JokerId,
  type Person,
} from './engine';
import { LETTERS, makeLines } from './lines';
import { drawQuestion, type Drawn } from './questions';
import { MILLION_RULES as R, SAFE_LEVELS, pointsOf, safePoints } from './rules';

export type MillionEvent =
  | { kind: 'question'; level: number }
  | { kind: 'select' }
  | { kind: 'locked' }
  | { kind: 'right'; level: number; points: number; safe: boolean }
  | { kind: 'wrong' }
  | { kind: 'timeout' }
  | { kind: 'joker'; id: JokerId }
  | { kind: 'helper'; name: string; joined: boolean }
  | { kind: 'helpOver'; why: 'done' | 'nobody' }
  | { kind: 'won'; million: boolean }
  | { kind: 'walk' };

/** La voix de l'animateur : une file de phrases, dites dans l'ordre ; `busy()` tant qu'elle n'a pas fini */
function useVoice(host: 'deena' | 'yves', muted: boolean) {
  const [speech, setSpeech] = useState<Speech[]>([]);
  const seq = useRef(0);
  const asked = useRef(0);
  /** heure de la dernière phrase demandée : la partie n'attend jamais la voix plus de `voiceWaitSec` */
  const askedAt = useRef(0);
  /** dit une phrase et rend son numéro ; `wps` : la voix va à ce rythme (mots par seconde), comme le texte à l'écran */
  const say = useCallback((text: string, cut = false, wps: number = R.voiceWps) => {
    if (!text && !cut) return 0;
    const at = Date.now();
    const items: Speech[] = [];
    // couper la voix puis parler : deux répliques séparées, sinon le narrateur compte la phrase comme déjà dite
    // (et le chronomètre repartirait pendant que l'animateur parle encore)
    if (cut) items.push({ seq: ++seq.current, text: '', at, cut: true });
    let s = 0;
    if (text) {
      s = ++seq.current;
      asked.current = s;
      askedAt.current = at;
      items.push({ seq: s, text, at, ...(wps ? { wps } : {}) });
    }
    setSpeech((list) => [...list.slice(-9), ...items]);
    return s;
  }, []);
  const narrator = useNarrator(speech, host, muted);
  const settled = useRef(narrator.settled);
  settled.current = narrator.settled;
  const startedRef = useRef(narrator.started);
  startedRef.current = narrator.started;
  /** numéro de la dernière phrase que l'animateur a commencé à dire */
  const started = useCallback(() => startedRef.current(), []);
  const busy = useCallback(() => asked.current > settled.current() && Date.now() - askedAt.current < R.voiceWaitSec * 1000, []);
  return { say, busy, started, speaking: narrator.speaking };
}

export function useMillionHost(opts: {
  total: number;
  player: Person;
  host: 'deena' | 'yves';
  muted: boolean;
  /** ce qui vient de se passer, pour les sons et les animations de l'écran */
  onEvent: (e: MillionEvent) => void;
}) {
  const { total, player } = opts;
  const { say, busy, started, speaking } = useVoice(opts.host, opts.muted);
  const lines = useMemo(() => makeLines(), []);
  const onEvent = useRef(opts.onEvent);
  onEvent.current = opts.onEvent;

  const [game, setGame] = useState<Game>(() => seat(newGame(total), player, Date.now()));
  const ref = useRef(game);
  /** la bonne réponse de la question en cours : chez l'arbitre seulement */
  const secret = useRef<Drawn | null>(null);
  /** numéros des phrases de lecture en cours : la question, puis chacune des quatre propositions */
  const reading = useRef<{ q: number; choices: number[] } | null>(null);
  /** le conseil de l'invité virtuel (prototype : dans un vrai live, l'invité parle au micro) */
  const [advice, setAdvice] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (ms: number, fn: () => void) => {
    timers.current.push(setTimeout(fn, ms));
  };
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const put = useCallback((next: Game) => {
    if (next === ref.current) return false;
    if (__DEV__ && statusOf(next) !== statusOf(ref.current)) console.log('[million]', statusOf(next), 'question', next.level);
    ref.current = next;
    setGame(next);
    return true;
  }, []);

  const name = player.name;
  const answerText = () => (secret.current ? secret.current.q.choices[secret.current.answer] : '');

  // l'accueil du candidat
  const welcomed = useRef(0);
  useEffect(() => {
    if (game.phase !== 'seated' || welcomed.current === game.round) return;
    welcomed.current = game.round;
    say(lines.welcome(name, total));
  }, [game.phase, game.round, lines, name, total, say]);

  /** la question suivante : tirée par l'arbitre, annoncée puis lue par l'animateur */
  const nextQuestion = useCallback(() => {
    const g = ref.current;
    const d = drawQuestion(g.level + 1, g.asked);
    if (!d) return;
    const next = ask(g, d.q, Date.now());
    if (next === g) return;
    secret.current = d;
    setAdvice(null);
    put(next);
    onEvent.current({ kind: 'question', level: next.level });
    const left = 3 - next.used.length;
    // à mi-parcours, l'animateur rappelle les jokers qui restent
    const remind = (next.level === 6 || next.level === 11) && left < 3 ? ` ${lines.jokersLeft(left)}` : '';
    say(lines.stake(name, next.level, next.total) + remind);
    // la question, au rythme du texte qui s'écrit ; puis les propositions une à une : chacune s'affiche quand il la dit
    reading.current = { q: say(d.q.text, false, R.readWps), choices: d.q.choices.map((c, i) => say(lines.choice(i, c))) };
  }, [lines, name, put, say]);

  /** la bonne réponse vient d'être montrée */
  const announce = useCallback(
    (g: Game) => {
      if (g.verdict === 'right') {
        const safe = reachedSafe(g);
        onEvent.current({ kind: 'right', level: g.level, points: pointsOf(g.level), safe });
        if (g.level < g.total) {
          say(lines.right(name, g.level));
          if (safe) say(lines.safe(g.level, g.level === SAFE_LEVELS[0]));
        }
      } else if (g.verdict === 'wrong') {
        onEvent.current({ kind: 'wrong' });
        say(lines.wrong(name, answerText(), safePoints(g.right)));
      } else {
        onEvent.current({ kind: 'timeout' });
        say(lines.timeout(name, answerText(), safePoints(g.right)));
      }
    },
    [lines, name, say],
  );

  // le temps qui passe : la partie avance toute seule, et attend la voix de l'animateur
  useEffect(() => {
    const t = setInterval(() => {
      const g = ref.current;
      const now = Date.now();
      const waiting = busy();
      const answer = secret.current?.answer ?? null;
      if (g.phase === 'intro' || g.phase === 'climb') {
        if (now >= g.until && !waiting) nextQuestion();
        return;
      }
      if (g.phase === 'question') {
        // la lecture : le texte s'écrit quand l'animateur commence, chaque proposition s'affiche quand il la dit
        const r = reading.current;
        if (r && !g.read && g.open < 4) {
          const at = started();
          let x = g;
          if (!x.saidAt && at >= r.q) x = startReading(x, now);
          x = openChoices(x, r.choices.filter((s) => s && at >= s).length);
          if (put(x)) return;
        }
        // l'animateur a fini de lire : le chronomètre part
        if (!g.read && !waiting && now - g.since > 500) return void put(readDone(g, now));
        const next = tick(g, answer, now);
        if (!put(next)) return;
        if (next.phase === 'reveal') return announce(next);
        const was = g.help;
        if (was?.stage === 'live' && !next.help) {
          setAdvice(null);
          put(hold(next, now));
          say(lines.helpEnd(was.helper?.name ?? '', name));
          onEvent.current({ kind: 'helpOver', why: 'done' });
        } else if (was?.stage === 'invite' && next.help?.stage === 'pick') {
          onEvent.current({ kind: 'helper', name: was.helper?.name ?? '', joined: false });
        } else if (was && !next.help) {
          onEvent.current({ kind: 'helpOver', why: 'nobody' });
        }
        return;
      }
      if (g.phase === 'locked') {
        const next = tick(g, answer, now);
        if (put(next)) announce(next);
        return;
      }
      if (g.phase === 'reveal' && now >= g.until && !waiting) {
        const next = afterReveal(g, now);
        if (!put(next)) return;
        if (next.outcome === 'won') {
          const million = next.kept === 1_000_000;
          onEvent.current({ kind: 'won', million });
          say(million ? lines.won(name) : lines.trialWon(name, next.kept));
        }
      }
    }, 150);
    return () => clearInterval(t);
  }, [announce, lines, name, nextQuestion, put, say]);

  // ── ce que fait le candidat ──
  const ready = useCallback(() => {
    const g = ref.current;
    const next = start(setReady(g), Date.now());
    if (put(next)) say('', true);
  }, [put, say]);

  const pick = useCallback(
    (i: number) => {
      const g = ref.current;
      const next = select(g, i);
      if (!put(next)) return;
      onEvent.current({ kind: 'select' });
      // « tu confirmes ? » : une fois par question, quand l'animateur ne parle pas
      if (g.selected === null && next.read && !next.help && !busy()) say(lines.sure(name));
    },
    [lines, name, put, say],
  );

  const lock = useCallback(() => {
    const next = confirm(ref.current, Date.now());
    if (!put(next)) return;
    say('', true);
    onEvent.current({ kind: 'locked' });
  }, [put, say]);

  const walk = useCallback(() => {
    const g = ref.current;
    if (!secret.current) return;
    const next = walkAway(g, secret.current.answer, Date.now());
    if (!put(next)) return;
    say(lines.walk(name, next.kept, answerText()), true);
    onEvent.current({ kind: 'walk' });
  }, [lines, name, put, say]);

  const joker = useCallback(
    (id: JokerId) => {
      const g = ref.current;
      if (!canJoker(g, id) || !secret.current) return;
      const now = Date.now();
      if (id === 'half') {
        // l'animateur commente : le chronomètre attend qu'il ait fini
        if (!put(hold(halve(g, secret.current.answer), now))) return;
        say(lines.half(name), true);
      } else {
        if (!put(openHelp(g, id, now))) return;
        say(id === 'crowd' ? lines.crowdOpen(name) : lines.friendOpen(name), true);
      }
      onEvent.current({ kind: 'joker', id });
    },
    [lines, name, put, say],
  );

  /**
   * Le candidat invite quelqu'un. Prototype : la personne est virtuelle, elle répond après quelques secondes
   * (elle accepte le plus souvent) puis donne son avis. En live, ce sera une vraie invitation à monter sur scène.
   */
  const inviteHelper = useCallback(
    (p: Person) => {
      const g = ref.current;
      const next = invite(g, p, Date.now());
      if (!put(next)) return;
      const kind = next.help!.joker;
      later(1600 + Math.random() * 1800, () => {
        const x = ref.current;
        if (x.help?.stage !== 'invite' || x.help.helper?.id !== p.id) return;
        if (Math.random() > (kind === 'friend' ? 0.92 : 0.85)) {
          put(declined(x));
          onEvent.current({ kind: 'helper', name: p.name, joined: false });
          return;
        }
        if (!put(joined(x, Date.now()))) return;
        onEvent.current({ kind: 'helper', name: p.name, joined: true });
        say(kind === 'crowd' ? lines.crowdJoined(p.name, name) : lines.friendJoined(p.name, name), true);
        // son avis : souvent juste, parfois hésitant, jamais une réponse déjà retirée
        later(7000, () => {
          const y = ref.current;
          const d = secret.current;
          if (y.help?.stage !== 'live' || y.help.helper?.id !== p.id || !d) return;
          const open = [0, 1, 2, 3].filter((i) => !y.hidden.includes(i));
          const knows = Math.random() < (kind === 'friend' ? 0.85 : 0.7);
          const others = open.filter((i) => i !== d.answer);
          const i = knows || !others.length ? d.answer : others[Math.floor(Math.random() * others.length)];
          const sure = knows && Math.random() < 0.6;
          setAdvice(sure ? `J’en mettrais ma main au feu : c’est la ${LETTERS[i]}, ${d.q.choices[i]}.` : `J’hésite un peu… Je dirais la ${LETTERS[i]}, ${d.q.choices[i]}.`);
        });
      });
    },
    [lines, name, put, say],
  );

  const stopHelp = useCallback(() => {
    const g = ref.current;
    const now = Date.now();
    if (g.help?.stage === 'live') {
      const helper = g.help.helper?.name ?? '';
      if (!put(hold(endHelp(g, now), now))) return;
      setAdvice(null);
      say(lines.helpEnd(helper, name), true);
      onEvent.current({ kind: 'helpOver', why: 'done' });
    } else if (put(cancelHelp(g, now))) {
      say('', true);
    }
  }, [lines, name, put, say]);

  /** une nouvelle partie pour le même candidat (prototype) */
  const replay = useCallback(() => {
    secret.current = null;
    reading.current = null;
    setAdvice(null);
    put(seat(ref.current, player, Date.now()));
  }, [player, put]);

  return { game, advice, speaking, ready, pick, lock, walk, joker, inviteHelper, stopHelp, replay };
}
