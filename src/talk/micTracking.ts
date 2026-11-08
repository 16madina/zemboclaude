import { useEffect, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { FACE_EFFECT, addFaceListener, faceTrackingAvailable, type FaceInfo } from '../../modules/zembo-face';
import { DEFAULT_SPOT, type MicSpot } from './StageMic';

// Le micro Zembo suit la personne au mic « comme un micro posé sur son pied » :
// - le téléphone de la personne au mic trouve son visage (module natif ZemboFace, ~10 fois par seconde) ;
// - les petits mouvements de tête (parler, chanter, hocher) ne bougent pas le micro (zone morte) ;
// - quand elle se déplace vraiment, le micro glisse doucement jusqu'à sous sa bouche, sans pencher ;
// - visage perdu plus d'une seconde : le micro revient doucement à sa place habituelle ;
// - sa place (dans l'image de la caméra) part chez les spectateurs par le canal de données du live,
//   et chaque téléphone la convertit pour son écran (la vidéo y est recadrée pour remplir l'écran).

/** Place du micro dans l'image de la caméra : x = centre, y = haut de la grille (0 à 1), s = taille, a = largeur/hauteur de l'image */
export type VideoSpot = { x: number; y: number; s: number; a: number };
const TOPIC = 'zembo-mic';

const DEFAULT_VIDEO: VideoSpot = { x: 0.5, y: 0.6, s: 1, a: 9 / 16 };
const DEAD_X = 0.035;
const DEAD_Y = 0.03;
const DEAD_S = 0.08;
const FOLLOW = 0.3; // part du chemin faite à chaque image analysée (~10 par seconde) : un glissement d'environ une demi-seconde
const LOST_MS = 1000;
/** Visage de taille « normale » (hauteur du visage / hauteur de l'image) pour la taille 1 du micro */
const REF_FACE = 0.3;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Image de la caméra affichée en plein écran (recadrée pour remplir) : place dans l'image → place à l'écran */
export function toScreen(v: VideoSpot, W: number, H: number, mirror: boolean): MicSpot {
  const x = mirror ? 1 - v.x : v.x;
  const screenA = W / H;
  if (v.a > screenA) {
    // image plus large que l'écran : on la cale sur la hauteur, les côtés débordent
    const shown = H * v.a;
    return { x: ((W - shown) / 2 + x * shown) / W, y: v.y, scale: v.s };
  }
  // image plus haute : calée sur la largeur, le haut et le bas débordent
  const shown = W / v.a;
  return { x, y: ((H - shown) / 2 + v.y * shown) / H, scale: v.s };
}

type Media = {
  status: string;
  setCameraEffect: (name: string | null) => boolean;
  myCameraId: string | null;
  sendData: (topic: string, data: unknown) => void;
  subscribeData: (topic: string, cb: (data: unknown, from: string) => void) => () => void;
};

/**
 * Où dessiner le micro Zembo sur cet écran.
 * - `tracking` : je suis la personne au mic et le filtre est affiché → mon téléphone suit mon visage et envoie la place ;
 * - sinon on écoute la place envoyée par `performer` (spectateurs, hôte).
 * `mirror` : ma propre caméra est affichée en miroir (caméra avant).
 */
export function useMicSpot(media: Media, opts: { tracking: boolean; performer: string | null; mirror: boolean }): MicSpot {
  const { width: W, height: H } = useWindowDimensions();
  const [video, setVideo] = useState<VideoSpot | null>(null);
  const cur = useRef<VideoSpot>({ ...DEFAULT_VIDEO });
  const target = useRef<VideoSpot>({ ...DEFAULT_VIDEO });
  const lostAt = useRef(0);
  const sentAt = useRef(0);
  const sent = useRef<VideoSpot | null>(null);
  const on = opts.tracking && faceTrackingAvailable && media.status === 'on';

  // 1. ma caméra passe par le suivi du visage (et repasse à la normale à la fin)
  const { setCameraEffect } = media;
  useEffect(() => {
    if (!on) return;
    setCameraEffect(FACE_EFFECT);
    return () => {
      setCameraEffect(null);
    };
    // la caméra a redémarré (retournée, coupée puis rallumée) : on remet l'effet
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, media.myCameraId]);

  // 2. visage → place du micro, façon pied de micro
  const { sendData } = media;
  useEffect(() => {
    if (!on) {
      setVideo(null);
      return;
    }
    cur.current = { ...DEFAULT_VIDEO };
    target.current = { ...DEFAULT_VIDEO };
    const sub = addFaceListener((f: FaceInfo) => {
      const now = Date.now();
      if (f.face) {
        lostAt.current = 0;
        // la grille juste sous la lèvre du bas, jamais au-dessus
        const anchor: VideoSpot = {
          x: clamp(f.mouthX, 0.15, 0.85),
          y: clamp(f.mouthY + Math.max(0.015, (f.chinY - f.mouthY) * 0.25), 0.2, 0.85),
          s: clamp(f.faceH / REF_FACE, 0.82, 1.18),
          a: f.aspect || DEFAULT_VIDEO.a,
        };
        const t = target.current;
        // petits mouvements : le micro ne bouge pas
        if (Math.abs(anchor.x - t.x) > DEAD_X || Math.abs(anchor.y - t.y) > DEAD_Y || Math.abs(anchor.s - t.s) > DEAD_S) target.current = anchor;
        else target.current = { ...t, a: anchor.a };
      } else if (!lostAt.current) {
        lostAt.current = now;
      }
      if (lostAt.current && now - lostAt.current > LOST_MS) target.current = { ...DEFAULT_VIDEO, a: target.current.a };
      // glissement doux vers la cible
      const c = cur.current;
      const t = target.current;
      cur.current = { x: c.x + (t.x - c.x) * FOLLOW, y: c.y + (t.y - c.y) * FOLLOW, s: c.s + (t.s - c.s) * FOLLOW, a: t.a };
      const next = cur.current;
      const last = sent.current;
      const moved = !last || Math.abs(next.x - last.x) > 0.004 || Math.abs(next.y - last.y) > 0.004 || Math.abs(next.s - last.s) > 0.01;
      if (moved) {
        setVideo(next);
        // aux spectateurs : 5 fois par seconde au plus
        if (now - sentAt.current > 200) {
          sentAt.current = now;
          sent.current = next;
          sendData(TOPIC, { x: +next.x.toFixed(4), y: +next.y.toFixed(4), s: +next.s.toFixed(3), a: +next.a.toFixed(4) });
        }
      }
    });
    return () => sub?.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);

  // 3. spectateurs (et hôte) : la place envoyée par la personne au mic
  const { subscribeData } = media;
  const lastHeard = useRef(0);
  useEffect(() => {
    if (on || !opts.performer) return;
    setVideo(null);
    const stop = subscribeData(TOPIC, (data, from) => {
      if (from !== opts.performer) return;
      const d = data as Partial<VideoSpot>;
      if ([d.x, d.y, d.s, d.a].some((n) => typeof n !== 'number' || !Number.isFinite(n))) return;
      lastHeard.current = Date.now();
      setVideo({ x: clamp(d.x!, 0, 1), y: clamp(d.y!, 0, 1), s: clamp(d.s!, 0.7, 1.3), a: clamp(d.a!, 0.3, 3) });
    });
    // plus de nouvelles depuis 3 s : le micro revient à sa place habituelle
    const t = setInterval(() => {
      if (lastHeard.current && Date.now() - lastHeard.current > 3000) {
        lastHeard.current = 0;
        setVideo(null);
      }
    }, 1000);
    return () => {
      stop();
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, opts.performer]);

  return video ? toScreen(video, W, H, on && opts.mirror) : DEFAULT_SPOT;
}
