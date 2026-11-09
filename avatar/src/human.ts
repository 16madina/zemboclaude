import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Gesture, Mood } from './protocol';

// Deena et Yves (MakeHuman, squelette Mixamo, 22 visèmes Microsoft, 52 expressions ARKit), animés par le code :
// marche, respiration, salut, pointer les candidats, applaudir, oui/non, clignements, sourire, lèvres qui suivent la voix.
// Les mouvements sont « procéduraux » (calculés) en attendant les animations Mixamo (plus naturelles),
// qui se brancheront sur le même squelette.

const MARK_X = -0.25;
const SIDE_X = -4.6;
const WALK_SPEED = 1.25;
const HEIGHT = 2.1;

const B = {
  hips: 'Hips',
  spine: 'Spine',
  spine1: 'Spine1',
  spine2: 'Spine2',
  neck: 'Neck',
  head: 'Head',
  lArm: 'LeftArm',
  lFore: 'LeftForeArm',
  lHand: 'LeftHand',
  rArm: 'RightArm',
  rFore: 'RightForeArm',
  rHand: 'RightHand',
  lUpLeg: 'LeftUpLeg',
  lLeg: 'LeftLeg',
  lFoot: 'LeftFoot',
  rUpLeg: 'RightUpLeg',
  rLeg: 'RightLeg',
  rFoot: 'RightFoot',
} as const;
type BoneKey = keyof typeof B;
/** rotation d'un os dans le repère du personnage (x : avant/arrière, y : tourner, z : sur le côté), en radians */
type Pose = Partial<Record<BoneKey, [number, number, number]>>;

// ordre parent → enfant (on applique les parents d'abord)
const ORDER: BoneKey[] = ['hips', 'spine', 'spine1', 'spine2', 'neck', 'head', 'lArm', 'lFore', 'lHand', 'rArm', 'rFore', 'rHand', 'lUpLeg', 'lLeg', 'lFoot', 'rUpLeg', 'rLeg', 'rFoot'];

// formes de bouche utilisées pendant la parole (le volume choisit l'ouverture, on varie la forme)
const TALK_VISEMES = ['vis_aa_02', 'vis_ey_eh_uh_04', 'vis_ow_08', 'vis_aa_ah_ax_01', 'vis_er_05', 'vis_p_b_m_21'];

const add = (a: Pose, b: Pose, k = 1) => {
  for (const key of Object.keys(b) as BoneKey[]) {
    const v = b[key]!;
    const cur = a[key] ?? [0, 0, 0];
    a[key] = [cur[0] + v[0] * k, cur[1] + v[1] * k, cur[2] + v[2] * k];
  }
  return a;
};

export class HumanHost {
  readonly root = new THREE.Group();
  private model: THREE.Object3D;
  private bones = new Map<BoneKey, THREE.Bone>();
  private rest = new Map<BoneKey, THREE.Quaternion>();
  private faces: THREE.Mesh[] = [];
  private x = SIDE_X;
  private walkTarget: number | null = null;
  private walkDone: (() => void) | null = null;
  private walkPhase = 0;
  private walkAmount = 0;
  private yaw = Math.PI / 2;
  private yawTarget = Math.PI / 2;
  private look = 0;
  private lookTarget = 0;
  private time = 0;
  private gestureName: Gesture | 'celebrate' | null = null;
  private gestureT = 0;
  private gestureLen = 0;
  private mood: Mood = 'neutral';
  private moodUntil = 0;
  private nextBlink = 2;
  private blink = 0;
  private mouth = 0;
  private viseme = 0;
  private visemeT = 0;
  private baseY = 0;
  private tmpQ = new THREE.Quaternion();
  private tmpQ2 = new THREE.Quaternion();
  private tmpE = new THREE.Euler();
  // animations Mixamo (si le fichier en contient) : marche, repos, parole, gestes
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private base: THREE.AnimationAction | null = null;
  private playingOnce = false;
  private speakFor = 0;
  private silentFor = 0;
  /** forme de bouche Azure n° 0 à 21 → nom de la forme sur le visage (vis_sil_00 … vis_p_b_m_21) */
  private visemeName = new Map<number, string>();

  constructor(gltf: GLTF) {
    this.model = gltf.scene;
    const box = new THREE.Box3().setFromObject(this.model);
    const s = HEIGHT / (box.max.y - box.min.y);
    this.model.scale.setScalar(s);
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false;
        if (m.morphTargetDictionary && 'vis_aa_02' in m.morphTargetDictionary) this.faces.push(m);
        const mat = m.material as THREE.MeshStandardMaterial;
        // cheveux, cils, sourcils : transparence propre
        if (mat?.transparent || /hair|long|short|eyebrow|eyelash/i.test(m.name)) {
          mat.transparent = true;
          mat.alphaTest = 0.35;
          mat.depthWrite = true;
          mat.side = THREE.DoubleSide;
        }
      }
      if ((o as THREE.Bone).isBone) {
        const name = o.name.replace(/^mixamorig[:_]?/, '');
        for (const [k, v] of Object.entries(B)) if (v === name) this.bones.set(k as BoneKey, o as THREE.Bone);
      }
    });
    for (const [k, b] of this.bones) this.rest.set(k, b.quaternion.clone());
    for (const name of Object.keys(this.faces[0]?.morphTargetDictionary ?? {})) {
      const m = /^vis_.*_(\d\d)$/.exec(name);
      if (m) this.visemeName.set(Number(m[1]), name);
    }
    this.root.add(this.model);
    this.root.position.set(this.x, 0, 0);
    this.root.rotation.y = this.yaw;
    this.baseY = this.bones.get('hips')?.position.y ?? 0;
    if (gltf.animations.length) {
      this.mixer = new THREE.AnimationMixer(this.model);
      for (const clip of gltf.animations) {
        const a = this.mixer.clipAction(clip);
        if (!['idle', 'walk', 'talk'].includes(clip.name)) {
          // le salut Mixamo dure une demi-seconde : on le répète ; les applaudissements deux fois
          const reps = clip.name === 'wave' ? 3 : clip.name === 'clap' ? 2 : 1;
          a.setLoop(reps > 1 ? THREE.LoopRepeat : THREE.LoopOnce, reps);
          a.clampWhenFinished = true;
        }
        this.actions.set(clip.name, a);
      }
      this.mixer.addEventListener('finished', () => {
        this.playingOnce = false;
        this.fadeTo(this.baseName(), 0.45);
      });
      this.fadeTo('idle', 0);
    }
  }

  private baseName() {
    return this.walkTarget !== null ? 'walk' : this.speakFor > 0.25 ? 'talk' : 'idle';
  }
  private fadeTo(name: string, dur: number) {
    const next = this.actions.get(name);
    if (!next || next === this.base) return;
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).fadeIn(dur).play();
    this.base?.fadeOut(dur);
    this.base = next;
  }
  /** un geste Mixamo joué une fois, puis retour à la marche / au repos / à la parole */
  private playOnce(name: string) {
    const a = this.actions.get(name);
    if (!a) return false;
    a.reset().setEffectiveWeight(1).fadeIn(0.3).play();
    if (this.base && this.base !== a) this.base.fadeOut(0.3);
    this.base = a;
    this.playingOnce = true;
    return true;
  }

  get clips() {
    return [`${this.actions.size} animations Mixamo`, `${this.bones.size} os animés`, `${this.faces.length} visage(s)`, `${Object.keys(this.faces[0]?.morphTargetDictionary ?? {}).length} formes`];
  }
  get position() {
    return this.root.position;
  }

  walkTo(x: number) {
    this.walkTarget = x;
    this.yawTarget = x > this.x ? Math.PI / 2 : -Math.PI / 2;
    return new Promise<void>((done) => (this.walkDone = done));
  }
  faceCamera() {
    this.yawTarget = 0;
  }
  async enter() {
    this.x = SIDE_X;
    this.root.position.x = this.x;
    this.yaw = this.yawTarget = Math.PI / 2;
    await this.walkTo(MARK_X);
    this.faceCamera();
    await new Promise((r) => setTimeout(r, 500));
    this.gesture('wave');
  }
  gesture(g: Gesture) {
    if (g === 'point') this.lookTarget = 0.45;
    if (this.mixer) {
      const clip: Record<Gesture, string> = { wave: 'wave', clap: 'clap', point: 'point', thumbs_up: 'thumbs_up', yes: 'yes', no: 'no', jump: 'celebrate' };
      if (this.playOnce(clip[g])) return;
    }
    this.gestureName = g;
    this.gestureT = 0;
    this.gestureLen = g === 'wave' ? 2.4 : g === 'clap' ? 2.2 : g === 'point' ? 2.2 : g === 'thumbs_up' ? 1.8 : g === 'jump' ? 1.2 : 1.4;
    if (g === 'point') this.lookTarget = 0.45;
  }
  lookAt(seat: number | null) {
    this.lookTarget = seat === null ? 0 : 0.45;
    if (this.walkTarget === null) this.yawTarget = seat === null ? 0 : 0.3;
  }
  react(mood: Mood) {
    this.mood = mood;
    this.moodUntil = this.time + 2.6;
    if (mood === 'happy' || mood === 'excited') this.gesture('yes');
    else if (mood === 'sad') {
      if (!(this.mixer && this.playOnce('disappointed'))) this.gesture('no');
    }
  }
  celebrate() {
    this.mood = 'excited';
    this.moodUntil = this.time + 6;
    if (this.mixer && this.playOnce('celebrate')) return;
    this.gestureName = 'celebrate';
    this.gestureT = 0;
    this.gestureLen = 5;
  }

  /** la pose voulue à cet instant (somme de couches : base, respiration, marche, geste) */
  private pose(dt: number, level: number): Pose {
    const t = this.time;
    const p: Pose = {
      // bras le long du corps (le modèle est livré bras écartés), coudes un peu pliés
      lArm: [0, 0.12, -0.72],
      rArm: [0, -0.12, 0.72],
      lFore: [0, 0, 0],
      rFore: [0, 0, 0],
    };
    // respiration et léger balancement
    add(p, { spine1: [Math.sin(t * 1.6) * 0.012, 0, 0], spine2: [Math.sin(t * 1.6 + 0.4) * 0.015, 0, 0], hips: [0, Math.sin(t * 0.5) * 0.03, Math.sin(t * 0.5) * 0.015] });
    // il parle : petits mouvements de tête et de mains
    if (level > 0.02) {
      add(p, { head: [Math.sin(t * 6.3) * 0.05 * level, Math.sin(t * 2.1) * 0.06, 0], rFore: [-0.25 * level, 0, 0.1 * Math.sin(t * 3) * level], lFore: [-0.15 * level, 0, 0] });
    }
    // marche
    this.walkAmount += ((this.walkTarget !== null ? 1 : 0) - this.walkAmount) * Math.min(1, dt * 6);
    if (this.walkAmount > 0.01) {
      const w = this.walkAmount;
      const ph = this.walkPhase;
      const s = Math.sin(ph);
      add(
        p,
        {
          lUpLeg: [-0.5 * s, 0, 0],
          rUpLeg: [0.5 * s, 0, 0],
          lLeg: [Math.max(0, Math.sin(ph + 1.2)) * 0.8, 0, 0],
          rLeg: [Math.max(0, -Math.sin(ph + 1.2)) * 0.8, 0, 0],
          lArm: [0.35 * s, 0, 0],
          rArm: [-0.35 * s, 0, 0],
          hips: [0, s * 0.08, 0],
          spine2: [0, -s * 0.06, 0],
        },
        w,
      );
    }
    // regard vers les candidats (à droite de l'écran)
    add(p, { head: [0, this.look * 0.7, 0], neck: [0, this.look * 0.3, 0] });
    // gestes
    if (this.gestureName) {
      const g = this.gestureName;
      const u = this.gestureT / this.gestureLen;
      const env = Math.min(1, u * 5, (1 - u) * 5); // monte, tient, redescend
      if (g === 'wave') {
        add(p, { rArm: [-0.25, 0, -2.3], rFore: [0, 0, -0.9 + Math.sin(t * 9) * 0.35], rHand: [0, 0, Math.sin(t * 9) * 0.2], head: [0, -0.08, 0.05] }, env);
      } else if (g === 'clap') {
        const c = Math.abs(Math.sin(t * 8));
        add(p, { lArm: [-0.9, 0.35, 0.75], rArm: [-0.9, -0.35, -0.75], lFore: [0, -0.9 - c * 0.3, 0], rFore: [0, 0.9 + c * 0.3, 0] }, env);
      } else if (g === 'point') {
        add(p, { lArm: [-0.45, 0, 1.75], lFore: [0, 0, 0.05], spine2: [0, 0.15, 0] }, env);
      } else if (g === 'thumbs_up') {
        add(p, { rArm: [-0.9, -0.2, -0.4], rFore: [0, 1.4, 0] }, env);
      } else if (g === 'yes') {
        add(p, { head: [Math.sin(t * 10) * 0.18, 0, 0] }, env);
      } else if (g === 'no') {
        add(p, { head: [0, Math.sin(t * 9) * 0.22, 0] }, env);
      } else if (g === 'jump' || g === 'celebrate') {
        const c = Math.abs(Math.sin(t * 7));
        add(p, { lArm: [-0.2, 0, 1.9 + c * 0.25], rArm: [-0.2, 0, -1.9 - c * 0.25], lFore: [0, 0, 0.4], rFore: [0, 0, -0.4], spine2: [-0.08, 0, 0] }, env);
      }
      this.gestureT += dt;
      if (this.gestureT >= this.gestureLen) {
        this.gestureName = null;
        if (this.walkTarget === null && this.lookTarget > 0 && this.yawTarget === 0) this.lookTarget = 0;
      }
    }
    return p;
  }

  /** applique une rotation exprimée dans le repère du personnage, par-dessus la position de repos de l'os */
  private applyBone(bone: THREE.Bone, rest: THREE.Quaternion, rot: [number, number, number]) {
    bone.quaternion.copy(rest);
    if (!rot[0] && !rot[1] && !rot[2]) return;
    const parent = bone.parent!;
    parent.updateWorldMatrix(true, false);
    const pw = parent.getWorldQuaternion(this.tmpQ);
    const rootQ = this.root.getWorldQuaternion(this.tmpQ2);
    const delta = new THREE.Quaternion().setFromEuler(this.tmpE.set(rot[0], rot[1], rot[2], 'YXZ'));
    // rotation dans le repère du personnage → repère du monde → repère du parent
    const world = rootQ.clone().multiply(delta).multiply(rootQ.clone().invert());
    const local = pw.clone().invert().multiply(world).multiply(pw);
    bone.quaternion.premultiply(local);
  }

  /** ajoute une rotation (repère du personnage) par-dessus la pose donnée par l'animation */
  private addBone(bone: THREE.Bone, rot: [number, number, number]) {
    if (!rot[0] && !rot[1] && !rot[2]) return;
    const parent = bone.parent!;
    parent.updateWorldMatrix(true, false);
    const pw = parent.getWorldQuaternion(this.tmpQ);
    const rootQ = this.root.getWorldQuaternion(this.tmpQ2);
    const delta = new THREE.Quaternion().setFromEuler(this.tmpE.set(rot[0], rot[1], rot[2], 'YXZ'));
    const world = rootQ.clone().multiply(delta).multiply(rootQ.clone().invert());
    bone.quaternion.premultiply(pw.clone().invert().multiply(world).multiply(pw));
  }

  /** `viseme` : la forme de bouche donnée par Azure à cet instant (sinon, la bouche suit le volume) */
  update(dt: number, level: number, viseme: number | null = null) {
    this.time += dt;
    // déplacement sur le plateau
    if (this.walkTarget !== null) {
      const dir = Math.sign(this.walkTarget - this.x);
      this.x += dir * WALK_SPEED * dt;
      this.walkPhase += dt * WALK_SPEED * 5.2;
      if ((dir > 0 && this.x >= this.walkTarget) || (dir < 0 && this.x <= this.walkTarget) || dir === 0) {
        this.x = this.walkTarget;
        this.walkTarget = null;
        const done = this.walkDone;
        this.walkDone = null;
        done?.();
      }
      this.root.position.x = this.x;
    }
    this.yaw += (this.yawTarget - this.yaw) * Math.min(1, dt * 5);
    this.root.rotation.y = this.yaw;
    this.look += (this.lookTarget - this.look) * Math.min(1, dt * 6);
    // petit rebond du bassin en marchant
    const hips = this.bones.get('hips');
    if (hips && !this.mixer) hips.position.y = this.baseY + Math.abs(Math.sin(this.walkPhase)) * 0.25 * this.walkAmount;
    // squelette : animations Mixamo (+ regard par-dessus), sinon mouvements calculés
    if (this.mixer) {
      // parle-t-il ? (un peu d'inertie pour ne pas changer d'animation à chaque syllabe)
      if (level > 0.03) {
        this.speakFor += dt;
        this.silentFor = 0;
      } else {
        this.silentFor += dt;
        if (this.silentFor > 0.7) this.speakFor = 0;
      }
      if (!this.playingOnce) this.fadeTo(this.baseName(), 0.4);
      this.mixer.update(dt);
      this.root.updateMatrixWorld(true);
      const head = this.bones.get('head');
      const neck = this.bones.get('neck');
      if (neck) this.addBone(neck, [0, this.look * 0.3, 0]);
      if (head) this.addBone(head, [0, this.look * 0.6, 0]);
    } else {
      const pose = this.pose(dt, level);
      this.root.updateMatrixWorld(true);
      for (const k of ORDER) {
        const bone = this.bones.get(k);
        const rest = this.rest.get(k);
        if (bone && rest) this.applyBone(bone, rest, pose[k] ?? [0, 0, 0]);
      }
    }
    // visage : clignements, humeur, lèvres
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) {
      this.blink = 1;
      this.nextBlink = 2.2 + Math.random() * 3;
    }
    this.blink = Math.max(0, this.blink - dt * 7);
    const moodOn = this.time < this.moodUntil;
    const happy = moodOn && (this.mood === 'happy' || this.mood === 'excited') ? 0.75 : 0.18; // sourire léger par défaut
    const sad = moodOn && this.mood === 'sad' ? 0.6 : 0;
    this.mouth += (Math.min(1, level * 2.4) - this.mouth) * Math.min(1, dt * 20);
    this.visemeT -= dt;
    if (this.visemeT <= 0) {
      this.viseme = (this.viseme + 1 + Math.floor(Math.random() * 3)) % TALK_VISEMES.length;
      this.visemeT = 0.08 + Math.random() * 0.07;
    }
    for (const f of this.faces) {
      const d = f.morphTargetDictionary!;
      const inf = f.morphTargetInfluences!;
      const set = (name: string, v: number) => {
        if (name in d) inf[d[name]] += (v - inf[d[name]]) * Math.min(1, dt * 18);
      };
      if (viseme !== null && this.visemeName.size) {
        // lèvres exactes : la forme envoyée par Azure, en fondu rapide
        const want = this.visemeName.get(viseme);
        for (const name of this.visemeName.values()) {
          if (name in d) inf[d[name]] += ((name === want && viseme !== 0 ? 1 : 0) - inf[d[name]]) * Math.min(1, dt * 28);
        }
        set('jawOpen', 0);
      } else {
        for (const v of TALK_VISEMES) set(v, v === TALK_VISEMES[this.viseme] ? this.mouth * 0.9 : 0);
        set('jawOpen', this.mouth * 0.35);
      }
      set('eyeBlinkLeft', this.blink);
      set('eyeBlinkRight', this.blink);
      set('mouthSmileLeft', happy);
      set('mouthSmileRight', happy);
      set('mouthFrownLeft', sad);
      set('mouthFrownRight', sad);
      set('browInnerUp', sad * 0.8 + (moodOn && this.mood === 'surprised' ? 0.8 : 0));
    }
  }
}
