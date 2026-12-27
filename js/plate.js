/**
 * A printed wall plate, 1 to 4 gangs, with a label for each gang inlaid in its
 * face. It prints face down, so the labels are the first layers on the bed and
 * come out flat and sharp. Wall coordinates: z = 0 at the wall, the plate's face
 * at z = depth.
 */
import { receptacleHoles, screwYs, SWITCHES, SCREW, plateSize, gangCenters, GANG, KEYSTONE, keystonePorts } from './dims.js';
import { makeKit, toMesh } from './geom.js';
import { labelShape, labelSolid, labelCenter, placeLabel } from './label.js';

/**
 * @typedef {object} PlateOptions
 * @property {'standard'|'midway'|'jumbo'} size
 * @property {number} depth how far the face stands off the wall, mm
 * @property {number} face face thickness, mm
 * @property {number} skirt side wall thickness, mm
 * @property {number} chamfer front edge chamfer, mm
 * @property {number} jackPanel plate thickness around a keystone opening, where the jack clips on, mm
 * @property {number} jackFit added to the keystone opening's width and height, mm
 * @property {boolean} [faceUp] print face up (lock frames built onto the plate); otherwise face down
 * @property {{ positions: ArrayLike<number>, indices: ArrayLike<number> }[]} [frames] lock frames to build onto the face, in plate coordinates
 */
/** @type {PlateOptions} */
export const PLATE_DEFAULTS = { size: 'standard', depth: 5.5, face: 2.6, skirt: 1.8, chamfer: 1.2, jackPanel: 1.8, jackFit: 0 };

/**
 * @typedef {object} PlateGang
 * @property {'toggle'|'decora'|'dcombo'|'blank'|'keystone'|'duplex'|'single'|'combo'} kind
 * @property {number} [ports] keystone ports: 1, 2, 3, 4 or 6
 * @property {(import('./lock.js').LabelSpec | null)[]} [portLabels] a label beside each keystone port
 * @property {'right'|'left'} [portSide] which side of a single column the port labels go
 * @property {(import('./lock.js').LabelSpec | null)[]} [aboveBelow] keystone: a label above the ports and one below, in place of labels beside each port
 * @property {number[][][]} [pocket] outline of the pocket a lock frame's foot sits in, in plate coordinates (rings)
 * @property {import('./lock.js').LabelSpec | null} label
 * @property {'below'|'above'} labelPos
 * @property {number[] | null} covered y range [y0, y1] that a lock cover's strap hides, or null
 */

/**
 * The label box for a gang, in plate coordinates (x around the gang's center).
 * @param {PlateGang} g @param {number} cx @param {number} n gangs @param {PlateOptions} o
 * @returns {number[] | null} [x0, y0, x1, y1]
 */
export function gangLabelBox(g, cx, n, o) {
  const P = plateSize(n, o.size);
  const halfW = n === 1 ? P.w / 2 - o.chamfer - 0.25 : GANG / 2 - 0.25;
  const x0 = cx - halfW, x1 = cx + halfW;
  const sw = SWITCHES[g.kind];
  const edge = P.h / 2 - o.chamfer - 0.25;
  let y0, y1;
  if (g.kind === 'blank') {
    const r = sw.screwGap / 2 - SCREW.head / 2 - 2.5;
    return [x0, -r, x1, r];
  }
  const rh = receptacleHoles(g.kind);
  if (rh && g.kind !== 'single') {
    // duplex: between the lower outlet and the plate's edge (or the upper one and the top edge)
    y1 = -(Math.max(...rh.ys) + rh.flats / 2 + 1.5);
    y0 = -edge;
  } else if (g.kind === 'single') {
    y1 = -(sw.screwGap / 2 + SCREW.head / 2 + 2.5);
    y0 = -edge;
  } else if (g.kind === 'keystone') {
    const ports = keystonePorts(g.ports ?? 1);
    const top = Math.max(...ports.map((q) => Math.abs(q.y))) + KEYSTONE.h / 2 + 3;
    y1 = -top;
    y0 = -(sw.screwGap / 2 - SCREW.head / 2 - 1.5);
  } else if (g.kind === 'toggle') {
    y1 = -(sw.screwGap / 2 + SCREW.head / 2 + 4.5);
    y0 = -edge;
  } else {
    y0 = -(sw.screwGap / 2 - SCREW.head / 2 - 1.5);
    y1 = -(/** @type {{h:number}} */ (sw.opening).h / 2 + 1.5);
  }
  if (y1 - y0 < 4) return null;
  return g.labelPos === 'above' ? [x0, -y1, x1, -y0] : [x0, y0, x1, y1];
}

/**
 * The label box beside each keystone port, in plate coordinates.
 * @param {PlateGang} g @param {number} cx @param {number} n gangs @param {PlateOptions} o
 * @returns {(number[] | null)[]} [x0, y0, x1, y1] per port, null where there's no room
 */
export function portLabelBoxes(g, cx, n, o) {
  const P = plateSize(n, o.size);
  const halfW = n === 1 ? P.w / 2 - o.chamfer - 0.25 : GANG / 2 - 0.25;
  return keystonePorts(g.ports ?? 1).map((q) => {
    const side = q.col === 0 ? (g.portSide === 'left' ? -1 : 1) : q.col;
    const inner = q.x + side * (KEYSTONE.w / 2 + o.jackFit / 2 + 1.5);
    const outer = side * halfW;
    const x0 = cx + Math.min(inner, outer), x1 = cx + Math.max(inner, outer);
    if (x1 - x0 < 5) return null;
    return [x0, q.y - KEYSTONE.h / 2, x1, q.y + KEYSTONE.h / 2];
  });
}

/**
 * @param {any} wasm @param {PlateGang[]} gangs @param {PlateOptions} o
 * @returns {{ part: import('./lock.js').Part, notes: string[] }}
 */
export function buildPlate(wasm, gangs, o) {
  const k = makeKit(wasm);
  const n = gangs.length;
  const P = plateSize(n, o.size);
  const xs = gangCenters(n);
  const D = o.depth;
  /** @type {string[]} */
  const notes = [];
  try {
    let plate = k.rboxTop(-P.w / 2, -P.h / 2, P.w / 2, P.h / 2, 0, D, 2.5, o.chamfer);
    let raised = false;
    const hollow = k.rbox(-P.w / 2 + o.skirt, -P.h / 2 + o.skirt, P.w / 2 - o.skirt, P.h / 2 - o.skirt, -1, D - o.face, 1.5);
    plate = k.cut(plate, [hollow]);
    const bosses = [];
    const cuts = [];
    gangs.forEach((g, i) => {
      const sw = SWITCHES[g.kind];
      const cx = xs[i];
      const rh = receptacleHoles(g.kind);
      if (rh) {
        for (const y of rh.ys) {
          const hole = k.cyl(cx, y, -1, D + 2, rh.d / 2);
          cuts.push(rh.flats ? k.keep(hole.intersect(k.box([cx - rh.d, y - rh.flats / 2, -2], [cx + rh.d, y + rh.flats / 2, D + 3]))) : hole);
        }
      } else if (sw.opening) {
        const ow = sw.opening.w + 0.4, oh = sw.opening.h + 0.4;
        cuts.push(k.rbox(cx - ow / 2, -oh / 2, cx + ow / 2, oh / 2, -1, D + 1, g.kind === 'decora' || g.kind === 'dcombo' ? 1.5 : 1));
      }
      if (g.kind === 'keystone') {
        const jw = KEYSTONE.w + o.jackFit, jh = KEYSTONE.h + o.jackFit;
        for (const q of keystonePorts(g.ports ?? 1)) {
          const x = cx + q.x;
          cuts.push(k.box([x - jw / 2, q.y - jh / 2, -1], [x + jw / 2, q.y + jh / 2, D + 1]));
          // thin the face around the opening so the jack's latch and hook reach over it; the jack hooks in at one
          // end and swings in at the other, so leave more room above and below than at the sides
          if (o.face > o.jackPanel + 0.05) cuts.push(k.box([x - jw / 2 - 1.5, q.y - jh / 2 - 4, -1], [x + jw / 2 + 1.5, q.y + jh / 2 + 4, D - o.jackPanel]));
        }
      }
      if (g.pocket?.length) {
        // a shallow pocket the lock frame's foot drops into, so it lines up and glues in place
        const cs = new wasm.CrossSection(g.pocket, 'EvenOdd');
        const m = cs.extrude(1.6);
        cuts.push(k.keep(m.translate([0, 0, D - 0.6])));
        cs.delete(); m.delete();
      }
      for (const sy of screwYs(g.kind)) {
        bosses.push(k.cyl(cx, sy, 0.2, D - o.face - 0.1, 4.5));
        cuts.push(k.cyl(cx, sy, -1, D + 2, SCREW.hole / 2));
        const cs = (SCREW.head - SCREW.hole) / 2;
        cuts.push(k.cyl(cx, sy, D - cs, cs + 0.01, SCREW.hole / 2, SCREW.head / 2));
      }
    });
    plate = k.cut(k.union([plate, ...bosses]), cuts);
    const labels = [];
    gangs.forEach((g, i) => {
      if (!g.label?.text.trim()) return;
      let box = gangLabelBox(g, xs[i], n, o);
      if (!box) {
        notes.push(`Gang ${i + 1}: there's no room for a label ${g.labelPos} on this plate size.`);
        return;
      }
      if (g.covered && box[1] < g.covered[1] && box[3] > g.covered[0]) {
        // keep the part of the label's space that the lock leaves showing
        const above = [box[0], Math.max(box[1], g.covered[1] + 0.8), box[2], box[3]];
        const below = [box[0], box[1], box[2], Math.min(box[3], g.covered[0] - 0.8)];
        const best = above[3] - above[1] >= below[3] - below[1] ? above : below;
        if (best[3] - best[1] < 3.5) {
          notes.push(`Gang ${i + 1}: the lock covers the plate's label there; put it on the ${g.kind === 'toggle' ? 'arm' : 'lid'}${g.kind === 'toggle' ? ', or move the plate label' : ''}.`);
          return;
        }
        box = best;
      }
      const spec = g.label;
      const shape = labelShape(spec.text, spec.style, { maxW: box[2] - box[0], maxH: Math.min(spec.maxH, box[3] - box[1]) });
      if (!shape) return;
      if (shape.missing.length) notes.push(`Unknown icon: ${shape.missing.map((m) => `{${m}}`).join(', ')}.`);
      const solid = k.keep(labelSolid(wasm, shape, spec.style, ...labelCenter(box, shape, spec.align), spec.depth + 0.01));
      const r = placeLabel(k, plate, solid, D, spec);
      plate = r.body;
      if (r.label) labels.push(r.label);
      if (spec.mode === 'raised') raised = true;
    });
    gangs.forEach((g, i) => {
      if (g.kind !== 'keystone' || !g.portLabels) return;
      const boxes = portLabelBoxes(g, xs[i], n, o);
      // one letter size for every port in the gang: the smallest any label needs to fit
      let scale = 1;
      boxes.forEach((box, j) => {
        const spec = g.portLabels?.[j];
        if (!box || !spec?.text.trim()) return;
        const h = Math.min(spec.maxH, box[3] - box[1]);
        const sh = labelShape(spec.text, spec.style, { maxW: box[2] - box[0], maxH: h });
        if (sh && sh.height < h * 0.97) scale = Math.min(scale, sh.height / h);
      });
      const tallest = Math.max(0, ...boxes.map((b, j) => (b && g.portLabels?.[j]?.text.trim() ? Math.min(/** @type {any} */ (g.portLabels[j]).maxH, b[3] - b[1]) : 0)));
      if (tallest && tallest * scale < 3) notes.push(`Gang ${i + 1}: the port labels come out about ${(tallest * scale).toFixed(1)} mm tall to fit beside the ports; shorter words print sharper.`);
      boxes.forEach((box, j) => {
        const spec = g.portLabels?.[j];
        if (!spec?.text.trim()) return;
        if (!box) {
          notes.push(`Gang ${i + 1}, port ${j + 1}: there's no room beside the port for a label on this plate.`);
          return;
        }
        const shape = labelShape(spec.text, spec.style, { maxW: box[2] - box[0], maxH: Math.min(spec.maxH, box[3] - box[1]) * scale });
        if (!shape) return;
        if (shape.missing.length) notes.push(`Unknown icon: ${shape.missing.map((m) => `{${m}}`).join(', ')}.`);
        const solid = k.keep(labelSolid(wasm, shape, spec.style, ...labelCenter(box, shape, spec.align), spec.depth + 0.01));
        const r = placeLabel(k, plate, solid, D, spec);
        plate = r.body;
        if (r.label) labels.push(r.label);
        if (spec.mode === 'raised') raised = true;
      });
    });
    // keystone: a label above the ports and one below
    gangs.forEach((g, i) => {
      if (!g.aboveBelow) return;
      g.aboveBelow.forEach((spec, j) => {
        if (!spec?.text.trim()) return;
        const box = gangLabelBox({ ...g, labelPos: j === 0 ? 'above' : 'below' }, xs[i], n, o);
        if (!box) {
          notes.push(`Gang ${i + 1}: there's no room ${j === 0 ? 'above' : 'below'} the ${g.kind === 'keystone' ? 'ports' : 'outlets'} for a label on this plate.`);
          return;
        }
        const shape = labelShape(spec.text, spec.style, { maxW: box[2] - box[0], maxH: Math.min(spec.maxH, box[3] - box[1]) });
        if (!shape) return;
        if (shape.missing.length) notes.push(`Unknown icon: ${shape.missing.map((m) => `{${m}}`).join(', ')}.`);
        if (shape.height < 3) notes.push(`Gang ${i + 1}: the label ${j === 0 ? 'above' : 'below'} the ${g.kind === 'keystone' ? 'ports' : 'outlets'} comes out under 3 mm tall; fewer words print sharper.`);
        const solid = k.keep(labelSolid(wasm, shape, spec.style, ...labelCenter(box, shape, spec.align), spec.depth + 0.01));
        const r = placeLabel(k, plate, solid, D, spec);
        plate = r.body;
        if (r.label) labels.push(r.label);
        if (spec.mode === 'raised') raised = true;
      });
    });
    // lock frames built onto the face make one piece, which then prints face up
    if (o.frames?.length) {
      const fs = o.frames.map((f) => k.keep(new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(f.positions), triVerts: new Uint32Array(f.indices) }))));
      plate = k.union([plate, ...fs]);
    }
    // raised labels stand on the face, so the plate prints face up with them on top
    const up = o.faceUp || raised;
    const flip = (/** @type {any} */ m) => (up ? m : k.keep(k.keep(m.rotate([180, 0, 0])).translate([0, 0, D])));
    const pieces = [{ name: 'Wall plate', wall: toMesh(plate), print: toMesh(flip(plate)), filament: 1 }];
    if (labels.length) {
      const lb = k.union(labels);
      pieces.push({ name: 'Plate labels', wall: toMesh(lb), print: toMesh(flip(lb)), filament: 2 });
    }
    return { part: { name: `${n}-gang wall plate`, role: 'plate', pieces, hinge: null, ...(raised ? { pauseZ: D, below: !!o.frames?.length, faceUp: true } : {}) }, notes, faceUp: up };
  } finally {
    k.free();
  }
}
