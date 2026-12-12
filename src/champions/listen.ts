// Les réponses dites à voix haute (Le Défi des Champions, en live).
// - Au début de la partie, l'hôte fait entrer l'agent de reconnaissance dans son live (fonction « championsListen »).
// - Le téléphone de l'hôte lui dit qui a la parole (sujet « zembo-floor ») ; l'agent transcrit ce joueur seulement
//   et renvoie le texte à tout le live (sujet « zembo-answer »).
// - L'hôte compare au jeu (le point tombe dès que la bonne réponse est entendue) ; tout le monde voit ce qui a été dit.

import { useEffect, useRef, useState } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../lib/firebase';
import type { useLiveMedia } from '../live/media';

export const FLOOR_TOPIC = 'zembo-floor';
export const ANSWER_TOPIC = 'zembo-answer';

/** Ce que l'agent a entendu : joueur, réponse en cours (clé), texte, phrase terminée */
export type Heard = { u: string; k: string; t: string; f: boolean; at: number; /** autres écritures de la même réponse (« 11 », « onze ») */ alt?: string[] };

const functions = getFunctions(app, 'europe-west1');
const startAgent = httpsCallable<Record<string, never>, { ok: boolean }>(functions, 'championsListen');

type Media = ReturnType<typeof useLiveMedia>;

export function useSpokenAnswers(opts: {
  media: Media;
  /** l'hôte, en live (pas en démo), partie lancée */
  hostLive: boolean;
  /**
   * le joueur à écouter maintenant et la clé de sa réponse (null : personne) ; `hints` : les réponses possibles de la
   * question, pour aider la reconnaissance (« le faon » plutôt que « le fin »). Elles ne sont envoyées qu'à l'agent,
   * jamais aux autres téléphones du live.
   */
  target: { u: string; k: string; hints?: string[] } | null;
  /** l'hôte reçoit ce qui a été dit pour la réponse en cours */
  onHeard: (h: Heard) => void;
}) {
  const { media, hostLive, target } = opts;
  const [heard, setHeard] = useState<Heard | null>(null);
  const onHeard = useRef(opts.onHeard);
  onHeard.current = opts.onHeard;
  const targetKey = useRef<string | null>(null);
  targetKey.current = target?.k ?? null;
  const sendRef = useRef(media.sendData);
  sendRef.current = media.sendData;
  const hintsRef = useRef<string[]>([]);
  hintsRef.current = target?.hints ?? [];

  // l'agent entre dans le live une fois, au début de la partie
  const started = useRef(false);
  useEffect(() => {
    if (!hostLive || started.current || media.status !== 'on') return;
    started.current = true;
    startAgent({}).catch(() => {
      // pas d'agent : l'hôte tranche à la main, comme avant
      started.current = false;
    });
  }, [hostLive, media.status]);

  // qui a la parole : dit à l'agent à chaque changement (et redit de temps en temps, s'il vient d'arriver)
  const k = target?.k ?? '';
  const u = target?.u ?? null;
  useEffect(() => {
    if (!hostLive) return;
    const say = () => {
      if (!u) return void sendRef.current(FLOOR_TOPIC, { u: null }, true);
      // avec les indices, pour l'agent seul ; s'il n'est pas encore là, sans indices (il les recevra au prochain rappel)
      const h = hintsRef.current;
      if (!h.length || !sendRef.current(FLOOR_TOPIC, { u, k, h }, true, 'agent')) sendRef.current(FLOOR_TOPIC, { u, k }, true);
    };
    say();
    if (!u) return;
    const t = setInterval(say, 3000);
    return () => clearInterval(t);
  }, [hostLive, u, k]);

  // ce que l'agent entend (tout le live le reçoit)
  const subscribe = media.subscribeData;
  useEffect(
    () =>
      subscribe(ANSWER_TOPIC, (data, from) => {
        if (!from.startsWith('agent')) return;
        const h = data as Heard;
        if (!h || typeof h.t !== 'string' || typeof h.u !== 'string') return;
        setHeard({ ...h, at: Date.now() });
        if (h.k && h.k === targetKey.current) onHeard.current(h);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return { heard };
}
