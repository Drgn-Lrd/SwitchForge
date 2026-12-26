/**
 * 3D preview: the wall, the wall plate, each switch, and the printed parts with
 * their labels in a second color. The lock arms swing on their hinges with the
 * Open slider. "On the bed" shows the parts as the 3MF lays them out.
 * Wall coordinates: X right, Y up, Z out of the wall.
 */
import * as THREE from '../../mesh-kit/v0.7.1/lib/three.js';
import { keystonePorts } from './dims.js';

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
 * @property {'toggle'|'decora'|'blank'|'keystone'} kind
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
   *   stockPlate: ViewPart | null, bed: { parts: { pieces: { positions: Float32Array, indices: Uint32Array, filament: number }[] }[], x: number, y: number } }} s
   */
  show(s) {
    this.clear(this.wallGroup);
    this.clear(this.bedGroup);
    this.arms = [];
    // the wall
    const pad = 70;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(s.plateW + pad * 2, s.plateH + pad * 2), new THREE.MeshStandardMaterial({ color: cssColor('--raised'), roughness: 1 }));
    wall.position.z = -0.05;
    this.wallMesh = wall;
    this.wallGroup.add(wall);
    // a stock plate when none is being printed
    const plates = s.stockPlate ? [s.stockPlate] : [];
    for (const p of [...plates, ...s.parts]) {
      const g = new THREE.Group();
      for (const q of p.pieces) {
        if (!q.wall.indices.length) continue;
        g.add(new THREE.Mesh(geometry(q.wall), this.material(q.filament, p === s.stockPlate)));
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
        this.wallGroup.add(g);
      }
    }
    // the switches behind the plate
    for (const sw of s.switches) this.wallGroup.add(this.switchModel(sw, s.depth));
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

  /** @param {ViewSwitch} sw @param {number} D plate depth */
  switchModel(sw, D) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xf7f6f1, roughness: 0.55 });
    if (sw.kind === 'toggle') {
      // the lever, pivoting a little behind the plate, set to on (up)
      const len = 18;
      const lever = new THREE.Mesh(new THREE.BoxGeometry(6.5, 4.2, len), mat);
      lever.position.z = len / 2;
      const pivot = new THREE.Group();
      pivot.position.set(sw.x, 0, D - 4.5);
      pivot.rotation.x = -0.62;
      pivot.add(lever);
      g.add(pivot);
    } else if (sw.kind === 'keystone') {
      const dark = new THREE.MeshStandardMaterial({ color: 0x2b2b2a, roughness: 0.6 });
      for (const q of keystonePorts(sw.ports ?? 1)) {
        const jack = new THREE.Mesh(new THREE.BoxGeometry(14.5, 16.5, 6), mat);
        jack.position.set(sw.x + q.x, q.y, D - 2.6);
        const hole = new THREE.Mesh(new THREE.BoxGeometry(11.6, 8.4, 0.4), dark);
        hole.position.set(sw.x + q.x, q.y - 1.5, D + 0.45);
        g.add(jack, hole);
      }
    } else if (sw.kind === 'decora') {
      const rocker = new THREE.Mesh(new THREE.BoxGeometry(32.6, 66, 4), mat);
      rocker.position.set(sw.x, 0, D + 0.8);
      rocker.rotation.x = 0.04;
      g.add(rocker);
    }
    return g;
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

  frame() {
    const g = this.mode === 'wall' ? this.wallGroup : this.bedGroup;
    g.updateMatrixWorld(true);
    const box = new THREE.Box3();
    g.traverseVisible((c) => {
      if (/** @type {any} */ (c).isMesh && c !== this.wallMesh) box.expandByObject(c);
    });
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 30);
    const dir = this.mode === 'wall' ? new THREE.Vector3(0.38, 0.22, 1) : new THREE.Vector3(0.1, 0.9, 0.75);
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
}
