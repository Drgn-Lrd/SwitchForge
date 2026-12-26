/**
 * A printed wall plate, 1 to 4 gangs, with a label for each gang inlaid in its
 * face. It prints face down, so the labels are the first layers on the bed and
 * come out flat and sharp. Wall coordinates: z = 0 at the wall, the plate's face
 * at z = depth.
 */
import { SWITCHES, SCREW, plateSize, gangCenters, GANG } from './dims.js';
import { makeKit, toMesh } from './geom.js';
import { labelShape, labelSolid } from './label.js';

/**
 * @typedef {object} PlateOptions
 * @property {'standard'|'midway'|'jumbo'} size
 * @property {number} depth how far the face stands off the wall, mm
 * @property {number} face face thickness, mm
 * @property {number} skirt side wall thickness, mm
 * @property {number} chamfer front edge chamfer, mm
 */
/** @type {PlateOptions} */
export const PLATE_DEFAULTS = { size: 'standard', depth: 5.5, face: 2.6, skirt: 1.8, chamfer: 1.2 };

/**
 * @typedef {object} PlateGang
 * @property {'toggle'|'decora'|'blank'} kind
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
  const halfW = n === 1 ? P.w / 2 - o.chamfer - 2.5 : GANG / 2 - 2.5;
  const x0 = cx - halfW, x1 = cx + halfW;
  const sw = SWITCHES[g.kind];
  const edge = P.h / 2 - o.chamfer - 2.5;
  let y0, y1;
  if (g.kind === 'blank') {
    const r = sw.screwGap / 2 - SCREW.head / 2 - 2.5;
    return [x0, -r, x1, r];
  }
  if (g.kind === 'toggle') {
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
    const hollow = k.rbox(-P.w / 2 + o.skirt, -P.h / 2 + o.skirt, P.w / 2 - o.skirt, P.h / 2 - o.skirt, -1, D - o.face, 1.5);
    plate = k.cut(plate, [hollow]);
    const bosses = [];
    const cuts = [];
    gangs.forEach((g, i) => {
      const sw = SWITCHES[g.kind];
      const cx = xs[i];
      if (sw.opening) {
        const ow = sw.opening.w + 0.4, oh = sw.opening.h + 0.4;
        cuts.push(k.rbox(cx - ow / 2, -oh / 2, cx + ow / 2, oh / 2, -1, D + 1, g.kind === 'decora' ? 1.5 : 1));
      }
      for (const sy of [-sw.screwGap / 2, sw.screwGap / 2]) {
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
      const box = gangLabelBox(g, xs[i], n, o);
      if (!box) {
        notes.push(`Gang ${i + 1}: there's no room for a label ${g.labelPos} on this plate size.`);
        return;
      }
      if (g.covered && box[1] < g.covered[1] && box[3] > g.covered[0]) {
        notes.push(`Gang ${i + 1}: the lock cover hides the plate's label there; put it on the ${g.kind === 'decora' ? 'lid' : 'arm or a panel'}${g.kind === 'toggle' ? ', or move the plate label' : ''}.`);
      }
      const spec = g.label;
      const shape = labelShape(spec.text, spec.style, { maxW: box[2] - box[0], maxH: Math.min(spec.maxH, box[3] - box[1]) });
      if (!shape) return;
      if (shape.missing.length) notes.push(`Unknown icon: ${shape.missing.map((m) => `{${m}}`).join(', ')}.`);
      const solid = k.keep(labelSolid(wasm, shape, spec.style, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2, spec.depth + 0.01));
      const placed = k.keep(solid.translate([0, 0, D - spec.depth]));
      const inPlate = k.keep(placed.intersect(plate));
      plate = k.keep(plate.subtract(placed));
      if (spec.mode === 'inlay') labels.push(inPlate);
    });
    const flip = (/** @type {any} */ m) => k.keep(k.keep(m.rotate([180, 0, 0])).translate([0, 0, D]));
    const pieces = [{ name: 'Wall plate', wall: toMesh(plate), print: toMesh(flip(plate)), filament: 1 }];
    if (labels.length) {
      const lb = k.union(labels);
      pieces.push({ name: 'Plate labels', wall: toMesh(lb), print: toMesh(flip(lb)), filament: 2 });
    }
    return { part: { name: `${n}-gang wall plate`, role: 'plate', pieces, hinge: null }, notes };
  } finally {
    k.free();
  }
}
