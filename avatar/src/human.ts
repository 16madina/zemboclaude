import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Gesture, Mood } from './protocol';
import { CartoonMouth } from './mouth';
import { CartoonLid } from './lids';

// Deena et Yves (MakeHuman, squelette Mixamo, 22 visèmes Microsoft, 52 expressions ARKit), animés par le code :
// marche, respiration, salut, pointer les candidats, applaudir, oui/non, clignements, sourire, lèvres qui suivent la voix.
// Les mouvements sont « procéduraux » (calculés) en attendant les animations Mixamo (plus naturelles),
// qui se brancheront sur le même squelette.

/** sa place sur le plateau, face à la caméra */
const MARK = { x: -0.25, z: 0 };
/** d'où il arrive : hors champ, au fond à gauche. Il vient vers la caméra de trois quarts, comme sur un plateau télé */
const ENTRY = { x: -2.7, z: -2.6 };
/** vitesse de marche quand l'animation ne permet pas de la mesurer (mouvements calculés) */
const WALK_SPEED = 1.25;
/** à cette distance de sa place, il commence à se tourner vers la caméra, tout en marchant */
const TURN_DISTANCE = 1.1;
const HEIGHT = 2.1;
/** écart d'angle le plus court (un demi-tour ne passe jamais par le grand côté) */
const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const smooth = (k: number) => k * k * (3 - 2 * k);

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

// Bras le long du corps : angle voulu sous l'horizontale. Deena et Yves sont livrés bras à 48° (on ajoute 0,72 rad),
// un personnage livré bras à l'horizontale (pose « T », ex. MetaPerson) reçoit la différence.
const ARMS_DOWN = 1.568;

// Personnages sans les 22 visèmes Microsoft mais avec les expressions ARKit (ex. MetaPerson) :
// chaque visème Azure (0 à 21) est composé avec les formes de bouche ARKit.
type MouthShape = Record<string, number>;
const lr = (name: string, v: number): MouthShape => ({ [`${name}Left`]: v, [`${name}Right`]: v });
const ARKIT_VISEME: MouthShape[] = [
  /* 0 silence   */ {},
  /* 1 æ ə ʌ     */ { jawOpen: 0.4 },
  /* 2 ɑ         */ { jawOpen: 0.7 },
  /* 3 ɔ         */ { jawOpen: 0.5, mouthFunnel: 0.4 },
  /* 4 ɛ ʊ       */ { jawOpen: 0.3, ...lr('mouthStretch', 0.3) },
  /* 5 ɝ         */ { jawOpen: 0.25, mouthFunnel: 0.3, mouthPucker: 0.2 },
  /* 6 j i ɪ     */ { jawOpen: 0.15, ...lr('mouthStretch', 0.5) },
  /* 7 w u       */ { jawOpen: 0.1, mouthPucker: 0.8, mouthFunnel: 0.3 },
  /* 8 o         */ { jawOpen: 0.35, mouthFunnel: 0.6, mouthPucker: 0.3 },
  /* 9 aʊ        */ { jawOpen: 0.6, mouthFunnel: 0.3 },
  /* 10 ɔɪ       */ { jawOpen: 0.4, mouthFunnel: 0.5 },
  /* 11 aɪ       */ { jawOpen: 0.6, ...lr('mouthStretch', 0.2) },
  /* 12 h        */ { jawOpen: 0.3 },
  /* 13 ɹ        */ { jawOpen: 0.2, mouthFunnel: 0.4, mouthPucker: 0.2 },
  /* 14 l        */ { jawOpen: 0.3, ...lr('mouthUpperUp', 0.2) },
  /* 15 s z      */ { jawOpen: 0.08, ...lr('mouthStretch', 0.4) },
  /* 16 ʃ tʃ dʒ ʒ */ { jawOpen: 0.15, mouthFunnel: 0.6, mouthPucker: 0.3 },
  /* 17 ð        */ { jawOpen: 0.2, ...lr('mouthLowerDown', 0.2) },
  /* 18 f v      */ { jawOpen: 0.1, mouthRollLower: 0.5, ...lr('mouthUpperUp', 0.3) },
  /* 19 d t n θ  */ { jawOpen: 0.2, ...lr('mouthUpperUp', 0.15), ...lr('mouthLowerDown', 0.15) },
  /* 20 k g ŋ    */ { jawOpen: 0.3, ...lr('mouthStretch', 0.1) },
  /* 21 p b m    */ { ...lr('mouthPress', 0.6), mouthRollLower: 0.2, mouthRollUpper: 0.2 },
];
const ARKIT_MOUTH = [...new Set(ARKIT_VISEME.flatMap((s) => Object.keys(s)))];
// sans visèmes Azure (voix de secours) : les mêmes six sons que TALK_VISEMES, dosés par le volume
const ARKIT_TALK = [2, 4, 8, 1, 5, 21];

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
  /** personnage sans formes de bouche (Meshy) : bouche dessinée, collée au visage */
  private cartoon: CartoonMouth | null = null;
  /** et paupières dessinées (yeux peints) */
  private lids: CartoonLid[] = [];
  /** diagnostic : paupières forcées (0 ouvertes … 1 fermées), null = clignements normaux */
  lidTest: number | null = null;
  private x = ENTRY.x;
  private z = ENTRY.z;
  private walkTarget: { x: number; z: number } | null = null;
  private walkDone: (() => void) | null = null;
  /** vitesse à cet instant : il démarre et s'arrête en douceur */
  private speed = 0;
  /** vitesse à laquelle l'animation de marche avance vraiment : à cette vitesse, les pieds ne glissent pas */
  private walkSpeed = WALK_SPEED;
  private eyes: THREE.Bone[] = [];
  /** os qui reçoivent des petits mouvements par-dessus l'animation → leur rotation donnée par l'animation seule */
  private layered = new Map<THREE.Bone, THREE.Quaternion>();
  // vie du visage : regard qui bouge par petites saccades, accents de la voix
  private gaze = new THREE.Vector2();
  private gazeTarget = new THREE.Vector2();
  private nextGaze = 1;
  private emphasis = 0;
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
  /** visage sans visèmes Microsoft : la bouche est composée avec les formes ARKit */
  private arkitMouth = false;
  /** rotation qui amène les bras le long du corps, selon la pose de livraison du personnage */
  private armDrop = 0.72;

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
        // visage : la tête, et les pièces qui bougent avec elle (cils, dents) quand elles sont séparées
        const dict = m.morphTargetDictionary;
        if (dict && ('vis_aa_02' in dict || 'jawOpen' in dict || 'eyeBlinkLeft' in dict)) this.faces.push(m);
        const mat = m.material as THREE.MeshStandardMaterial;
        // le plateau n'a pas de décor à refléter : une matière « métal / brillant » (textures venues de Unity, ex. MetaPerson)
        // y sort bleue avec des éclats blancs. On la rend mate : tissu et peau.
        if (mat?.metalnessMap) {
          mat.metalnessMap = null;
          mat.roughnessMap = null;
          mat.metalness = 0;
          // tissu très mat, bijoux un peu luisants, peau entre les deux
          mat.roughness = /outfit|cloth|shoe|hat/i.test(m.name) ? 0.85 : /earring|necklace|glasses/i.test(m.name) ? 0.3 : 0.6;
          mat.needsUpdate = true;
        }
        // cheveux, cils, sourcils : transparence propre (pas la cornée, qui doit rester un voile)
        if ((mat?.transparent || /hair|long|short|eyebrow|eyelash/i.test(m.name)) && !/cornea/i.test(m.name)) {
          mat.transparent = true;
          mat.alphaTest = 0.35;
          mat.depthWrite = true;
          mat.side = THREE.DoubleSide;
        }
      }
      if ((o as THREE.Bone).isBone) {
        const name = o.name.replace(/^mixamorig[:_]?/, '');
        if (name === 'LeftEye' || name === 'RightEye') this.eyes.push(o as THREE.Bone);
        for (const [k, v] of Object.entries(B)) if (v === name) this.bones.set(k as BoneKey, o as THREE.Bone);
      }
    });
    for (const [k, b] of this.bones) this.rest.set(k, b.quaternion.clone());
    for (const bone of [this.bones.get('spine1'), this.bones.get('spine2'), this.bones.get('neck'), this.bones.get('head'), ...this.eyes]) {
      if (bone) this.layered.set(bone, bone.quaternion.clone());
    }
    // la tête d'abord (c'est elle qui a le plus de formes)
    const forms = (f: THREE.Mesh) => Object.keys(f.morphTargetDictionary ?? {}).length;
    this.faces.sort((a, b) => forms(b) - forms(a));
    for (const name of Object.keys(this.faces[0]?.morphTargetDictionary ?? {})) {
      const m = /^vis_.*_(\d\d)$/.exec(name);
      if (m) this.visemeName.set(Number(m[1]), name);
    }
    this.arkitMouth = !this.visemeName.size && this.faces.some((f) => 'jawOpen' in f.morphTargetDictionary!);
    const mouthAnchor = this.model.getObjectByName('MouthAnchor');
    if (mouthAnchor && !this.faces.length) this.cartoon = new CartoonMouth(mouthAnchor);
    if (!this.faces.length) {
      for (const name of ['EyeAnchorL', 'EyeAnchorR']) {
        const eye = this.model.getObjectByName(name);
        if (eye) this.lids.push(new CartoonLid(eye));
      }
    }
    // pose de livraison : de combien faut-il baisser les bras pour qu'ils tombent le long du corps ?
    const arm = this.bones.get('lArm');
    const fore = this.bones.get('lFore');
    if (arm && fore) {
      this.model.updateWorldMatrix(true, true);
      const dir = fore.getWorldPosition(new THREE.Vector3()).sub(arm.getWorldPosition(new THREE.Vector3())).normalize();
      this.armDrop = Math.max(0, ARMS_DOWN - Math.asin(THREE.MathUtils.clamp(-dir.y, -1, 1)));
    }
    this.root.add(this.model);
    this.baseY = this.bones.get('hips')?.position.y ?? 0;
    if (gltf.animations.length) {
      this.mixer = new THREE.AnimationMixer(this.model);
      for (const clip of gltf.animations) {
        const a = this.mixer.clipAction(clip);
        if (!['idle', 'walk', 'talk'].includes(clip.name)) {
          // le salut Mixamo dure une demi-seconde : on le répète ; les applaudissements deux fois
          // (les applaudissements Meshy durent déjà 3 secondes : une seule fois)
          const reps = clip.name === 'wave' ? 3 : clip.name === 'clap' && clip.duration < 2 ? 2 : 1;
          a.setLoop(reps > 1 ? THREE.LoopRepeat : THREE.LoopOnce, reps);
          a.clampWhenFinished = true;
        }
        this.actions.set(clip.name, a);
      }
      this.mixer.addEventListener('finished', () => {
        this.playingOnce = false;
        this.fadeTo(this.baseName(), 0.5);
      });
      this.walkSpeed = this.measureWalkSpeed();
      this.fadeTo('idle', 0);
    }
    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = this.yaw;
  }

  /**
   * À quelle vitesse l'animation de marche avance-t-elle ? On regarde le pied posé au sol : il recule sous le corps
   * à la vitesse de la marche. Déplacer le personnage à cette vitesse exactement supprime le glissement des pieds.
   */
  private measureWalkSpeed() {
    const walk = this.actions.get('walk');
    const left = this.bones.get('lFoot');
    const right = this.bones.get('rFoot');
    const hips = this.bones.get('hips');
    if (!this.mixer || !walk || !left || !right || !hips) return WALK_SPEED;
    const duration = walk.getClip().duration;
    const steps = 48;
    const speeds: number[] = [];
    const l = new THREE.Vector3();
    const r = new THREE.Vector3();
    const h = new THREE.Vector3();
    let before: number | null = null;
    let beforeFoot = '';
    walk.reset().play();
    for (let i = 0; i <= steps; i++) {
      walk.time = (duration * i) / steps;
      this.mixer.update(0);
      this.root.updateMatrixWorld(true);
      left.getWorldPosition(l);
      right.getWorldPosition(r);
      hips.getWorldPosition(h);
      const foot = l.y < r.y ? 'l' : 'r';
      const ahead = (foot === 'l' ? l.z : r.z) - h.z;
      if (before !== null && foot === beforeFoot) speeds.push((before - ahead) / (duration / steps));
      before = ahead;
      beforeFoot = foot;
    }
    walk.stop();
    speeds.sort((a, b) => a - b);
    const median = speeds[Math.floor(speeds.length / 2)] ?? WALK_SPEED;
    return median > 0.5 && median < 3.5 ? median : WALK_SPEED;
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
    // le salut Mixamo est très court : joué un peu plus lentement, il a l'air moins mécanique
    a.reset()
      .setEffectiveWeight(1)
      // la révérence Meshy dure près de 8 secondes : un peu plus vive
      .setEffectiveTimeScale(name === 'wave' ? 0.8 : name === 'bow' ? 1.5 : 1)
      .fadeIn(0.4)
      .play();
    if (this.base && this.base !== a) this.base.fadeOut(0.4);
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
  /** diagnostic : vitesse de marche mesurée sur l'animation, et position des pieds (pour mesurer leur glissement) */
  get gait() {
    const at = (k: BoneKey) => this.bones.get(k)?.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3));
    return { walkSpeed: +this.walkSpeed.toFixed(2), speed: +this.speed.toFixed(2), left: at('lFoot'), right: at('rFoot') };
  }
  /** diagnostic : l'animation en cours (nom et dose de chacune) */
  get playing() {
    return [...this.actions.entries()].filter(([, a]) => a.isRunning() && a.getEffectiveWeight() > 0.01).map(([name, a]) => `${name} ${a.getEffectiveWeight().toFixed(2)}`);
  }
  /** diagnostic : les formes du visage actives à cet instant (nom → dose) */
  get faceDebug() {
    const f = this.faces[0];
    if (!f) return {};
    const inf = f.morphTargetInfluences!;
    return Object.fromEntries(
      Object.entries(f.morphTargetDictionary!)
        .filter(([, i]) => inf[i] > 0.02)
        .map(([name, i]) => [name, +inf[i].toFixed(2)]),
    );
  }

  /** marche jusqu'à un point du plateau ; il arrive face à la caméra */
  walkTo(x: number, z = MARK.z) {
    this.walkDone?.();
    this.walkTarget = { x, z };
    return new Promise<void>((done) => (this.walkDone = done));
  }
  faceCamera() {
    this.yawTarget = 0;
  }
  /** entrée : il arrive du fond du plateau, vient vers la caméra, s'arrête à sa place, sourit et salue */
  async enter() {
    this.x = ENTRY.x;
    this.z = ENTRY.z;
    this.speed = 0;
    this.root.position.set(this.x, 0, this.z);
    this.yaw = this.yawTarget = Math.atan2(MARK.x - ENTRY.x, MARK.z - ENTRY.z);
    this.root.rotation.y = this.yaw;
    await this.walkTo(MARK.x, MARK.z);
    this.mood = 'happy';
    this.moodUntil = this.time + 4;
    await new Promise((r) => setTimeout(r, 350));
    // les personnages Meshy ont un vrai salut de scène (révérence) ; sinon, salut de la main
    if (!(this.mixer && this.playOnce('bow'))) this.gesture('wave');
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
      lArm: [0, 0.12, -this.armDrop],
      rArm: [0, -0.12, this.armDrop],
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

  /**
   * Ce qui fait qu'un personnage a l'air vivant, ajouté par-dessus l'animation : il respire, sa tête n'est jamais
   * tout à fait immobile, elle accompagne les accents de sa voix, et ses yeux bougent par petites saccades.
   */
  private alive(dt: number, level: number) {
    const t = this.time;
    // accent de la voix : monte vite sur une syllabe forte, retombe doucement
    this.emphasis += (Math.min(1, level * 1.8) - this.emphasis) * Math.min(1, dt * (level > this.emphasis ? 14 : 3));
    const breath = Math.sin(t * 1.45);
    const spine1 = this.bones.get('spine1');
    const spine2 = this.bones.get('spine2');
    if (spine1) this.addBone(spine1, [breath * 0.008, 0, 0]);
    if (spine2) this.addBone(spine2, [breath * 0.01 + Math.sin(t * 1.45 + 0.6) * 0.004, 0, 0]);
    // tête : lente dérive (deux rythmes qui ne tombent jamais ensemble), petit hochement sur les accents
    const driftPitch = Math.sin(t * 0.61) * 0.012 + Math.sin(t * 1.37 + 1.3) * 0.007;
    const driftYaw = Math.sin(t * 0.47 + 2.1) * 0.018 + Math.sin(t * 1.11) * 0.009;
    const driftRoll = Math.sin(t * 0.33 + 0.7) * 0.012;
    const nod = this.emphasis * 0.045;
    const neck = this.bones.get('neck');
    const head = this.bones.get('head');
    if (neck) this.addBone(neck, [nod * 0.4, this.look * 0.3 + driftYaw * 0.4, 0]);
    if (head) this.addBone(head, [driftPitch + nod * 0.6, this.look * 0.6 + driftYaw, driftRoll]);
    // regard : il se pose quelque part, reste une à trois secondes, puis saute ailleurs (souvent avec un clignement)
    this.nextGaze -= dt;
    if (this.nextGaze <= 0) {
      const wide = Math.random() < 0.25;
      this.gazeTarget.set((Math.random() - 0.5) * (wide ? 0.22 : 0.08), (Math.random() - 0.5) * (wide ? 0.1 : 0.05));
      this.nextGaze = 0.9 + Math.random() * 2.4;
      if (wide && Math.random() < 0.6) this.blink = 1;
    }
    this.gaze.lerp(this.gazeTarget, Math.min(1, dt * 22));
    // les yeux partent un peu avant la tête quand il se tourne vers un candidat
    const side = this.gaze.x + (this.lookTarget - this.look) * 0.5;
    for (const eye of this.eyes) this.addBone(eye, [this.gaze.y, side, 0]);
  }

  /** `viseme` : la forme de bouche donnée par Azure à cet instant (sinon, la bouche suit le volume) */
  update(dt: number, level: number, viseme: number | null = null) {
    this.time += dt;
    // déplacement sur le plateau
    if (this.walkTarget !== null) {
      const dx = this.walkTarget.x - this.x;
      const dz = this.walkTarget.z - this.z;
      const distance = Math.hypot(dx, dz);
      // il prend de la vitesse en une demi-seconde, et ralentit à l'approche pour s'arrêter sans à-coup
      const top = this.walkSpeed;
      const brake = top / 0.55;
      const wanted = Math.min(top, Math.sqrt(2 * brake * distance) + 0.1);
      this.speed += THREE.MathUtils.clamp(wanted - this.speed, -brake * 1.5 * dt, (top / 0.5) * dt);
      const step = this.speed * dt;
      this.walkPhase += dt * this.speed * 4.2;
      if (distance <= Math.max(step, 0.02)) {
        this.x = this.walkTarget.x;
        this.z = this.walkTarget.z;
        this.walkTarget = null;
        this.speed = 0;
        this.yawTarget = 0;
        const done = this.walkDone;
        this.walkDone = null;
        done?.();
      } else {
        this.x += (dx / distance) * step;
        this.z += (dz / distance) * step;
        // il regarde où il va ; sur les derniers pas, il se tourne vers la caméra sans s'arrêter de marcher
        const heading = Math.atan2(dx, dz);
        const turn = distance < TURN_DISTANCE ? smooth(1 - distance / TURN_DISTANCE) : 0;
        this.yawTarget = heading + angleDelta(heading, 0) * turn;
      }
      this.root.position.set(this.x, 0, this.z);
    }
    this.yaw += angleDelta(this.yaw, this.yawTarget) * Math.min(1, dt * 4.5);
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
      if (!this.playingOnce) this.fadeTo(this.baseName(), 0.45);
      // les pas suivent la vitesse réelle : plus lents au démarrage et à l'arrêt, jamais de pieds qui patinent
      if (this.walkTarget !== null) this.actions.get('walk')?.setEffectiveTimeScale(THREE.MathUtils.clamp(this.speed / this.walkSpeed, 0.25, 1.1));
      // on retire d'abord ce qu'on avait ajouté à l'image précédente : l'animation ne réécrit pas un os dont la valeur
      // n'a pas changé (et jamais les yeux), et les petits mouvements s'additionneraient sans fin
      for (const [bone, q] of this.layered) bone.quaternion.copy(q);
      this.mixer.update(dt);
      for (const [bone, q] of this.layered) q.copy(bone.quaternion);
      this.root.updateMatrixWorld(true);
      this.alive(dt, level);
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
      // de temps en temps, deux clignements rapprochés
      this.nextBlink = Math.random() < 0.15 ? 0.22 : 2.2 + Math.random() * 3;
    }
    this.blink = Math.max(0, this.blink - dt * 7);
    const moodOn = this.time < this.moodUntil;
    const happy = moodOn && (this.mood === 'happy' || this.mood === 'excited') ? 0.75 : 0.18; // sourire léger par défaut
    const sad = moodOn && this.mood === 'sad' ? 0.6 : 0;
    this.mouth += (Math.min(1, level * 2.4) - this.mouth) * Math.min(1, dt * 20);
    this.cartoon?.update(dt, viseme, this.mouth, sad ? 0 : happy);
    // paupières : clignement, un peu tombantes quand il est déçu
    for (const lid of this.lids) lid.update(this.lidTest ?? Math.max(this.blink, sad ? 0.3 : 0));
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
      } else if (this.arkitMouth) {
        // pas de visèmes Microsoft sur ce visage : la même forme, composée avec les expressions ARKit
        const shape = ARKIT_VISEME[viseme ?? ARKIT_TALK[this.viseme]] ?? {};
        const k = viseme !== null ? 1 : this.mouth;
        for (const name of ARKIT_MOUTH) {
          if (name in d) inf[d[name]] += ((shape[name] ?? 0) * k - inf[d[name]]) * Math.min(1, dt * 24);
        }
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
      // les sourcils se lèvent un peu sur les accents de la voix
      set('browInnerUp', sad * 0.8 + (moodOn && this.mood === 'surprised' ? 0.8 : 0) + this.emphasis * 0.16);
      set('browOuterUpLeft', this.emphasis * 0.14);
      set('browOuterUpRight', this.emphasis * 0.14);
      // regard : les personnages sans os pour les yeux le font avec les formes du visage
      if (!this.eyes.length) {
        const side = this.gaze.x / 0.6;
        const down = this.gaze.y / 0.6;
        set('eyeLookOutLeft', Math.max(0, side));
        set('eyeLookInRight', Math.max(0, side));
        set('eyeLookInLeft', Math.max(0, -side));
        set('eyeLookOutRight', Math.max(0, -side));
        set('eyeLookDownLeft', Math.max(0, down));
        set('eyeLookDownRight', Math.max(0, down));
        set('eyeLookUpLeft', Math.max(0, -down));
        set('eyeLookUpRight', Math.max(0, -down));
      }
    }
  }
}
