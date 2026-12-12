import * as THREE from 'three';

// Paupières « dessin animé » pour les personnages Meshy (yeux peints, qui ne peuvent pas se fermer).
// characters/build_meshy.py pose un repère « EyeAnchorL » / « EyeAnchorR » sur l'os de la tête, devant chaque œil,
// avec la taille de l'œil, la forme du visage à cet endroit et la couleur de la peau au-dessus.
// Ici : un petit écran collé devant l'œil, transparent quand l'œil est ouvert ; quand il cligne,
// on y dessine la paupière qui descend, avec ses cils au bord.

const CW = 160;
const CH = 120;
const MARGIN = 1.3;

export class CartoonLid {
  readonly mesh: THREE.Mesh;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private skin: string;
  private skinDark: string;
  private lash: number;
  private drawn = -1;

  constructor(anchor: THREE.Object3D) {
    const d = anchor.userData as { eyeWidth?: number; eyeHeight?: number; eyeCurve?: number; eyeTilt?: number; lid?: number[]; lash?: number };
    const width = d.eyeWidth ?? 0.045;
    const height = d.eyeHeight ?? 0.028;
    const curve = d.eyeCurve ?? 0.006;
    const [r, g, b] = (d.lid ?? [0.55, 0.35, 0.25]).map((v) => Math.round(Math.min(1, v) * 255));
    this.skin = `rgb(${r},${g},${b})`;
    this.skinDark = `rgb(${Math.round(r * 0.82)},${Math.round(g * 0.78)},${Math.round(b * 0.78)})`;
    this.lash = d.lash ?? 1;
    const canvas = document.createElement('canvas');
    canvas.width = CW;
    canvas.height = CH;
    this.ctx = canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    // l'écran couvre l'œil avec un peu de marge ; ses proportions suivent celles de l'œil
    const w = width * MARGIN;
    const h = height * MARGIN * 1.4;
    const geo = new THREE.PlaneGeometry(w, h, 16, 4);
    const pos = geo.attributes.position;
    const k = curve / Math.pow((width / 2) * 0.8, 2);
    for (let i = 0; i < pos.count; i++) pos.setZ(i, -k * pos.getX(i) * pos.getX(i));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: this.tex,
      transparent: true,
      roughness: 0.65,
      metalness: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'CartoonLid';
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
    // l'œil est sur le côté du visage : l'écran tourne avec lui
    this.mesh.rotation.y = Math.atan(d.eyeTilt ?? 0);
    anchor.add(this.mesh);
    this.draw(0);
  }

  /** `closed` : 0 œil ouvert, 1 œil fermé */
  update(closed: number) {
    const c = Math.round(Math.min(1, Math.max(0, closed)) * 40) / 40;
    if (c !== this.drawn) this.draw(c);
  }

  private draw(closed: number) {
    this.drawn = closed;
    const c = this.ctx;
    c.clearRect(0, 0, CW, CH);
    this.mesh.visible = closed > 0.01;
    if (!this.mesh.visible) return;
    // l'œil dans le dessin
    const ew = CW / MARGIN;
    const eh = CH / (MARGIN * 1.4);
    const cx = CW / 2;
    const cy = CH / 2;
    const Lx = cx - ew / 2;
    const Rx = cx + ew / 2;
    const top = cy - eh / 2 - 3;
    const bottom = cy + eh / 2;
    // bord de la paupière : de l'arc du haut de l'œil (ouvert) à l'arc du bas (fermé)
    const edge = top + (bottom - top + 9) * closed;
    const cornerY = cy + 4;
    c.filter = 'blur(0.8px)';
    c.save();
    // la paupière ne sort pas de l'œil (ellipse un peu plus grande que lui)
    c.beginPath();
    c.ellipse(cx, cy + 2, ew / 2 + 6, eh / 2 + 12, 0, 0, Math.PI * 2);
    c.clip();
    const grad = c.createLinearGradient(0, 0, 0, edge);
    grad.addColorStop(0, this.skin);
    grad.addColorStop(1, this.skinDark);
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(Lx - 8, 0);
    c.lineTo(Rx + 8, 0);
    c.lineTo(Rx + 8, cornerY);
    c.bezierCurveTo(Rx - ew * 0.2, edge, Lx + ew * 0.2, edge, Lx - 8, cornerY);
    c.closePath();
    c.fill();
    c.restore();
    // les cils au bord de la paupière
    c.beginPath();
    c.moveTo(Lx, cornerY);
    c.bezierCurveTo(Lx + ew * 0.2, edge, Rx - ew * 0.2, edge, Rx, cornerY);
    c.strokeStyle = '#1a0f0c';
    c.lineWidth = 7 * this.lash;
    c.lineCap = 'round';
    c.stroke();
    // le pli de la paupière, quand elle est bien baissée
    if (closed > 0.5) {
      const fold = edge - (edge - top) * 0.5;
      c.beginPath();
      c.moveTo(Lx + ew * 0.12, cornerY - 6);
      c.bezierCurveTo(Lx + ew * 0.3, fold, Rx - ew * 0.3, fold, Rx - ew * 0.12, cornerY - 6);
      c.strokeStyle = this.skinDark;
      c.globalAlpha = (closed - 0.5) * 1.6;
      c.lineWidth = 3;
      c.stroke();
      c.globalAlpha = 1;
    }
    c.filter = 'none';
    this.tex.needsUpdate = true;
  }
}
