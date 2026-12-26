/**
 * Switch lock covers. Each one goes over the existing wall plate and is held by
 * the plate's own two screws (a little longer ones). A raised frame stands around
 * the switch, and a swing arm (toggle) or lid (Decora) on a hinge flips over it.
 *
 * Toggle: the arm crosses the window at the toggle's pivot height, in front of the
 * lever, so the lever can't swing past it whichever way it's set. Decora: the lid
 * covers the whole rocker, so it can't be pressed.
 *
 * The hinge pin is a piece of 1.75 mm filament. Coordinates: wall coordinates for
 * one gang, X right, Y up, Z out from the face of the wall plate (z = 0 is the
 * plate's face, where the cover sits).
 */
import { SWITCHES, SCREW } from './dims.js';
import { makeKit, toMesh, rot2, rotBox } from './geom.js';
import { labelShape, labelSolid } from './label.js';

/**
 * @typedef {object} LockOptions
 * @property {'toggle'|'decora'} kind
 * @property {'left'|'right'|'top'} hinge which side the hinge is on (top: Decora only)
 * @property {number} armHeight underside of the arm or lid above the plate face, mm
 * @property {number} windowW window width (across), mm
 * @property {number} windowH window height, mm
 * @property {number} wall frame wall thickness, mm
 * @property {number} armT arm or lid thickness, mm
 * @property {number} armW toggle arm width, mm (the Decora lid covers the whole frame)
 * @property {number} reach how far the arm or lid reaches past the frame, as a finger tab, mm
 * @property {number} strapT strap thickness, mm
 * @property {number} pinBase pin hole in the frame's knuckles (holds the pin), mm
 * @property {number} pinArm pin hole in the arm's knuckle (turns on the pin), mm
 * @property {number} catchH height of the snap bump that keeps it shut, mm
 * @property {'none'|'below'|'above'|'both'} panel label panels on the strap (toggle)
 * @property {number} panelH label panel height, mm
 */

/** @type {Record<'toggle'|'decora', LockOptions>} */
export const LOCK_DEFAULTS = {
  toggle: {
    kind: 'toggle', hinge: 'left', armHeight: 9, windowW: 16, windowH: 32, wall: 3, armT: 4, armW: 12, reach: 6,
    strapT: 2.4, pinBase: 1.95, pinArm: 2.05, catchH: 0.5, panel: 'none', panelH: 16,
  },
  decora: {
    kind: 'decora', hinge: 'left', armHeight: 7, windowW: 34, windowH: 67.4, wall: 2.4, armT: 3, armW: 0, reach: 6,
    strapT: 2.4, pinBase: 1.95, pinArm: 2.05, catchH: 0.5, panel: 'none', panelH: 16,
  },
};

const RK = 3; // knuckle radius
const GAP_K = 0.5; // between the arm's knuckle and the frame
const GAP_END = 0.3; // between knuckles along the pin

/**
 * @typedef {object} LabelSpec
 * @property {string} text
 * @property {import('./label.js').LabelStyle} style
 * @property {number} depth mm
 * @property {'inlay'|'cut'} mode inlay: a separate part in a second color, flush; cut: cut into the face, one color
 * @property {number} maxH tallest the label may be, mm
 */

/**
 * @typedef {object} PartPiece
 * @property {string} name
 * @property {import('./geom.js').Mesh} wall mesh as it sits on the wall
 * @property {import('./geom.js').Mesh} print mesh turned for printing
 * @property {number} filament 1 = body, 2 = label
 */
/**
 * @typedef {object} Part
 * @property {string} name
 * @property {'base'|'arm'|'plate'} role
 * @property {PartPiece[]} pieces
 * @property {{ point: number[], dir: number[], angleMax: number } | null} hinge for the preview: arm turns about this
 */

/**
 * Where everything sits for these options, without building any solids.
 * @param {LockOptions} o
 */
export function lockLayout(o) {
  const sw = SWITCHES[o.kind];
  const turn = o.hinge === 'right' ? 180 : o.hinge === 'top' ? -90 : 0;
  const hingeTop = o.hinge === 'top';
  // local frame: the hinge is on the -X side
  const lw = hingeTop ? o.windowH : o.windowW;
  const lh = hingeTop ? o.windowW : o.windowH;
  const Xo = lw / 2 + o.wall, Yo = lh / 2 + o.wall;
  const axisX = -(Xo + RK + GAP_K);
  const armTop = o.armHeight + o.armT;
  const zc = armTop - RK;
  const armW = o.kind === 'decora' ? 2 * Yo : Math.min(o.armW, 2 * Yo - 2);
  const kb = o.kind === 'decora' ? 7 : 5;
  const Lh = o.kind === 'decora' ? Math.min(2 * Yo - 6, hingeTop ? 34 : 50) : Math.min(armW + 2 * kb - 2 * GAP_END + 0.6, 2 * Yo - 2);
  const ak = Lh / 2 - kb - GAP_END; // the arm knuckle runs from -ak to ak
  const xEnd = Xo + o.reach;
  // local footprint of the frame and hinge
  const local = [axisX - RK - 0.2, -Math.max(Yo, Lh / 2), Xo, Math.max(Yo, Lh / 2)];
  const fp = rotBox(local, turn);
  const half = sw.screwGap / 2;
  const tabX = SCREW.head / 2 + 3, tabY = half + SCREW.head / 2 + 3.2;
  let strap = [Math.min(fp[0], -tabX), Math.min(fp[1], -tabY), Math.max(fp[2], tabX), Math.max(fp[3], tabY)];
  /** @type {{ box: number[], where: 'below'|'above' }[]} */
  const panels = [];
  if (o.kind === 'toggle' && o.panel !== 'none') {
    if (o.panel === 'below' || o.panel === 'both') {
      panels.push({ box: [strap[0], strap[1] - o.panelH, strap[2], strap[1]], where: 'below' });
    }
    if (o.panel === 'above' || o.panel === 'both') {
      panels.push({ box: [strap[0], strap[3], strap[2], strap[3] + o.panelH], where: 'above' });
    }
    for (const p of panels) strap = [strap[0], Math.min(strap[1], p.box[1]), strap[2], Math.max(strap[3], p.box[3])];
  }
  // the arm's label area on its outer face, in world (gang) coordinates
  const armArea = rotBox([-Xo + 1.6, -armW / 2 + 1.3, xEnd - 1.6, armW / 2 - 1.3], turn);
  const openEnd = rot2(2 * axisX - xEnd, 0, turn); // where the arm's tip lands when open
  return { sw, turn, lw, lh, Xo, Yo, axisX, armTop, zc, armW, kb, Lh, ak, xEnd, strap, panels, armArea, openEnd, screwY: half };
}

/**
 * Build one lock cover.
 * @param {any} wasm
 * @param {LockOptions} o
 * @param {{ arm: LabelSpec | null, panel: LabelSpec | null }} labels
 * @returns {{ parts: Part[], notes: string[], layout: ReturnType<typeof lockLayout> }}
 */
export function buildLock(wasm, o, labels) {
  const k = makeKit(wasm);
  const L = lockLayout(o);
  const { Xo, Yo, axisX, zc, armW, Lh, ak, xEnd, turn } = L;
  /** @type {string[]} */
  const notes = [];
  try {
    // ---------- frame and hinge, built with the hinge on -X, then turned
    const frameOuter = k.rboxTop(-Xo, -Yo, Xo, Yo, o.strapT - 0.05, o.armHeight, 2, 0.6);
    const knuckles = [];
    for (const s of [-1, 1]) {
      const y0 = s > 0 ? ak + GAP_END : -Lh / 2, y1 = s > 0 ? Lh / 2 : -(ak + GAP_END);
      knuckles.push(k.box([axisX - RK, y0, o.strapT - 0.05], [-Xo + 0.8, y1, zc]));
      knuckles.push(k.box([axisX - RK, y0, zc - 0.01], [axisX, y1, zc + RK])); // flat on top, like the arm
      knuckles.push(k.cylY(axisX, zc, y0, y1, RK));
    }
    let frame = k.union([frameOuter, ...knuckles]);
    // snap dimples in the frame's top, under the arm's bumps
    const bumpX = Xo - o.wall / 2;
    const bumpYs = o.kind === 'decora' ? [-L.lh / 4, L.lh / 4] : [0];
    const cuts = [
      k.box([-L.lw / 2, -L.lh / 2, -1], [L.lw / 2, L.lh / 2, o.armHeight + 5]),
      k.teardropY(axisX, zc, -Lh / 2 - 1, Lh / 2 + 1, o.pinBase / 2, 1),
    ];
    if (o.catchH > 0) for (const by of bumpYs) cuts.push(k.sphere(bumpX, by, o.armHeight - o.catchH - 0.1 + 1.2, 1.2));
    frame = k.cut(frame, cuts);
    frame = k.keep(frame.rotate([0, 0, turn]));

    // ---------- strap, in gang coordinates
    const S = L.strap;
    let strap = k.rboxTop(S[0], S[1], S[2], S[3], 0, o.strapT, 3, 0.6);
    const win = rotBox([-L.lw / 2, -L.lh / 2, L.lw / 2, L.lh / 2], turn);
    const screwCuts = [k.box([win[0], win[1], -1], [win[2], win[3], o.strapT + 1])];
    for (const sy of [-L.screwY, L.screwY]) {
      screwCuts.push(k.cyl(0, sy, -1, o.strapT + 2, SCREW.hole / 2));
      const cs = (SCREW.head - SCREW.hole) / 2;
      screwCuts.push(k.cyl(0, sy, o.strapT - cs, cs + 0.01, SCREW.hole / 2, SCREW.head / 2));
      screwCuts.push(k.cyl(0, sy, o.strapT, 20, SCREW.head / 2 + 0.3)); // room for the driver above the head
    }
    let base = k.cut(k.union([strap, frame]), screwCuts);
    if (o.strapT - (SCREW.head - SCREW.hole) / 2 < 0.4) notes.push('The strap is thin for the screw heads; make it at least 2.2 mm.');

    // ---------- arm or lid, with the hinge on -X, closed, then turned
    let arm = k.rbox(axisX, -armW / 2, xEnd, armW / 2, o.armHeight, L.armTop, 0.01);
    if (xEnd > Xo) {
      // round the corners at the free end
      const tip = k.rbox(axisX + 1, -armW / 2, xEnd, armW / 2, o.armHeight, L.armTop, Math.min(3, armW / 2));
      const root = k.box([axisX, -armW / 2, o.armHeight], [axisX + 6, armW / 2, L.armTop]);
      arm = k.union([tip, root]);
    }
    const armParts = [arm, k.cylY(axisX, zc, -ak, ak, RK), k.box([axisX - RK, -ak, zc], [axisX, ak, L.armTop])];
    if (o.catchH > 0) {
      for (const by of bumpYs) {
        const sph = k.sphere(bumpX, by, o.armHeight - o.catchH + 1.0, 1.0);
        armParts.push(k.keep(sph.intersect(k.box([bumpX - 2, by - 2, o.armHeight - 2], [bumpX + 2, by + 2, o.armHeight + 0.01]))));
      }
    }
    arm = k.union(armParts);
    const notch = [];
    for (const s of [-1, 1]) {
      const y0 = s > 0 ? ak : -(Lh / 2 + GAP_END + 0.2), y1 = s > 0 ? Lh / 2 + GAP_END + 0.2 : -ak;
      notch.push(k.box([axisX - RK - 2, y0, o.armHeight - 5], [-Xo + 1.2, y1, L.armTop + 1]));
    }
    notch.push(k.teardropY(axisX, zc, -Lh / 2 - 1, Lh / 2 + 1, o.pinArm / 2, -1));
    arm = k.cut(arm, notch);
    arm = k.keep(arm.rotate([0, 0, turn]));

    // ---------- labels
    /** @type {any} */
    let armLabel = null;
    /** @type {any[]} */
    const panelLabels = [];
    if (labels.arm?.text.trim()) {
      const A = L.armArea;
      const spec = labels.arm;
      const shape = labelShape(spec.text, spec.style, { maxW: A[2] - A[0], maxH: Math.min(spec.maxH, A[3] - A[1]) });
      if (shape) {
        if (shape.missing.length) notes.push(`Unknown icon: ${shape.missing.map((m) => `{${m}}`).join(', ')}.`);
        const solid = k.keep(labelSolid(wasm, shape, spec.style, (A[0] + A[2]) / 2, (A[1] + A[3]) / 2, spec.depth + 0.01));
        const placed = k.keep(solid.translate([0, 0, L.armTop - spec.depth]));
        const inArm = k.keep(placed.intersect(arm));
        arm = k.keep(arm.subtract(placed));
        if (spec.mode === 'inlay') armLabel = inArm;
        if (shape.height < 3) notes.push('The arm label is under 3 mm tall; fewer words will print sharper.');
      }
    }
    for (const p of L.panels) {
      const spec = labels.panel ?? labels.arm;
      if (!spec?.text.trim()) continue;
      const B = p.box;
      const m = 2;
      const inner = p.where === 'below' ? [B[0] + m, B[1] + m, B[2] - m, B[3] - 0.5] : [B[0] + m, B[1] + 0.5, B[2] - m, B[3] - m];
      const shape = labelShape(spec.text, spec.style, { maxW: inner[2] - inner[0], maxH: Math.min(spec.maxH, inner[3] - inner[1]) });
      if (!shape) continue;
      const solid = k.keep(labelSolid(wasm, shape, spec.style, (inner[0] + inner[2]) / 2, (inner[1] + inner[3]) / 2, spec.depth + 0.01));
      const placed = k.keep(solid.translate([0, 0, o.strapT - spec.depth]));
      const inBase = k.keep(placed.intersect(base));
      base = k.keep(base.subtract(placed));
      if (spec.mode === 'inlay') panelLabels.push(inBase);
    }

    // ---------- print poses: base flat on the bed as it is; arm face down
    const flip = (/** @type {any} */ m) => k.keep(k.keep(m.rotate([180, 0, 0])).translate([0, 0, L.armTop]));
    /** @type {Part[]} */
    const parts = [];
    const basePieces = [{ name: 'Lock base', wall: toMesh(base), print: toMesh(base), filament: 1 }];
    if (panelLabels.length) {
      const pl = k.union(panelLabels);
      basePieces.push({ name: 'Panel label', wall: toMesh(pl), print: toMesh(pl), filament: 2 });
    }
    parts.push({ name: o.kind === 'decora' ? 'Decora lock base' : 'Toggle lock base', role: 'base', pieces: basePieces, hinge: null });
    const armPieces = [{ name: o.kind === 'decora' ? 'Lid' : 'Arm', wall: toMesh(arm), print: toMesh(flip(arm)), filament: 1 }];
    if (armLabel) armPieces.push({ name: 'Label', wall: toMesh(armLabel), print: toMesh(flip(armLabel)), filament: 2 });
    const [px, py] = rot2(axisX, 0, turn);
    const [dx, dy] = rot2(0, -1, turn); // turning about local -Y lifts the free end out from the wall
    parts.push({ name: o.kind === 'decora' ? 'Decora lock lid' : 'Toggle lock arm', role: 'arm', pieces: armPieces, hinge: { point: [px, py, zc], dir: [dx, dy, 0], angleMax: 180 } });
    return { parts, notes, layout: L };
  } finally {
    k.free();
  }
}

/** Filament pin length for the hinge, mm. @param {LockOptions} o */
export function pinLength(o) {
  return Math.round(lockLayout(o).Lh);
}
