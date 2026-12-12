// Reporte des animations sur un personnage du plateau au squelette Mixamo livré sans animations
// (ex. un avatar MetaPerson), même si la pose de livraison diffère de celle de la source.
//
//   node scripts/retarget-anims.mjs --mixamo characters/mixamo yves-metaperson
//     source : les fichiers Mixamo d'origine (.fbx). C'est la meilleure source : elle contient le mouvement du
//     bassin (rebond de la marche, balancement au repos, élan des gestes), sans lequel le corps glisse comme sur des rails.
//
//   node scripts/retarget-anims.mjs yves yves-metaperson
//     source : un personnage du plateau qui a déjà ses animations (public/models/yves.glb). Solution de secours :
//     les personnages MakeHuman n'ont que les rotations des os, pas le mouvement du bassin.
//
//   Dans les deux cas : lit public/models/<cible>.glb, écrit public/models/<cible>.anims.json (chargé par le plateau).
//
// Méthode : pour chaque os et chaque image, on mesure de combien l'os de la source a tourné, dans le repère du monde,
// par rapport à sa pose de livraison, et on applique la même rotation à l'os de la cible. Avant cela, chaque os de la
// cible est aligné sur la direction de l'os de la source au repos : les deux personnages partent ainsi de la même pose.
// Le bassin se déplace comme celui de la source, à l'échelle des jambes de la cible.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

const FPS = 30;
const here = dirname(fileURLToPath(import.meta.url));
const models = join(here, '..', 'public', 'models');
// fichier Mixamo → nom de l'animation sur le plateau (les mêmes que characters/build_character.py)
const MIXAMO_CLIPS = {
  'Breathing Idle': 'idle',
  Walking: 'walk',
  Waving: 'wave',
  Talking: 'talk',
  Clapping: 'clap',
  Pointing: 'point',
  'Standing Thumbs Up': 'thumbs_up',
  'Head Nod Yes': 'yes',
  'Shaking Head No': 'no',
  Cheering: 'celebrate',
  Disappointed: 'disappointed',
};

const args = process.argv.slice(2);
const mixamoDir = args[0] === '--mixamo' ? resolve(args[1] ?? '') : null;
const [sourceName, targetName] = mixamoDir ? [null, args[2]] : args;
if (!targetName || (!mixamoDir && !sourceName)) {
  console.error('Usage : node scripts/retarget-anims.mjs --mixamo <dossier des .fbx> <cible>');
  console.error('   ou : node scripts/retarget-anims.mjs <source> <cible>          (ex. yves yves-metaperson)');
  process.exit(1);
}

const bare = (name) => (name ?? '').replace(/^mixamorig[:_]?/, '');
const rotationOf = (m) => {
  const q = new THREE.Quaternion();
  m.decompose(new THREE.Vector3(), q, new THREE.Vector3());
  return q;
};
const positionOf = (m) => new THREE.Vector3().setFromMatrixPosition(m);

// ── lecture d'un fichier .glb (JSON + données binaires) ──
function readGlb(path) {
  const buf = readFileSync(path);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binLen = buf.readUInt32LE(20 + jsonLen);
  const bin = buf.subarray(28 + jsonLen, 28 + jsonLen + binLen);
  return { json, bin };
}
function accessor(glb, index) {
  const a = glb.json.accessors[index];
  if (a.componentType !== 5126) throw new Error('animation : seules les valeurs décimales sont lues');
  const size = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
  const view = glb.json.bufferViews[a.bufferView];
  const stride = view.byteStride ?? size * 4;
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) for (let j = 0; j < size; j++) out[i * size + j] = glb.bin.readFloatLE(start + i * stride + j * 4);
  return { values: out, size };
}

// ── squelette d'un .glb : hiérarchie, pose de livraison, matrices dans le monde ──
function skeleton(glb) {
  const nodes = glb.json.nodes.map((n, i) => ({
    i,
    name: bare(n.name),
    parent: -1,
    children: n.children ?? [],
    t: new THREE.Vector3(...(n.translation ?? [0, 0, 0])),
    r: new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])),
    s: new THREE.Vector3(...(n.scale ?? [1, 1, 1])),
  }));
  for (const n of nodes) for (const c of n.children) nodes[c].parent = n.i;
  const order = []; // parents avant enfants
  const visit = (i) => {
    order.push(i);
    nodes[i].children.forEach(visit);
  };
  nodes.filter((n) => n.parent < 0).forEach((n) => visit(n.i));
  const joints = new Set(glb.json.skins[0].joints);
  const byName = new Map(nodes.filter((n) => joints.has(n.i)).map((n) => [n.name, n]));
  return { nodes, order, byName };
}
/** matrices dans le monde ; `pose` remplace la position / rotation de certains nœuds (animation) */
function worldMatrices(sk, pose) {
  const out = new Array(sk.nodes.length);
  for (const i of sk.order) {
    const n = sk.nodes[i];
    const p = pose?.get(i);
    const local = new THREE.Matrix4().compose(p?.t ?? n.t, p?.r ?? n.r, n.s);
    out[i] = n.parent < 0 ? local : new THREE.Matrix4().multiplyMatrices(out[n.parent], local);
  }
  return out;
}

// ── sources d'animations : chacune donne, par animation, la pose de livraison et la pose à un instant ──
//    une pose : { has(os), q(os) → rotation dans le monde, p(os) → position dans le monde }

/** un personnage du plateau qui a déjà ses animations (public/models/<nom>.glb) */
function glbSource(name) {
  const glb = readGlb(join(models, `${name}.glb`));
  const sk = skeleton(glb);
  const poseOf = (matrices) => ({
    has: (bone) => sk.byName.has(bone),
    q: (bone) => rotationOf(matrices[sk.byName.get(bone).i]),
    p: (bone) => positionOf(matrices[sk.byName.get(bone).i]),
  });
  const rest = poseOf(worldMatrices(sk));
  const sampler = (s) => {
    const times = accessor(glb, s.input).values;
    const { values, size } = accessor(glb, s.output);
    const step = s.interpolation === 'STEP';
    if (s.interpolation === 'CUBICSPLINE') throw new Error('animation : interpolation CUBICSPLINE non lue');
    return (t) => {
      let k = 0;
      while (k < times.length - 1 && times[k + 1] <= t) k++;
      const next = Math.min(k + 1, times.length - 1);
      const u = step || next === k ? 0 : THREE.MathUtils.clamp((t - times[k]) / (times[next] - times[k]), 0, 1);
      if (size === 4) return new THREE.Quaternion().fromArray(values, k * 4).slerp(new THREE.Quaternion().fromArray(values, next * 4), u);
      return new THREE.Vector3().fromArray(values, k * 3).lerp(new THREE.Vector3().fromArray(values, next * 3), u);
    };
  };
  return (glb.json.animations ?? []).map((anim) => {
    const channels = anim.channels
      .filter((c) => c.target.path === 'rotation' || c.target.path === 'translation')
      .map((c) => ({ node: c.target.node, path: c.target.path, at: sampler(anim.samplers[c.sampler]) }));
    const inputs = anim.samplers.map((s) => glb.json.accessors[s.input]);
    const start = Math.min(...inputs.map((a) => a.min[0]));
    const end = Math.max(...inputs.map((a) => a.max[0]));
    return {
      name: anim.name,
      duration: end - start,
      rest,
      at(t) {
        const pose = new Map();
        for (const c of channels) {
          const p = pose.get(c.node) ?? {};
          p[c.path === 'rotation' ? 'r' : 't'] = c.at(start + t);
          pose.set(c.node, p);
        }
        return poseOf(worldMatrices(sk, pose));
      },
    };
  });
}

/** les fichiers Mixamo d'origine : un .fbx par animation, squelette en pose « T » */
function mixamoSource(dir) {
  const clips = [];
  for (const [file, name] of Object.entries(MIXAMO_CLIPS)) {
    const path = join(dir, `${file}.fbx`);
    if (!existsSync(path)) {
      console.warn(`  animation absente : ${file}.fbx`);
      continue;
    }
    const buf = readFileSync(path);
    const group = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
    const bones = new Map();
    group.traverse((o) => {
      if (o.isBone) bones.set(bare(o.name), o);
    });
    const snapshot = () => {
      group.updateMatrixWorld(true);
      const q = new Map();
      const p = new Map();
      for (const [bone, o] of bones) {
        q.set(bone, o.getWorldQuaternion(new THREE.Quaternion()));
        p.set(bone, o.getWorldPosition(new THREE.Vector3()));
      }
      return { has: (bone) => bones.has(bone), q: (bone) => q.get(bone).clone(), p: (bone) => p.get(bone).clone() };
    };
    const rest = snapshot();
    const clip = group.animations[0];
    const mixer = new THREE.AnimationMixer(group);
    mixer.clipAction(clip).play();
    clips.push({
      name,
      duration: clip.duration,
      rest,
      // l'animation Mixamo peut être jouée à côté de l'origine : on la recentre sur sa première image
      recenter: true,
      at(t) {
        mixer.setTime(Math.min(t, clip.duration - 1e-4));
        return snapshot();
      },
    });
  }
  return clips;
}

// ── la cible ──
const dst = readGlb(join(models, `${targetName}.glb`));
const T = skeleton(dst);
const restT = worldMatrices(T);
const targetPose = (matrices) => ({
  has: (bone) => T.byName.has(bone),
  q: (bone) => rotationOf(matrices[T.byName.get(bone).i]),
  p: (bone) => positionOf(matrices[T.byName.get(bone).i]),
});
const restPoseT = targetPose(restT);

// l'os suivant de chaque chaîne, pour comparer les directions
const NEXT = { Hips: null, Head: null, Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head' };
for (const side of ['Left', 'Right']) {
  Object.assign(NEXT, {
    [`${side}Shoulder`]: `${side}Arm`,
    [`${side}Arm`]: `${side}ForeArm`,
    [`${side}ForeArm`]: `${side}Hand`,
    [`${side}Hand`]: `${side}HandMiddle1`,
    [`${side}UpLeg`]: `${side}Leg`,
    [`${side}Leg`]: `${side}Foot`,
    [`${side}Foot`]: `${side}ToeBase`,
  });
  for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
    for (const k of [1, 2, 3]) NEXT[`${side}Hand${finger}${k}`] = `${side}Hand${finger}${k + 1}`;
  }
}
const direction = (pose, a, b) => pose.p(b).sub(pose.p(a)).normalize();

const sources = mixamoDir ? mixamoSource(mixamoDir) : glbSource(sourceName);
if (!sources.length) throw new Error('aucune animation à reporter');
const hipsT = T.byName.get('Hips');
const hipsRestT = positionOf(restT[hipsT.i]);
const hipsParentInverse = hipsT.parent < 0 ? new THREE.Matrix4() : restT[hipsT.parent].clone().invert();
const round = (v) => Math.round(v * 1e5) / 1e5;

const clips = [];
let worst = { angle: 0, bone: '', clip: '' };
let sharedCount = 0;
for (const source of sources) {
  // os présents des deux côtés
  const shared = [...T.byName.keys()].filter((name) => source.rest.has(name));
  if (!shared.includes('Hips')) throw new Error('pas de bassin (Hips) commun aux deux squelettes');
  sharedCount = shared.length;
  const linked = (name) => {
    const next = NEXT[name];
    return next && source.rest.has(next) && T.byName.has(next) ? next : null;
  };

  // alignement des poses de livraison : l'os de la cible prend la direction de l'os de la source
  const align = new Map();
  for (const i of T.order) {
    const name = T.nodes[i].name;
    if (!shared.includes(name)) continue;
    const next = linked(name);
    if (next) {
      align.set(name, new THREE.Quaternion().setFromUnitVectors(direction(restPoseT, name, next), direction(source.rest, name, next)));
    } else {
      // bout de chaîne (dernière phalange, orteils) : comme son parent ; bassin et tête : inchangés
      const parent = T.nodes[T.nodes[i].parent]?.name;
      align.set(name, NEXT[name] === null || !align.has(parent) ? new THREE.Quaternion() : align.get(parent).clone());
    }
  }
  const restQS = new Map(shared.map((name) => [name, source.rest.q(name).invert()]));
  const hipsRestS = source.rest.p('Hips');
  // les jambes n'ont pas la même longueur : le déplacement du bassin est mis à l'échelle
  const scale = hipsRestT.y / hipsRestS.y;

  const frames = Math.max(2, Math.round(source.duration * FPS) + 1);
  const times = [];
  const rot = new Map(shared.map((name) => [name, []]));
  const hipsPos = [];
  const prev = new Map();
  let origin = null;

  for (let f = 0; f < frames; f++) {
    const t = (source.duration * f) / (frames - 1);
    times.push(round(t));
    const poseS = source.at(t);
    // pose de la cible : même rotation dans le monde, à partir de la pose alignée
    const worldT = new Array(T.nodes.length);
    for (const i of T.order) {
      const n = T.nodes[i];
      const parentQ = n.parent < 0 ? new THREE.Quaternion() : worldT[n.parent];
      if (!shared.includes(n.name)) {
        worldT[i] = parentQ.clone().multiply(n.r);
        continue;
      }
      const delta = poseS.q(n.name).multiply(restQS.get(n.name));
      worldT[i] = delta.multiply(align.get(n.name)).multiply(rotationOf(restT[i]));
      const local = parentQ.clone().invert().multiply(worldT[i]).normalize();
      // même hémisphère que l'image précédente (sinon le fondu entre deux images fait un tour complet)
      const before = prev.get(n.name);
      if (before && before.dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
      prev.set(n.name, local);
      rot.get(n.name).push(round(local.x), round(local.y), round(local.z), round(local.w));
    }
    // bassin : même déplacement que la source par rapport à sa pose de livraison
    const move = poseS.p('Hips').sub(hipsRestS);
    if (source.recenter) {
      origin ??= new THREE.Vector3(move.x, 0, move.z);
      move.sub(origin);
    }
    const p = hipsRestT.clone().add(move.multiplyScalar(scale)).applyMatrix4(hipsParentInverse);
    hipsPos.push(round(p.x), round(p.y), round(p.z));

    // contrôle : on repose la cible avec les rotations calculées et on compare la direction de chaque os à la source
    const posed = new Map();
    for (const name of shared) posed.set(T.byName.get(name).i, { r: prev.get(name) });
    const poseT = targetPose(worldMatrices(T, posed));
    for (const name of shared) {
      const next = linked(name);
      if (!next) continue;
      const angle = direction(poseT, name, next).angleTo(direction(poseS, name, next));
      if (angle > worst.angle) worst = { angle, bone: name, clip: source.name };
    }
  }

  clips.push({
    name: source.name,
    // le lecteur d'animations reconnaît chaque animation à son identifiant : sans lui, elles se confondent
    uuid: THREE.MathUtils.generateUUID(),
    duration: round(source.duration),
    tracks: [
      { name: 'Hips.position', type: 'vector', times, values: hipsPos },
      ...shared.map((name) => ({ name: `${name}.quaternion`, type: 'quaternion', times, values: rot.get(name) })),
    ],
  });
  const ys = hipsPos.filter((_, k) => k % 3 === 1);
  console.log(`  ${source.name.padEnd(13)} ${String(frames).padStart(3)} images, ${source.duration.toFixed(2)} s, bassin ±${(((Math.max(...ys) - Math.min(...ys)) / 2) * 100).toFixed(1)} cm`);
}

const out = join(models, `${targetName}.anims.json`);
writeFileSync(out, JSON.stringify(clips));
const from = mixamoDir ? 'des fichiers Mixamo' : `de « ${sourceName} »`;
console.log(`${clips.length} animations ${from} reportées sur « ${targetName} » (${sharedCount} os) → ${out}`);
console.log(`Contrôle : écart maximal de direction ${THREE.MathUtils.radToDeg(worst.angle).toFixed(1)}° (${worst.bone || '—'}, ${worst.clip || '—'})`);
if (worst.angle > 0.05) {
  console.error('Écart trop grand : les animations reportées ne suivent pas la source.');
  process.exit(1);
}
