import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildSet } from './set';
import { HostAvatar, wait } from './host';
import { HumanHost } from './human';
import { Voice } from './voice';
import { joinLive } from './live';
import type { HostCommand, HostId } from './protocol';

// Le plateau du Défi des Champions en 3D, format 9:16.
// Paramètres d'adresse :
//   ?host=deena|yves      l'animateur
//   ?panel=1              boutons de test (sur ce Mac)
//   ?lk=wss://…&token=…   rejoindre la salle LiveKit d'un live et y diffuser le plateau

const params = new URLSearchParams(location.search);
const hostId: HostId = params.get('host') === 'yves' ? 'yves' : 'deena';
const canvas = document.getElementById('stage') as HTMLCanvasElement;

// ── rendu ──
const W = 720;
const H = 1280;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 60);
camera.position.set(0.25, 2.0, 8.8);
camera.lookAt(0.25, 1.85, 0);
const closeUp = params.get('cam') === 'close';
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.4, 0.55, 0.9));
composer.addPass(new OutputPass());
const set = buildSet(scene);

// ── animateur, voix, file des répliques ──
const voice = new Voice(hostId);
let host: HostAvatar | HumanHost | null = null;
let flash = 0;
const queue: { c: HostCommand; started?: () => void }[] = [];
let running = false;
const log = (t: string) => {
  const el = document.querySelector('#panel .log');
  if (el) el.textContent = t;
  console.log('[plateau]', t);
};

async function runQueue() {
  if (running) return;
  running = true;
  while (queue.length && host) {
    const { c, started } = queue.shift()!;
    started?.();
    if (c.type === 'enter') await host.enter();
    else if (c.type === 'walk_to') await host.walkTo(c.x * 2.2 - 0.55);
    else if (c.type === 'say' || c.type === 'read') {
      if (c.type === 'say' && c.gesture) host.gesture(c.gesture);
      if (c.type === 'say' && c.mood) host.react(c.mood);
      if (c.type === 'read') host.lookAt(null);
      const r = await voice.say(c.text);
      // coupé par un buzz : la file a été vidée, on continue avec ce qui arrive ensuite
      if (r === 'stopped') continue;
      await wait(180);
    }
  }
  running = false;
}

/** un ordre du jeu ; la promesse se résout quand il commence (répliques) */
function command(c: HostCommand): Promise<void> {
  if (!host) return Promise.resolve();
  switch (c.type) {
    case 'stop': {
      // buzz : silence immédiat, on oublie les répliques prévues, on se tourne vers le candidat
      queue.length = 0;
      const ms = voice.stop();
      host.lookAt(c.seat ?? null);
      flash = 1;
      log(ms < 0 ? 'Buzz : il ne parlait pas' : `Buzz : voix coupée en ${ms.toFixed(2)} ms (+ ~10 ms de sortie audio)`);
      break;
    }
    case 'look_at':
      host.lookAt(c.seat);
      break;
    case 'gesture':
      host.gesture(c.name);
      break;
    case 'react':
      host.react(c.mood);
      break;
    case 'celebrate':
      flash = 1;
      host.celebrate();
      break;
    default:
      return new Promise<void>((started) => {
        queue.push({ c, started });
        void runQueue();
      });
  }
  return Promise.resolve();
}
(window as unknown as { zemboHost: { send: (c: HostCommand) => Promise<void> } }).zemboHost = { send: command };
// diagnostic : position et état de l'animateur
// diagnostic : forcer les paupières dessinées (0 ouvertes … 1 fermées ; null pour revenir aux clignements)
(window as unknown as { __zemboLids: (v: number | null) => void }).__zemboLids = (v) => {
  if (host instanceof HumanHost) host.lidTest = v;
};
(window as unknown as { __zemboDebug: () => unknown }).__zemboDebug = () =>
  host
    ? { x: +host.position.x.toFixed(2), z: +host.position.z.toFixed(2), gait: host instanceof HumanHost ? host.gait : undefined, loaded: true, voice: voice.source, speaking: voice.speaking, viseme: voice.viseme(), face: host instanceof HumanHost ? host.faceDebug : undefined, playing: host instanceof HumanHost ? host.playing : undefined }
    : { loaded: false };

// ── boucle d'affichage ──
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  flash = Math.max(0, flash - dt * 1.6);
  const lvl = voice.level();
  if (host instanceof HumanHost) host.update(dt, lvl, voice.viseme());
  else host?.update(dt, lvl);
  if (host) {
    set.spot.target.position.set(host.position.x, 1, host.position.z);
    set.spot.position.x = host.position.x * 0.6;
    // ?cam=close : gros plan sur le visage (pour régler la bouche et les expressions)
    if (closeUp) {
      camera.position.set(host.position.x, 1.92, host.position.z + 1.5);
      camera.lookAt(host.position.x, 1.88, host.position.z);
    }
  }
  set.update(dt, flash);
  composer.render();
  requestAnimationFrame(frame);
}

// ── chargement du personnage ──
//    Deena ou Yves : le personnage dessin animé s'il est là (public/models/<prénom>-meshy.glb, characters/build_meshy.py),
//    sinon l'avatar créé à partir d'une photo (<prénom>-metaperson.glb), sinon le personnage MakeHuman (<prénom>.glb).
//    ?model=<nom> impose un fichier : ?model=yves pour le Yves MakeHuman, ?model=deena-metaperson,
//    ?model=robot pour l'ancien personnage d'essai.
const modelParam = params.get('model') ?? '';
const useRobot = modelParam === 'robot';
const askedModel = /^[a-z0-9_-]+$/.test(modelParam) && !useRobot ? modelParam : null;
/** le fichier existe-t-il ? (le serveur d'essai renvoie la page d'accueil quand il n'existe pas) */
const exists = async (url: string) => {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok && !(res.headers.get('content-type') ?? '').includes('html');
  } catch {
    return false;
  }
};
async function loadHost() {
  // par défaut : le personnage dessin animé (Meshy) s'il est là, sinon l'avatar créé à partir d'une photo, sinon MakeHuman
  let modelName = useRobot ? 'RobotExpressive' : askedModel;
  if (!modelName) {
    for (const name of [`${hostId}-meshy`, `${hostId}-metaperson`]) {
      if (await exists(`/models/${name}.glb`)) {
        modelName = name;
        break;
      }
    }
  }
  modelName ??= hostId;
  const gltf = await new GLTFLoader().loadAsync(`/models/${modelName}.glb`);
  // un personnage livré sans animations peut les recevoir d'un fichier voisin, <nom>.anims.json
  // (créé par scripts/retarget-anims.mjs à partir des animations de Deena ou Yves)
  if (!useRobot && !gltf.animations.length) {
    try {
      const res = await fetch(`/models/${modelName}.anims.json`);
      if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
        gltf.animations = ((await res.json()) as THREE.AnimationClipJSON[]).map((c) => {
          const clip = THREE.AnimationClip.parse(c);
          // chaque animation doit avoir son identifiant, sinon le lecteur les confond toutes
          if (!clip.uuid) (clip as { uuid: string }).uuid = THREE.MathUtils.generateUUID();
          return clip;
        });
      }
    } catch {
      // pas de fichier d'animations : les mouvements calculés prennent le relais
    }
  }
  host = useRobot ? new HostAvatar(gltf, hostId) : new HumanHost(gltf);
  scene.add(host.root);
  log(`Personnage chargé (${modelName}) : ${host.clips.join(' · ')}`);
}
loadHost().catch((e) => log(`Personnage introuvable : ${String(e)}`));
frame();

// ── live ──
const lk = params.get('lk');
const token = params.get('token');
if (lk && token) {
  // sur le serveur, pas de bouton à toucher : le son démarre tout de suite (Chrome lancé avec --autoplay-policy)
  void voice.resume();
  joinLive({ url: lk, token, canvas, voice: voice.out.stream, onCommand: command })
    .then((room) => log(`Dans le live « ${room.name} » : image et voix diffusées`))
    .catch((e) => log(`Connexion au live impossible : ${String(e)}`));
}

// ── test sur ce Mac : une émission d'essai, puis des boutons ──
const start = document.getElementById('start') as HTMLDivElement;
const name = hostId === 'deena' ? 'Deena' : 'Yves';
async function demoShow() {
  void command({ type: 'enter' });
  void command({ type: 'say', text: `Bonsoir Zembo ! Je suis ${name}, et bienvenue dans Le Défi des Champions !` });
  void command({ type: 'say', text: 'Ce soir, quatre candidats sur le plateau : Moussa, Awa, Sophie et Karim. On les applaudit !', gesture: 'clap', mood: 'happy' });
  void command({ type: 'say', text: 'Première manche. Doigts sur les buzzers !', gesture: 'point' });
  // Moussa buzze pendant la lecture de la question
  await command({ type: 'read', text: 'Je suis un pays d’Afrique de l’Ouest dont la capitale est Ouagadougou. Qui suis-je ?' });
  while (!voice.speaking) await wait(50);
  await wait(2300);
  command({ type: 'stop', seat: 0 });
  await wait(250);
  command({ type: 'say', text: 'Moussa a buzzé ! Je t’écoute !' });
  await wait(4200);
  command({ type: 'react', mood: 'happy' });
  command({ type: 'say', text: 'Le Burkina Faso ! Bonne réponse, bravo Moussa !', gesture: 'thumbs_up' });
  await wait(4000);
  command({ type: 'celebrate' });
}
// boutons d'essai : affichés par défaut sur ce Mac ; cachés quand le plateau est dans un live (?lk=…) ou avec ?panel=0
if (lk ? params.get('panel') === '1' : params.get('panel') !== '0') {
  const panel = document.getElementById('panel')!;
  const add = (label: string, fn: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => void voice.resume().then(fn);
    panel.appendChild(b);
  };
  add('▶︎ Émission d’essai', () => void demoShow());
  add('Entrer sur scène', () => command({ type: 'enter' }));
  add('Saluer', () => command({ type: 'gesture', name: 'wave' }));
  add('Lire une question', () => command({ type: 'read', text: 'Quel est le plus long fleuve d’Afrique ? Le Nil, le Congo, le Niger ou le Zambèze ?' }));
  add('BUZZ (candidat 2)', () => command({ type: 'stop', seat: 1 }));
  add('Regarder la caméra', () => command({ type: 'look_at', seat: null }));
  add('Bonne réponse', () => command({ type: 'react', mood: 'happy' }));
  add('Mauvaise réponse', () => command({ type: 'react', mood: 'sad' }));
  add('Célébrer le champion', () => command({ type: 'celebrate' }));
  const l = document.createElement('div');
  l.className = 'log';
  l.textContent = 'Chargement…';
  panel.appendChild(l);
  start.style.display = 'flex';
  // un seul toucher : le son s'active (les navigateurs l'exigent) et l'émission d'essai démarre
  start.onclick = () => {
    start.style.display = 'none';
    void voice.resume().then(() => demoShow());
  };
}
