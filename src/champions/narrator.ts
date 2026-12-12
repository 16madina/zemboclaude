// La voix du narrateur du Défi des Champions (sans avatar).
// L'hôte publie la liste des répliques à dire (annonces, questions, noms…) avec la partie ; chaque téléphone du live
// (hôte, candidats, spectateurs) les joue dans l'ordre. La voix est fabriquée par le serveur (fonction « narrate »,
// voix neuronales d'Azure) et gardée en ligne : chaque phrase n'est fabriquée qu'une fois pour tout le monde.
// Au buzz, la voix se coupe net (`cut`) et passe à la suite.
//
// Synchronisation : sur le téléphone de l'hôte, la partie ATTEND la voix. `settled()` donne le numéro de la dernière
// réplique « réglée » : une phrase (annonce, bravo…) est réglée quand elle est finie ; une lecture (question) est réglée
// dès que la voix commence, et le texte part alors avec elle. Tant qu'une réplique n'est pas réglée, les chronomètres,
// la lecture et les candidats virtuels attendent (voir `hold` dans v2/match.ts).
// Sur les autres téléphones, une lecture commence quand le texte commence (`readGate`), et rattrape son retard.

import { useEffect, useRef, useState } from 'react';
import { createAudioPlayer, preload, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../lib/firebase';
import { mediaAvailable } from '../live/media';

export type Speech = {
  seq: number;
  /** ce qu'il faut dire ('' : seulement couper la voix) */
  text: string;
  at: number;
  /** couper ce qui se dit avant (buzz) */
  cut?: boolean;
  /** lecture d'une question : commence à cette heure (heure de l'hôte), en même temps que le texte à l'écran */
  startAt?: number;
  /** … et au rythme du texte (mots par seconde) : le serveur règle la vitesse de la voix */
  wps?: number;
  /** lecture d'un texte affiché (question, définition) : la partie repart dès que la voix commence */
  read?: boolean;
};

const functions = getFunctions(app, 'europe-west1');
const narrate = httpsCallable<{ text: string; voice: 'deena' | 'yves'; wps?: number }, { url: string }>(functions, 'narrate');
/** adresses déjà obtenues (une phrase redite, ex. « Bonne réponse ! », ne repasse pas par le serveur) */
const urls = new Map<string, Promise<string | null>>();
const urlOf = (text: string, voice: 'deena' | 'yves', wps?: number) => {
  const k = `${voice}|${wps ?? ''}|${text}`;
  let p = urls.get(k);
  if (!p) {
    p = narrate({ text, voice, ...(wps ? { wps } : {}) })
      .then((r) => r.data.url)
      .catch(() => {
        urls.delete(k);
        return null;
      });
    urls.set(k, p);
  }
  return p;
};

/** une réplique arrivée trop tard (spectateur qui vient d'entrer) n'est pas dite */
const LATE_MS = 9000;
/** … ni une réplique restée trop longtemps dans la file */
const OLD_MS = 30000;
/** sans voix (coupée, ou service en panne) : le temps qu'aurait pris la phrase, pour garder le rythme */
const spokenMs = (text: string) => Math.min(14000, 400 + (text.split(/\s+/).filter(Boolean).length / 2.9) * 1000);

type Item = { seq: number; text: string; at: number; read: boolean; sync: boolean; url: Promise<string | null> };

/**
 * `skew` : décalage entre l'horloge de ce téléphone et celle de l'hôte (ms).
 * `readGate` (spectateurs et candidats, pas l'hôte) : heure de l'hôte où le texte de la question commence à s'afficher ;
 * null : la partie attend encore, 0 : tout de suite.
 */
export function useNarrator(
  items: Speech[] | null | undefined,
  voice: 'deena' | 'yves',
  muted: boolean,
  skew: () => number = () => 0,
  readGate?: () => number | null,
) {
  const [speaking, setSpeaking] = useState(false);
  const lastSeq = useRef<number | null>(null);
  const queue = useRef<Item[]>([]);
  const skewRef = useRef(skew);
  skewRef.current = skew;
  const gateRef = useRef(readGate);
  gateRef.current = readGate;
  const player = useRef<AudioPlayer | null>(null);
  const running = useRef(false);
  const gen = useRef(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  /** dernière réplique réglée (finie, ou lecture commencée), et dernière réplique vue */
  const settledSeq = useRef(0);
  const seen = useRef(0);
  /** dernière réplique dont la voix a commencé (ou aurait commencé, sans son) */
  const startedSeq = useRef(0);
  const settle = (seq: number) => {
    if (seq > settledSeq.current) settledSeq.current = seq;
  };

  const stop = () => {
    gen.current += 1;
    queue.current = [];
    const p = player.current;
    player.current = null;
    if (p) {
      try {
        p.pause();
        p.remove();
      } catch {
        // déjà libéré
      }
    }
    running.current = false;
    settle(seen.current);
    setSpeaking(false);
  };

  /** attendre `ms`, sauf si la voix est coupée entre-temps (false) */
  const pause = async (ms: number, g: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (g !== gen.current) return false;
      await new Promise((r) => setTimeout(r, Math.min(100, end - Date.now())));
    }
    return g === gen.current;
  };

  const run = async () => {
    if (running.current) return;
    running.current = true;
    const g = gen.current;
    while (queue.current.length && g === gen.current) {
      const it = queue.current.shift()!;
      const url = await it.url;
      if (g !== gen.current) return;
      const old = Date.now() - it.at > OLD_MS;
      if (!url || mutedRef.current || old) {
        // pas de voix : une phrase garde quand même sa durée (les sous-titres se lisent, le rythme reste le même)
        if (!old) startedSeq.current = Math.max(startedSeq.current, it.seq);
        if (!it.read && !old && !(await pause(spokenMs(it.text), g))) return;
        settle(it.seq);
        continue;
      }
      // lecture d'une question, ailleurs que chez l'hôte : elle part quand le texte part, et rattrape son retard
      let late = 0;
      const gate = gateRef.current;
      if (it.read && it.sync && gate) {
        const until = Date.now() + 15000;
        let at: number | null = null;
        while (Date.now() < until) {
          at = gate();
          const hostNow = Date.now() - skewRef.current();
          if (at !== null && hostNow >= at - 60) {
            late = at ? Math.max(0, hostNow - at) : 0;
            break;
          }
          at = null;
          if (!(await pause(80, g))) return;
        }
        if (at === null) {
          settle(it.seq);
          continue;
        }
      }
      const p = createAudioPlayer({ uri: url }, { keepAudioSessionActive: true });
      player.current = p;
      setSpeaking(true);
      const t0 = Date.now();
      if (__DEV__) console.log('[voix] début', it.read ? 'LECTURE' : 'phrase', it.seq, it.text.slice(0, 40));
      await new Promise<void>((done) => {
        let finished = false;
        let started = false;
        let watch: ReturnType<typeof setInterval> | undefined;
        const begin = () => {
          if (started) return;
          started = true;
          startedSeq.current = Math.max(startedSeq.current, it.seq);
          clearTimeout(startGuard);
          if (__DEV__) console.log('[voix] son parti après', Date.now() - t0, 'ms');
          // la lecture a commencé : le texte peut partir (la partie n'attend plus)
          if (it.read) settle(it.seq);
        };
        const end = () => {
          if (finished) return;
          finished = true;
          sub.remove();
          clearTimeout(guard);
          clearTimeout(startGuard);
          if (watch) clearInterval(watch);
          done();
        };
        const sub = p.addListener('playbackStatusUpdate', (s) => {
          if (s.didJustFinish) end();
        });
        // filets de sécurité : la voix démarre en 3 s au plus, une phrase ne dure jamais plus de 30 s
        const startGuard = setTimeout(begin, 3000);
        const guard = setTimeout(end, 30000);
        // le son est-il parti ? coupé (buzz, sourdine) pendant la phrase ?
        watch = setInterval(() => {
          if (g !== gen.current) return end();
          try {
            if (!started && p.currentTime > 0.02) begin();
          } catch {
            // lecteur déjà libéré
          }
        }, 50);
        // en retard sur le texte (voix arrivée tard) : on saute le début pour rester avec lui
        if (late > 600) void p.seekTo(late / 1000).catch(() => {});
        p.play();
      });
      if (__DEV__) console.log('[voix] fin', it.seq, Date.now() - t0, 'ms', g !== gen.current ? '(coupée)' : '');
      if (g !== gen.current) return;
      settle(it.seq);
      try {
        p.remove();
      } catch {
        // déjà libéré
      }
      player.current = null;
    }
    if (g === gen.current) {
      running.current = false;
      // la file est vide : tout ce qui a été vu est réglé
      if (!queue.current.length) settle(seen.current);
      setSpeaking(false);
    }
  };

  useEffect(() => {
    // sans vidéo de live (Expo Go, simulateur) : la voix s'entend même en mode silencieux
    if (!mediaAvailable) setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    return () => stop();
  }, []);

  useEffect(() => {
    if (muted) stop();
  }, [muted]);

  useEffect(() => {
    const list = items ?? [];
    // à l'arrivée : on ne redit pas ce qui a été dit avant
    if (lastSeq.current === null) {
      const now = Date.now();
      lastSeq.current = list.filter((s) => now - s.at > 2500).reduce((mx, s) => Math.max(mx, s.seq), 0);
      seen.current = lastSeq.current;
      settle(lastSeq.current);
    }
    const fresh = list.filter((s) => s.seq > (lastSeq.current ?? 0)).sort((a, b) => a.seq - b.seq);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    for (const s of fresh) {
      seen.current = Math.max(seen.current, s.seq);
      if (s.cut) stop();
      if (!s.text || Date.now() - s.at > LATE_MS) continue;
      const url = mutedRef.current ? Promise.resolve(null) : urlOf(s.text, voice, s.wps);
      // le son se charge pendant que la phrase d'avant se dit : il partira sans attendre
      void url.then((u) => {
        if (!u) return;
        try {
          preload({ uri: u });
        } catch {
          // pas grave : il se chargera au moment de jouer
        }
      });
      queue.current.push({ seq: s.seq, text: s.text, at: s.at, read: !!s.read, sync: !!s.startAt, url });
    }
    if (queue.current.length) void run();
    else if (!running.current) settle(seen.current);
  }, [items, voice]);

  return { speaking, settled: () => settledSeq.current, started: () => startedSeq.current };
}
