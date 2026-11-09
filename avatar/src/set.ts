import * as THREE from 'three';

// Le plateau télé du Défi des Champions, en 3D : sol brillant bleu nuit, anneau et arche dorés,
// colonnes de lumières, projecteurs qui balaient la scène. Noir, bleu et or, l'identité de Zembo.

const GOLD = new THREE.Color('#F3D27A');
const BLUE = new THREE.Color('#5A78FF');

function ledTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#05061a';
  g.fillRect(0, 0, 64, 256);
  for (let y = 4; y < 256; y += 9)
    for (let x = 4; x < 64; x += 9) {
      const gold = Math.random() < 0.18;
      g.fillStyle = gold ? 'rgba(243,210,122,0.95)' : `rgba(110,140,255,${0.35 + Math.random() * 0.6})`;
      g.beginPath();
      g.arc(x, y, 2.4, 0, Math.PI * 2);
      g.fill();
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** l'écran géant du fond, avec le titre de l'émission */
function titleTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 400;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, 400);
  bg.addColorStop(0, '#0b1260');
  bg.addColorStop(1, '#050722');
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, 400);
  g.strokeStyle = '#F3D27A';
  g.lineWidth = 10;
  g.strokeRect(14, 14, 996, 372);
  g.textAlign = 'center';
  g.fillStyle = '#ffffff';
  g.font = 'italic 800 64px -apple-system, system-ui, sans-serif';
  g.fillText('Le Défi des', 512, 130);
  const gold = g.createLinearGradient(0, 160, 0, 320);
  gold.addColorStop(0, '#FFF1B8');
  gold.addColorStop(0.5, '#F3D27A');
  gold.addColorStop(1, '#B8862B');
  g.fillStyle = gold;
  g.font = 'italic 900 150px -apple-system, system-ui, sans-serif';
  g.fillText('Champions', 512, 290);
  g.fillStyle = '#F3D27A';
  g.font = '700 34px -apple-system, system-ui, sans-serif';
  g.fillText('★  ZEMBO  ★', 512, 355);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** dégradé du mur du fond, avec de fines bandes de lumière */
function wallTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#04051a');
  bg.addColorStop(0.55, '#16207a');
  bg.addColorStop(1, '#0a0f40');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 256);
  for (let x = 0; x < 512; x += 32) {
    g.fillStyle = x % 96 === 0 ? 'rgba(243,210,122,0.22)' : 'rgba(120,150,255,0.18)';
    g.fillRect(x, 0, 3, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
}

export function buildSet(scene: THREE.Scene) {
  scene.background = new THREE.Color('#05061a');
  scene.fog = new THREE.Fog('#05061a', 14, 30);

  // lumières générales
  scene.add(new THREE.HemisphereLight('#a8b8ff', '#1a1f5a', 1.4));
  const key = new THREE.DirectionalLight('#fff4dc', 2.2);
  key.position.set(2.5, 6, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#7f9cff', 1.6);
  rim.position.set(-4, 4, -5);
  scene.add(rim);

  // sol
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(9, 96),
    new THREE.MeshStandardMaterial({ color: '#18207a', metalness: 0.55, roughness: 0.3 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // anneaux dorés au sol
  for (const [r, w] of [
    [2.2, 0.05],
    [3.6, 0.035],
  ] as const) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - w, r + w, 128), new THREE.MeshBasicMaterial({ color: GOLD }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.005;
    scene.add(ring);
  }

  // fond : grand mur courbe
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(11, 11, 12, 64, 1, true, Math.PI * 0.75, Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ map: wallTexture(), side: THREE.BackSide }),
  );
  wall.position.set(0, 6, 0);
  scene.add(wall);

  // écran géant avec le titre de l'émission
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.8), new THREE.MeshBasicMaterial({ map: titleTexture() }));
  screen.position.set(0, 5.2, -3.9);
  scene.add(screen);

  // arche dorée derrière l'animateur
  const arch = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.07, 16, 120, Math.PI), new THREE.MeshBasicMaterial({ color: GOLD }));
  arch.position.set(0, 0, -3.2);
  scene.add(arch);
  const arch2 = new THREE.Mesh(new THREE.TorusGeometry(4.3, 0.035, 12, 120, Math.PI), new THREE.MeshBasicMaterial({ color: BLUE }));
  arch2.position.set(0, 0, -3.6);
  scene.add(arch2);

  // colonnes de lumières (LED) de chaque côté
  const led = ledTexture();
  const leds: THREE.Mesh[] = [];
  for (const x of [-3.6, -2.4, 2.4, 3.6]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.2, 0.12), new THREE.MeshBasicMaterial({ map: led, transparent: true }));
    col.position.set(x, 2.1, -3.0 - Math.abs(x) * 0.15);
    col.rotation.y = -x * 0.08;
    scene.add(col);
    leds.push(col);
  }

  // rampe d'ampoules en haut
  const bulbs = new THREE.Group();
  for (let i = 0; i < 11; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 12), new THREE.MeshBasicMaterial({ color: i % 3 === 1 ? BLUE : GOLD }));
    b.position.set(-3.5 + i * 0.7, 4.9, -2.8);
    bulbs.add(b);
  }
  scene.add(bulbs);

  // projecteurs visibles (cônes de lumière) qui balaient la scène
  const beams: THREE.Mesh[] = [];
  for (const [x, color] of [
    [-2.6, GOLD],
    [0, BLUE],
    [2.6, GOLD],
  ] as const) {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(1.4, 7, 32, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    cone.position.set(x, 3.6, -1);
    scene.add(cone);
    beams.push(cone);
  }
  // projecteur sur l'animateur
  const spot = new THREE.SpotLight('#fff2cf', 40, 16, Math.PI / 7, 0.5, 1.4);
  spot.position.set(0, 7.5, 3);
  spot.castShadow = true;
  scene.add(spot);
  scene.add(spot.target);

  let t = 0;
  return {
    spot,
    /** animations du décor, à chaque image */
    update(dt: number, flash: number) {
      t += dt;
      beams.forEach((b, i) => {
        b.rotation.z = Math.sin(t * 0.45 + i * 1.7) * 0.32;
        (b.material as THREE.MeshBasicMaterial).opacity = 0.06 + 0.03 * Math.sin(t * 1.3 + i) + flash * 0.12;
      });
      bulbs.children.forEach((b, i) => b.scale.setScalar(0.85 + 0.3 * Math.abs(Math.sin(t * 2 + i))));
      led.offset.y = (t * 0.05) % 1;
      leds.forEach((l, i) => ((l.material as THREE.MeshBasicMaterial).opacity = 0.75 + 0.25 * Math.sin(t * 1.6 + i)));
      arch.scale.setScalar(1 + flash * 0.04);
    },
  };
}
