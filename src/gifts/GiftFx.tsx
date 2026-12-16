import { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Asset } from 'expo-asset';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import { BlurMask, Canvas, Group, ImageShader, LinearGradient, Path, Mask, Rect, Shader, Skia, vec, type SkImage, type Video } from '@shopify/react-native-skia';

// Les grands cadeaux (comme sur TikTok) : tous dans la même zone, le bas de l'écran. Une vidéo sur fond noir pur,
// jouée par Skia par-dessus le live. Le noir devient transparent sur la carte graphique :
// un pixel sombre disparaît, un pixel lumineux reste, et une lueur garde sa couleur.
// Recette des vidéos : image du sujet sur fond noir pur, puis vidéo de 6 s où le fond reste noir.
// Les « scènes » (le lion dans sa forêt) gardent leur décor, en fondu au début et à la fin.

// `show` : la part de la vidéo montrée, du haut (0) au bas (1). Elle est choisie pour voir l'animal en entier,
// de la couronne aux pieds : elle prend toute la hauteur de la zone, et la largeur suit.
export const GIFT_FX = {
  dragon: { src: require('../../assets/gifts/dragon.mp4'), scene: false, show: [0.03, 0.95] },
  lion: { src: require('../../assets/gifts/lion.mp4'), scene: true, show: [0.17, 0.91] },
  // la fontaine de la trompe monte vers la lune : on montre plus haut
  elephant: { src: require('../../assets/gifts/elephant.mp4'), scene: true, show: [0.1, 0.88] },
  aigle: { src: require('../../assets/gifts/aigle.mp4'), scene: true, show: [0.1, 0.83] },
  phenix: { src: require('../../assets/gifts/phenix.mp4'), scene: true, show: [0.01, 0.91] },
  // le coup de patte (de 4,1 s à 4,4 s, du haut à gauche vers le centre) : l'app y dessine 3 griffures dorées
  panthere: { src: require('../../assets/gifts/panthere.mp4'), scene: true, show: [0.0, 0.97], claws: { from: [0.2, 0.06], to: [0.62, 0.7], start: 4100, end: 4450 } },
} as const;

/** 3 griffures qui suivent un coup de patte : du point `from` au point `to` (en part de l'image de la vidéo),
 *  tracées de `start` à `end` (en millisecondes de la vidéo), puis elles brillent et s'effacent */
type Claws = { from: readonly [number, number]; to: readonly [number, number]; start: number; end: number };
const CLAW_HOLD = 700;
const CLAW_FADE = 800;
export type GiftFxKind = keyof typeof GIFT_FX;

// ── qui joue quoi : un petit relais, pour lancer un cadeau depuis n'importe quel écran ──

type Listener = (kind: GiftFxKind) => void;
const layers: Listener[] = [];

/** Joue l'animation d'un cadeau sur la couche la plus haute (celle du live ouvert). */
export function playGiftFx(kind: GiftFxKind) {
  layers[layers.length - 1]?.(kind);
}

// ── le noir devient transparent ──
// en dessous de LOW : invisible ; au-dessus de HIGH : opaque ; entre les deux, la lueur garde sa teinte.
/** `glow` : 1 garde une lueur sur les pixels sombres (les étincelles sur fond noir), 0 les efface */
const keyEffect = (low: number, high: number, glow: number) =>
  Skia.RuntimeEffect.Make(`
uniform shader image;
const float LOW = ${low.toFixed(3)};
const float HIGH = ${high.toFixed(3)};
const float GLOW = ${glow.toFixed(3)};
half4 main(float2 xy) {
  half4 c = image.eval(xy);
  float m = max(c.r, max(c.g, c.b));
  if (m < LOW) { return half4(0.0); }
  float a = max(smoothstep(LOW, HIGH, m), m * GLOW);
  return half4(c.rgb, a);
}`);
/** fond noir pur : seul le noir disparaît */
const BLACK_KEY = keyEffect(0.055, 0.275, 1);

/** Le décor des scènes laisse voir un peu le live : `VEIL` est ce qui reste du décor (1 : opaque).
 *  L'animal reste plein : ce qui est au centre de la zone, et ce qui est lumineux (plumes, or, feu). */
const VEIL = 0.62;
const SCENE_VEIL = Skia.RuntimeEffect.Make(`
uniform shader image;
uniform float4 zone;
uniform float2 sides;
half4 main(float2 xy) {
  half4 c = image.eval(xy);
  float m = max(c.r, max(c.g, c.b));
  float2 p = (xy - zone.xy) / zone.zw - float2(0.5, 0.56);
  float center = 1.0 - smoothstep(0.55, 1.0, length(p / float2(0.46, 0.60)));
  float solid = max(center, smoothstep(0.35, 0.65, m));
  // la vidéo ne remplit pas toujours la largeur : ses bords gauche et droit se fondent dans le live
  float u = (xy.x - sides.x) / sides.y;
  float edge = smoothstep(0.0, 0.16, u) * smoothstep(0.0, 0.16, 1.0 - u);
  return c * edge * mix(${VEIL.toFixed(2)}, 1.0, solid);
}`);

/** la zone des cadeaux (choix de Madina) : elle part du bas et dépasse juste un peu l'icône des commentaires
 *  de l'accueil, sans toucher le cœur. Cette colonne est à une distance fixe du bas, donc la zone aussi. */
const GIFT_HEIGHT = 340 + (initialWindowMetrics?.insets.bottom ?? 0);
/** sur un petit écran : jamais plus que cette part */
const GIFT_MAX_SHARE = 0.5;
/** la hauteur du fondu du bord du haut, en part de la zone */
const GIFT_EDGE = 0.12;
/** le volume du son des cadeaux (les vidéos ont leur son : rugissement, souffle du dragon…) */
const GIFT_VOLUME = 0.8;

/** La couche des cadeaux : à poser une fois par écran plein (l'appli, et chaque live ouvert dans une fenêtre). */
export function GiftFxLayer() {
  const [kind, setKind] = useState<GiftFxKind | null>(null);
  useEffect(() => {
    const listen: Listener = (k) => setKind(k);
    layers.push(listen);
    return () => {
      const i = layers.indexOf(listen);
      if (i >= 0) layers.splice(i, 1);
    };
  }, []);
  if (!kind) return null;
  const fx = GIFT_FX[kind];
  return <GiftVideo key={kind} source={fx.src} scene={fx.scene} show={fx.show} claws={'claws' in fx ? fx.claws : undefined} onEnd={() => setKind(null)} />;
}

/** fondu des scènes : apparition, puis disparition sur la fin (en millisecondes) */
const FADE_IN = 400;
const FADE_OUT = 700;

function GiftVideo({ source, scene, show, claws, onEnd }: { source: number; scene: boolean; show: readonly [number, number]; claws?: Claws; onEnd: () => void }) {
  const { width, height } = useWindowDimensions();
  const [frame, setFrame] = useState<SkImage | null>(null);
  const [opacity, setOpacity] = useState(1);
  const [time, setTime] = useState(0);
  const done = useRef(onEnd);
  done.current = onEnd;

  useEffect(() => {
    let video: Video | null = null;
    let raf = 0;
    let stop = false;
    let safety: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (stop) return;
      stop = true;
      done.current();
    };
    (async () => {
      try {
        const asset = Asset.fromModule(source);
        await asset.downloadAsync();
        if (stop) return;
        video = await Skia.Video(asset.localUri ?? asset.uri);
        if (stop) return;
        video.setLooping(false);
        video.setVolume(GIFT_VOLUME); // le son du cadeau, un peu sous la voix du live
        video.play();
        const total = video.duration(); // en millisecondes
        safety = setTimeout(finish, (total > 0 ? total : 8000) + 1500);
        const tick = () => {
          if (stop || !video) return;
          const img = video.nextImage();
          if (img) setFrame(img);
          if (claws) setTime(video.currentTime());
          if (scene && total > 0) {
            const t = video.currentTime();
            setOpacity(Math.max(0, Math.min(1, t / FADE_IN, (total - t) / FADE_OUT)));
          }
          if (total > 0 && video.currentTime() >= total - 60) return finish();
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch {
        finish(); // vidéo illisible : on n'affiche rien plutôt que de bloquer le live
      }
    })();
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      if (safety) clearTimeout(safety);
      video?.pause();
    };
  }, [source, scene]);

  if (!frame || (scene ? !SCENE_VEIL : !BLACK_KEY)) return null;
  // tous les cadeaux au même endroit : la zone du bas de l'écran
  const h = Math.min(GIFT_HEIGHT, height * GIFT_MAX_SHARE);
  const top = height - h;
  // la part choisie de la vidéo remplit la hauteur de la zone : l'animal n'est jamais coupé
  const vh = h / (show[1] - show[0]);
  const vw = (vh * frame.width()) / frame.height();
  const band = { x: (width - vw) / 2, y: top - vh * show[0], width: vw, height: vh };
  const left = Math.max(0, band.x);
  const shown = Math.min(width, vw);
  const picture = (
    <Rect x={left} y={top} width={shown} height={h}>
      {scene ? (
        <Shader source={SCENE_VEIL!} uniforms={{ zone: [left, top, shown, h], sides: [band.x, vw] }}>
          <ImageShader image={frame} fit="fill" rect={band} />
        </Shader>
      ) : (
        <Shader source={BLACK_KEY!}>
          <ImageShader image={frame} fit="fill" rect={band} />
        </Shader>
      )}
    </Rect>
  );
  return (
    <Canvas style={styles.full} pointerEvents="none">
      <Group opacity={opacity}>
        <Mask
          mode="alpha"
          mask={
            <Rect x={0} y={top} width={width} height={h}>
              <LinearGradient start={vec(0, top)} end={vec(0, top + h * GIFT_EDGE)} colors={['#0000', '#000F']} />
            </Rect>
          }
        >
          {picture}
        </Mask>
        {claws && <ClawMarks claws={claws} time={time} box={band} />}
      </Group>
    </Canvas>
  );
}

/** les 3 griffures dorées, posées sur l'image de la vidéo (`box` : là où elle est dessinée) */
function ClawMarks({ claws, time, box }: { claws: Claws; time: number; box: { x: number; y: number; width: number; height: number } }) {
  if (time < claws.start) return null;
  const grow = Math.min(1, (time - claws.start) / (claws.end - claws.start));
  const after = time - claws.end - CLAW_HOLD;
  const alpha = after > 0 ? Math.max(0, 1 - after / CLAW_FADE) : 1;
  if (alpha <= 0) return null;
  const at = (u: number, v: number) => vec(box.x + u * box.width, box.y + v * box.height);
  const [fx, fy] = claws.from;
  const [tx, ty] = claws.to;
  // l'écart entre les griffes, de travers par rapport au coup de patte
  const dx = (tx - fx) * box.width;
  const dy = (ty - fy) * box.height;
  const len = Math.hypot(dx, dy) || 1;
  const gap = len * 0.11;
  const nx = (-dy / len) * gap;
  const ny = (dx / len) * gap;
  return (
    <Group opacity={alpha}>
      {[-1, 0, 1].map((k) => {
        // la griffe du milieu est un peu plus longue, comme une vraie patte
        const reach = k === 0 ? 1 : 0.86;
        const a = at(fx, fy);
        const x0 = a.x + k * nx;
        const y0 = a.y + k * ny;
        const wide = gap * (k === 0 ? 0.5 : 0.42);
        const torn = clawPath(x0, y0, dx * reach, dy * reach, wide, grow);
        const slit = clawPath(x0, y0, dx * reach, dy * reach, wide * 0.3, grow);
        return (
          <Group key={k}>
            <Path path={torn} color="#F5B82E" opacity={0.8}>
              <BlurMask blur={9} style="normal" />
            </Path>
            <Path path={torn} color="#FFD978" />
            <Path path={slit} color="#2B1600" />
          </Group>
        );
      })}
    </Group>
  );
}

/** une déchirure : fine aux deux bouts, large au milieu, un peu courbée ; tracée jusqu'à `grow` (0 à 1) */
function clawPath(x0: number, y0: number, dx: number, dy: number, wide: number, grow: number) {
  const len = Math.hypot(dx, dy) || 1;
  const ux = -dy / len;
  const uy = dx / len;
  const bend = len * 0.06;
  const steps = 18;
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let n = 0; n <= steps; n++) {
    const t = (n / steps) * grow;
    const arc = Math.sin(Math.PI * t) * bend;
    const half = Math.sin(Math.PI * Math.min(1, t)) ** 0.7 * wide * 0.5;
    const cx = x0 + dx * t + ux * arc;
    const cy = y0 + dy * t + uy * arc;
    left.push([cx + ux * half, cy + uy * half]);
    right.push([cx - ux * half, cy - uy * half]);
  }
  const p = Skia.PathBuilder.Make();
  p.moveTo(left[0][0], left[0][1]);
  left.slice(1).forEach(([x, y]) => p.lineTo(x, y));
  right.reverse().forEach(([x, y]) => p.lineTo(x, y));
  p.close();
  return p.build();
}

const styles = StyleSheet.create({
  full: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 60 },
});
