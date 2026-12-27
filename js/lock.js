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
import { labelSolid, placeLabel, fitLabel } from './label.js';

/**
 * @typedef {object} LockOptions
 * @property {'toggle'|'decora'} kind
 * @property {'left'|'right'|'top'|'bottom'} hinge which side the hinge is on (top and bottom: full lids only)
 * @property {'arm'|'full'|'top'|'bottom'} cover toggle: an arm across the middle or a lid over it all;
 *   Decora: a lid over the top or bottom half of the rocker (the half that sticks out), or over it all
 * @property {number} coverFrac how much of the rocker a half lid covers, 0.25 to 0.6
 * @property {number} armHeight underside of the arm or lid above the plate face, mm
 * @property {number} windowW window width (across), mm
 * @property {number} windowH window height, mm
 * @property {number} wall frame wall thickness, mm
 * @property {number} armT arm or lid thickness, mm
 * @property {number} armW toggle arm width, mm
 * @property {number} reach how far the arm or lid reaches past the frame, as a finger tab, mm
 * @property {number} strapT strap thickness, mm
 * @property {number} pinBase pin hole in the frame's knuckles (holds the pin), mm
 * @property {number} pinArm pin hole in the arm's knuckle (turns on the pin), mm
 * @property {'filament'|'printed'} hingePin filament: a piece of 1.75 mm filament through all the knuckles;
 *   printed: short pins on the arm's knuckle snap down slots into holes in the frame's knuckles
 * @property {number} latch latch grip: how far the hook reaches under its nub, or how far the slim snap's pegs
 *   stand out from the arm, mm (0: no latch)
 * @property {boolean} [key] on a printed plate: a foot that drops into a pocket in the plate (false: the frame is built onto the plate)
 * @property {'side'|'up'|'down'} [tabDir] which way the finger tab sticks out: past the latch, or up or down the wall
 * @property {'hook'|'slim'} latchStyle hook: a springy finger at the tab's end hooks under a nub on the frame's side;
 *   slim: small pegs on both sides of the arm's tip snap into dips in two springy posts on the frame
 * @property {'none'|'below'|'above'|'both'} panel label panels on the strap (toggle)
 * @property {number} panelH label panel height, mm
 * @property {number} [maxHalf] the strap reaches no farther than this from the switch's center on either side, mm
 *   (so it stays clear of the next gang); otherwise it is as wide on the free side as on the hinge side
 * @property {'cover'|'plate'} mount cover: on a strap over the plate you have, on its screws;
 *   plate: straight on a printed plate, keyed into a shallow pocket in it and glued, with no strap
 */

/** @type {Record<'toggle'|'decora', LockOptions>} */
export const LOCK_DEFAULTS = {
  toggle: {
    kind: 'toggle', hinge: 'right', cover: 'arm', coverFrac: 0.45, armHeight: 4, windowW: 16, windowH: 32, wall: 3, armT: 3, armW: 8, reach: 6,
    strapT: 2.4, pinBase: 1.95, pinArm: 2.05, latch: 0.5, latchStyle: 'hook', tabDir: 'side', hingePin: 'filament', panel: 'none', panelH: 16, mount: 'cover',
  },
  decora: {
    kind: 'decora', hinge: 'right', cover: 'bottom', coverFrac: 0.45, armHeight: 7, windowW: 34, windowH: 67.4, wall: 2.4, armT: 3, armW: 0, reach: 6,
    strapT: 2.4, pinBase: 1.95, pinArm: 2.05, latch: 0.5, latchStyle: 'hook', tabDir: 'side', hingePin: 'filament', panel: 'none', panelH: 16, mount: 'cover',
  },
};

const GAP_K = 0.5; // between the arm's knuckle and the frame
const GAP_END = 0.3; // between knuckles along the pin
const KC = 1.24; // how far the arm knuckle's flat top reaches back from the pin
const KEY = 0.6; // on a printed plate, the frame's foot drops this far into a pocket in the plate's face
const POCKET_FIT = 0.15; // the pocket is this much bigger all round than the foot
const PIN_R = 1.0; // printed hinge pins
const PIN_L = 1.4; // how far each printed pin reaches into the frame's knuckle
const SLOT_W = 1.7; // the slot it snaps down, a little narrower than the pin

/**
 * @typedef {object} LabelSpec
 * @property {string} text
 * @property {import('./label.js').LabelStyle} style
 * @property {number} depth mm
 * @property {'inlay'|'cut'|'raised'} mode inlay: a separate part in a second color, flush; cut: cut into the face, one color;
 *   raised: standing on the face, one filament swapped at a pause where the text starts (the part prints face up)
 * @property {number} maxH tallest the label may be, mm
 * @property {import('./label.js').LabelAlign} [align] where it sits in its space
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
 * @property {number} [pauseZ] raised text starts this high in the print pose: pause there to swap filament
 * @property {boolean} [below] the raised text is lower than other parts of this piece, which take the swapped color too
 * @property {boolean} [faceUp] an arm or lid printing face up for its raised text: it needs supports under it
 */

/**
 * Where everything sits for these options, without building any solids.
 * @param {LockOptions} o
 */
export function lockLayout(o) {
  const sw = SWITCHES[o.kind];
  // a hinge at the top or bottom flips a full lid up or down; the local frame turns a quarter so its -X side is there
  const vertical = o.hinge === 'top' || o.hinge === 'bottom';
  if (vertical) o = { ...o, cover: 'full', tabDir: 'side' };
  const turn = o.hinge === 'right' ? 180 : o.hinge === 'top' ? 270 : o.hinge === 'bottom' ? 90 : 0;
  const plate = o.mount === 'plate';
  const baseZ = plate ? 0 : o.strapT;
  // local frame: the hinge is on the -X side
  const lw = vertical ? o.windowH : o.windowW, lh = vertical ? o.windowW : o.windowH;
  const Xo = lw / 2 + o.wall, Yo = lh / 2 + o.wall;
  const RK = Math.min(2.6, Math.max(2.2, o.armT - 0.7)); // knuckle radius: smaller on a thin, low arm
  // the hinge sits in over the frame's wall on that side, just clear of the opening, so the lock stays narrow there
  const axisX = -(lw / 2 + RK + GAP_K);
  const notchEnd = Math.max(-Xo + 1.2, axisX + RK + 1.9); // the arm's notches beside the frame's knuckles end here
  const armTop = o.armHeight + o.armT;
  const zc = armTop - RK;
  // the band the arm or lid covers, first in wall (gang) Y, then in the local frame
  const frac = Math.min(0.6, Math.max(0.25, o.coverFrac));
  /** @type {number[]} */
  let band;
  const isArm = o.kind === 'toggle' && o.cover === 'arm';
  if (isArm) band = [-Math.min(o.armW, 2 * Yo - 2) / 2, Math.min(o.armW, 2 * Yo - 2) / 2];
  else if (o.kind === 'decora' && o.cover === 'bottom') band = [-Yo, -lh / 2 + frac * lh];
  else if (o.kind === 'decora' && o.cover === 'top') band = [lh / 2 - frac * lh, Yo];
  else band = [-Yo, Yo];
  if (turn === 180) band = [-band[1], -band[0]];
  const bandH = band[1] - band[0];
  const yH = (band[0] + band[1]) / 2;
  const kb = isArm ? 5 : bandH >= 30 ? 7 : 6;
  const Lh = isArm ? Math.min(bandH + 2 * kb - 2 * GAP_END + 0.6, 2 * Yo - 2) : Math.min(bandH - 4, 50);
  const ak = Lh / 2 - kb - GAP_END; // the arm knuckle runs from yH - ak to yH + ak
  // hook latch sizes first: they don't depend on where the hook goes, and they set how far the lock reaches out.
  // A short finger (a low arm) can't bend far, so its hook is made shallower.
  /** @type {any} */
  let hk = null;
  if (o.latchStyle !== 'slim' && o.latch > 0) {
    const hookBot0 = 0.3;
    const Lf = o.armHeight - hookBot0;
    const ftMin = 0.9;
    const g = Math.min(o.latch, Math.max(0.2, (0.025 * Lf * Lf) / (1.5 * ftMin)));
    const nubP = Math.max(0.9, g + 0.3);
    const hookP = g + 0.15;
    const zNb = hookBot0 + 0.5 + hookP + 0.15;
    const hookTop = zNb - 0.15;
    const hookBot = hookTop - 0.5 - hookP;
    const ft = Math.min(1.8, Math.max(ftMin, (0.025 * Lf * Lf) / (1.5 * g)));
    hk = { kind: 'hook', g, shallow: g < o.latch - 0.01, nubP, zNb, ft, fw: Math.min(bandH - 2, 14), hookTop, hookP, hookBot, Lf, extra: nubP + 0.15 + ft };
  }
  const cap = vertical ? Infinity : o.maxHalf ?? Infinity; // farthest the strap's free edge may go (across the gang)
  // the raised frame ramps up from the strap (or plate) at 45 degrees on every side, the hinge's included; on a crowded
  // plate it stays short enough to leave room for the hook beside it
  const ramp = Math.max(0, Math.min(3, o.armHeight - baseZ - 0.3, cap - Xo - (hk ? hk.extra : 0)));
  // local footprint of the frame and hinge
  const padOut = 0;
  const local = [Math.min(axisX - RK - 0.2, -Xo - Math.max(padOut, ramp)), Math.min(-Yo - Math.max(padOut, ramp), yH - Lh / 2), Xo + Math.max(padOut, ramp), Math.max(Yo + Math.max(padOut, ramp), yH + Lh / 2)];
  if (!plate) {
    // the strap is as wide on the free side as on the hinge side, so the lock sits even on the switch
    local[2] = Math.max(local[2], Math.min(-local[0], cap));
    local[0] = Math.min(local[0], -local[2]);
  }
  // the hook latch's nub goes on the ramp's foot, and its finger hangs into a pocket in the strap there
  const edgeX = Xo + ramp;
  // latch: a snap hook at the tab, or two line-up pegs on the frame's top at the free end that fit holes under the arm
  /** @type {any} */
  let latch = null;
  if (o.latchStyle === 'slim' && o.latch > 0) {
    // two posts stand beside the arm's tip, each a springy finger with slots cut down beside it, and the arm's tip has a
    // small peg on each side that snaps into a dip in its post
    const g = Math.min(o.latch, 0.35);
    latch = { kind: 'slim', g, bx: Xo - o.wall / 2, pl: 4, pt: 1.2, gap: 0.15, pr: 0.8, zp: o.armHeight + o.armT / 2 };
  } else if (hk) latch = { ...hk, edgeX, fx: edgeX + hk.nubP + 0.15 };
  const hook = latch?.kind === 'hook' ? latch : null;
  // the finger tab: past the latch (side), or turned to stick up or down the wall from the arm's free end, which keeps
  // the lock narrow beside a neighbor and still leaves something to grab
  const tabDir = o.tabDir ?? 'side';
  /** @type {{ x0: number, x1: number, y0: number, y1: number } | null} */
  let tab = null;
  let xEnd = Math.max(Xo + o.reach, hook ? hook.fx + hook.ft + 1.5 : 0);
  if (tabDir !== 'side') {
    xEnd = Math.max(Xo + 1.5, hook ? hook.fx + hook.ft + 1.5 : 0);
    const sy = (tabDir === 'up' ? 1 : -1) * (turn === 180 ? -1 : 1);
    // inboard of the slim snap's posts (and their slots); on a toggle arm, clear of the lever
    const x1 = latch?.kind === 'slim' ? latch.bx - latch.pl / 2 - 0.9 : Xo;
    const x0 = Math.max(x1 - (isArm ? 6 : 10), isArm ? 3.6 : -Xo + 3);
    if (o.reach > 0 && x1 - x0 >= 2.5) tab = sy > 0 ? { x0, x1, y0: band[1] - 0.01, y1: band[1] + o.reach } : { x0, x1, y0: band[0] - o.reach, y1: band[0] + 0.01 };
  }
  const fp = rotBox(local, turn);
  const half = sw.screwGap / 2;
  /** @type {number[]} */
  let strap;
  /** @type {{ box: number[], where: 'below'|'above' }[]} */
  const panels = [];
  if (plate) {
    strap = fp;
  } else {
    const tabX = SCREW.head / 2 + 3, tabY = half + SCREW.head / 2 + 3.2;
    strap = [Math.min(fp[0], -tabX), Math.min(fp[1], -tabY), Math.max(fp[2], tabX), Math.max(fp[3], tabY)];
    if (o.kind === 'toggle' && o.panel !== 'none') {
      if (o.panel === 'below' || o.panel === 'both') panels.push({ box: [strap[0], strap[1] - o.panelH, strap[2], strap[1]], where: 'below' });
      if (o.panel === 'above' || o.panel === 'both') panels.push({ box: [strap[0], strap[3], strap[2], strap[3] + o.panelH], where: 'above' });
      for (const p of panels) strap = [strap[0], Math.min(strap[1], p.box[1]), strap[2], Math.max(strap[3], p.box[3])];
    }
  }
  // everything this cover takes up on the plate, latch included, for checking neighbors
  const latchBox = hook ? rotBox([Xo, yH - hook.fw / 2, hook.fx + hook.ft, yH + hook.fw / 2], turn) : null;
  const grow = (/** @type {number[]} */ a, /** @type {number[] | null} */ b) => (b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : a);
  const reachBox = grow(grow(grow(strap, latchBox), rotBox([Xo, band[0], xEnd, band[1]], turn)), tab ? rotBox([tab.x0, tab.y0, tab.x1, tab.y1], turn) : null);
  // the arm's label area on its outer face, in world (gang) coordinates
  const armArea = rotBox([notchEnd + 0.25, band[0] + 0.25, xEnd - 0.25, band[1] - 0.25], turn); // 1/4 mm in from the edges and the hinge notches
  const openEnd = rot2(2 * axisX - xEnd, yH, turn); // where the arm's tip lands when open
  const dowels = /** @type {number[][]} */ ([]);
  return { o, vertical, sw, turn, lw, lh, Xo, Yo, RK, ramp, axisX, notchEnd, armTop, zc, band, bandH, yH, kb, Lh, ak, xEnd, tab, latch, strap, reachBox, panels, armArea, openEnd, screwY: half, baseZ, dowels, plate };
}

/**
 * Build one lock cover.
 * @param {any} wasm
 * @param {LockOptions} o
 * @param {{ arm: LabelSpec | null, panel: LabelSpec | null }} labels
 * @returns {{ parts: Part[], notes: string[], layout: ReturnType<typeof lockLayout>, pocket: number[][][], keepOut: number[][] }}
 */
export function buildLock(wasm, o, labels) {
  const k = makeKit(wasm);
  const L = lockLayout(o);
  o = L.o;
  const { Xo, Yo, axisX, zc, Lh, ak, xEnd, turn, yH, band, baseZ, RK } = L;
  const SWEEP = Math.hypot(KC, RK); // farthest any of the arm knuckle reaches from the pin
  const { CrossSection } = wasm;
  /** @type {string[]} */
  const notes = [];
  /** A prism along Y from y0 to y1, from a profile in the XZ plane. @param {number[][]} pts @param {number} y0 @param {number} y1 */
  const prismY = (pts, y0, y1) => {
    const cs = k.keep(CrossSection.evenOdd([pts]));
    return k.keep(k.keep(k.keep(cs.extrude(y1 - y0)).rotate([90, 0, 0])).translate([0, y1, 0]));
  };
  try {
    // ---------- frame and hinge, built with the hinge on -X, then turned
    const z0 = L.plate ? 0 : baseZ - 0.05;
    const rp = L.ramp;
    const frameBody = rp > 0.2
      ? k.keep(wasm.Manifold.hull([k.rbox(-Xo - rp, -Yo - rp, Xo + rp, Yo + rp, z0, z0 + 0.01, 2 + rp), k.rboxTop(-Xo, -Yo, Xo, Yo, o.armHeight - 0.6, o.armHeight, 2, 0.4)]))
      : k.rboxTop(-Xo, -Yo, Xo, Yo, z0, o.armHeight, 2, 0.6);
    const frameParts = [frameBody];
    // the frame's knuckles grow out of the ramp: each one's outer side slopes down to the ramp's foot, so the hinge is
    // part of the frame's profile rather than a block standing on it
    for (const s of [-1, 1]) {
      const y0 = s > 0 ? yH + ak + GAP_END : yH - Lh / 2, y1 = s > 0 ? yH + Lh / 2 : yH - ak - GAP_END;
      const footX = Math.min(-Xo - rp, axisX - RK - 0.6);
      frameParts.push(k.keep(wasm.Manifold.hull([
        k.box([footX, y0, z0], [-Xo + 0.8, y1, z0 + 0.01]),
        k.box([axisX - 0.01, y0, z0], [-Xo + 0.8, y1, zc]),
        k.box([axisX - RK * 0.7, y0, zc - 0.01], [axisX, y1, zc + RK]), // flat on top, like the arm
        k.cylY(axisX, zc, y0, y1, RK),
      ])));
    }
    const slim = L.latch?.kind === 'slim' ? L.latch : null;
    const lt = L.latch?.kind === 'hook' ? L.latch : null;
    if (lt) {
      // the hook's nub: flat underneath (the hook catches it), sloped on top (the hook slides over it), standing out
      // from the frame's foot, past the ramp
      const x0 = lt.edgeX - 0.4, x1 = lt.edgeX + lt.nubP;
      frameParts.push(prismY([[x0, lt.zNb], [x1, lt.zNb], [x1, lt.zNb + 0.6], [x0, lt.zNb + 1.0 + lt.nubP]], yH - lt.fw / 2, yH + lt.fw / 2));
    }
    if (slim) for (const sy of [-1, 1]) {
      const yf = sy > 0 ? band[1] + slim.gap : band[0] - slim.gap; // the post's face toward the arm
      const y0 = sy > 0 ? yf : yf - slim.pt, y1 = sy > 0 ? yf + slim.pt : yf;
      frameParts.push(k.box([slim.bx - slim.pl / 2, y0, z0], [slim.bx + slim.pl / 2, y1, L.armTop - 0.3]));
    }
    let frame = k.union(frameParts);
    const cuts = [
      k.box([-L.lw / 2, -L.lh / 2, -1], [L.lw / 2, L.lh / 2, o.armHeight + 5]),
    ];
    // the frame's wall on the hinge side gives way where the arm's knuckle sits and swings
    cuts.push(k.cylY(axisX, zc, yH - ak - GAP_END, yH + ak + GAP_END, SWEEP + GAP_K));
    if (o.hingePin === 'printed') {
      // a hole in each frame knuckle's inner face for the arm's pin, and a slot down from the top that the pin snaps
      // down once; the slot also roofs the hole, so it prints without support
      for (const s2 of [-1, 1]) {
        const yi = yH + s2 * (ak + GAP_END); // the knuckle's inner face
        const ya = yi - s2 * 0.01, yb = yi + s2 * (PIN_L + 0.3);
        cuts.push(k.cylY(axisX, zc, Math.min(ya, yb), Math.max(ya, yb), PIN_R + 0.12));
        cuts.push(k.box([axisX - SLOT_W / 2, Math.min(ya, yb), zc], [axisX + SLOT_W / 2, Math.max(ya, yb), zc + RK + 1]));
      }
    } else cuts.push(k.teardropY(axisX, zc, yH - Lh / 2 - 1, yH + Lh / 2 + 1, o.pinBase / 2, 1));
    if (slim) for (const sy of [-1, 1]) {
      const yf = sy > 0 ? band[1] + slim.gap : band[0] - slim.gap;
      const yo = yf + sy * slim.pt; // the post's outer face
      const zs = z0 + 0.8; // slots go down to here, so the post can bend
      // a slot on each side of the post, so it stands free and springs outward as the peg passes
      for (const [a, b] of [[yf - sy * 0.6, yf], [yo, yo + sy * 0.6]]) cuts.push(k.box([slim.bx - slim.pl / 2 - 0.01, Math.min(a, b), zs], [slim.bx + slim.pl / 2 + 0.01, Math.max(a, b), L.armTop + 1]));
      // the dip the arm's peg snaps into
      cuts.push(k.sphere(slim.bx, yf + sy * (slim.g + 0.15 - 1.0), slim.zp, 1.0));
    }
    frame = k.cut(frame, cuts);
    frame = k.keep(frame.rotate([0, 0, turn]));
    // on a printed plate: a foot the shape of the frame's bottom drops into a matching pocket in the plate's face
    /** @type {number[][][]} */
    let pocket = [];
    if (L.plate && o.key !== false) {
      const foot = k.keep(frame.slice(0.05));
      frame = k.union([frame, k.keep(k.keep(foot.extrude(KEY + 0.05)).translate([0, 0, -KEY]))]);
      const grown = k.keep(foot.offset(POCKET_FIT, 'Miter', 2));
      pocket = grown.toPolygons().map((/** @type {any} */ ring) => ring.map((/** @type {any} */ p) => [p[0], p[1]]));
    }

    // ---------- strap, in gang coordinates (over the plate you have)
    let base = frame;
    /** @type {number[][]} [x0, y0, x1, y1, zFloor]: strap areas kept clear (a hook's pocket, a knuckle's channel), for joining straps */
    const keepOut = [];
    if (!L.plate) {
      const S = L.strap;
      let strap = k.rboxTop(S[0], S[1], S[2], S[3], 0, o.strapT, 3, 0.6);
      if (lt) {
        // a pocket through the strap beside the ramp, so the hook's finger can hang down long enough to bend
        const P = rotBox([lt.edgeX - 0.01, yH - lt.fw / 2 - 0.5, lt.fx + lt.ft + 0.5, yH + lt.fw / 2 + 0.5], turn);
        strap = k.cut(strap, [k.box([P[0], P[1], -1], [P[2], P[3], o.strapT + 1])]);
        keepOut.push([...P, -1]);
      }
      const win = rotBox([-L.lw / 2, -L.lh / 2, L.lw / 2, L.lh / 2], turn);
      const screwCuts = [k.box([win[0], win[1], -1], [win[2], win[3], o.strapT + 1])];
      for (const sy of [-L.screwY, L.screwY]) {
        screwCuts.push(k.cyl(0, sy, -1, o.strapT + 2, SCREW.hole / 2));
        const cs = (SCREW.head - SCREW.hole) / 2;
        screwCuts.push(k.cyl(0, sy, o.strapT - cs, cs + 0.01, SCREW.hole / 2, SCREW.head / 2));
        screwCuts.push(k.cyl(0, sy, o.strapT, 20, SCREW.head / 2 + 0.3)); // room for the driver above the head
      }
      // a low arm swings its knuckle close to the strap: lower the strap there, between the frame's knuckles
      const floor = Math.max(0.8, zc - SWEEP - 0.4);
      if (floor < o.strapT) {
        const ch = rotBox([axisX - RK - 1, yH - ak - GAP_END + 0.05, axisX + SWEEP + GAP_K, yH + ak + GAP_END - 0.05], turn);
        screwCuts.push(k.box([ch[0], ch[1], floor], [ch[2], ch[3], o.strapT + 0.1]));
        keepOut.push([...ch, floor]);
      }
      base = k.cut(k.union([strap, frame]), screwCuts);
      if (o.strapT - (SCREW.head - SCREW.hole) / 2 < 0.4) notes.push('The strap is thin for the screw heads; make it at least 2.2 mm.');
    }

    // ---------- arm or lid, with the hinge on -X, closed, then turned
    const r = Math.min(3, L.bandH / 2);
    const tip = k.rbox(axisX + 1, band[0], xEnd, band[1], o.armHeight, L.armTop, r);
    const root = k.box([axisX, band[0], o.armHeight], [axisX + 6, band[1], L.armTop]);
    // the knuckle, with a flat top so the arm prints face down, chamfered at the back so it swings low over the strap
    const knuckleTop = prismY([[axisX + 0.01, zc - 0.01], [axisX + 0.01, L.armTop], [axisX - KC, L.armTop], [axisX - RK, zc]], yH - ak, yH + ak);
    const armParts = [tip, root, k.cylY(axisX, zc, yH - ak, yH + ak, RK), knuckleTop];
    if (L.tab) armParts.push(k.rbox(L.tab.x0, L.tab.y0, L.tab.x1, L.tab.y1, o.armHeight, L.armTop, Math.min(2, (L.tab.x1 - L.tab.x0) / 2 - 0.01)));
    if (lt) {
      // a springy finger hangs from the tab; its hook snaps under the nub
      armParts.push(k.box([lt.fx, yH - lt.fw / 2, lt.hookBot], [lt.fx + lt.ft, yH + lt.fw / 2, o.armHeight + 0.01]));
      armParts.push(prismY([[lt.fx + 0.01, lt.hookTop], [lt.fx - lt.hookP, lt.hookTop], [lt.fx - lt.hookP, lt.hookTop - 0.5], [lt.fx + 0.01, lt.hookTop - 0.5 - lt.hookP]], yH - lt.fw / 2, yH + lt.fw / 2));
    }
    let arm = k.union(armParts);
    // the slim snap's pegs, one on each side of the arm's tip
    if (slim) {
      const pegs = [-1, 1].map((sy) => {
        const ye = sy > 0 ? band[1] : band[0];
        const sph = k.sphere(slim.bx, ye - sy * (slim.pr - slim.g), slim.zp, slim.pr);
        const half = sy > 0 ? k.box([slim.bx - 2, ye - 0.01, slim.zp - 2], [slim.bx + 2, ye + 2, slim.zp + 2]) : k.box([slim.bx - 2, ye - 2, slim.zp - 2], [slim.bx + 2, ye + 0.01, slim.zp + 2]);
        return k.keep(sph.intersect(half));
      });
      arm = k.union([arm, ...pegs]);
    }
    const notch = [];
    for (const s of [-1, 1]) {
      const y0 = s > 0 ? yH + ak : yH - (Lh / 2 + GAP_END + 0.2), y1 = s > 0 ? yH + Lh / 2 + GAP_END + 0.2 : yH - ak;
      notch.push(k.box([axisX - RK - 2, y0, o.armHeight - 5], [L.notchEnd, y1, L.armTop + 1]));
    }
    if (o.hingePin !== 'printed') notch.push(k.teardropY(axisX, zc, yH - Lh / 2 - 1, yH + Lh / 2 + 1, o.pinArm / 2, -1));
    arm = k.cut(arm, notch);
    if (o.hingePin === 'printed') {
      // a short pin on each end of the arm's knuckle, with a tapered tip to start it down the slot
      const pins = [];
      for (const s2 of [-1, 1]) {
        const y0 = yH + s2 * ak, y1 = yH + s2 * (ak + GAP_END + PIN_L - 0.4), y2 = yH + s2 * (ak + GAP_END + PIN_L);
        pins.push(k.cylY(axisX, zc, Math.min(y0, y1) - 0.01, Math.max(y0, y1) + 0.01, PIN_R));
        const tip = k.keep(wasm.Manifold.cylinder(0.4, s2 > 0 ? PIN_R : 0.6, s2 > 0 ? 0.6 : PIN_R, 24).rotate([-90, 0, 0]).translate([axisX, Math.min(y1, y2), zc]));
        pins.push(tip);
      }
      arm = k.union([arm, ...pins]);
    }
    arm = k.keep(arm.rotate([0, 0, turn]));

    // ---------- labels
    /** @type {any} */
    let armLabel = null;
    let raisedArm = false, raisedPanel = false;
    /** @type {any[]} */
    const panelLabels = [];
    if (labels.arm?.text.trim()) {
      const A = L.armArea;
      const spec = labels.arm;
      // the arm's or lid's free end is rounded: keep the label 1/4 mm in from those corners too
      const rr = Math.min(3, L.bandH / 2);
      const corners = [band[0] + rr, band[1] - rr].map((cy, j) => {
        const c = rot2(xEnd - rr, cy, turn);
        const out = rot2(1, j === 0 ? -1 : 1, turn);
        return { c, r: rr, dx: Math.sign(out[0]), dy: Math.sign(out[1]) };
      });
      const fit = fitLabel(spec.text, spec.style, A, spec.maxH, spec.align, corners);
      const shape = fit?.shape;
      if (fit && shape) {
        if (shape.missing.length) notes.push(`Unknown icon: ${shape.missing.map((m) => `{${m}}`).join(', ')}.`);
        const solid = k.keep(labelSolid(wasm, shape, spec.style, fit.cx, fit.cy, spec.depth + 0.01));
        const r = placeLabel(k, arm, solid, L.armTop, spec);
        arm = r.body;
        armLabel = r.label;
        raisedArm = spec.mode === 'raised';
        if (shape.height < 3) notes.push(`The ${o.kind === 'decora' || o.cover === 'full' ? 'lid' : 'arm'} label is under 3 mm tall; fewer words will print sharper.`);
      }
    }
    for (const p of L.panels) {
      const spec = labels.panel ?? labels.arm;
      if (!spec?.text.trim()) continue;
      const B = p.box;
      const m = 1;
      const inner = p.where === 'below' ? [B[0] + m, B[1] + m, B[2] - m, B[3] - 0.25] : [B[0] + m, B[1] + 0.25, B[2] - m, B[3] - m];
      // the strap's outer corners at the panel's end are rounded (3 mm)
      const ye = p.where === 'below' ? B[1] : B[3], sy = p.where === 'below' ? -1 : 1;
      const corners = [[B[0] + 3, -1], [B[2] - 3, 1]].map(([cx, dx]) => ({ c: [cx, ye - sy * 3], r: 3, dx, dy: sy }));
      const fit = fitLabel(spec.text, spec.style, inner, spec.maxH, spec.align, corners);
      if (!fit) continue;
      const solid = k.keep(labelSolid(wasm, fit.shape, spec.style, fit.cx, fit.cy, spec.depth + 0.01));
      const r = placeLabel(k, base, solid, o.strapT, spec);
      base = r.body;
      if (r.label) panelLabels.push(r.label);
      if (spec.mode === 'raised') raisedPanel = true;
    }

    // ---------- how far it opens: the arm turns until it meets the frame's ramp on the hinge side (180 if never)
    let angleMax = 180;
    {
      const [hx, hy] = rot2(axisX, 0, turn);
      const at = (/** @type {number} */ deg) => k.keep(k.keep(k.keep(k.keep(k.keep(arm.translate([-hx, -hy, -zc])).rotate([0, 0, -turn])).rotate([0, -deg, 0])).rotate([0, 0, turn])).translate([hx, hy, zc]));
      const hits = (/** @type {number} */ deg) => k.keep(at(deg).intersect(base)).volume() > 0.05;
      if (hits(180)) {
        let lo = 90, hi = 180; // lo opens clear, hi hits
        while (hi - lo > 2) { const mid = (lo + hi) / 2; if (hits(mid)) hi = mid; else lo = mid; }
        angleMax = Math.floor(lo);
      }
    }

    // ---------- print poses: base flat on the bed as it is; arm face down, or face up with raised text on top
    const armLow = arm.boundingBox().min[2];
    const flip = (/** @type {any} */ m) => (raisedArm ? k.keep(m.translate([0, 0, -armLow])) : k.keep(k.keep(m.rotate([180, 0, 0])).translate([0, 0, L.armTop])));
    const lidName = o.kind === 'decora' || o.cover === 'full' ? 'Lid' : 'Arm';
    const sw = o.kind === 'decora' ? 'Decora' : 'Toggle';
    /** @type {Part[]} */
    const parts = [];
    const basePieces = [{ name: L.plate ? 'Lock frame' : 'Lock base', wall: toMesh(base), print: toMesh(L.plate && o.key !== false ? k.keep(base.translate([0, 0, KEY])) : base), filament: 1 }];
    if (panelLabels.length) {
      const pl = k.union(panelLabels);
      basePieces.push({ name: 'Panel label', wall: toMesh(pl), print: toMesh(pl), filament: 2 });
    }
    parts.push({ name: `${sw} lock ${L.plate ? 'frame' : 'base'}`, role: 'base', pieces: basePieces, hinge: null, ...(raisedPanel ? { pauseZ: o.strapT + (L.plate && o.key !== false ? KEY : 0), below: true } : {}) });
    const armPieces = [{ name: lidName, wall: toMesh(arm), print: toMesh(flip(arm)), filament: 1 }];
    if (armLabel) armPieces.push({ name: 'Label', wall: toMesh(armLabel), print: toMesh(flip(armLabel)), filament: 2 });
    const [px, py] = rot2(axisX, 0, turn);
    const [dx, dy] = rot2(0, -1, turn); // turning about local -Y lifts the free end out from the wall
    parts.push({ name: `${sw} lock ${lidName.toLowerCase()}`, role: 'arm', pieces: armPieces, hinge: { point: [px, py, zc], dir: [dx, dy, 0], angleMax }, ...(raisedArm ? { pauseZ: L.armTop - armLow, faceUp: true } : {}) });
    return { parts, notes, layout: L, pocket, keepOut };
  } finally {
    k.free();
  }
}

/** Filament pin length for the hinge, mm (with printed pins there is none). @param {LockOptions} o */
export function pinLength(o) {
  return Math.round(lockLayout(o).Lh);
}
