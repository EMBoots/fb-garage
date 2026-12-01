// Procedural low-poly 1994 Cadillac Fleetwood.
// Axes: +x = front of car, +y = up, +z = passenger (right) side, -z = driver side. Units ~ meters.
import * as THREE from 'three';
import { LAYER_BY_ID, PART_BY_ID } from './parts.js';

const PAINT = '#6d1a2a';      // dark cabernet
const CHROME = '#dfe3e8';
const BLACK = '#1d1f24';
const RUBBER = '#18191c';

// shared edge materials: viewer swaps them for hover / selection outlines (CAD style)
export const EDGE = {
  normal: new THREE.LineBasicMaterial({ color: '#000', transparent: true, opacity: 0.3 }),
  hover: new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75 }),
  sel: new THREE.LineBasicMaterial({ color: '#ffa033' }),
};

// model templates available for cars (a car's "template" field)
export const TEMPLATES = { fleetwood94: 'Full-size RWD sedan (1993-96 Fleetwood)' };

const WB_F = 1.52, WB_R = -1.57, TRACK = 0.80, WR = 0.36;

export function buildCar(car = {}) {
  const root = new THREE.Group();
  const meshesByPart = {};
  const layerGroups = {};

  const matCache = new Map();
  function material(color, opts = {}) {
    const m = new THREE.MeshStandardMaterial({
      color, flatShading: true, roughness: opts.rough ?? 0.55, metalness: opts.metal ?? 0.1,
      transparent: !!opts.transparent, opacity: opts.opacity ?? 1, side: opts.side ?? THREE.FrontSide,
      emissive: opts.emissive ?? '#000000', emissiveIntensity: opts.emissiveIntensity ?? 0,
    });
    return m;
  }

  function layerGroup(id) {
    if (!layerGroups[id]) {
      const g = new THREE.Group();
      g.name = 'layer:' + id;
      layerGroups[id] = g;
      root.add(g);
    }
    return layerGroups[id];
  }

  /** register a mesh for a part */
  function add(partId, geom, opts = {}) {
    const part = PART_BY_ID[partId];
    if (!part) throw new Error('unknown part ' + partId);
    const color = opts.color ?? LAYER_BY_ID[part.layer].color;
    const mat = material(color, opts);
    const mesh = new THREE.Mesh(geom, mat);
    if (opts.pos) mesh.position.set(...opts.pos);
    if (opts.rot) mesh.rotation.set(...opts.rot);
    if (opts.scale) mesh.scale.set(...opts.scale);
    mesh.castShadow = opts.shadow !== false;
    mesh.receiveShadow = true;
    mesh.userData.partId = partId;
    mesh.userData.baseColor = new THREE.Color(color);
    mesh.userData.baseOpacity = opts.opacity ?? 1;
    mesh.userData.glass = !!opts.glassy;
    mesh.userData.paint = opts.paintRole || null;
    if (opts.edges !== false) {
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geom, 28), EDGE.normal);
      e.raycast = () => {};
      e.userData.isEdge = true;
      mesh.add(e);
    }
    layerGroup(part.layer).add(mesh);
    (meshesByPart[partId] ||= []).push(mesh);
    mesh.userData.basePos = mesh.position.clone();
    return mesh;
  }
  const both = (fn) => { fn(1); fn(-1); };

  // ---------- geometry helpers
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cylX = (r, len, seg = 12, r2) => { const g = new THREE.CylinderGeometry(r2 ?? r, r, len, seg); g.rotateZ(Math.PI / 2); return g; };
  const cylY = (r, len, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg);
  const cylZ = (r, len, seg = 12) => { const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateX(Math.PI / 2); return g; };
  const tube = (pts, r = 0.02, seg = 6, closed = false) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), closed), Math.max(12, pts.length * 10), r, seg, closed);
  const v = (x, y, z) => new THREE.Vector3(x, y, z);

  /** a flat slab between two (x,y) points spanning width w in z, centered at zc */
  function slab(x1, y1, x2, y2, w, t = 0.04, zc = 0) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const g = box(len, t, w);
    g.rotateZ(Math.atan2(y2 - y1, x2 - x1));
    g.translate((x1 + x2) / 2, (y1 + y2) / 2, zc);
    return g;
  }
  /** beam between two 3d points */
  function beam(a, b, w = 0.08, h = 0.1) {
    const A = v(...a), B = v(...b);
    const len = A.distanceTo(B);
    const g = box(len, h, w);
    const m = new THREE.Matrix4().lookAt(A, B, v(0, 1, 0));
    g.rotateY(-Math.PI / 2);
    g.applyMatrix4(m);
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    return g;
  }
  /** side panel from a 2d outline (x,y) extruded in z. side=+1 right, -1 left */
  function sidePanel(shape, zInner, t, side) {
    const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
    g.translate(0, 0, side > 0 ? zInner : -zInner - t);
    return g;
  }
  function panelShape(x0, x1, yb, yt0, yt1, arch) {
    const s = new THREE.Shape();
    s.moveTo(x0, yb);
    if (arch) {
      const { cx, cy, r } = arch;
      const dy = yb - cy, dx = Math.sqrt(r * r - dy * dy);
      const a = Math.atan2(dy, dx);
      s.lineTo(cx - dx, yb);
      s.absarc(cx, cy, r, Math.PI - a, a, true);
    }
    s.lineTo(x1, yb);
    s.lineTo(x1, yt1);
    s.lineTo(x0, yt0);
    s.closePath();
    return s;
  }
  function polyShape(pts) {
    const s = new THREE.Shape();
    s.moveTo(...pts[0]);
    pts.slice(1).forEach(p => s.lineTo(...p));
    s.closePath();
    return s;
  }
  function helix(cx, cz, y0, y1, r, turns = 5, tr = 0.012) {
    const pts = [];
    const n = turns * 12;
    for (let i = 0; i <= n; i++) {
      const a = (i / 12) * Math.PI * 2;
      pts.push(v(cx + Math.cos(a) * r, y0 + (y1 - y0) * (i / n), cz + Math.sin(a) * r));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, tr, 5, false);
  }

  const ARCH_F = { cx: WB_F, cy: WR, r: 0.45 };
  const ARCH_R = { cx: WB_R, cy: WR, r: 0.45 };
  const ZB = 0.93, TB = 0.06; // body side inner z & thickness
  const paint = { color: car.paint?.body || PAINT, metal: 0.35, rough: 0.35, paintRole: 'body' };

  // ================= BODY =================
  add('hood', slab(0.97, 0.935, 2.6, 0.875, 1.74, 0.045), paint);
  add('hood', slab(2.56, 0.88, 2.64, 0.86, 1.74, 0.03), { ...paint, edges: false });
  both(s => {
    add('front-fenders', sidePanel(panelShape(0.97, 2.64, 0.3, 0.935, 0.875, ARCH_F), ZB, TB, s), paint);
    add('front-fenders', slab(0.97, 0.935, 2.64, 0.875, 0.12, 0.04, s * 0.93), paint);
    add('front-doors', sidePanel(panelShape(-0.12, 0.96, 0.28, 0.945, 0.94), ZB + 0.005, TB, s), paint);
    add('rear-doors', sidePanel(panelShape(-1.26, -0.13, 0.28, 0.95, 0.945), ZB + 0.005, TB, s), paint);
    add('rear-quarters', sidePanel(panelShape(-2.88, -1.27, 0.3, 0.955, 0.95, ARCH_R), ZB, TB, s), paint);
    add('rear-quarters', slab(-2.88, 0.955, -1.27, 0.955, 0.12, 0.04, s * 0.93), paint);
    // rear wheel skirt (fills the rear wheel opening)
    const sk = new THREE.Shape();
    const r = ARCH_R.r - 0.005, dy = 0.3 - ARCH_R.cy, dx = Math.sqrt(r * r - dy * dy), a = Math.atan2(dy, dx);
    sk.moveTo(ARCH_R.cx - dx, 0.3);
    sk.absarc(ARCH_R.cx, ARCH_R.cy, r, Math.PI - a, a, true);
    sk.closePath();
    add('fender-skirts', sidePanel(sk, ZB + 0.01, 0.05, s), paint);
    // chrome body side molding
    add('front-doors', box(1.06, 0.035, 0.02).translate(0.42, 0.56, s * (ZB + TB + 0.012)), { color: CHROME, metal: 0.9, rough: 0.2, edges: false });
    add('rear-doors', box(1.11, 0.035, 0.02).translate(-0.69, 0.56, s * (ZB + TB + 0.012)), { color: CHROME, metal: 0.9, rough: 0.2, edges: false });
    // pillars
    add('roof', slab(0.93, 0.955, 0.24, 1.395, 0.07, 0.06, s * 0.88), paint);              // A pillar
    add('roof', box(0.07, 0.45, 0.05).translate(-0.135, 1.17, s * 0.9), paint);          // B pillar
    add('roof', sidePanel(polyShape([[-0.98, 0.95], [-1.58, 0.96], [-1.06, 1.405], [-0.98, 1.405]]), 0.86, 0.06, s), paint); // C pillar
  });
  add('roof', slab(0.24, 1.405, -1.06, 1.405, 1.82, 0.05), paint);
  // vinyl padded landau look on rear roof
  add('roof', slab(-0.6, 1.432, -1.06, 1.432, 1.78, 0.012), { color: car.paint?.roof || '#2b1418', rough: 0.9, edges: false, paintRole: 'roof' });
  add('trunk-lid', slab(-1.58, 0.975, -2.86, 0.955, 1.74, 0.045), paint);
  add('trunk-lid', slab(-2.86, 0.955, -2.9, 0.7, 1.74, 0.04), paint); // rear panel
  add('front-bumper', box(0.2, 0.2, 2.0).translate(2.72, 0.42, 0), { color: CHROME, metal: 0.9, rough: 0.2 });
  add('front-bumper', box(0.04, 0.05, 2.0).translate(2.83, 0.43, 0), { color: RUBBER, edges: false });
  add('rear-bumper', box(0.2, 0.22, 2.0).translate(-2.94, 0.42, 0), { color: CHROME, metal: 0.9, rough: 0.2 });
  add('rear-bumper', box(0.04, 0.05, 2.0).translate(-3.05, 0.44, 0), { color: RUBBER, edges: false });
  add('front-bumper', box(0.06, 0.12, 1.9).translate(2.62, 0.30, 0), { color: BLACK, edges: false }); // valance
  // cowl & wipers
  add('cowl-wipers', slab(0.93, 0.95, 1.0, 0.94, 1.74, 0.03), { color: BLACK });
  both(s => add('cowl-wipers', slab(0.9, 0.99, 0.6, 1.17, 0.025, 0.015, s * 0.32 - 0.1), { color: BLACK, edges: false }));

  // ================= GLASS =================
  const glass = { color: '#9cc9e6', transparent: true, opacity: 0.35, metal: 0.4, rough: 0.05, glassy: true, edges: false, side: THREE.DoubleSide, shadow: false };
  add('windshield', slab(0.93, 0.96, 0.24, 1.395, 1.66, 0.012), glass);
  add('rear-glass', slab(-1.06, 1.395, -1.58, 0.975, 1.62, 0.012), glass);
  both(s => {
    add('side-glass', sidePanel(polyShape([[0.9, 0.955], [-0.1, 0.955], [-0.1, 1.38], [0.25, 1.38]]), 0.895, 0.012, s), glass);
    add('side-glass', sidePanel(polyShape([[-0.17, 0.955], [-0.97, 0.955], [-0.97, 1.38], [-0.17, 1.38]]), 0.895, 0.012, s), glass);
  });

  // ================= LIGHTS & TRIM =================
  add('grille', box(0.05, 0.3, 0.64).translate(2.645, 0.70, 0), { color: CHROME, metal: 0.9, rough: 0.2 });
  for (let i = -4; i <= 4; i++) add('grille', box(0.03, 0.26, 0.018).translate(2.672, 0.70, i * 0.065), { color: '#9aa1a9', metal: 0.9, edges: false });
  add('grille', new THREE.ConeGeometry(0.025, 0.08, 6).translate(2.5, 0.925, 0), { color: CHROME, metal: 0.9 });
  both(s => {
    add('headlamps', box(0.05, 0.16, 0.42).translate(2.64, 0.72, s * 0.57), { color: '#fff7d6', emissive: '#fff2b0', emissiveIntensity: 0.25 });
    add('headlamps', box(0.34, 0.14, 0.03).translate(2.47, 0.72, s * 0.985), { color: '#ffb347', emissive: '#ff9500', emissiveIntensity: 0.2 });
    add('taillamps', box(0.05, 0.46, 0.16).translate(-2.885, 0.70, s * 0.9), { color: '#c1121f', emissive: '#a4161a', emissiveIntensity: 0.35 });
    add('taillamps', box(0.03, 0.08, 0.6).translate(-2.91, 0.88, s * 0.42), { color: '#c1121f', emissive: '#a4161a', emissiveIntensity: 0.25 });
    add('mirrors', box(0.13, 0.08, 0.14).translate(0.8, 1.02, s * 1.03), { color: CHROME, metal: 0.9, rough: 0.2 });
    add('mirrors', box(0.06, 0.03, 0.08).translate(0.82, 0.97, s * 0.97), { color: BLACK, edges: false });
  });

  // ================= INTERIOR =================
  add('floor', box(3.3, 0.03, 1.84).translate(-0.62, 0.31, 0), { color: '#5b4636', rough: 0.95, edges: false });
  add('floor', box(0.03, 0.5, 1.74).translate(1.0, 0.6, 0), { color: '#3c3f45' }); // firewall
  add('dashboard', box(0.36, 0.26, 1.72).translate(0.74, 0.80, 0), { color: '#4a3b30' });
  add('dashboard', box(0.04, 0.13, 0.46).translate(0.55, 0.88, -0.42), { color: '#111', emissive: '#4cc9f0', emissiveIntensity: 0.15 });
  add('hvac-controls', box(0.04, 0.14, 0.26).translate(0.56, 0.78, 0.02), { color: '#222', emissive: '#06d6a0', emissiveIntensity: 0.15 });
  add('steering-wheel', new THREE.TorusGeometry(0.19, 0.02, 6, 18).rotateY(Math.PI / 2).rotateZ(0.45).translate(0.43, 0.9, -0.42), { color: '#3b2a22', edges: false });
  add('steering-wheel', tube([[0.45, 0.89, -0.42], [0.7, 0.75, -0.42], [0.98, 0.62, -0.42]], 0.03), { color: '#2a2a2a', edges: false });
  add('airbag', cylX(0.075, 0.05, 10).rotateZ(0.45).translate(0.44, 0.9, -0.42), { color: '#7a5c4a', edges: false });
  add('airbag', box(0.06, 0.08, 0.3).translate(0.58, 0.94, 0.42), { color: '#6b5242' });
  add('front-seat', box(0.56, 0.12, 1.62).translate(-0.05, 0.5, 0), { color: car.paint?.interior || '#8a6e57', paintRole: 'interior' });
  add('front-seat', box(0.12, 0.52, 1.62).rotateZ(0.16).translate(-0.34, 0.82, 0), { color: car.paint?.interior || '#8a6e57', paintRole: 'interior' });
  add('front-seat', box(0.3, 0.06, 0.3).translate(-0.05, 0.4, -0.45), { color: '#333', edges: false }); // power seat motor
  add('rear-seat', box(0.56, 0.12, 1.66).translate(-1.03, 0.5, 0), { color: car.paint?.interior || '#8a6e57', paintRole: 'interior' });
  add('rear-seat', box(0.12, 0.5, 1.66).rotateZ(0.2).translate(-1.32, 0.82, 0), { color: car.paint?.interior || '#8a6e57', paintRole: 'interior' });
  add('pedals', box(0.03, 0.08, 0.1).rotateZ(0.4).translate(0.84, 0.45, -0.48), { color: '#333' });
  add('pedals', box(0.03, 0.12, 0.06).rotateZ(0.4).translate(0.86, 0.43, -0.3), { color: '#333' });

  // ================= ENGINE (LT1) =================
  const iron = { color: '#7d8590' }, alum = { color: '#aeb6bf', metal: 0.5 };
  add('engine-block', box(0.76, 0.28, 0.5).translate(1.58, 0.5, 0), iron);
  both(s => add('engine-block', box(0.1, 0.08, 0.08).translate(1.6, 0.38, s * 0.34), { color: BLACK })); // mounts
  both(s => {
    add('cylinder-heads', box(0.76, 0.13, 0.22).rotateX(s * -0.75).translate(1.58, 0.69, s * 0.25), alum);
    add('valve-covers', box(0.72, 0.06, 0.15).rotateX(s * -0.75).translate(1.58, 0.75, s * 0.33), { color: '#2b2d42', metal: 0.4 });
    for (let i = 0; i < 4; i++) {
      add('spark-plugs', cylY(0.016, 0.1, 6).rotateX(s * 1.1).translate(1.3 + i * 0.18, 0.6, s * 0.43), { color: '#e63946', edges: false });
    }
    add('spark-plugs', tube([[1.3, 0.62, s * 0.45], [1.55, 0.68, s * 0.47], [1.86, 0.62, s * 0.45], [2.0, 0.5, s * 0.1]], 0.008, 5), { color: '#e63946', edges: false });
  });
  add('intake-manifold', box(0.7, 0.12, 0.3).translate(1.58, 0.79, 0), alum);
  add('intake-manifold', box(0.5, 0.06, 0.2).translate(1.62, 0.87, 0), alum);
  add('oil-system', box(0.62, 0.1, 0.42).translate(1.6, 0.31, 0), { color: '#30343b' });
  add('oil-system', cylY(0.05, 0.12, 10).translate(1.32, 0.31, -0.3), { color: '#1d4ed8', edges: false });
  add('optispark', cylX(0.07, 0.08, 10).translate(1.98, 0.46, 0), { color: '#1d1d1d' });
  add('harmonic-balancer', cylX(0.1, 0.06, 14).translate(2.05, 0.34, 0), { color: '#555b63' });
  add('ignition-coil', box(0.08, 0.08, 0.08).translate(1.95, 0.84, -0.2), { color: '#111' });
  add('ignition-coil', box(0.1, 0.03, 0.08).translate(1.95, 0.79, -0.2), { color: '#333', edges: false });
  // belt loop around pulleys (x = 2.09 plane)
  add('serpentine-belt', tube([[2.1, 0.23, 0], [2.1, 0.38, 0.48], [2.1, 0.82, 0.36], [2.1, 0.68, 0.0], [2.1, 0.79, -0.36], [2.1, 0.62, -0.42], [2.1, 0.3, -0.12]], 0.014, 5, true), { color: '#111', edges: false });

  // ================= COOLING & HVAC =================
  add('radiator', box(0.06, 0.48, 1.4).translate(2.4, 0.6, 0), { color: '#2f4858' });
  add('radiator', box(0.07, 0.06, 1.42).translate(2.4, 0.86, 0), { color: '#222' });
  add('ac-condenser', box(0.03, 0.44, 1.36).translate(2.47, 0.6, 0), { color: '#495057' });
  both(s => {
    add('cooling-fans', cylX(0.2, 0.06, 16).translate(2.32, 0.6, s * 0.33), { color: '#222' });
    add('cooling-fans', cylX(0.04, 0.08, 8).translate(2.29, 0.6, s * 0.33), { color: '#555', edges: false });
  });
  add('water-pump', cylX(0.09, 0.1, 12).translate(2.03, 0.58, 0), alum);
  add('thermostat', cylY(0.04, 0.06, 8).translate(2.03, 0.69, 0), alum);
  add('radiator-hoses', tube([[2.03, 0.7, 0.02], [2.15, 0.8, 0.25], [2.37, 0.82, 0.5]], 0.028), { color: '#111', edges: false });
  add('radiator-hoses', tube([[2.03, 0.5, 0.06], [2.2, 0.38, -0.3], [2.37, 0.4, -0.55]], 0.028), { color: '#111', edges: false });
  add('radiator-hoses', tube([[1.95, 0.6, 0.2], [1.5, 0.72, 0.55], [1.02, 0.66, 0.5]], 0.018), { color: '#111', edges: false });
  add('coolant-reservoir', box(0.2, 0.16, 0.12).translate(1.75, 0.74, 0.8), { color: '#f1f1e6', transparent: true, opacity: 0.85 });
  add('ac-compressor', cylX(0.09, 0.2, 12).translate(1.97, 0.45, 0.38), { color: '#adb5bd', metal: 0.5 });
  add('ac-accumulator', cylY(0.05, 0.2, 10).translate(1.08, 0.72, 0.55), { color: '#5e6472' });
  add('heater-core', box(0.2, 0.18, 0.32).translate(0.82, 0.62, 0.38), { color: '#4cc9f0' });
  add('blower-motor', cylZ(0.08, 0.12, 12).translate(1.07, 0.62, 0.66), { color: '#3a506b' });

  // ================= FUEL & AIR =================
  add('throttle-body', cylX(0.07, 0.12, 12).translate(2.0, 0.81, 0), alum);
  add('air-cleaner', box(0.32, 0.16, 0.3).translate(2.22, 0.76, 0.6), { color: '#222' });
  add('air-cleaner', tube([[2.08, 0.81, 0.04], [2.2, 0.84, 0.18], [2.2, 0.8, 0.44]], 0.06, 8), { color: '#2b2b2b', edges: false });
  add('maf', cylZ(0.065, 0.08, 10).translate(2.2, 0.82, 0.32), { color: '#6c757d' });
  both(s => {
    add('fuel-injectors', cylX(0.012, 0.66, 6).translate(1.58, 0.79, s * 0.16), { color: '#ced4da', edges: false });
    for (let i = 0; i < 4; i++) add('fuel-injectors', cylY(0.016, 0.05, 6).translate(1.32 + i * 0.18, 0.76, s * 0.16), { color: '#264653', edges: false });
  });
  add('fuel-tank', box(0.6, 0.24, 0.7).translate(-2.18, 0.44, 0), { color: '#495057' });
  add('fuel-pump', cylY(0.06, 0.06, 10).translate(-2.06, 0.59, 0.12), { color: '#f77f00' });
  add('fuel-filter', cylX(0.03, 0.16, 8).translate(-1.2, 0.3, -0.5), { color: '#f77f00' });
  add('fuel-filter', tube([[-1.9, 0.42, -0.3], [-1.3, 0.3, -0.5], [0.0, 0.3, -0.55], [1.15, 0.33, -0.5], [1.45, 0.72, -0.22], [1.6, 0.8, -0.16]], 0.008), { color: '#ffb703', edges: false });
  add('evap', cylY(0.06, 0.2, 10).translate(2.25, 0.5, -0.78), { color: '#333' });

  // ================= ELECTRICAL =================
  add('battery', box(0.26, 0.2, 0.17).translate(1.95, 0.68, -0.72), { color: '#22223b' });
  add('battery', box(0.05, 0.03, 0.04).translate(1.88, 0.8, -0.72), { color: '#e63946', edges: false });
  add('battery', tube([[1.88, 0.8, -0.72], [1.7, 0.6, -0.55], [1.35, 0.38, 0.22]], 0.012), { color: '#e63946', edges: false });
  add('alternator', cylX(0.09, 0.16, 12).translate(2.0, 0.73, 0.34), { color: '#adb5bd', metal: 0.5 });
  add('starter', cylX(0.06, 0.22, 10).translate(1.3, 0.36, 0.27), { color: '#343a40' });
  add('pcm', box(0.06, 0.22, 0.16).translate(2.28, 0.56, -0.74), { color: '#6c757d' });
  add('underhood-fuses', box(0.2, 0.09, 0.17).translate(1.12, 0.78, 0.76), { color: '#111' });
  add('ip-fuses', box(0.12, 0.16, 0.04).translate(0.72, 0.62, -0.84), { color: '#ffd166' });
  both(s => add('horns', cylX(0.05, 0.05, 10).translate(2.52, 0.48, s * 0.58), { color: '#111' }));
  add('ebcm', box(0.18, 0.1, 0.12).translate(-2.2, 0.72, -0.76), { color: '#6c757d' });
  add('wiring', tube([[2.3, 0.55, -0.82], [1.6, 0.8, -0.84], [1.05, 0.82, -0.6], [0.8, 0.62, -0.7], [0.2, 0.33, -0.86], [-2.0, 0.33, -0.86], [-2.6, 0.7, -0.82]], 0.012), { color: '#111', edges: false });
  add('wiring', tube([[2.3, 0.55, 0.82], [1.6, 0.8, 0.84], [1.12, 0.8, 0.76]], 0.012), { color: '#111', edges: false });

  // ================= DRIVETRAIN =================
  add('transmission', new THREE.CylinderGeometry(0.12, 0.27, 0.85, 10).rotateZ(Math.PI / 2).translate(0.78, 0.44, 0), { color: '#9ba3ae', metal: 0.4 });
  add('transmission', box(0.42, 0.04, 0.3).translate(0.72, 0.27, 0), { color: '#5c636e' });
  add('transmission', cylX(0.07, 0.3, 10).translate(0.21, 0.42, 0), { color: '#9ba3ae', metal: 0.4 });
  add('driveshaft', new THREE.CylinderGeometry(0.045, 0.045, 1.5, 10).rotateZ(Math.PI / 2 + 0.02).translate(-0.69, 0.39, 0), { color: '#adb5bd', metal: 0.5, edges: false });
  add('driveshaft', box(0.06, 0.08, 0.08).translate(0.05, 0.41, 0), { color: '#555' });
  add('driveshaft', box(0.06, 0.08, 0.08).translate(-1.43, 0.37, 0), { color: '#555' });
  add('rear-axle', new THREE.SphereGeometry(0.17, 10, 8).translate(WB_R, WR, 0.02), { color: '#6c757d' });
  add('rear-axle', cylX(0.06, 0.16, 10).translate(WB_R + 0.18, WR, 0.02), { color: '#6c757d' });
  add('rear-axle', cylZ(0.045, 1.42, 10).translate(WB_R, WR, 0), { color: '#6c757d' });

  // ================= SUSPENSION & STEERING =================
  const susp = { color: '#2d6a4f' }, spring = { color: '#06d6a0', edges: false };
  both(s => {
    add('knuckles', box(0.12, 0.3, 0.06).translate(WB_F, 0.38, s * 0.64), { color: '#40916c' });
    add('knuckles', cylZ(0.07, 0.08, 10).translate(WB_F, WR, s * 0.68), { color: '#555' });
    add('front-control-arms', beam([WB_F + 0.12, 0.25, s * 0.38], [WB_F, 0.24, s * 0.63], 0.24, 0.04), susp);
    add('front-control-arms', beam([WB_F + 0.08, 0.56, s * 0.42], [WB_F, 0.53, s * 0.62], 0.18, 0.035), susp);
    add('front-springs', helix(WB_F + 0.02, s * 0.5, 0.27, 0.53, 0.075, 5), spring);
    add('front-shocks', cylY(0.022, 0.32, 8).translate(WB_F + 0.02, 0.41, s * 0.5), { color: '#f8f9fa', edges: false });
    add('steering-linkage', beam([1.36, 0.3, s * 0.38], [1.38, 0.33, s * 0.66], 0.025, 0.025), { color: '#52b788' });
    add('rear-suspension', helix(WB_R, s * 0.47, 0.4, 0.64, 0.08, 4), spring);
    add('rear-suspension', beam([WB_R - 0.16, 0.36, s * 0.6], [WB_R - 0.26, 0.66, s * 0.64], 0.035, 0.035), { color: '#f8f9fa', edges: false });
    add('rear-suspension', beam([WB_R + 0.05, 0.3, s * 0.55], [WB_R + 0.62, 0.3, s * 0.6], 0.06, 0.05), susp);
    add('rear-suspension', beam([WB_R + 0.05, 0.5, s * 0.14], [WB_R + 0.5, 0.45, s * 0.34], 0.05, 0.04), susp);
  });
  add('steering-linkage', cylZ(0.02, 0.78, 8).translate(1.36, 0.3, 0), { color: '#52b788', edges: false });
  add('steering-linkage', box(0.16, 0.04, 0.04).translate(1.46, 0.33, -0.42), { color: '#52b788' }); // pitman
  add('steering-linkage', box(0.16, 0.04, 0.04).translate(1.46, 0.33, 0.42), { color: '#52b788' });  // idler
  add('steering-gear', box(0.16, 0.13, 0.13).translate(1.62, 0.4, -0.48), { color: '#1b4332' });
  add('steering-gear', tube([[1.62, 0.46, -0.48], [1.2, 0.58, -0.44], [0.98, 0.62, -0.42]], 0.02), { color: '#555', edges: false });
  add('power-steering-pump', cylX(0.075, 0.12, 12).translate(2.0, 0.7, -0.35), { color: '#adb5bd', metal: 0.5 });
  add('sway-bar', tube([[1.62, 0.27, -0.6], [1.82, 0.28, -0.35], [1.84, 0.28, 0], [1.82, 0.28, 0.35], [1.62, 0.27, 0.6]], 0.016), { color: '#2d6a4f', edges: false });

  // ================= BRAKES =================
  both(s => {
    add('front-rotors', cylZ(0.26, 0.03, 18).translate(WB_F, WR, s * 0.715), { color: '#9a9a9a', metal: 0.7, edges: false });
    add('front-calipers', box(0.12, 0.15, 0.08).rotateZ(0.6).translate(WB_F - 0.17, WR + 0.12, s * 0.715), { color: '#ef476f' });
    add('rear-drums', cylZ(0.25, 0.08, 16).translate(WB_R, WR, s * 0.7), { color: '#5a5a5a', metal: 0.5 });
  });
  add('master-cylinder', box(0.2, 0.07, 0.08).translate(1.13, 0.83, -0.48), { color: '#adb5bd', metal: 0.5 });
  add('master-cylinder', box(0.12, 0.05, 0.1).translate(1.13, 0.89, -0.48), { color: '#f8f9fa', transparent: true, opacity: 0.9 });
  add('master-cylinder', cylX(0.16, 0.12, 16).translate(1.04, 0.76, -0.48), { color: '#343a40', metal: 0.4 });
  add('abs-modulator', box(0.14, 0.12, 0.14).translate(1.22, 0.62, -0.66), { color: '#ef476f' });
  add('parking-brake', box(0.04, 0.1, 0.06).rotateZ(0.5).translate(0.78, 0.5, -0.66), { color: '#333' });
  both(s => add('parking-brake', tube([[0.2, 0.31, -0.25], [-0.8, 0.3, s * 0.35], [WB_R + 0.05, 0.33, s * 0.64]], 0.006), { color: '#ced4da', edges: false }));

  // ================= EXHAUST =================
  const exh = { color: '#a5714a', metal: 0.4, rough: 0.7 };
  both(s => {
    add('exhaust-manifolds', box(0.62, 0.08, 0.06).translate(1.58, 0.49, s * 0.37), exh);
    add('mufflers', tube([[1.3, 0.46, s * 0.4], [1.15, 0.27, s * 0.36], [0.85, 0.24, s * 0.18], [0.55, 0.24, 0.12]], 0.03), { ...exh, edges: false });
    add('mufflers', tube([[-0.05, 0.24, 0.12], [-0.35, 0.24, s * 0.4]], 0.03), { ...exh, edges: false });
    add('mufflers', box(0.6, 0.13, 0.22).translate(-0.7, 0.24, s * 0.42), { color: '#7f5539', metal: 0.4 });
    add('mufflers', tube([[-1.0, 0.24, s * 0.44], [-1.25, 0.3, s * 0.46], [WB_R, 0.58, s * 0.48], [-1.9, 0.32, s * 0.48], [-2.98, 0.27, s * 0.46]], 0.028), { ...exh, edges: false });
  });
  add('catalytic', box(0.5, 0.11, 0.24).translate(0.25, 0.24, 0.12), { color: '#c0844a', metal: 0.5 });
  add('o2-sensor', cylY(0.016, 0.07, 6).translate(0.75, 0.28, 0.15), { color: '#ffd166', edges: false });

  // ================= FRAME =================
  const fr = { color: '#3d4452' };
  both(s => {
    add('frame', beam([2.6, 0.3, s * 0.42], [1.05, 0.3, s * 0.42], 0.08, 0.12), fr);
    add('frame', beam([1.05, 0.3, s * 0.42], [0.55, 0.28, s * 0.65], 0.08, 0.12), fr);
    add('frame', beam([0.55, 0.28, s * 0.65], [-1.1, 0.28, s * 0.65], 0.08, 0.12), fr);
    add('frame', beam([-1.1, 0.28, s * 0.65], [-1.35, 0.5, s * 0.6], 0.08, 0.12), fr);
    add('frame', beam([-1.35, 0.5, s * 0.6], [-1.85, 0.5, s * 0.6], 0.08, 0.12), fr);
    add('frame', beam([-1.85, 0.5, s * 0.6], [-2.05, 0.4, s * 0.56], 0.08, 0.12), fr);
    add('frame', beam([-2.05, 0.4, s * 0.56], [-2.9, 0.4, s * 0.56], 0.08, 0.12), fr);
  });
  for (const [x, y, w] of [[2.6, 0.3, 0.84], [1.55, 0.24, 0.84], [0.45, 0.28, 1.3], [-1.05, 0.28, 1.3], [-2.02, 0.42, 1.12], [-2.88, 0.4, 1.12]]) {
    add('frame', box(0.08, 0.08, w).translate(x, y, 0), fr);
  }

  // ================= WHEELS =================
  for (const [x, z] of [[WB_F, TRACK], [WB_F, -TRACK], [WB_R, TRACK], [WB_R, -TRACK]]) {
    const s = Math.sign(z);
    add('tires', cylZ(WR, 0.23, 22).translate(x, WR, z), { color: RUBBER, rough: 0.95 });
    add('tires', cylZ(0.215, 0.235, 18).translate(x, WR, z), { color: '#e9ecef', metal: 0.8, rough: 0.25, edges: false });
    add('tires', cylZ(0.29, 0.232, 22).translate(x, WR, z), { color: '#f8f9fa', rough: 0.6, edges: false, scale: [1, 1, 1] }); // whitewall band
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2;
      add('tires', box(0.18, 0.012, 0.01).rotateZ(a).translate(x + Math.cos(a) * 0.1, WR + Math.sin(a) * 0.1, z + s * 0.12), { color: '#ced4da', metal: 0.9, edges: false, shadow: false });
    }
    add('tires', cylZ(0.05, 0.02, 10).translate(x, WR, z + s * 0.125), { color: '#b8860b', metal: 0.8, edges: false });
  }
  add('spare', cylY(0.34, 0.2, 20).translate(-2.45, 0.62, 0.3), { color: RUBBER, rough: 0.95 });
  add('spare', box(0.3, 0.08, 0.1).translate(-2.45, 0.6, -0.5), { color: '#444' });

  return { root, meshesByPart, layerGroups };
}
