/**
 * Turn locks: a flat piece held by one of the plate's screws that swivels on it. Turned in, a raised block stands in
 * the toggle's path and holds it on (up) or off (down); turned aside, the switch is free. Nothing to unscrew: tighten
 * the screw until the lock turns stiffly and stays where it's put.
 *
 * Wall coordinates for one gang: X right, Y up, Z out from the face of the wall plate (z = 0 is the plate's face).
 */
import { SWITCHES, SCREW } from './dims.js';
import { makeKit, toMesh } from './geom.js';
import { labelSolid, placeLabel, fitLabel } from './label.js';

/**
 * @typedef {object} SwivelOptions
 * @property {'toggle'|'combo'} kind toggle: on the screw below (or above) the toggle; combo: on the middle screw of a
 *   duplex-style switch and outlet, below its switch
 * @property {'up'|'down'} holds which way it keeps the toggle
 * @property {number} blockH how far the block stands out from the plate, mm
 * @property {number} t thickness of the flat part, mm
 */
export const SWIVEL_DEFAULTS = { blockH: 7, t: 3 };

const RING = 6; // radius of the round end around the screw
const CLEAR = 1.2; // between the block and the toggle's lever, where it comes out of the plate

/**
 * Where the turn lock sits, without building it.
 * @param {SwivelOptions} o
 */
export function swivelLayout(o) {
  const toggle = o.kind === 'toggle';
  // in the lock's own frame the screw is at 0 and the lever is up the Y axis, at d
  const screwY = toggle ? (o.holds === 'down' ? SWITCHES.toggle.screwGap / 2 : -SWITCHES.toggle.screwGap / 2) : 0;
  const leverY = toggle ? 0 : 19.45; // a combo device's switch is in its upper half
  const flip = toggle && o.holds === 'down'; // built holding up below the lever, then turned half round
  const d = Math.abs(leverY - screwY);
  const w = toggle ? 18 : 16;
  const span = toggle ? 10.3 : 8; // the block's height up the wall
  /** @type {'straight'|'beside'} */
  const shape = !toggle && o.holds === 'down' ? 'beside' : 'straight';
  // block, in the local frame [x0, y0, x1, y1]
  const block = shape === 'straight' ? [-w / 2, d - CLEAR - span, w / 2, d - CLEAR] : [-6, d + CLEAR, 11, d + CLEAR + span];
  const bar = shape === 'beside' ? [5.5, 0, 11, block[3]] : null; // runs up beside the lever to the block above it
  const toWorld = (/** @type {number[]} */ b) => (flip ? [-b[2], screwY - b[3], -b[0], screwY - b[1]] : [b[0], screwY + b[1], b[2], screwY + b[3]]);
  const local = [Math.min(-RING, block[0]), -RING, Math.max(RING, block[2]), Math.max(block[3], bar ? bar[3] : 0)];
  const strap = toWorld(local);
  const blockW = toWorld(block);
  const armArea = [blockW[0] + 0.25, blockW[1] + 0.25, blockW[2] - 0.25, blockW[3] - 0.25];
  const swing = Math.max(...[[local[0], local[1]], [local[2], local[3]], [local[0], local[3]], [local[2], local[1]]].map(([x, y]) => Math.hypot(x, y)));
  return { screwY, leverY, flip, d, w, span, shape, block, bar, local, strap, armArea, blockW, swing };
}

/**
 * Build a turn lock.
 * @param {any} wasm @param {SwivelOptions} o @param {import('./lock.js').LabelSpec | null} label
 */
export function buildSwivel(wasm, o, label) {
  const k = makeKit(wasm);
  const L = swivelLayout(o);
  const { CrossSection } = wasm;
  /** @type {string[]} */
  const notes = [];
  try {
    const b = L.block, t = o.t;
    // the flat part: the round end around the screw, widening up to the block
    const ring = k.keep(CrossSection.circle(RING, 48));
    /** @type {any} */
    let flat;
    if (L.shape === 'straight') {
      const top = k.keep(CrossSection.square([b[2] - b[0], 0.01]).translate([b[0], b[1]]));
      flat = k.keep(k.keep(CrossSection.hull([ring, top])).extrude(t));
    } else {
      const foot = k.keep(CrossSection.square([L.bar[2] - L.bar[0], 0.01]).translate([L.bar[0], RING * 0.6]));
      const hullF = k.keep(k.keep(CrossSection.hull([ring, foot])).extrude(t));
      flat = k.union([hullF, k.box([L.bar[0], 0, 0], [L.bar[2], b[3], t])]);
    }
    let body = k.union([flat, k.rbox(b[0], b[1], b[2], b[3], 0, o.blockH, 2)]);
    const cuts = [k.cyl(0, 0, -1, t + 2, SCREW.hole / 2 + 0.1)];
    const cs = (SCREW.head - SCREW.hole) / 2;
    cuts.push(k.cyl(0, 0, t - cs, cs + 0.01, SCREW.hole / 2 + 0.1, SCREW.head / 2 + 0.1));
    body = k.cut(body, cuts);
    if (L.flip) body = k.keep(body.rotate([0, 0, 180]));
    body = k.keep(body.translate([0, L.screwY, 0]));
    /** @type {any} */
    let lab = null;
    if (label?.text.trim()) {
      const A = L.armArea;
      // the block's corners are rounded (2 mm): keep the label 1/4 mm in from them too
      const B = L.blockW;
      const corners = [[B[0] + 2, B[1] + 2, -1, -1], [B[2] - 2, B[1] + 2, 1, -1], [B[2] - 2, B[3] - 2, 1, 1], [B[0] + 2, B[3] - 2, -1, 1]].map(([x, y, dx, dy]) => ({ c: [x, y], r: 2, dx, dy }));
      const fit = fitLabel(label.text, label.style, A, label.maxH, label.align, corners);
      const shape = fit?.shape;
      if (fit && shape) {
        if (shape.missing.length) notes.push(`Unknown icon: ${shape.missing.map((m) => `{${m}}`).join(', ')}.`);
        if (shape.height < 3) notes.push('The turn lock’s label is under 3 mm tall; fewer words will print sharper.');
        const solid = k.keep(labelSolid(wasm, shape, label.style, fit.cx, fit.cy, label.depth + 0.01));
        const r = placeLabel(k, body, solid, o.blockH, label);
        body = r.body;
        lab = r.label;
      }
    }
    const name = o.kind === 'combo' ? 'Combo turn lock' : 'Toggle turn lock';
    const pieces = [{ name: 'Turn lock', wall: toMesh(body), print: toMesh(body), filament: 1 }];
    if (lab) pieces.push({ name: 'Label', wall: toMesh(lab), print: toMesh(lab), filament: 2 });
    /** @type {import('./lock.js').Part[]} */
    const parts = [{ name, role: 'arm', pieces, hinge: { point: [0, L.screwY, 0], dir: [0, 0, 1], angleMax: 90 }, ...(label?.mode === 'raised' && label.text.trim() ? { pauseZ: o.blockH } : {}) }];
    return { parts, notes, layout: L };
  } finally {
    k.free();
  }
}
