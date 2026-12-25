// The Christmas theme (owner request 59): on for everybody from the day after Thanksgiving, gone by itself on January 1. js/theme.js puts data-xmas on
// <html> before the page draws and the colors are in style.css; this file adds the 3D part (snow, a tree, presents) and the menu switch.
import * as THREE from 'three';
import { store } from '../main.js';

const root = document.documentElement;
export const xmasSeason = () => window.peegXmas();
export const xmasOn = () => 'xmas' in root.dataset;

const still = matchMedia('(prefers-reduced-motion: reduce)');
let viewer = null;

export function startXmas(v) {
  viewer = v;
  apply();
  // a tab left open over New Year's
  setInterval(apply, 60000);
  document.addEventListener('visibilitychange', apply);
}
export function toggleXmas() {
  store.set('xmas', !xmasOn());
  apply();
}
function apply() {
  const on = xmasSeason() && store.get('xmas', true) !== false;
  if (on !== xmasOn()) { if (on) root.dataset.xmas = '1'; else delete root.dataset.xmas; }
  if (viewer && on !== !!viewer.decor) viewer.setDecor(on ? scene() : null);
}

// ---------------------------------------------------------------- 3D: { group, tick(dt, viewer) } for Viewer.setDecor
const TREE = new THREE.Vector3(-5, 0, -1.05);   // off the car's left rear corner (clear of the longest one), behind it in the usual view
const FLAKES = 420, BOX = 13, TOP = 5.5;

function dot(size, stops) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d'), r = size / 2, f = g.createRadialGradient(r, r, 0, r, r, r);
  stops.forEach(([at, a]) => f.addColorStop(at, `rgba(255,255,255,${a})`));
  g.fillStyle = f; g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

function scene() {
  const group = new THREE.Group();
  const flat = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...extra });
  const add = (to, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; to.add(m); return m; };

  // snow on the ground, fading out at the edge; just under the floor, so the grid and the car's shadow still show on it
  const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 48),
    new THREE.MeshBasicMaterial({ color: '#e8eff5', map: dot(256, [[0, 0.88], [0.5, 0.72], [1, 0]]), transparent: true, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.004;
  ground.renderOrder = -1;
  group.add(ground);

  // the tree
  const tree = new THREE.Group();
  tree.position.copy(TREE);
  add(tree, new THREE.CylinderGeometry(0.1, 0.13, 0.35, 7), flat('#5b3d25'), 0, 0.17, 0);
  const green = flat('#1f6b3e'), snow = flat('#eef4f8');
  [[0.95, 0.95, 0.75], [0.74, 0.85, 1.3], [0.5, 0.75, 1.82]].forEach(([r, h, y], i) => {
    add(tree, new THREE.ConeGeometry(r, h, 9), green, 0, y, 0).rotation.y = i * 0.35;
    add(tree, new THREE.ConeGeometry(r * 0.42, h * 0.42, 9), snow, 0, y + h * 0.3, 0).rotation.y = i * 0.35;
  });
  const star = add(tree, new THREE.OctahedronGeometry(0.13), flat('#ffcd05', { emissive: '#ffb000', emissiveIntensity: 0.9 }), 0, 2.3, 0);
  const bulbs = [];
  ['#e5484d', '#ffcd05', '#4a9df0'].forEach((c, i) => {
    const mat = flat(c, { emissive: c, emissiveIntensity: 0.8 });
    bulbs.push(mat);
    [[0.84, 0.44], [0.64, 1.02], [0.42, 1.6]].forEach(([r, y], k) => {
      for (let n = 0; n < 3; n++) {
        const a = (n * 3 + i) / 9 * Math.PI * 2 + k * 0.4;
        add(tree, new THREE.IcosahedronGeometry(0.055, 0), mat, Math.cos(a) * r, y, Math.sin(a) * r);
      }
    });
  });

  // presents under it
  const gift = (x, z, w, h, turn, color, ribbon) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = turn;
    add(g, new THREE.BoxGeometry(w, h, w), flat(color), 0, h / 2, 0);
    const r = flat(ribbon);
    add(g, new THREE.BoxGeometry(w * 1.02, h * 1.02, w * 0.18), r, 0, h / 2, 0);
    add(g, new THREE.BoxGeometry(w * 0.18, h * 1.02, w * 1.02), r, 0, h / 2, 0);
    add(g, new THREE.OctahedronGeometry(w * 0.15), r, 0, h + w * 0.08, 0);
    tree.add(g);
  };
  gift(0.3, 1.08, 0.36, 0.3, 0.4, '#b3252d', '#ffcd05');
  gift(-0.18, 1.14, 0.28, 0.4, -0.3, '#8a12cf', '#eef4f8');
  gift(-0.62, 0.95, 0.26, 0.2, 0.9, '#3f8f12', '#eef4f8');
  group.add(tree);

  // falling snow
  const pos = new Float32Array(FLAKES * 3), speed = new Float32Array(FLAKES);
  for (let i = 0; i < FLAKES; i++) {
    pos[i * 3] = (Math.random() - 0.5) * BOX; pos[i * 3 + 1] = Math.random() * TOP; pos[i * 3 + 2] = (Math.random() - 0.5) * BOX;
    speed[i] = 0.35 + Math.random() * 0.45;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const flakes = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffffff', size: 0.055, map: dot(32, [[0, 1], [0.5, 0.9], [1, 0]]), transparent: true, opacity: 0.9, depthWrite: false }));
  flakes.frustumCulled = false;
  group.add(flakes);

  let time = 0, size = 1;
  const toTree = new THREE.Vector3(), toCar = new THREE.Vector3();
  return {
    group,
    tick(dt, v) {
      const cam = v.camera.position;
      ground.visible = cam.y > 0;                                       // from underneath it would cover the car
      flakes.visible = !still.matches;
      // the tree gets out of the way when it would stand between you and the car, or when one part is isolated
      toTree.copy(TREE).setY(1).sub(cam); toCar.copy(v.controls.target).sub(cam);
      const hide = v.isolated || cam.y < 0 || (toTree.length() < toCar.length() + 0.6 && toTree.angleTo(toCar) < 0.55);
      size += ((hide ? 0 : 1) - size) * Math.min(1, dt * 7);
      tree.visible = size > 0.02;
      tree.scale.setScalar(Math.max(size, 0.02));
      if (still.matches) return;
      time += dt;
      star.rotation.y = time * 0.8;
      bulbs.forEach((m, i) => { m.emissiveIntensity = 0.55 + 0.45 * Math.sin(time * 2.2 + i * 2.1); });
      for (let i = 0; i < FLAKES; i++) {
        const k = i * 3;
        pos[k] += Math.sin(time * 0.7 + i) * 0.12 * dt;
        pos[k + 1] -= speed[i] * dt;
        if (pos[k + 1] < 0) { pos[k + 1] = TOP; pos[k] = (Math.random() - 0.5) * BOX; }
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
