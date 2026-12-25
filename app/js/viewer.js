import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildCar, EDGE } from './car.js';
import { LAYERS, LAYER_BY_ID, PART_BY_ID } from './parts.js';

export const OUTER_LAYERS = ['body', 'glass', 'lights'];
const BEHIND_WHEELS = ['brakes', 'suspension', 'drivetrain'];
const FINISH = { metallic: [0.35, 0.35], gloss: [0.1, 0.18], matte: [0.0, 0.85], primer: [0.0, 0.95] };

export class Viewer {
  constructor(container, { onSelect, onHover, onFrame, onView } = {}) {
    this.el = container;
    this.onSelect = onSelect || (() => {});
    this.onHover = onHover || (() => {});
    this.onFrame = onFrame || (() => {});
    this.onView = onView || (() => {});
    this.layerOn = Object.fromEntries(LAYERS.map(l => [l.id, true]));
    this.xray = false;
    this.exploded = 0;
    this.explodeTarget = 0;
    this.selected = null;
    this.hovered = null;
    this.isolated = false;
    this.viewName = 'User Perspective';

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);

    const scene = this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.05, 120);
    this.camera.position.set(5.6, 2.8, 5.2);
    const c = this.controls = new OrbitControls(this.camera, r.domElement);
    c.target.set(0, 0.55, 0);
    c.enableDamping = true;
    c.dampingFactor = 0.1;
    c.minDistance = 0.8;
    c.maxDistance = 22;
    c.addEventListener('start', () => { if (!this.camAnim) this._setViewName('User Perspective'); });

    // studio-ish lighting, close to a solid-mode viewport
    scene.add(new THREE.HemisphereLight('#f0f2f5', '#4a4a4a', 1.25));
    const key = new THREE.DirectionalLight('#ffffff', 1.9);
    key.position.set(4, 8, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -4.5, right: 4.5, top: 4.5, bottom: -4.5, near: 1, far: 22 });
    key.shadow.bias = -0.0005;
    scene.add(key);
    const fill = new THREE.DirectionalLight('#dfe6ff', 0.55);
    fill.position.set(-5, 3, -4);
    scene.add(fill);

    // floor: shadow catcher + Blender-like grid with red / green axis lines
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.28 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.receiveShadow = true;
    scene.add(shadow);
    this.floor = new THREE.Group();
    const minor = new THREE.GridHelper(24, 96, '#4b4b4b', '#4b4b4b');
    minor.material.transparent = true; minor.material.opacity = 0.35;
    const major = new THREE.GridHelper(24, 24, '#585858', '#585858');
    major.material.transparent = true; major.material.opacity = 0.7;
    minor.position.y = major.position.y = 0.001;
    const axis = (a, b, col) => new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: col }));
    const xAxis = axis(new THREE.Vector3(-12, 0.002, 0), new THREE.Vector3(12, 0.002, 0), '#b9424a');
    const zAxis = axis(new THREE.Vector3(0, 0.002, -12), new THREE.Vector3(0, 0.002, 12), '#6b9a2d');
    this.floor.add(minor, major, xAxis, zAxis, shadow);
    scene.add(this.floor);

    this.ray = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    this.downAt = null;
    const dom = r.domElement;
    dom.addEventListener('pointermove', e => this._move(e));
    dom.addEventListener('pointerdown', e => { this.downAt = [e.clientX, e.clientY]; });
    dom.addEventListener('pointerup', e => {
      if (!this.downAt) return;
      const moved = Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]);
      this.downAt = null;
      if (moved < 5 && e.button === 0) this.select(this._hit(e)?.id ?? null, true);
    });
    dom.addEventListener('pointerleave', () => { this._setHover(null); this.onHover(null); });
    dom.addEventListener('dblclick', () => { if (this.selected) this.focusPart(this.selected); });

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.clock = new THREE.Clock();
    this.camAnim = null;
    const loop = () => { requestAnimationFrame(loop); this._tick(); };
    requestAnimationFrame(loop);
  }

  /** build (or rebuild) the model for a car */
  loadCar(car) {
    if (this.car) {
      this.scene.remove(this.car);
      this.car.traverse(o => { o.geometry?.dispose(); if (o.material && !Object.values(EDGE).includes(o.material)) o.material.dispose?.(); });
    }
    const { root, meshesByPart, layerGroups } = buildCar(car);
    this.car = root;
    this.meshesByPart = meshesByPart;
    this.layerGroups = layerGroups;
    this.allMeshes = Object.values(meshesByPart).flat();
    this.center = new THREE.Vector3(0, 0.6, 0);
    this.scene.add(root);
    this.selected = null; this.hovered = null; this.isolated = false;
    this.exploded = 0;
    Object.entries(this.layerOn).forEach(([id, on]) => { if (layerGroups[id]) layerGroups[id].visible = on; });
    if (car.paint) this.applyPaint(car.paint);
    this._paint();
  }

  /** recolor painted panels: body / roof / interior, plus per-part overrides */
  applyPaint(paint) {
    const [metal, rough] = FINISH[paint.finish] || FINISH.metallic;
    for (const m of this.allMeshes || []) {
      const role = m.userData.paint;
      if (!role) continue;
      const col = (role === 'body' && paint.overrides?.[m.userData.partId]) || paint[role];
      if (!col) continue;
      m.userData.baseColor = new THREE.Color(col);
      m.material.color.set(col);
      if (role === 'body') {
        // a panel with its own color (e.g. a primered replacement door) gets a flat finish
        const own = !!paint.overrides?.[m.userData.partId];
        m.material.metalness = own && paint.overrideFinish?.[m.userData.partId] === 'primer' ? 0 : metal;
        m.material.roughness = own && paint.overrideFinish?.[m.userData.partId] === 'primer' ? 0.95 : rough;
      }
    }
  }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ picking
  _ghosted(m) {
    const id = m.userData.partId;
    const layer = PART_BY_ID[id].layer;
    const selLayer = this.selected ? PART_BY_ID[this.selected].layer : null;
    if (this.xray && OUTER_LAYERS.includes(layer)) return true;
    if (this.xray && id === 'tires' && BEHIND_WHEELS.includes(selLayer)) return true;
    return false;
  }
  _pickables() {
    return (this.allMeshes || []).filter(m => {
      const layer = PART_BY_ID[m.userData.partId].layer;
      if (!this.layerOn[layer] || this._ghosted(m)) return false;
      if (this.isolated && m.userData.partId !== this.selected) return false;
      return true;
    });
  }
  _hit(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.camera);
    const hits = this.ray.intersectObjects(this._pickables(), false);
    return hits.length ? { id: hits[0].object.userData.partId, point: hits[0].point } : null;
  }
  _move(e) {
    const hit = this._hit(e);
    this._setHover(hit?.id ?? null);
    this.onHover(hit?.id ?? null, e, hit?.point);
    this.renderer.domElement.style.cursor = hit ? 'pointer' : 'default';
  }
  _setHover(id) {
    if (this.hovered === id) return;
    this.hovered = id;
    this._paint();
  }
  select(id, fromClick = false) {
    this.selected = id;
    if (!id) this.isolated = false;
    this._paint();
    this.onSelect(id, fromClick);
  }

  // ----------------------------------------------------------- display
  _paint() {
    for (const m of this.allMeshes || []) {
      const id = m.userData.partId;
      const mat = m.material;
      const isSel = id === this.selected, isHov = id === this.hovered && !isSel;
      mat.emissive.set(isSel ? '#ffcd05' : isHov ? '#ffffff' : '#000');
      mat.emissiveIntensity = isSel ? 0.1 : isHov ? 0.06 : 0;
      for (const ch of m.children) if (ch.userData.isEdge) ch.material = isSel ? EDGE.sel : isHov ? EDGE.hover : EDGE.normal;
      if (m.userData.glass) continue;
      const dim = this.isolated && !isSel;
      const ghost = this._ghosted(m) || dim;
      const tr = ghost || m.userData.baseOpacity < 1;
      if (mat.transparent !== tr) { mat.transparent = tr; mat.needsUpdate = true; }
      mat.opacity = ghost ? (dim ? 0.05 : 0.1) : m.userData.baseOpacity;
      mat.depthWrite = !ghost;
      m.castShadow = !ghost;
      m.children.forEach(ch => { if (ch.userData.isEdge) ch.visible = !ghost || isSel; });
    }
    const keepGlow = (pid, col, k) => { if (this.selected !== pid && this.hovered !== pid) (this.meshesByPart?.[pid] || []).forEach(m => { m.material.emissive.set(col); m.material.emissiveIntensity = k; }); };
    keepGlow('headlamps', '#fff2b0', 0.2);
    keepGlow('taillamps', '#a4161a', 0.3);
  }

  setLayer(id, on) {
    this.layerOn[id] = on;
    if (this.layerGroups?.[id]) this.layerGroups[id].visible = on;
  }
  setXray(on) { this.xray = on; this._paint(); }
  setExplode(on) { this.explodeTarget = on ? 1 : 0; }
  setIsolate(on) { this.isolated = on && !!this.selected; this._paint(); }
  setFloor(on) { this.floor.visible = on; }
  /** scenery around the car: { group, tick(dt, viewer) }, or null to take it away (ui/xmas.js) */
  setDecor(d) {
    if (this.decor) {
      this.scene.remove(this.decor.group);
      this.decor.group.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
    }
    this.decor = d;
    if (d) this.scene.add(d.group);
  }

  preset(name) {
    const sets = {
      all: LAYERS.map(l => l.id),
      'no-body': LAYERS.map(l => l.id).filter(id => !OUTER_LAYERS.includes(id)),
      engine: ['engine', 'cooling', 'fuel', 'electrical', 'exhaust', 'frame'],
      chassis: ['suspension', 'brakes', 'drivetrain', 'frame', 'wheels', 'exhaust'],
      interior: ['interior', 'frame', 'wheels'],
    };
    const on = new Set(sets[name] || sets.all);
    LAYERS.forEach(l => this.setLayer(l.id, on.has(l.id)));
  }

  // ------------------------------------------------------------ camera
  _setViewName(n) { if (this.viewName !== n) { this.viewName = n; this.onView(n); } }
  view(name) {
    const t = new THREE.Vector3(0, 0.55, 0);
    const P = {
      iso: [5.6, 2.8, 5.2], front: [7, 0.9, 0.001], rear: [-7, 0.9, 0.001], left: [0.001, 0.9, -7.4],
      right: [0.001, 0.9, 7.4], top: [0.001, 10, 0.001], under: [0.001, -9, 0.002], engine: [4.6, 3.0, 2.7],
    }[name] || [5.6, 2.8, 5.2];
    if (name === 'engine') t.set(1.6, 0.6, 0);
    this.setFloor(name !== 'under');
    const long = ['left', 'right', 'top', 'iso', 'under'].includes(name);
    const k = Math.max(1, (long ? 1.6 : 1.15) / Math.max(0.4, this.camera.aspect));
    const pos = new THREE.Vector3(...P).sub(t).multiplyScalar(k).add(t);
    this._animateTo(pos, t);
    this._setViewName({ iso: 'User Perspective', front: 'Front', rear: 'Back', left: 'Left (driver)', right: 'Right (passenger)', top: 'Top', under: 'Bottom', engine: 'Engine bay' }[name] || 'User Perspective');
  }
  focusPart(id) {
    const ms = (this.meshesByPart?.[id] || []).filter(m => m.parent.visible);
    if (!ms.length) return;
    const b = new THREE.Box3();
    ms.forEach(m => b.expandByObject(m));
    const c = b.getCenter(new THREE.Vector3());
    const size = Math.max(0.6, b.getSize(new THREE.Vector3()).length());
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this._animateTo(c.clone().add(dir.multiplyScalar(size * 1.9 + 0.6)), c);
  }
  _animateTo(pos, target) {
    this.camAnim = { p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1: pos, t1: target, k: 0 };
  }

  _tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.camAnim) {
      const a = this.camAnim;
      a.k = Math.min(1, a.k + dt * 2.4);
      const e = 1 - Math.pow(1 - a.k, 3);
      this.camera.position.lerpVectors(a.p0, a.p1, e);
      this.controls.target.lerpVectors(a.t0, a.t1, e);
      if (a.k >= 1) this.camAnim = null;
    }
    if (this.car && Math.abs(this.exploded - this.explodeTarget) > 0.001) {
      this.exploded += (this.explodeTarget - this.exploded) * Math.min(1, dt * 6);
      this._applyExplode();
    }
    this.controls.update();
    this.decor?.tick(dt, this);
    this.renderer.render(this.scene, this.camera);
    this.onFrame(this);
  }

  _applyExplode() {
    const k = this.exploded;
    for (const m of this.allMeshes) {
      const layer = PART_BY_ID[m.userData.partId].layer;
      if (!m.userData.explodeDir) {
        m.geometry.computeBoundingBox();
        const c = m.geometry.boundingBox.getCenter(new THREE.Vector3());
        const d = c.clone().sub(this.center);
        const outer = OUTER_LAYERS.includes(layer);
        const amt = outer ? 0.9 : ['engine', 'cooling', 'fuel', 'electrical'].includes(layer) ? 0.25 : layer === 'interior' ? 0.45 : 0.0;
        const lift = { body: 0.7, glass: 0.8, lights: 0.5, interior: 0.5, engine: 0.35, cooling: 0.25, fuel: 0.2, electrical: 0.3 }[layer] || 0;
        d.y = 0;
        d.x *= 0.35;
        m.userData.explodeDir = d.normalize().multiplyScalar(amt).add(new THREE.Vector3(0, lift, 0));
      }
      m.position.copy(m.userData.basePos).addScaledVector(m.userData.explodeDir, k);
    }
  }

  /** screen position (px within the viewport) of a part's visible center, or null if off-screen */
  partScreenPos(id, nearSide = false) {
    let ms = (this.meshesByPart?.[id] || []).filter(m => m.parent.visible);
    if (!ms.length) return null;
    if (nearSide) {
      // for left/right pairs (drums, doors…), point at the copy on the camera's side
      const side = Math.sign(this.camera.position.z) || 1;
      const c = new THREE.Vector3();
      const near = ms.filter(m => { m.geometry.boundingBox || m.geometry.computeBoundingBox(); m.geometry.boundingBox.getCenter(c); return c.z * side > 0.15; });
      if (near.length) ms = near;
    }
    const b = new THREE.Box3();
    ms.forEach(m => b.expandByObject(m));
    const p = b.getCenter(new THREE.Vector3()).project(this.camera);
    if (p.z > 1) return null;
    return [(p.x + 1) / 2 * this.el.clientWidth, (1 - p.y) / 2 * this.el.clientHeight];
  }

  /** axis directions in screen space, for the navigation gizmo */
  gizmoAxes() {
    const q = this.camera.quaternion.clone().invert();
    const proj = (v) => { const w = v.clone().applyQuaternion(q); return [w.x, -w.y, w.z]; };
    // Blender convention for labels: X = forward (our +x), Y = driver side (our -z), Z = up (our +y)
    return { X: proj(new THREE.Vector3(1, 0, 0)), Y: proj(new THREE.Vector3(0, 0, -1)), Z: proj(new THREE.Vector3(0, 1, 0)) };
  }
}
