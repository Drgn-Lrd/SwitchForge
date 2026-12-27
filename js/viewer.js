/**
 * 3D preview: the wall, the wall plate, each switch, and the printed parts with
 * their labels in a second color. The lock arms swing on their hinges with the
 * Open slider. "On the bed" shows the parts as the 3MF lays them out.
 * Wall coordinates: X right, Y up, Z out of the wall.
 */
import * as THREE from '../../mesh-kit/v0.7.1/lib/three.js';
import { SWITCHES, KEYSTONE, keystonePorts, receptacleHoles } from './dims.js';

/** @param {string} name @param {string} [fallback] */
function cssColor(name, fallback = '#888888') {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  return new THREE.Color(v);
}

/** @param {{ positions: Float32Array, indices: Uint32Array }} m */
function geometry(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  const ng = g.toNonIndexed();
  g.dispose();
  ng.computeVertexNormals();
  return ng;
}

/**
 * @typedef {object} ViewPart
 * @property {string} name
 * @property {'base'|'arm'|'plate'} role
 * @property {{ name: string, wall: any, print: any, filament: number }[]} pieces
 * @property {{ point: number[], dir: number[], angleMax: number } | null} hinge
 * @property {number[]} offset where the part's gang sits in wall coordinates
 */
/**
 * @typedef {object} ViewSwitch
 * @property {number} x gang center
 * @property {'toggle'|'decora'|'dcombo'|'blank'|'keystone'|'duplex'|'single'|'combo'} kind
 * @property {number} [ports]
 */

export class Viewer {
  /** @param {HTMLElement} host */
  constructor(host) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 1, 20000);
    this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 1.5));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(0.5, 0.9, 1.2);
    this.camera.add(sun);
    this.scene.add(this.camera);
    this.wallGroup = new THREE.Group();
    this.bedGroup = new THREE.Group();
    this.scene.add(this.wallGroup, this.bedGroup);
    this.mode = 'wall';
    this.open = 0;
    /** @type {{ group: THREE.Group, hinge: { point: number[], dir: number[], angleMax: number }, offset: number[] }[]} */
    this.arms = [];
    this.colors = { body: '#e9e4d8', label: '#2a2a28', stock: '#f4f2ec' };
    this.framedKey = '';
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    const loop = () => {
      requestAnimationFrame(loop);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    loop();
    this.applyTheme();
  }

  resize() {
    const w = this.host.clientWidth || 300, h = this.host.clientHeight || 300;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  applyTheme() {
    this.scene.background = cssColor('--viewport');
    if (this.wallMesh) /** @type {any} */ (this.wallMesh.material).color = cssColor('--raised');
    if (this.bedMesh) /** @type {any} */ (this.bedMesh.material).color = cssColor('--raised');
  }

  /** @param {THREE.Group} g */
  clear(g) {
    for (const c of [...g.children]) {
      g.remove(c);
      c.traverse((o) => {
        const m = /** @type {any} */ (o);
        m.geometry?.dispose?.();
        m.material?.dispose?.();
      });
    }
  }

  /** @param {number} filament @param {boolean} [stock] */
  material(filament, stock = false) {
    const color = stock ? this.colors.stock : filament === 2 ? this.colors.label : this.colors.body;
    return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.02 });
  }

  /**
   * @param {{ plateW: number, plateH: number, depth: number, switches: ViewSwitch[], parts: ViewPart[],
   *   stockPlates: ViewPart[], bed: { parts: { pieces: { positions: Float32Array, indices: Uint32Array, filament: number }[] }[], x: number, y: number } }} s
   */
  show(s) {
    this.plateH = s.plates?.[0]?.h ?? s.plateH;
    this.clear(this.wallGroup);
    this.clear(this.bedGroup);
    this.arms = [];
    // the wall
    const pad = 70;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(s.plateW + pad * 2, s.plateH + pad * 2), new THREE.MeshStandardMaterial({ color: cssColor('--raised'), roughness: 1 }));
    wall.position.z = -0.05;
    this.wallMesh = wall;
    this.wallGroup.add(wall);
    // a stock plate when none is being printed; hidden with the wall and the switches in the print-only view
    const plates = s.stockPlates ?? [];
    this.stockGroup = new THREE.Group();
    this.wallGroup.add(this.stockGroup);
    for (const p of [...plates, ...s.parts]) {
      const g = new THREE.Group();
      for (const q of p.pieces) {
        if (!q.wall.indices.length) continue;
        g.add(new THREE.Mesh(geometry(q.wall), this.material(q.filament, plates.includes(p))));
      }
      if (p.hinge) {
        // pivot: move the hinge axis to the origin, turn, move back
        const pivot = new THREE.Group();
        pivot.position.set(p.offset[0] + p.hinge.point[0], p.offset[1] + p.hinge.point[1], p.offset[2] + p.hinge.point[2]);
        g.position.set(-p.hinge.point[0], -p.hinge.point[1], -p.hinge.point[2]);
        pivot.add(g);
        this.wallGroup.add(pivot);
        this.arms.push({ group: pivot, hinge: p.hinge, offset: p.offset });
      } else {
        g.position.set(p.offset[0], p.offset[1], p.offset[2]);
        (plates.includes(p) ? this.stockGroup : this.wallGroup).add(g);
      }
    }
    // the switches: a solid body filling each opening back to the wall, and the toggle or rocker
    this.switchGroup = new THREE.Group();
    for (const sw of s.switches) this.switchGroup.add(this.switchModel(sw, s.depth));
    this.wallGroup.add(this.switchGroup);
    this.applyPrintOnly();
    this.setOpen(this.open);
    // the bed
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(s.bed.x, s.bed.y), new THREE.MeshStandardMaterial({ color: cssColor('--raised'), roughness: 1 }));
    bed.position.set(s.bed.x / 2, s.bed.y / 2, -0.05);
    this.bedMesh = bed;
    this.bedGroup.add(bed);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(s.bed.x, s.bed.y)), new THREE.LineBasicMaterial({ color: cssColor('--steel') }));
    edges.position.copy(bed.position);
    this.bedGroup.add(edges);
    for (const p of s.bed.parts) for (const q of p.pieces) if (q.indices.length) this.bedGroup.add(new THREE.Mesh(geometry(q), this.material(q.filament)));
    this.bedGroup.rotation.x = -Math.PI / 2;
    this.applyMode();
    const key = this.mode + ':' + Math.round(s.plateW) + 'x' + Math.round(s.plateH);
    if (key !== this.framedKey) {
      this.framedKey = key;
      this.frame();
    }
  }

  /**
   * A switch, roughly: a solid body that fills its opening from the wall to just under the plate's face (so it
   * reads as solid from any side, with nothing floating), and the toggle lever, rocker or jacks on it.
   * @param {ViewSwitch} sw @param {number} D plate depth
   */
  switchModel(sw, D) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x8f8b84, roughness: 0.9 });
    const mat = new THREE.MeshStandardMaterial({ color: 0xf7f6f1, roughness: 0.55 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2a28, roughness: 0.8 });
    /** @param {number} w @param {number} h @param {number} z0 @param {number} z1 @param {any} m @param {number} x @param {number} y */
    const block = (w, h, z0, z1, m, x, y) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, z1 - z0), m);
      b.position.set(x, y, (z0 + z1) / 2);
      g.add(b);
      return b;
    };
    const op = /** @type {any} */ (SWITCHES[sw.kind]).opening;
    if (sw.kind === 'toggle') {
      block(op.w, op.h, 0, D - 0.3, bodyMat, sw.x, sw.y ?? 0);
      // the lever, from inside the body, set to on (up)
      // pivot about 5 mm behind the plate's face, tip about 8 mm out from it, tilted 37 degrees
      const len = 16.2;
      const lever = new THREE.Mesh(new THREE.BoxGeometry(6, 4, len), mat);
      lever.position.z = len / 2;
      const pivot = new THREE.Group();
      pivot.position.set(sw.x, sw.y ?? 0, D - 5);
      pivot.rotation.x = -0.64;
      pivot.add(lever);
      g.add(pivot);
    } else if (sw.kind === 'decora') {
      block(op.w, op.h, 0, D - 0.3, bodyMat, sw.x, sw.y ?? 0);
      // the rocker, its top half pressed in and its bottom half standing out
      const r = block(op.w - 0.8, op.h - 0.8, D - 0.6, D + 2.4, mat, sw.x, sw.y ?? 0);
      r.rotation.x = -0.035;
    } else if (sw.kind === 'dcombo') {
      // a Decora-size device: a small rocker on top and an outlet face under it
      const y0 = sw.y ?? 0;
      block(op.w, op.h, 0, D - 0.3, bodyMat, sw.x, y0);
      block(op.w - 0.8, op.h - 0.8, D - 0.6, D + 0.6, mat, sw.x, y0);
      const rH = op.h * 0.36;
      const r = block(op.w - 3, rH, D + 0.6, D + 2.2, mat, sw.x, y0 + op.h / 2 - 1.5 - rH / 2);
      r.rotation.x = -0.04;
      const oy = y0 - op.h * 0.18;
      block(2.2, 7.5, D + 0.5, D + 0.62, dark, sw.x - 6.3, oy + 3);
      block(2.2, 6.4, D + 0.5, D + 0.62, dark, sw.x + 6.3, oy + 3);
      const gnd = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.12, 20), dark);
      gnd.rotation.x = Math.PI / 2;
      gnd.position.set(sw.x, oy - 6.5, D + 0.57);
      g.add(gnd);
    } else if (receptacleHoles(sw.kind)) {
      const rh = /** @type {{ ys: number[], d: number, flats: number }} */ (receptacleHoles(sw.kind));
      const y0 = sw.y ?? 0;
      rh.ys.forEach((dy, j) => {
        // the outlet's face: a round boss that stands a little out through the plate, cut flat top and bottom
        const r = rh.d / 2 - 0.4;
        const shape = new THREE.Shape();
        if (rh.flats) {
          const hf = rh.flats / 2 - 0.4, a = Math.asin(hf / r);
          shape.absarc(0, 0, r, -a, a, false);
          shape.absarc(0, 0, r, Math.PI - a, Math.PI + a, false);
        } else shape.absarc(0, 0, r, 0, Math.PI * 2, false);
        const face = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: D + 1.2, bevelEnabled: false }), mat);
        face.position.set(sw.x, y0 + dy, 0);
        g.add(face);
        const top = D + 1.25;
        if (sw.kind === 'combo' && j === 0) {
          // the switch half of a combo device: a small toggle lever
          const len = 9;
          const lever = new THREE.Mesh(new THREE.BoxGeometry(5, 3.5, len), mat);
          lever.position.z = len / 2;
          const pivot = new THREE.Group();
          pivot.position.set(sw.x, y0 + dy, top - 2);
          pivot.rotation.x = -0.64;
          pivot.add(lever);
          g.add(pivot);
          return;
        }
        // two slots and the round ground hole
        block(2.2, 7.5, top - 0.1, top + 0.02, dark, sw.x - 6.3, y0 + dy + 3);
        block(2.2, 6.4, top - 0.1, top + 0.02, dark, sw.x + 6.3, y0 + dy + 3);
        const gnd = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.12, 20), dark);
        gnd.rotation.x = Math.PI / 2;
        gnd.position.set(sw.x, y0 + dy - 6.5, top - 0.04);
        g.add(gnd);
      });
    } else if (sw.kind === 'keystone') {
      for (const q of keystonePorts(sw.ports ?? 1)) {
        block(KEYSTONE.w, KEYSTONE.h, 0, D - 0.6, mat, sw.x + q.x, (sw.y ?? 0) + q.y);
        block(11.5, 9.5, D - 0.65, D - 0.55, dark, sw.x + q.x, (sw.y ?? 0) + q.y + 1.5); // the jack's socket
      }
    }
    return g;
  }

  /** Print only: show just the parts you print, without the wall, the plate you have or the switches. @param {boolean} on */
  setPrintOnly(on) {
    this.printOnly = on;
    this.applyPrintOnly();
  }

  applyPrintOnly() {
    const show = !this.printOnly;
    if (this.switchGroup) this.switchGroup.visible = show;
    if (this.stockGroup) this.stockGroup.visible = show;
    if (this.wallMesh) this.wallMesh.visible = show;
  }

  /** @param {number} t 0 shut to 1 fully open */
  setOpen(t) {
    this.open = t;
    for (const a of this.arms) {
      const ang = (a.hinge.angleMax * Math.PI / 180) * t;
      const axis = new THREE.Vector3(a.hinge.dir[0], a.hinge.dir[1], a.hinge.dir[2]).normalize();
      a.group.quaternion.setFromAxisAngle(axis, ang);
    }
  }

  /** @param {'wall'|'bed'} m */
  setMode(m) {
    this.mode = m;
    this.applyMode();
    this.frame();
  }

  applyMode() {
    this.wallGroup.visible = this.mode === 'wall';
    this.bedGroup.visible = this.mode === 'bed';
  }

  /**
   * Center the wall view on one gang, close enough to work on it.
   * @param {number} x the gang's center @param {number} [y]
   */
  focusOn(x, y = 0) {
    if (this.mode !== 'wall') { this.mode = 'wall'; this.applyMode(); }
    const h = this.plateH || 115;
    const box = new THREE.Box3(new THREE.Vector3(x - 36, y - h / 2, 0), new THREE.Vector3(x + 36, y + h / 2, 25));
    this.aim(box, new THREE.Vector3(0.3, 0.18, 1));
  }

  /** @param {any} box @param {any} dir */
  aim(box, dir) {
    const c = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 30);
    dir.normalize();
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const dist = radius / Math.sin(Math.min(fov, fov * this.camera.aspect) / 2) * 1.05;
    this.controls.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, dist);
    this.camera.near = dist / 50;
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  frame() {
    const g = this.mode === 'wall' ? this.wallGroup : this.bedGroup;
    g.updateMatrixWorld(true);
    const box = new THREE.Box3();
    g.traverseVisible((c) => {
      if (/** @type {any} */ (c).isMesh && c !== this.wallMesh) box.expandByObject(c);
    });
    if (box.isEmpty()) return;
    this.aim(box, this.mode === 'wall' ? new THREE.Vector3(0.38, 0.22, 1) : new THREE.Vector3(0.1, 0.9, 0.75));
  }
}
