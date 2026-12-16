import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Asset } from 'expo-asset';
import { BlurMask, Canvas, Group, ImageShader, LinearGradient, Path, Mask, Rect, Shader, Skia, vec, type SkImage, type Video } from '@shopify/react-native-skia';

// Les grands cadeaux (comme sur TikTok) : tous dans la même zone, le bas de l'écran. Une vidéo sur fond noir pur,
// jouée par Skia par-dessus le live. Le noir devient transparent sur la carte graphique :
// un pixel sombre disparaît, un pixel lumineux reste, et une lueur garde sa couleur.
// Recette des vidéos : image du sujet sur fond noir pur, puis vidéo de 6 s où le fond reste noir.
// Les « scènes » (le lion dans sa forêt) gardent leur décor, en fondu au début et à la fin.

// `focus` : la partie de la vidéo montrée dans la zone du bas (0 : le haut de la vidéo, 0,5 : le milieu, 1 : le bas)
export const GIFT_FX = {
  dragon: { src: require('../../assets/gifts/dragon.mp4'), scene: false, focus: 0.5 },
  // essai en 16:9 (`wide`) : l'animal entier, avec son décor (lune et rocher) ; `focus` : la part coupée à gauche. L'ancienne vidéo verticale : lion.mp4 (scene: true, focus: 0.55)
  lion: { src: require('../../assets/gifts/lion-16x9.mp4'), scene: true, focus: 0.15, wide: true },
  // la fontaine de la trompe monte vers la lune : on montre plus haut
  elephant: { src: require('../../assets/gifts/elephant.mp4'), scene: true, focus: 0.22 },
  aigle: { src: require('../../assets/gifts/aigle.mp4'), scene: true, focus: 0.4 },
  phenix: { src: require('../../assets/gifts/phenix.mp4'), scene: true, focus: 0.3 },
  // le coup de patte (de 4,1 s à 4,4 s, du haut à gauche vers le centre) : l'app y dessine 3 griffures dorées
  panthere: { src: require('../../assets/gifts/panthere.mp4'), scene: true, focus: 0.5, claws: { from: [0.2, 0.06], to: [0.62, 0.7], start: 4100, end: 4450 } },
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
/** les couches posées dans la barre du bas d'un live (entre les commentaires et les boutons) */
const inBars = new Map<string, Listener>();

/** Joue l'animation d'un cadeau : dans le live `bar` s'il a sa couche, sinon sur la couche la plus haute. */
export function playGiftFx(kind: GiftFxKind, bar?: string) {
  (inBars.get(bar ?? '') ?? layers[layers.length - 1])?.(kind);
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

/** la zone des cadeaux, comme sur TikTok : la part de l'écran qu'ils prennent en bas (le haut, avec les visages,
 *  reste libre), et la hauteur du fondu de leur bord du haut */
const GIFT_SHARE = 0.55;
const GIFT_EDGE = 0.14;
/** Les vidéos 16:9, posées comme sur TikTok : elles partent du bas de l'écran, derrière les boutons du live, sur toute la
 *  largeur, et cachent les commentaires. `WIDE_ZONE` et `WIDE_VIDEO` : hauteur de la zone et de la vidéo, en part de la largeur.
 *  Sous la vidéo, le sol est prolongé jusqu'en bas (derrière les boutons). */
const WIDE_ZONE = 0.9;
const WIDE_VIDEO = 0.74;
const WIDE_SCENE = Skia.RuntimeEffect.Make(`
uniform shader image;
uniform float4 video;
uniform float bottom;
half4 main(float2 xy) {
  float end = video.y + video.w;
  float2 at = xy;
  float ground = 0.0;
  if (xy.y > end) {
    // le sol continue : la dernière bande de la vidéo, en miroir et étirée, de plus en plus sombre
    ground = clamp((xy.y - end) / max(bottom - end, 1.0), 0.0, 1.0);
    at.y = end - 1.0 - ground * video.w * 0.045;
  }
  half4 c = image.eval(at);
  c.rgb *= 1.0 - 0.75 * ground;
  // le haut se fond dans le live : long fondu du ciel, plus court pour l'animal et la lune (choix de Madina :
  // ça ne doit pas ressembler à une image posée)
  float v = (xy.y - video.y) / video.w;
  float warm = max(smoothstep(0.05, 0.2, c.r - c.b), smoothstep(0.45, 0.68, min(c.r, min(c.g, c.b))));
  float a = mix(smoothstep(0.0, 0.5, v), smoothstep(-0.02, 0.24, v), warm);
  return half4(c.rgb * a, a);
}`);
/** le volume du son des cadeaux (les vidéos ont leur son : rugissement, souffle du dragon…) */
const GIFT_VOLUME = 0.8;

/** La couche des cadeaux : à poser une fois par écran plein (l'appli, et chaque live ouvert dans une fenêtre).
 *  `bar` : posée dans la barre du bas d'un live, avant ses boutons ; l'animation passe alors devant les commentaires
 *  et derrière les boutons, comme sur TikTok. */
export function GiftFxLayer({ bar }: { bar?: string }) {
  const { width, height } = useWindowDimensions();
  const [kind, setKind] = useState<GiftFxKind | null>(null);
  // où est la barre dans l'écran : la couche, elle, couvre toujours l'écran entier
  const spot = useRef<ComponentRef<typeof View>>(null);
  const [at, setAt] = useState({ x: 0, below: 0 });
  useEffect(() => {
    const listen: Listener = (k) => {
      spot.current?.measureInWindow((x, y) => Number.isFinite(y) && setAt({ x, below: height - y }));
      setKind(k);
    };
    if (bar) {
      inBars.set(bar, listen);
      return () => void (inBars.get(bar) === listen && inBars.delete(bar));
    }
    layers.push(listen);
    return () => {
      const i = layers.indexOf(listen);
      if (i >= 0) layers.splice(i, 1);
    };
  }, [bar, height]);
  const fx = kind && GIFT_FX[kind];
  const video = fx && (
    <GiftVideo key={kind} source={fx.src} scene={fx.scene} focus={fx.focus} wide={'wide' in fx} claws={'claws' in fx ? fx.claws : undefined} onEnd={() => setKind(null)} />
  );
  if (!bar) return video;
  return (
    <>
      <View ref={spot} collapsable={false} style={styles.spot} pointerEvents="none" />
      {video && (
        <View style={{ position: 'absolute', left: -at.x, bottom: -at.below, width, height }} pointerEvents="none">
          {video}
        </View>
      )}
    </>
  );
}

/** fondu des scènes : apparition, puis disparition sur la fin (en millisecondes) */
const FADE_IN = 400;
const FADE_OUT = 700;

function GiftVideo({ source, scene, focus, wide, claws, onEnd }: { source: number; scene: boolean; focus: number; wide: boolean; claws?: Claws; onEnd: () => void }) {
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
          if ((scene || wide) && total > 0) {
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
  }, [source, scene, wide]);

  if (!frame || (!scene && !BLACK_KEY)) return null;
  // tous les cadeaux au même endroit : la zone du bas de l'écran
  const h = wide ? width * WIDE_ZONE : height * GIFT_SHARE;
  const top = height - h;
  // la vidéo remplit la largeur ; ce qui dépasse en hauteur est coupé selon `focus`
  const scale = wide ? Math.max(width / frame.width(), (width * WIDE_VIDEO) / frame.height()) : Math.max(width / frame.width(), h / frame.height());
  const vw = frame.width() * scale;
  const vh = frame.height() * scale;
  const band = wide ? { x: -Math.min(vw * focus, vw - width), y: top, width: vw, height: vh } : { x: (width - vw) / 2, y: top - (vh - h) * focus, width: vw, height: vh };
  const picture = (
    <Rect x={0} y={top} width={width} height={h}>
      {scene && wide && WIDE_SCENE ? (
        <Shader source={WIDE_SCENE} uniforms={{ video: [band.x, band.y, band.width, band.height], bottom: height }}>
          <ImageShader image={frame} fit="fill" rect={band} />
        </Shader>
      ) : scene ? (
        <ImageShader image={frame} fit="fill" rect={band} />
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
              {/* les 16:9 se fondent elles-mêmes (WIDE_SCENE) */}
              <LinearGradient start={vec(0, top)} end={vec(0, top + h * (wide ? 0.001 : GIFT_EDGE))} colors={['#0000', '#000F']} />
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
  /** repère invisible, au bord du bas de la barre du live */
  spot: { position: 'absolute', left: 0, bottom: 0, width: 1, height: 0 },
});
