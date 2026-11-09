import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Gesture, HostId, Mood } from './protocol';

// L'animateur 3D : un personnage articulé (squelette + expressions du visage) piloté par des ordres.
// Il marche (déplacement réel sur le plateau, animation de marche), se tourne, salue, réagit, regarde
// un candidat, et bouge la bouche au rythme de sa voix.
//
// PROTOTYPE : le personnage est « RobotExpressive » (licence libre CC0, exemples de three.js), qui a déjà
// les animations marcher / attendre / saluer / oui / non / pouce levé / sauter / danser et 3 expressions.
// Deena et Yves en 3D (avec les 52 expressions ARKit et les visèmes) le remplaceront : même code, autre fichier.

const MARK_X = -0.25; // sa place au centre de la scène (un peu à gauche : les candidats sont à droite dans l'app)
const SIDE_X = -4.6; // d'où il arrive
const WALK_SPEED = 1.5; // m/s
const HEIGHT = 2.1; // taille à l'écran (unités du plateau)

// gestes → animations du modèle (le robot n'a pas d'applaudissement ni de « pointer » : on s'en approche)
const CLIP_OF: Record<Gesture, string> = {
  wave: 'Wave',
  yes: 'Yes',
  no: 'No',
  thumbs_up: 'ThumbsUp',
  clap: 'ThumbsUp',
  jump: 'Jump',
  point: 'ThumbsUp',
};

const TINT: Record<HostId, string> = { deena: '#f2a7c3', yves: '#2a2a33' };

export class HostAvatar {
  readonly root = new THREE.Group();
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private base: THREE.AnimationAction | null = null;
  private head: THREE.Object3D | null = null;
  /** décalage du regard ajouté à la tête à l'image précédente (retiré avant chaque nouvelle image) */
  private appliedYaw = 0;
  private appliedPitch = 0;
  private face: THREE.Mesh | null = null;
  private x = SIDE_X;
  private walkTarget: number | null = null;
  private walkDone: (() => void) | null = null;
  private yaw = Math.PI / 2;
  private yawTarget = Math.PI / 2;
  private headYaw = 0;
  private headYawTarget = 0;
  private mouth = 0;
  private mood: Mood = 'neutral';
  private moodUntil = 0;
  private busy = 0; // geste en cours (secondes restantes)
  private time = 0;

  constructor(gltf: GLTF, host: HostId) {
    const model = gltf.scene;
    // taille fixe sur le plateau
    const box = new THREE.Box3().setFromObject(model);
    const h = box.max.y - box.min.y;
    model.scale.setScalar(HEIGHT / h);
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        if (m.morphTargetDictionary && 'Surprised' in m.morphTargetDictionary) this.face = m;
        // couleur du costume : rose pour Deena, sombre pour Yves (en attendant leurs vrais modèles)
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat && mat.name === 'Main') mat.color = new THREE.Color(TINT[host]);
      }
      if ((o as THREE.Bone).isBone && /^Head/i.test(o.name) && !this.head) this.head = o;
    });
    this.root.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      const a = this.mixer.clipAction(clip);
      if (['Wave', 'Yes', 'No', 'ThumbsUp', 'Jump', 'Punch', 'Death', 'Sitting', 'Standing'].includes(clip.name)) {
        a.clampWhenFinished = true;
        a.loop = THREE.LoopOnce;
      }
      this.actions.set(clip.name, a);
    }
    this.mixer.addEventListener('finished', () => {
      this.busy = 0;
      this.fadeTo(this.walkTarget !== null ? 'Walking' : 'Idle', 0.35);
    });
    this.root.position.set(this.x, 0, 0);
    this.root.rotation.y = this.yaw;
    this.fadeTo('Idle', 0);
  }

  /** les animations disponibles (pour le diagnostic) */
  get clips() {
    return [...this.actions.keys()];
  }

  private fadeTo(name: string, dur: number) {
    const next = this.actions.get(name);
    if (!next || next === this.base) return;
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).fadeIn(dur).play();
    if (this.base) this.base.fadeOut(dur);
    this.base = next;
  }

  /** marcher jusqu'à une position (résout à l'arrivée) */
  walkTo(x: number) {
    this.walkTarget = x;
    this.yawTarget = x > this.x ? Math.PI / 2 : -Math.PI / 2;
    this.fadeTo('Walking', 0.3);
    return new Promise<void>((done) => {
      this.walkDone = done;
    });
  }

  /** se tourner vers la caméra */
  faceCamera() {
    this.yawTarget = 0;
  }

  /** entrée sur scène : arrive du côté, marche jusqu'au centre, s'arrête, regarde la caméra, salue */
  async enter() {
    this.x = SIDE_X;
    this.root.position.x = this.x;
    this.yaw = this.yawTarget = Math.PI / 2;
    await this.walkTo(MARK_X);
    this.faceCamera();
    await wait(450);
    this.gesture('wave');
  }

  gesture(g: Gesture) {
    const name = CLIP_OF[g];
    const a = this.actions.get(name);
    if (!a) return;
    // pointer un candidat : se tourner un peu vers lui pendant le geste
    if (g === 'point') this.headYawTarget = 0.6;
    a.reset().setEffectiveWeight(1).fadeIn(0.2).play();
    if (this.base && this.base !== a) this.base.fadeOut(0.2);
    this.base = a;
    this.busy = a.getClip().duration;
  }

  /** regarder un candidat (colonne de droite) ou la caméra */
  lookAt(seat: number | null) {
    // les candidats sont à droite de l'écran : tête et buste tournés vers eux, un peu plus vers le bas pour les derniers
    this.headYawTarget = seat === null ? 0 : 0.32;
    if (seat !== null && this.walkTarget === null) this.yawTarget = 0.28;
    if (seat === null && this.walkTarget === null) this.yawTarget = 0;
  }

  react(mood: Mood) {
    this.mood = mood;
    this.moodUntil = this.time + 2.2;
    if (mood === 'happy' || mood === 'excited') this.gesture('yes');
    else if (mood === 'sad') this.gesture('no');
  }

  celebrate() {
    this.mood = 'excited';
    this.moodUntil = this.time + 6;
    const d = this.actions.get('Dance');
    if (d) {
      this.fadeTo('Dance', 0.3);
      setTimeout(() => this.fadeTo('Idle', 0.5), 5000);
    }
  }

  /** à chaque image ; `level` = volume de la voix (0 à 1) pour la bouche */
  update(dt: number, level: number) {
    this.time += dt;
    // on retire le regard ajouté à l'image précédente, puis l'animation pose la tête
    if (this.head) {
      this.head.rotation.y -= this.appliedYaw;
      this.head.rotation.x -= this.appliedPitch;
    }
    this.mixer.update(dt);
    // déplacement réel sur le plateau
    if (this.walkTarget !== null) {
      const dir = Math.sign(this.walkTarget - this.x);
      this.x += dir * WALK_SPEED * dt;
      if ((dir > 0 && this.x >= this.walkTarget) || (dir < 0 && this.x <= this.walkTarget) || dir === 0) {
        this.x = this.walkTarget;
        this.walkTarget = null;
        if (!this.busy) this.fadeTo('Idle', 0.35);
        const done = this.walkDone;
        this.walkDone = null;
        done?.();
      }
      this.root.position.x = this.x;
    }
    // rotation douce du corps
    this.yaw += (this.yawTarget - this.yaw) * Math.min(1, dt * 6);
    this.root.rotation.y = this.yaw;
    // tête : regard + petits mouvements quand il parle
    this.headYaw += (this.headYawTarget - this.headYaw) * Math.min(1, dt * 7);
    if (this.head) {
      // regard et petits hochements quand il parle, par-dessus l'animation
      this.appliedYaw = this.headYaw;
      this.appliedPitch = Math.sin(this.time * 9) * 0.03 * level;
      this.head.rotation.y += this.appliedYaw;
      this.head.rotation.x += this.appliedPitch;
    }
    // bouche (PROTOTYPE : le robot n'a pas de visèmes ; l'expression « surpris » sert de bouche ouverte)
    this.mouth += (Math.min(1, level * 2.6) - this.mouth) * Math.min(1, dt * 18);
    if (this.face?.morphTargetDictionary && this.face.morphTargetInfluences) {
      const d = this.face.morphTargetDictionary;
      const inf = this.face.morphTargetInfluences;
      const moodOn = this.time < this.moodUntil;
      inf[d.Surprised] = Math.max(this.mouth * 0.85, moodOn && this.mood === 'surprised' ? 1 : 0);
      if ('Sad' in d) inf[d.Sad] += ((moodOn && this.mood === 'sad' ? 1 : 0) - inf[d.Sad]) * Math.min(1, dt * 5);
      if ('Angry' in d) inf[d.Angry] = 0;
    }
    if (this.busy > 0) this.busy -= dt;
  }

  get position() {
    return this.root.position;
  }
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
