/**
 * Small Manifold helpers shared by the lock and plate builders. Every solid made
 * through a kit is freed when the kit is freed, so a builder can't leak memory.
 */
export const SEG = 40;

/**
 * @typedef {object} Mesh
 * @property {Float32Array} positions
 * @property {Uint32Array} indices
 */

/** @param {any} wasm */
export function makeKit(wasm) {
  const { Manifold, CrossSection } = wasm;
  /** @type {any[]} */
  const trash = [];
  /** @template T @param {T} m @returns {T} */
  const keep = (m) => (trash.push(m), m);
  const kit = {
    wasm,
    keep,
    free() {
      for (const t of trash) {
        try {
          t.delete();
        } catch {
          /* already freed */
        }
      }
      trash.length = 0;
    },
    /** @param {number[]} a @param {number[]} b */
    box(a, b) {
      return keep(Manifold.cube([b[0] - a[0], b[1] - a[1], b[2] - a[2]]).translate(a));
    },
    /** Rounded rectangle cross-section. @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} r */
    rrect(x0, y0, x1, y1, r) {
      const rr = Math.max(0.01, Math.min(r, (x1 - x0) / 2 - 0.01, (y1 - y0) / 2 - 0.01));
      const cs = keep(CrossSection.square([x1 - x0 - 2 * rr, y1 - y0 - 2 * rr]));
      return keep(keep(cs.offset(rr, 'Round', 2, SEG)).translate([x0 + rr, y0 + rr]));
    },
    /** Rounded box from z0 to z1. */
    rbox(/** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ z0, /** @type {number} */ z1, /** @type {number} */ r) {
      return keep(keep(kit.rrect(x0, y0, x1, y1, r).extrude(z1 - z0)).translate([0, 0, z0]));
    },
    /** Rounded box whose top edge is chamfered by c. */
    rboxTop(/** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ z0, /** @type {number} */ z1, /** @type {number} */ r, /** @type {number} */ c) {
      if (c <= 0 || z1 - z0 <= c) return kit.rbox(x0, y0, x1, y1, z0, z1, r);
      const lower = kit.rbox(x0, y0, x1, y1, z0, z1 - c, r);
      const top = kit.rbox(x0 + c, y0 + c, x1 - c, y1 - c, z1 - 0.01, z1, Math.max(0.2, r - c));
      return keep(Manifold.hull([lower, top]));
    },
    /** @param {any[]} list */
    union(list) {
      const l = list.filter(Boolean);
      return l.length === 1 ? l[0] : keep(Manifold.union(l));
    },
    /** @param {any} a @param {any[]} cuts */
    cut(a, cuts) {
      const l = cuts.filter(Boolean);
      return l.length ? keep(a.subtract(kit.union(l))) : a;
    },
    /** Cylinder standing on z0, centered on x, y. */
    cyl(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z0, /** @type {number} */ h, /** @type {number} */ r0, /** @type {number} */ r1 = r0) {
      return keep(keep(Manifold.cylinder(h, r0, r1, SEG)).translate([x, y, z0]));
    },
    /** Cylinder lying along Y from y0 to y1, axis through x, z. */
    cylY(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ y0, /** @type {number} */ y1, /** @type {number} */ r) {
      return keep(keep(keep(Manifold.cylinder(y1 - y0, r, r, SEG)).rotate([-90, 0, 0])).translate([x, y0, z]));
    },
    /**
     * A hole lying along Y with a teardrop point, so it prints without a sagging roof.
     * @param {number} x @param {number} z axis @param {number} y0 @param {number} y1 @param {number} r @param {1|-1} up which way (+Z or -Z) the point faces
     */
    teardropY(x, z, y0, y1, r, up) {
      const circle = keep(CrossSection.circle(r, SEG));
      // tip toward -Y in the section; turning the extrusion to lie along +Y sends section -Y to +Z
      const tip = keep(CrossSection.evenOdd([[[-r * Math.SQRT1_2, -r * Math.SQRT1_2], [r * Math.SQRT1_2, -r * Math.SQRT1_2], [0, -r * Math.SQRT2]]]));
      const tear = keep(keep(CrossSection.union([circle, tip])).hull());
      let m = keep(keep(tear.extrude(y1 - y0)).rotate([-90, 0, 0]));
      if (up < 0) m = keep(m.mirror([0, 0, 1]));
      return keep(m.translate([x, y0, z]));
    },
    /** @param {number} x @param {number} y @param {number} z @param {number} r */
    sphere(x, y, z, r) {
      return keep(keep(Manifold.sphere(r, SEG)).translate([x, y, z]));
    },
  };
  return kit;
}

/** @param {any} m Manifold @returns {Mesh} */
export function toMesh(m) {
  const mesh = m.getMesh();
  const np = mesh.numProp;
  const V = mesh.vertProperties.length / np;
  const positions = new Float32Array(V * 3);
  for (let v = 0; v < V; v++) for (let k = 0; k < 3; k++) positions[v * 3 + k] = mesh.vertProperties[v * np + k];
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}

/** Turn a point in the XY plane. @param {number} x @param {number} y @param {number} deg @returns {[number, number]} */
export function rot2(x, y, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const r = (/** @type {number} */ v) => (Math.abs(v) < 1e-9 ? 0 : v);
  return [r(x * c - y * s), r(x * s + y * c)];
}

/** World box of a local rectangle after turning. @param {number[]} b [x0, y0, x1, y1] @param {number} deg */
export function rotBox(b, deg) {
  const pts = [rot2(b[0], b[1], deg), rot2(b[2], b[1], deg), rot2(b[2], b[3], deg), rot2(b[0], b[3], deg)];
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

/** @param {Mesh} m */
export function meshBounds(m) {
  const p = m.positions;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
    if (p[i + k] < min[k]) min[k] = p[i + k];
    if (p[i + k] > max[k]) max[k] = p[i + k];
  }
  return { min, max };
}
