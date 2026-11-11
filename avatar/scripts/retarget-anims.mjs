// Reporte les animations d'un personnage du plateau (ex. Yves) sur un autre personnage au squelette Mixamo
// (ex. un avatar MetaPerson), même si leur pose de livraison diffère (bras à 48° contre bras à l'horizontale).
//
//   node scripts/retarget-anims.mjs yves perso
//     lit   public/models/yves.glb   (personnage qui a déjà ses animations)
//     lit   public/models/perso.glb  (personnage sans animations)
//     écrit public/models/perso.anims.json, que le plateau charge avec ?model=perso
//
// Méthode : pour chaque os et chaque image, on mesure de combien l'os de la source a tourné, dans le repère du monde,
// par rapport à sa pose de livraison, et on applique la même rotation à l'os de la cible. Avant cela, chaque os de la
// cible est aligné sur la direction de l'os de la source au repos : les deux personnages partent ainsi de la même pose.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const FPS = 30;
const models = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models');
const [sourceName, targetName] = process.argv.slice(2);
if (!sourceName || !targetName) {
  console.error('Usage : node scripts/retarget-anims.mjs <source> <cible>   (ex. yves perso)');
  process.exit(1);
}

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

// ── squelette : hiérarchie, pose de livraison, positions et orientations dans le monde ──
const bare = (name) => (name ?? '').replace(/^mixamorig[:_]?/, '');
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
  // parents avant enfants
  const order = [];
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
const rotationOf = (m) => {
  const q = new THREE.Quaternion();
  m.decompose(new THREE.Vector3(), q, new THREE.Vector3());
  return q;
};
const positionOf = (m) => new THREE.Vector3().setFromMatrixPosition(m);

const src = readGlb(join(models, `${sourceName}.glb`));
const dst = readGlb(join(models, `${targetName}.glb`));
const S = skeleton(src);
const T = skeleton(dst);
const restS = worldMatrices(S);
const restT = worldMatrices(T);

// os présents des deux côtés
const shared = [...T.byName.keys()].filter((name) => S.byName.has(name));
if (!shared.includes('Hips')) throw new Error('pas de bassin (Hips) commun aux deux squelettes');

// ── alignement des poses de livraison : l'os de la cible prend la direction de l'os de la source ──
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
const align = new Map();
const direction = (sk, rest, a, b) => positionOf(rest[sk.byName.get(b).i]).sub(positionOf(rest[sk.byName.get(a).i])).normalize();
for (const i of T.order) {
  const name = T.nodes[i].name;
  if (!shared.includes(name)) continue;
  const next = NEXT[name];
  if (next && S.byName.has(next) && T.byName.has(next)) {
    align.set(name, new THREE.Quaternion().setFromUnitVectors(direction(T, restT, name, next), direction(S, restS, name, next)));
  } else {
    // bout de chaîne (dernière phalange, orteils) : comme son parent ; bassin et tête : inchangés
    const parent = T.nodes[T.nodes[i].parent]?.name;
    align.set(name, next === null || !align.has(parent) ? new THREE.Quaternion() : align.get(parent).clone());
  }
}

// ── animations de la source ──
function sampler(glb, s) {
  const times = accessor(glb, s.input).values;
  const { values, size } = accessor(glb, s.output);
  const step = s.interpolation === 'STEP';
  if (s.interpolation === 'CUBICSPLINE') throw new Error('animation : interpolation CUBICSPLINE non lue');
  return (t) => {
    let k = 0;
    while (k < times.length - 1 && times[k + 1] <= t) k++;
    const next = Math.min(k + 1, times.length - 1);
    const u = step || next === k ? 0 : THREE.MathUtils.clamp((t - times[k]) / (times[next] - times[k]), 0, 1);
    if (size === 4) {
      const a = new THREE.Quaternion().fromArray(values, k * 4);
      return a.slerp(new THREE.Quaternion().fromArray(values, next * 4), u);
    }
    return new THREE.Vector3().fromArray(values, k * 3).lerp(new THREE.Vector3().fromArray(values, next * 3), u);
  };
}

const hipsS = S.byName.get('Hips');
const hipsT = T.byName.get('Hips');
const hipsRestS = positionOf(restS[hipsS.i]);
const hipsRestT = positionOf(restT[hipsT.i]);
// les jambes n'ont pas la même longueur : le déplacement du bassin est mis à l'échelle
const scale = hipsRestT.y / hipsRestS.y;
const hipsParentInverse = hipsT.parent < 0 ? new THREE.Matrix4() : restT[hipsT.parent].clone().invert();
const round = (v) => Math.round(v * 1e5) / 1e5;

const clips = [];
let worst = { angle: 0, bone: '', clip: '' };
for (const anim of src.json.animations ?? []) {
  const channels = anim.channels
    .filter((c) => c.target.path === 'rotation' || c.target.path === 'translation')
    .map((c) => ({ node: c.target.node, path: c.target.path, at: sampler(src, anim.samplers[c.sampler]) }));
  const inputs = anim.samplers.map((s) => src.json.accessors[s.input]);
  const start = Math.min(...inputs.map((a) => a.min[0]));
  const end = Math.max(...inputs.map((a) => a.max[0]));
  const frames = Math.max(2, Math.round((end - start) * FPS) + 1);
  const times = [];
  const rot = new Map(shared.map((name) => [name, []]));
  const hipsPos = [];
  const prev = new Map();

  for (let f = 0; f < frames; f++) {
    const t = start + ((end - start) * f) / (frames - 1);
    times.push(round(t));
    // pose de la source à cet instant
    const pose = new Map();
    for (const c of channels) {
      const p = pose.get(c.node) ?? {};
      p[c.path === 'rotation' ? 'r' : 't'] = c.at(t);
      pose.set(c.node, p);
    }
    const animS = worldMatrices(S, pose);
    // pose de la cible : même rotation dans le monde, à partir de la pose alignée
    const worldT = new Array(T.nodes.length);
    for (const i of T.order) {
      const n = T.nodes[i];
      const parentQ = n.parent < 0 ? new THREE.Quaternion() : worldT[n.parent];
      if (!shared.includes(n.name)) {
        worldT[i] = parentQ.clone().multiply(n.r);
        continue;
      }
      const s = S.byName.get(n.name);
      const delta = rotationOf(animS[s.i]).multiply(rotationOf(restS[s.i]).invert());
      worldT[i] = delta.multiply(align.get(n.name)).multiply(rotationOf(restT[i]));
      const local = parentQ.clone().invert().multiply(worldT[i]).normalize();
      // même hémisphère que l'image précédente (sinon le fondu entre deux images fait un tour complet)
      const before = prev.get(n.name);
      if (before && before.dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
      prev.set(n.name, local);
      rot.get(n.name).push(round(local.x), round(local.y), round(local.z), round(local.w));
    }
    const move = positionOf(animS[hipsS.i]).sub(hipsRestS).multiplyScalar(scale);
    const p = hipsRestT.clone().add(move).applyMatrix4(hipsParentInverse);
    hipsPos.push(round(p.x), round(p.y), round(p.z));

    // contrôle : on repose la cible avec les rotations calculées et on compare la direction de chaque os à la source
    const posed = new Map();
    for (const name of shared) posed.set(T.byName.get(name).i, { r: prev.get(name) });
    const animT = worldMatrices(T, posed);
    for (const name of shared) {
      const next = NEXT[name];
      if (!next || !S.byName.has(next) || !T.byName.has(next)) continue;
      const angle = direction(T, animT, name, next).angleTo(direction(S, animS, name, next));
      if (angle > worst.angle) worst = { angle, bone: name, clip: anim.name };
    }
  }

  clips.push({
    name: anim.name,
    // le lecteur d'animations reconnaît chaque animation à son identifiant : sans lui, elles se confondent
    uuid: THREE.MathUtils.generateUUID(),
    duration: round(end),
    tracks: [
      { name: 'Hips.position', type: 'vector', times, values: hipsPos },
      ...shared.map((name) => ({ name: `${name}.quaternion`, type: 'quaternion', times, values: rot.get(name) })),
    ],
  });
  console.log(`  ${anim.name.padEnd(13)} ${frames} images, ${end.toFixed(2)} s`);
}

const out = join(models, `${targetName}.anims.json`);
writeFileSync(out, JSON.stringify(clips));
console.log(`${clips.length} animations de « ${sourceName} » reportées sur « ${targetName} » (${shared.length} os) → ${out}`);
console.log(`Contrôle : écart maximal de direction ${THREE.MathUtils.radToDeg(worst.angle).toFixed(1)}° (${worst.bone || '—'}, ${worst.clip || '—'})`);
if (worst.angle > 0.05) {
  console.error('Écart trop grand : les animations reportées ne suivent pas la source.');
  process.exit(1);
}
