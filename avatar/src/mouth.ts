import * as THREE from 'three';

// Bouche « dessin animé » pour les personnages Meshy (Deena et Yves cartoon), dont la bouche n'est que peinte.
// characters/build_meshy.py efface la bouche peinte et place un repère « MouthAnchor » sur l'os de la tête,
// avec la largeur de la bouche, la courbure du visage à cet endroit et la couleur des lèvres.
// Ici : un petit écran courbé collé au visage, sur lequel on dessine la bouche à chaque instant,
// d'après la forme envoyée par Azure avec la voix (visème 0 à 21), sinon d'après le volume.

type Shape = { open: number; wide: number; round: number };

// visèmes Microsoft / Azure → ouverture, étirement, arrondi
const VISEME: Shape[] = [
  /* 0 silence   */ { open: 0, wide: 1, round: 0 },
  /* 1 æ ə ʌ     */ { open: 0.45, wide: 0.95, round: 0 },
  /* 2 ɑ         */ { open: 0.8, wide: 0.9, round: 0.1 },
  /* 3 ɔ         */ { open: 0.6, wide: 0.8, round: 0.45 },
  /* 4 ɛ ʊ       */ { open: 0.42, wide: 1.02, round: 0 },
  /* 5 ɝ         */ { open: 0.3, wide: 0.85, round: 0.4 },
  /* 6 j i ɪ     */ { open: 0.2, wide: 1.08, round: 0 },
  /* 7 w u       */ { open: 0.16, wide: 0.6, round: 0.95 },
  /* 8 o         */ { open: 0.42, wide: 0.7, round: 0.75 },
  /* 9 aʊ        */ { open: 0.65, wide: 0.85, round: 0.3 },
  /* 10 ɔɪ       */ { open: 0.5, wide: 0.8, round: 0.5 },
  /* 11 aɪ       */ { open: 0.65, wide: 0.95, round: 0 },
  /* 12 h        */ { open: 0.38, wide: 0.95, round: 0 },
  /* 13 ɹ        */ { open: 0.26, wide: 0.82, round: 0.45 },
  /* 14 l        */ { open: 0.36, wide: 0.95, round: 0 },
  /* 15 s z      */ { open: 0.1, wide: 1.05, round: 0 },
  /* 16 ʃ tʃ dʒ  */ { open: 0.22, wide: 0.75, round: 0.65 },
  /* 17 ð        */ { open: 0.2, wide: 0.95, round: 0 },
  /* 18 f v      */ { open: 0.08, wide: 0.95, round: 0 },
  /* 19 d t n θ  */ { open: 0.26, wide: 0.98, round: 0 },
  /* 20 k g ŋ    */ { open: 0.3, wide: 0.95, round: 0 },
  /* 21 p b m    */ { open: 0, wide: 0.95, round: 0 },
];

const CW = 320; // dessin : 320 × 192 px
const CH = 192;
const MARGIN = 1.3; // l'écran est un peu plus large que la bouche (place pour l'étirer)

export class CartoonMouth {
  readonly mesh: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private cur = { open: 0, wide: 1, round: 0, smile: 0.2 };
  private drawn = { open: -1, wide: -1, round: -1, smile: -1 };
  private lip: string;
  private lipDark: string;
  /** épaisseur des lèvres (Deena : lèvres pleines) */
  private thick: number;

  constructor(anchor: THREE.Object3D) {
    const d = anchor.userData as { mouthWidth?: number; mouthCurve?: number; lip?: number[]; lipThick?: number };
    const width = d.mouthWidth ?? 0.078;
    const curve = d.mouthCurve ?? 0.01;
    const [r, g, b] = (d.lip ?? [0.55, 0.25, 0.25]).map((v) => Math.round(v * 255));
    this.lip = `rgb(${r},${g},${b})`;
    this.thick = d.lipThick ?? 1;
    this.lipDark = `rgb(${Math.round(r * 0.55)},${Math.round(g * 0.45)},${Math.round(b * 0.45)})`;
    const canvas = document.createElement('canvas');
    canvas.width = CW;
    canvas.height = CH;
    this.ctx = canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    // écran courbé comme le visage : les coins de la bouche reculent de « curve » mètres
    const w = width * MARGIN;
    const geo = new THREE.PlaneGeometry(w, (w * CH) / CW, 24, 6);
    const pos = geo.attributes.position;
    const k = curve / Math.pow((width / 2) * 0.85, 2);
    for (let i = 0; i < pos.count; i++) pos.setZ(i, -k * pos.getX(i) * pos.getX(i));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: this.tex,
      transparent: true,
      roughness: 0.55,
      metalness: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'CartoonMouth';
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
    anchor.add(this.mesh);
    this.draw();
  }

  /**
   * `viseme` : la forme de bouche donnée par Azure (sinon `level`, l'ouverture d'après le volume, 0 à 1) ;
   * `smile` : 0 à 1 (humeur de l'animateur).
   */
  update(dt: number, viseme: number | null, level: number, smile: number) {
    let want: Shape;
    if (viseme !== null) want = VISEME[viseme] ?? VISEME[0];
    else {
      // pas de visèmes (voix de secours) : ouverture au volume, avec un peu de variation
      const t = performance.now() / 1000;
      want = { open: Math.min(0.8, level * 0.9), wide: 0.9 + Math.sin(t * 7.3) * 0.08, round: Math.max(0, Math.sin(t * 4.1)) * 0.3 * level };
    }
    const talking = want.open > 0.02;
    const s = talking ? smile * 0.5 : smile;
    const a = Math.min(1, dt * 24);
    this.cur.open += (want.open - this.cur.open) * a;
    this.cur.wide += (want.wide - this.cur.wide) * a;
    this.cur.round += (want.round - this.cur.round) * a;
    this.cur.smile += (s - this.cur.smile) * Math.min(1, dt * 6);
    const dd = this.drawn;
    if (Math.abs(dd.open - this.cur.open) + Math.abs(dd.wide - this.cur.wide) + Math.abs(dd.round - this.cur.round) + Math.abs(dd.smile - this.cur.smile) > 0.004) {
      this.draw();
    }
  }

  private draw() {
    const { open, wide, round, smile } = this.cur;
    this.drawn = { ...this.cur };
    const c = this.ctx;
    c.clearRect(0, 0, CW, CH);
    const cx = CW / 2;
    const cy = CH * 0.46;
    const base = CW / MARGIN;
    const hw = (base / 2) * wide * (1 - round * 0.42) * (1 - open * 0.08);
    const lift = smile * 16 * (1 - round); // coins relevés quand il sourit
    const gape = open * 64; // hauteur de l'ouverture
    const upT = (9 - round * 2) * this.thick; // épaisseur des lèvres
    const loT = (12 + round * 2) * this.thick;
    const sag = 7 * (1 - smile) * (1 - round); // creux du milieu de la bouche
    const Lx = cx - hw;
    const Rx = cx + hw;
    const Ly = cy - lift;
    // bord des lèvres : courbes de Bézier (coin gauche → coin droit)
    const roundK = 0.55 + round * 0.4; // bouche arrondie : courbes plus pleines
    const upperInner = cy + sag * 0.3 - gape * 0.42;
    const lowerInner = cy + sag + gape * 0.95;
    const upperOuter = upperInner - upT - 2;
    const lowerOuter = lowerInner + loT;
    const curveTo = (y: number) => {
      c.bezierCurveTo(Lx + hw * (1 - roundK), y, Rx - hw * (1 - roundK), y, Rx, Ly);
    };
    c.filter = 'blur(0.7px)';
    c.lineJoin = 'round';
    c.lineCap = 'round';
    // lèvres
    c.beginPath();
    c.moveTo(Lx, Ly);
    curveTo(upperOuter);
    c.bezierCurveTo(Rx - hw * (1 - roundK), lowerOuter, Lx + hw * (1 - roundK), lowerOuter, Lx, Ly);
    c.closePath();
    const grad = c.createLinearGradient(0, upperOuter, 0, lowerOuter);
    grad.addColorStop(0, this.lipDark);
    grad.addColorStop(0.22, this.lip);
    grad.addColorStop(1, this.lip);
    c.fillStyle = grad;
    c.fill();
    if (open > 0.04) {
      // intérieur de la bouche, dents du haut, langue
      c.save();
      c.beginPath();
      c.moveTo(Lx + 3, Ly);
      curveTo(upperInner);
      c.bezierCurveTo(Rx - hw * (1 - roundK), lowerInner, Lx + hw * (1 - roundK), lowerInner, Lx + 3, Ly);
      c.closePath();
      c.fillStyle = '#3b0d12';
      c.fill();
      c.clip();
      c.fillStyle = '#f7f3ee';
      c.fillRect(Lx, upperInner - 12, hw * 2, 12 + Math.min(gape * 0.32, 13));
      c.fillStyle = '#c4545d';
      c.beginPath();
      c.ellipse(cx, lowerInner + 4, hw * 0.55, Math.max(4, gape * 0.32), 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    } else {
      // bouche fermée : la ligne entre les lèvres
      c.beginPath();
      c.moveTo(Lx + 2, Ly);
      c.bezierCurveTo(Lx + hw * 0.5, cy + sag * 0.6, Rx - hw * 0.5, cy + sag * 0.6, Rx - 2, Ly);
      c.strokeStyle = this.lipDark;
      c.lineWidth = 3;
      c.stroke();
    }
    // reflet sur la lèvre du bas
    c.beginPath();
    c.ellipse(cx, lowerOuter - loT * 0.45, hw * 0.28, 2.2, 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,255,255,0.22)';
    c.fill();
    c.filter = 'none';
    this.tex.needsUpdate = true;
  }
}
