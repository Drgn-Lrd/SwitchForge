/**
 * Everything SwitchForge makes from one set of choices: the lock covers, the
 * printed plate, the preview scene and the parts for the 3MF. No page code here,
 * so the tests and the test-print maker use it too.
 */
import { plateSize, gangCenters, STOCK_PLATE_DEPTH, SWITCHES, KEYSTONE, GANG, OUTLET_KINDS } from './dims.js';
import { buildLock, LOCK_DEFAULTS, pinLength } from './lock.js';
import { buildSwivel, SWIVEL_DEFAULTS } from './swivel.js';
import { buildPlate, PLATE_DEFAULTS, gangLabelBox } from './plate.js';
import { buildTags, TAG_DEFAULTS } from './tags.js';
import { toMesh, makeKit } from './geom.js';

/** A part as it goes into the 3MF, in its print pose, with where its raised text starts if it has any. @param {any} p @param {string} name */
function outPart(p, name) {
  return { name, pauseZ: p.pauseZ, pieces: p.pieces.map((/** @type {any} */ q) => ({ name: q.name, positions: q.print.positions, indices: q.print.indices, filament: q.filament })) };
}

/**
 * @typedef {object} GangChoice
 * @property {'toggle'|'decora'|'dcombo'|'blank'|'keystone'|'duplex'|'single'|'combo'} kind
 * @property {number} ports keystone ports: 1, 2, 3, 4 or 6
 * @property {string[]} portTexts a label for each keystone port
 * @property {'joined'|'separate'|'none'} tags keystone on the plate you have: tags above and below the ports
 * @property {'ring'|'screw'} tagHold tags ring the screw heads (stuck on) or the screws go through them
 * @property {'beside'|'aboveBelow'} portLabelStyle keystone on a printed plate: a label beside each port, or one above and one below the ports
 * @property {string} tagTop label on the top tag, or above the ports on a printed plate
 * @property {string} tagBottom label on the bottom tag, or below the ports on a printed plate
 * @property {'right'|'left'} portSide where a single column's port labels go
 * @property {boolean} lock
 * @property {'left'|'right'|'top'|'bottom'} hinge top and bottom: full lids only
 * @property {'arm'|'full'|'top'|'bottom'|'swivel'} cover toggle: arm, full or a turn lock (swivel); Decora: top half, bottom half or full;
 *   switch and outlet combo: a turn lock
 * @property {'up'|'down'} holds a turn lock keeps the toggle on (up) or off (down)
 * @property {string} armText label on the arm or lid
 * @property {'none'|'below'|'above'|'both'} panel label panels on a toggle lock's strap
 * @property {string} panelText blank: same as the arm
 * @property {string} plateText label on a printed plate
 * @property {'lock'|'plate'} labelOn with a lock and a printed plate: the label goes on the lock's arm or lid, or on the plate
 * @property {'below'|'above'} platePos
 * @property {LockSet} lockSet this switch's lock sizes and latch
 * @property {LabelSet} labelSet how this gang's labels look
 * @property {string[]} unsync settings this gang sets on its own (not kept the same as the other gangs), like 'lock.armW'
 */
/**
 * @typedef {object} LabelSet
 * @property {string} font id from FONTS
 * @property {'inlay'|'cut'|'raised'} labelMode
 * @property {number} letter letter height, mm
 * @property {boolean} letterMax as tall as each label's space allows
 * @property {'left'|'center'|'right'} alignH
 * @property {'top'|'middle'|'bottom'} alignV
 * @property {number} depth label depth, mm
 * @property {number} iconWeight
 * @property {number} thicken mm
 */
/** @returns {LabelSet} */
export function defaultLabelSet() {
  return { font: 'atkinson', labelMode: 'inlay', letter: 7, letterMax: false, alignH: 'center', alignV: 'middle', depth: 0.6, iconWeight: 2.4, thicken: 0.06 };
}
/**
 * @typedef {object} LockSet
 * @property {number} armHeight underside of the arm (toggle) or lid (Decora) above the plate, mm
 * @property {number} fullHeight toggle: a full lid's underside above the plate, mm
 * @property {number} windowW toggle window width, mm
 * @property {number} windowH toggle window height, mm
 * @property {number} armW toggle arm width, mm
 * @property {number} coverFrac Decora: how much of the rocker a half lid covers
 * @property {number} reach finger tab past the frame, mm
 * @property {'hook'|'slim'} latchStyle
 * @property {'auto'|'side'|'up'|'down'} tabDir Decora: which way the finger tab sticks out (auto: up from a top-half lid,
 *   down from a bottom-half lid, out past the latch on a full lid); a toggle lock's tab always sticks out past the latch
 * @property {number} latch latch grip, mm (0: none)
 * @property {'filament'|'printed'} hingePin
 * @property {number} pinBase filament pin hole in the frame's knuckles, mm
 * @property {number} pinArm filament pin hole in the arm's knuckle, mm
 * @property {number} strapT strap thickness, mm
 * @property {number} swivelH how far a turn lock's block stands out, mm
 */

/** @param {string} kind @returns {LockSet} */
export function defaultLockSet(kind) {
  return kind === 'decora' || kind === 'dcombo'
    ? { armHeight: 7, fullHeight: 7, windowW: 34, windowH: 67.4, armW: 0, coverFrac: kind === 'dcombo' ? 0.4 : 0.45, reach: 6, latchStyle: 'slim', tabDir: 'auto', latch: 0.5, hingePin: 'printed', pinBase: 1.95, pinArm: 2.05, strapT: 2.4, swivelH: 7 }
    : { armHeight: 4, fullHeight: 10, windowW: 16, windowH: 32, armW: 8, coverFrac: 0.45, reach: 6, latchStyle: 'slim', tabDir: 'side', latch: 0.5, hingePin: 'printed', pinBase: 1.95, pinArm: 2.05, strapT: 2.4, swivelH: kind === 'combo' ? 6 : 7 };
}

export const BED = { x: 270, y: 270 }; // Snapmaker U1

/** Quick picks for a label. */
export const LABEL_PICKS = ['Ring {cctv}', 'Hue {smart-bulb}', 'Internet {house-wifi}'];

/** @returns {GangChoice} */
export function newGang(kind = /** @type {'toggle'|'decora'|'dcombo'|'blank'|'keystone'|'duplex'|'single'|'combo'} */ ('toggle')) {
  return {
    kind, lock: kind === 'toggle' || kind === 'decora' || kind === 'dcombo', hinge: 'right', cover: kind === 'decora' ? 'bottom' : kind === 'dcombo' ? 'top' : kind === 'combo' ? 'swivel' : 'arm', holds: 'up', armText: 'Ring {cctv}', panel: 'none', panelText: '',
    plateText: '', labelOn: 'lock', platePos: 'below', ports: 2, portTexts: ['IN', 'OUT', '', '', '', ''], portSide: 'right',
    tags: 'joined', tagHold: 'ring', tagTop: 'Internet {house-wifi}', tagBottom: '', portLabelStyle: 'beside',
    lockSet: defaultLockSet(kind),
    labelSet: defaultLabelSet(),
    unsync: [],
  };
}

/** Fill in fields that settings saved by an older version don't have. @param {any} g @returns {GangChoice} */
export function upgradeGang(g) {
  const d = newGang(g?.kind ?? 'toggle');
  const out = { ...d, ...g };
  if (!Array.isArray(out.portTexts)) out.portTexts = d.portTexts;
  if (!['left', 'right', 'top', 'bottom'].includes(out.hinge)) out.hinge = 'left';
  if (!['arm', 'full', 'top', 'bottom', 'swivel'].includes(out.cover)) out.cover = d.cover;
  if (out.holds !== 'down') out.holds = 'up';
  if (out.labelOn !== 'plate') out.labelOn = 'lock';
  if (!['joined', 'separate', 'none'].includes(out.tags)) out.tags = 'joined';
  if (out.tagHold !== 'screw') out.tagHold = 'ring';
  if (out.portLabelStyle !== 'aboveBelow') out.portLabelStyle = 'beside';
  out.lockSet = { ...defaultLockSet(out.kind), ...(g?.lockSet ?? {}) };
  out.labelSet = { ...defaultLabelSet(), ...(g?.labelSet ?? {}) };
  if (!Array.isArray(out.unsync)) out.unsync = [];
  while (out.portTexts.length < 6) out.portTexts.push('');
  return out;
}

export const DEFAULT_SETTINGS = {
  gangs: [newGang('toggle')],
  plateSize: /** @type {'standard'|'midway'|'jumbo'} */ ('standard'),
  printPlate: false,
  /** locks for the plate you have: join the lock bases on each faceplate into one piece */
  joinBases: false,
  plate: { depth: 5.5, face: 2.6, jackPanel: 1.8, jackFit: 0, frames: /** @type {'pocket'|'onePiece'} */ ('pocket') },
  /** neighbor pairs (like '1-2', gang numbers) whose clash checks are off: they go on different faceplates */
  ignoreClash: /** @type {string[]} */ ([]),
};
/** @typedef {typeof DEFAULT_SETTINGS} Settings */

/** Gangs per faceplate: more than this go on more plates (locks and tags for the plates you have). */
export const PER_PLATE = 4;
/**
 * Where each faceplate and gang sits on the wall: plates of up to 4 gangs, the first on top and each next one under
 * it (5 to 8 gangs: a top and a bottom plate; 9 to 12: a third under those), all on one center line. Each plate
 * keeps the usual gang spacing.
 * @param {number} n gangs @param {string} size plate size
 */
export function plateLayout(n, size) {
  const GAP = 25;
  /** @type {{ start: number, count: number, x: number, y: number, w: number, h: number }[]} */
  const plates = [];
  for (let start = 0; start < n; start += PER_PLATE) {
    const count = Math.min(PER_PLATE, n - start);
    const P = plateSize(count, /** @type {any} */ (size));
    plates.push({ start, count, x: 0, y: 0, w: P.w, h: P.h });
  }
  const step = plates[0].h + GAP;
  plates.forEach((p, k) => { p.y = ((plates.length - 1) / 2 - k) * step; });
  /** @type {{ x: number, y: number, plate: number, inPlate: number }[]} */
  const gangs = [];
  plates.forEach((p, k) => gangCenters(p.count).forEach((x) => gangs.push({ x: p.x + x, y: p.y, plate: k, inPlate: p.count })));
  const x0 = Math.min(...plates.map((p) => p.x - p.w / 2)), x1 = Math.max(...plates.map((p) => p.x + p.w / 2));
  const y0 = Math.min(...plates.map((p) => p.y - p.h / 2)), y1 = Math.max(...plates.map((p) => p.y + p.h / 2));
  return { plates, gangs, w: x1 - x0, h: y1 - y0 };
}

/** @param {Settings} s @param {GangChoice} g @param {number} [inPlate] gangs on this gang's plate @returns {import('./lock.js').LockOptions} */
export function lockOptions(s, g, inPlate = s.gangs.length) {
  const kind = g.kind === 'decora' || g.kind === 'dcombo' ? 'decora' : 'toggle';
  const base = LOCK_DEFAULTS[kind];
  let cover = g.cover;
  if (kind === 'toggle' && cover !== 'full') cover = 'arm';
  if (kind === 'decora' && cover === 'arm') cover = 'bottom';
  if (g.kind === 'dcombo') cover = 'top'; // a lid over the small rocker on top; the outlet under it stays open
  const L = g.lockSet ?? defaultLockSet(kind);
  /** @type {import('./lock.js').LockOptions} */
  const o = {
    ...base,
    windowW: kind === 'toggle' ? L.windowW : base.windowW,
    windowH: kind === 'toggle' ? L.windowH : base.windowH,
    armW: kind === 'toggle' ? L.armW : base.armW,
    reach: L.reach,
    tabDir: kind === 'toggle' ? 'side' : (L.tabDir ?? 'auto') === 'auto' ? (cover === 'top' ? 'up' : cover === 'bottom' ? 'down' : 'side') : /** @type {any} */ (L.tabDir),
    armHeight: kind === 'toggle' && cover === 'full' ? L.fullHeight : L.armHeight,
    coverFrac: L.coverFrac,
    cover,
    hinge: g.hinge === 'left' ? 'left' : (g.hinge === 'top' || g.hinge === 'bottom') && cover === 'full' ? g.hinge : 'right',
    maxHalf: inPlate > 1 ? GANG / 2 - 0.2 : Infinity,
    pinBase: L.pinBase,
    pinArm: L.pinArm,
    hingePin: L.hingePin,
    latch: L.latch,
    latchStyle: L.latchStyle,
    strapT: L.strapT,
    panel: kind === 'toggle' && !s.printPlate ? g.panel : 'none',
    mount: s.printPlate ? 'plate' : 'cover',
    key: s.plate?.frames !== 'onePiece',
  };
  return o;
}

/** @param {GangChoice} g @param {string} text @returns {import('./lock.js').LabelSpec | null} */
export function labelSpec(g, text) {
  const t = (text ?? '').trim();
  if (!t) return null;
  const ls = g.labelSet ?? defaultLabelSet();
  const lines = t.split('\n').filter((l) => l.trim()).length || 1;
  return {
    text: t,
    style: { font: ls.font, iconWeight: ls.iconWeight, thicken: ls.thicken, align: ls.alignH },
    depth: ls.depth,
    mode: ls.labelMode,
    // Max: as tall as the space allows; otherwise the letter height, cut down where the space is smaller
    maxH: ls.letterMax ? 1000 : ls.letter * (1 + (lines - 1) * 1.22),
    align: { h: ls.alignH, v: ls.alignV },
  };
}

/** "gangs 1 to 3" or "gangs 1 and 2". @param {number} a @param {number} b */
const gangSpan = (a, b) => (b === a + 1 ? `gangs ${a + 1} and ${b + 1}` : `gangs ${a + 1} to ${b + 1}`);

/**
 * Do two neighbor locks get in each other's way when opened to 90 degrees?
 * @param {any} wasm
 * @param {{ x: number, base: any, arm: any, axis: any }} a @param {{ x: number, base: any, arm: any, axis: any }} b
 */
function clashCheck(wasm, a, b) {
  /** @type {any[]} */
  const made = [];
  const keep = (/** @type {any} */ m) => { made.push(m); return m; };
  const solid = (/** @type {any} */ mesh, /** @type {number} */ x) => keep(keep(new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(mesh.positions), triVerts: new Uint32Array(mesh.indices) }))).translate([x, 0, 0]));
  /** the arm turned out from the wall about its hinge */
  const open = (/** @type {any} */ q, /** @type {number} */ deg) => {
    const [px, py, pz] = q.axis.point;
    const m = solid(q.arm, 0);
    const turned = keep(keep(keep(m.translate([-px, -py, -pz])).rotate([0, deg * Math.sign(q.axis.dir[1] || 1), 0])).translate([q.x + px, py, pz]));
    return turned;
  };
  const touches = (/** @type {any} */ m1, /** @type {any} */ m2) => keep(m1.intersect(m2)).volume() > 0.5;
  try {
    const aOpen = open(a, 90), bOpen = open(b, 90);
    const aBase = solid(a.base, a.x), bBase = solid(b.base, b.x), aArm = solid(a.arm, a.x), bArm = solid(b.arm, b.x);
    return {
      closed: touches(aBase, bBase) || touches(aBase, bArm) || touches(aArm, bBase) || touches(aArm, bArm),
      aBlocked: touches(aOpen, bBase) || touches(aOpen, bArm),
      bBlocked: touches(bOpen, aBase) || touches(bOpen, aArm),
      bothOpen: touches(aOpen, bOpen),
    };
  } finally {
    for (const m of made) { try { m.delete(); } catch { /* already gone */ } }
  }
}

/**
 * @param {any} wasm @param {Settings} s
 * @param {Map<string, any>} [cache] keeps the stock plate between rebuilds
 */
export function buildAll(wasm, s, cache = new Map()) {
  const n = s.gangs.length;
  const lay = plateLayout(n, s.plateSize);
  const xs = lay.gangs.map((q) => q.x), ys = lay.gangs.map((q) => q.y);
  const P = plateSize(n, s.plateSize);
  const depth = s.printPlate ? s.plate.depth : STOCK_PLATE_DEPTH;
  /** @type {{ text: string, kind: 'ok'|'warn'|'wip'|'caution', fixes?: any[] }[]} */
  const info = [];
  const tag = (/** @type {number} */ i) => (n > 1 ? `Gang ${i + 1}: ` : '');
  /** @type {import('./viewer.js').ViewPart[]} */
  const parts = [];
  /** @type {import('./export3mf.js').OutPart[]} */
  const out = [];
  /** @type {(number[] | null)[]} */
  const covered = [];
  /** @type {{ i: number, plate: number, box: number[], reach: number[], hinge: string, reachMm: number, tabDir: string, x: number, base: any, arm: any, axis: any }[]} */
  /** @type {number[][][]} */
  const pockets = s.gangs.map(() => /** @type {number[][][]} */ ([]));
  /** @type {{ positions: number[], indices: ArrayLike<number> }[]} lock frames built onto a printed plate */
  const builtOn = [];
  /** @type {({ strap: number[], keepOut: number[][], strapT: number, part: number, out: number } | null)[]} each lock's base, for joining */
  const bases = s.gangs.map(() => null);
  const strapBoxes = [];
  /** @type {number[][]} heights each gang's labels have room for, for its letter height slider */
  const rooms = s.gangs.map(() => /** @type {number[]} */ ([]));
  /** @type {Set<string>} */
  const latchKinds = new Set();
  let shallow = false;
  let pins = 0;
  s.gangs.forEach((g, i) => {
    covered.push(null);
    if (g.kind === 'keystone' && !s.printPlate) {
      if (g.tags === 'none') return;
      const res = buildTags(wasm, { ports: g.ports, n: lay.gangs[i].inPlate, size: s.plateSize, top: labelSpec(g, g.tagTop), bottom: labelSpec(g, g.tagBottom) }, { ...TAG_DEFAULTS, style: g.tags === 'separate' ? 'separate' : 'joined', hold: g.tagHold });
      for (const note of res.notes) info.push({ text: tag(i) + note, kind: 'warn' });
      if (res.layout.labH >= 3) rooms[i].push(res.layout.labH);
      const label = n > 1 ? ` (gang ${i + 1})` : '';
      for (const p of res.parts) {
        parts.push({ ...p, offset: [xs[i], ys[i], depth] });
        out.push(outPart(p, p.name + label));
      }
      if (!res.parts.length) info.push({ text: `${tag(i)}Type a label for the top or bottom tag to make one.`, kind: 'wip' });
      else info.push({ text: `${tag(i)}${g.tags === 'separate' ? (res.parts.length > 1 ? 'Top and bottom tags' : res.parts[0].name) : 'One keystone tag, top and bottom joined by bars beside the ports'}, ${TAG_DEFAULTS.thick} mm thick, for the plate you have. ${g.tagHold === 'ring'
        ? `A ring around each screw head holds ${g.tags === 'separate' && res.parts.length > 1 ? 'them' : 'it'} in place; stick ${g.tags === 'separate' && res.parts.length > 1 ? 'them' : 'it'} on with double-sided tape or a little glue.`
        : `The plate’s screws go through ${g.tags === 'separate' && res.parts.length > 1 ? 'the tags' : 'it'}, so use screws about 1/16 in (2 mm) longer if yours are short.`}`, kind: 'ok' });
      return;
    }
    const swivel = g.lock && (g.kind === 'combo' || (g.kind === 'toggle' && g.cover === 'swivel'));
    if (swivel) {
      const onLock = !(s.printPlate && g.labelOn === 'plate');
      const so = { ...SWIVEL_DEFAULTS, kind: /** @type {'toggle'|'combo'} */ (g.kind === 'combo' ? 'combo' : 'toggle'), holds: g.holds === 'down' ? /** @type {const} */ ('down') : /** @type {const} */ ('up'), blockH: g.lockSet?.swivelH ?? SWIVEL_DEFAULTS.blockH };
      const res = buildSwivel(wasm, so, labelSpec(g, onLock ? g.armText : ''));
      for (const note of res.notes) info.push({ text: tag(i) + note, kind: 'warn' });
      const L = res.layout;
      covered[i] = [L.strap[1], L.strap[3]];
      if (onLock && g.armText.trim()) rooms[i].push(L.armArea[3] - L.armArea[1]);
      const label = n > 1 ? ` (gang ${i + 1})` : '';
      for (const p of res.parts) {
        parts.push({ ...p, offset: [xs[i], ys[i], depth] });
        out.push(outPart(p, p.name + label));
      }
      const screw = so.kind === 'combo' ? 'the middle screw, under the switch' : so.holds === 'down' ? 'the top screw' : 'the bottom screw';
      info.push({ text: `${tag(i)}Turn lock: it goes on ${screw}, which goes through it, so use a screw about 1/8 in (3 mm) longer. Tighten the screw until the lock turns stiffly. Turned in, it keeps the switch ${so.holds === 'down' ? 'off (down)' : 'on (up)'}; turn it aside either way to flip the switch. Turned aside, it reaches ${L.swing.toFixed(0)} mm from the screw.`, kind: 'ok' });
      if (g.kind !== 'combo') return;
    }
    if (OUTLET_KINDS.includes(g.kind) && !s.printPlate && !swivel) {
      info.push({ text: `${tag(i)}${SWITCHES[g.kind].name}: labels for outlets go on a printed plate; tick Print a new wall plate.`, kind: 'wip' });
      return;
    }
    if (swivel || g.kind === 'blank' || g.kind === 'keystone' || OUTLET_KINDS.includes(g.kind) || !g.lock) return;
    const o = lockOptions(s, g, lay.gangs[i].inPlate);
    const onLock = !(s.printPlate && g.labelOn === 'plate');
    const res = buildLock(wasm, o, { arm: labelSpec(g, onLock ? g.armText : ''), panel: labelSpec(g, g.panelText) });
    for (const note of res.notes) info.push({ text: tag(i) + note, kind: 'warn' });
    const L = res.layout;
    covered[i] = [L.strap[1], L.strap[3]];
    if (L.latch) latchKinds.add(L.latch.kind);
    if (L.latch?.shallow) shallow = true;
    if (onLock && g.armText.trim()) rooms[i].push(L.armArea[3] - L.armArea[1]);
    for (const p of L.panels) if ((g.panelText || g.armText).trim()) rooms[i].push(p.box[3] - p.box[1] - 2.5);
    const armPart = res.parts.find((q) => q.role === 'arm'), basePart = res.parts.find((q) => q.role === 'base');
    strapBoxes.push({ i, plate: lay.gangs[i].plate, box: [xs[i] + L.strap[0], L.strap[1], xs[i] + L.strap[2], L.strap[3]], reach: [xs[i] + L.reachBox[0], L.reachBox[1], xs[i] + L.reachBox[2], L.reachBox[3]],
      hinge: o.hinge, reachMm: o.reach, tabDir: o.tabDir ?? 'side', x: xs[i], base: basePart?.pieces[0].wall, arm: armPart?.pieces[0].wall, axis: armPart?.hinge });
    pockets[i] = res.pocket.map((ring) => ring.map(([x, y]) => [xs[i] + x, ys[i] + y]));
    const label = n > 1 ? ` (gang ${i + 1})` : '';
    const onePiece = s.printPlate && s.plate.frames === 'onePiece';
    for (const p of res.parts) {
      if (onePiece && p.role === 'base') {
        // built onto the plate: one piece
        const w = p.pieces[0].wall;
        builtOn.push({ positions: Array.from(w.positions, (v, j) => v + (j % 3 === 0 ? xs[i] : j % 3 === 1 ? ys[i] : depth)), indices: w.indices });
        continue;
      }
      if (p.role === 'base' && !s.printPlate) bases[i] = { strap: L.strap, keepOut: res.keepOut, strapT: o.strapT, part: parts.length, out: out.length };
      parts.push({ ...p, offset: [xs[i], ys[i], depth] });
      out.push(outPart(p, p.name + label));
    }
    pins++;
    const lid = o.kind === 'decora' || o.cover === 'full' ? 'a lid' : 'an arm';
    const pinText = o.hingePin === 'printed'
      ? `The ${lid.slice(lid.indexOf(' ') + 1)}'s printed hinge pins snap down the slots in the frame's knuckles, once, and then it turns.`
      : `The hinge pin is a ${pinLength(o)} mm piece of 1.75 mm filament.`;
    info.push({ text: L.plate
      ? (s.plate.frames === 'onePiece'
        ? `${tag(i)}${SWITCHES[g.kind].name} lock: its frame is part of the printed plate, and ${lid} prints on its own. ${pinText}`
        : `${tag(i)}${SWITCHES[g.kind].name} lock: a frame and ${lid}. ${pinText} The frame's foot drops into a shallow pocket in the printed plate, which lines it up; glue it in.`)
      : `${tag(i)}${SWITCHES[g.kind].name} lock: a base and ${lid}. ${pinText}`, kind: 'ok' });

  });
  // locks for the plate you have: one strap for each faceplate's run of side-by-side locks, if asked
  if (s.joinBases && !s.printPlate) {
    /** @type {Set<number>} */
    const drop = new Set();
    for (let start = 0; start < n; start++) {
      if (!bases[start] || (start > 0 && bases[start - 1] && lay.gangs[start - 1].plate === lay.gangs[start].plate)) continue;
      let end = start;
      while (end + 1 < n && bases[end + 1] && lay.gangs[end + 1].plate === lay.gangs[start].plate) end++;
      if (end === start) continue;
      /** @type {any[]} */
      const made = [];
      const keep = (/** @type {any} */ m) => { made.push(m); return m; };
      const M = (/** @type {any} */ mesh, /** @type {number} */ x) => keep(keep(new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(mesh.positions), triVerts: new Uint32Array(mesh.indices) }))).translate([x, 0, 0]));
      const kit = makeKit(wasm);
      try {
        const bodies = [], labels = [];
        for (let i = start; i <= end; i++) {
          const b = /** @type {any} */ (bases[i]);
          bodies.push(M(parts[b.part].pieces[0].wall, xs[i]));
          for (const q of parts[b.part].pieces.slice(1)) labels.push(M(q.wall, xs[i]));
          drop.add(b.part);
          if (i < end) {
            // fill the gap between this strap and the next with the same edge profile as the straps (their top edges
            // are chamfered), running into each strap past its rounded corners, clear of a hook's pocket or a
            // knuckle's channel
            const c = /** @type {any} */ (bases[i + 1]);
            const x0 = xs[i] + b.strap[2] - 3.5, x1 = xs[i + 1] + c.strap[0] + 3.5;
            const y0 = Math.max(b.strap[1], c.strap[1]), y1 = Math.min(b.strap[3], c.strap[3]);
            let fill = kit.rboxTop(x0, y0, x1, y1, 0, Math.min(b.strapT, c.strapT), 0.3, 0.6);
            for (const [j, q] of /** @type {[number, any][]} */ ([[i, b], [i + 1, c]])) for (const ko of q.keepOut) {
              const cut = keep(wasm.Manifold.cube([ko[2] - ko[0], ko[3] - ko[1], 10]).translate([xs[j] + ko[0], ko[1], ko[4]]));
              fill = keep(fill.subtract(cut));
            }
            bodies.push(fill);
          }
        }
        const body = keep(wasm.Manifold.union(bodies));
        const label = gangSpan(start, end);
        /** @type {any[]} */
        const pieces = [{ name: 'Lock bases', wall: toMesh(body), print: toMesh(body), filament: 1 }];
        if (labels.length) { const lb = keep(wasm.Manifold.union(labels)); pieces.push({ name: 'Panel label', wall: toMesh(lb), print: toMesh(lb), filament: 2 }); }
        parts.push({ name: `Lock bases, ${label}`, role: 'base', pieces, hinge: null, offset: [0, ys[start], depth] });
        const raisedPanel = [...Array(end - start + 1).keys()].some((d) => parts[/** @type {any} */ (bases[start + d]).part].pauseZ);
        const joined = { name: `Lock bases, ${label}`, pieces, ...(raisedPanel ? { pauseZ: parts[/** @type {any} */ (bases[start]).part].pauseZ, below: true } : {}) };
        Object.assign(parts[parts.length - 1], joined.pauseZ ? { pauseZ: joined.pauseZ, below: true } : {});
        out.push(outPart(joined, `Lock bases (${label})`));
        info.push({ text: `The lock bases on ${label} are one piece, on the plate's screws. ${(() => { const k = new Set(s.gangs.slice(start, end + 1).map((g) => (g.kind === 'toggle' && g.cover !== 'full' ? 'arm' : 'lid'))); return k.size > 1 ? 'Each arm and lid' : k.has('arm') ? 'Each arm' : 'Each lid'; })()} still prints on its own.`, kind: 'ok' });
      } finally {
        for (const m of made) { try { m.delete(); } catch { /* gone */ } }
        kit.free();
      }
    }
    if (drop.size) {
      const outDrop = new Set([...drop].map((pi) => /** @type {any} */ (bases.find((b) => b && b.part === pi)).out));
      const keptParts = parts.filter((_, j) => !drop.has(j)), keptOut = out.filter((_, j) => !outDrop.has(j));
      parts.length = 0; parts.push(...keptParts);
      out.length = 0; out.push(...keptOut);
    }
  }
  // neighbors on the same plate: locks that run into each other closed (red), a lid that can't open to 90 degrees
  // past its neighbor (red), and two that can each open but not both at once (yellow). Past 90 degrees doesn't matter.
  const ignored = new Set(s.ignoreClash ?? []);
  for (const a of strapBoxes) {
    const b = strapBoxes.find((q) => q.i === a.i + 1 && q.plate === a.plate);
    if (!b) continue;
    const pair = `${a.i + 1}-${b.i + 1}`;
    const names = `gangs ${a.i + 1} and ${b.i + 1}`;
    if (ignored.has(pair)) {
      info.push({ text: `The checks between ${names} are off, since you said they go on different faceplates.`, kind: 'wip', fixes: [{ label: 'Check them again', unignore: pair }] });
      continue;
    }
    const lidOf = (/** @type {number} */ i) => (s.gangs[i].kind !== 'toggle' || s.gangs[i].cover === 'full' ? 'lid' : 'arm');
    // a hinge that faces the neighbor can move to the far side
    /** @type {{ label: string, set?: { gang: number, key: string, where: 'gang'|'lock', value: any }[], ignore?: string, unignore?: string }[]} */
    const fixes = [];
    if (a.hinge === 'right') fixes.push({ label: `Hinge gang ${a.i + 1} on the left`, set: [{ gang: a.i, where: 'gang', key: 'hinge', value: 'left' }] });
    if (b.hinge === 'left') fixes.push({ label: `Hinge gang ${b.i + 1} on the right`, set: [{ gang: b.i, where: 'gang', key: 'hinge', value: 'right' }] });
    // a full lid can hinge at the top instead, and flip up out of its neighbor's way
    for (const t of [a, b]) if (s.gangs[t.i].cover === 'full' && t.hinge !== 'top' && t.hinge !== 'bottom') fixes.push({ label: `Hinge gang ${t.i + 1} at the top`, set: [{ gang: t.i, where: 'gang', key: 'hinge', value: 'top' }] });
    const ignoreFix = { label: 'They go on different faceplates: ignore', ignore: pair };
    if (!a.arm || !b.arm || !a.axis || !b.axis) continue;
    // a finger tab that sticks out toward the neighbor can turn up or down, or get shorter
    const tabFixes = [];
    for (const t of [a.hinge === 'left' ? a : null, b.hinge === 'right' ? b : null]) {
      if (!t || t.tabDir !== 'side' || t.reachMm <= 0) continue;
      if (s.gangs[t.i].kind === 'decora' || s.gangs[t.i].kind === 'dcombo')
      for (const dir of ['up', 'down']) tabFixes.push({ label: `Turn gang ${t.i + 1}'s finger tab ${dir}`, set: [{ gang: t.i, where: 'lock', key: 'tabDir', value: dir }] });
      const half = Math.floor(t.reachMm / 2);
      tabFixes.push({ label: `Finger tab on gang ${t.i + 1}: ${half} mm`, set: [{ gang: t.i, where: 'lock', key: 'reach', value: half }] });
    }
    const hit = clashCheck(wasm, a, b);
    if (hit.closed) {
      info.push({ text: `The locks on ${names} run into each other when closed.`, kind: 'warn', fixes: [...fixes, ...tabFixes, ignoreFix] });
    } else if (hit.aBlocked || hit.bBlocked) {
      const who = hit.aBlocked ? a : b, other = hit.aBlocked ? b : a;
      info.push({ text: `Gang ${who.i + 1}'s ${lidOf(who.i)} hits gang ${other.i + 1}'s lock before it opens to 90 degrees.`, kind: 'warn', fixes: [...fixes, ignoreFix] });
    } else if (hit.bothOpen) {
      info.push({ text: `The locks on ${names} can each open, but not both at once: their ${lidOf(a.i) === lidOf(b.i) ? lidOf(a.i) + 's' : 'arm and lid'} meet when both stand open.`, kind: 'caution', fixes: [...fixes, ignoreFix] });
    }
  }
  /** @type {import('./viewer.js').ViewPart[]} the plates you have, for the preview */
  const stockPlates = [];
  const plateOpts = { ...PLATE_DEFAULTS, size: s.plateSize, depth, face: s.plate.face, jackPanel: s.plate.jackPanel, jackFit: s.plate.jackFit, faceUp: builtOn.length > 0, frames: builtOn };
  if (s.printPlate) {
    const plateText = (/** @type {GangChoice} */ g) => (g.lock && (g.kind === 'toggle' || g.kind === 'decora' || g.kind === 'dcombo') ? (g.labelOn === 'plate' ? g.armText : '')
      : (g.kind === 'keystone' || OUTLET_KINDS.includes(g.kind)) && g.portLabelStyle === 'aboveBelow' ? '' : g.plateText);
    const gangs = s.gangs.map((g, i) => ({ kind: g.kind, label: labelSpec(g, plateText(g)), labelPos: g.platePos, covered: covered[i], pocket: pockets[i], ports: g.ports, portSide: g.portSide, portLabels: g.kind === 'keystone' && g.portLabelStyle !== 'aboveBelow' ? g.portTexts.slice(0, g.ports).map((t) => labelSpec(g, t)) : [],
      aboveBelow: (g.kind === 'keystone' || OUTLET_KINDS.includes(g.kind)) && g.portLabelStyle === 'aboveBelow' ? [labelSpec(g, g.tagTop), labelSpec(g, g.tagBottom)] : undefined }));
    gangs.forEach((g, i) => {
      const used = g.label?.text.trim() || g.aboveBelow?.some((a) => a?.text.trim());
      if (!used) return;
      const b = gangLabelBox(g, xs[i], n, plateOpts);
      if (b) rooms[i].push(b[3] - b[1]);
    });
    const res = buildPlate(wasm, gangs, plateOpts);
    for (const note of res.notes) info.push({ text: note, kind: 'warn' });
    parts.push({ ...res.part, offset: [0, 0, 0] });
    out.push(outPart(res.part, res.part.name));
    info.push({ text: `Wall plate: ${n}-gang ${s.plateSize}, ${P.w.toFixed(1)} × ${P.h.toFixed(1)} mm, for the usual plate screws. ${builtOn.length ? 'With the lock frames built on, it prints face up, so the face spans the hollow back: turn on supports in your slicer, under the face only.' : res.faceUp ? 'With raised labels it prints face up, so the face spans the hollow back: turn on supports in your slicer, under the face only.' : 'It prints face down.'}`, kind: 'ok' });
    if (s.gangs.some((g) => g.kind === 'keystone')) info.push({ text: `Keystone openings are ${(KEYSTONE.w + s.plate.jackFit).toFixed(1)} × ${(KEYSTONE.h + s.plate.jackFit).toFixed(1)} mm, the size keystone jacks are made for, and the plate is ${s.plate.jackPanel.toFixed(1)} mm thick around them for the jack's clips. Keystone and blank gangs use box-mount screws, 3-9/32 in (83.3 mm) apart.`, kind: 'ok' });
  } else {
    const keys = new Set();
    for (const pl of lay.plates) {
      const gs = s.gangs.slice(pl.start, pl.start + pl.count);
      const key = JSON.stringify([gs.map((g) => g.kind + (g.kind === 'keystone' ? g.ports : '')), s.plateSize]);
      keys.add(key);
      if (!cache.has(key)) {
        const res = buildPlate(wasm, gs.map((g) => ({ kind: g.kind, label: null, labelPos: /** @type {'below'} */ ('below'), covered: null, ports: g.ports })), { ...PLATE_DEFAULTS, size: s.plateSize, depth: STOCK_PLATE_DEPTH, face: 2.4 });
        cache.set(key, res.part);
      }
      stockPlates.push({ ...cache.get(key), offset: [pl.x, pl.y, 0] });
    }
    for (const k of [...cache.keys()]) if (!keys.has(k)) cache.delete(k);
    if (lay.plates.length > 1) info.push({ text: `${n} gangs: shown as ${lay.plates.length} faceplates of up to ${PER_PLATE} gangs, one under another. Locks are only checked against their neighbors on the same plate.`, kind: 'ok' });
  }
  if (latchKinds.has('hook')) info.push({ text: `Snap hook: a springy finger under the tab hooks under a nub at the foot of the frame's ramp. Pull the tab out a little to open.${shallow ? ' On a low arm the finger is short, so its hook is made shallower to let it bend.' : ''}`, kind: 'ok' });
  if (latchKinds.has('slim')) info.push({ text: 'Slim snap: small pegs on both sides of the tab snap into dips in two springy posts on the frame. Lift the tab to open.', kind: 'ok' });
  if (pins && !s.printPlate) {
    info.push({ text: 'Screws: the plate’s two #6-32 screws go through the lock too, so use screws about 1/8 in (3 mm) longer than the plate’s own. 1/2 in usually works.', kind: 'ok' });
  }
  // raised labels: one filament, swapped at a pause where the text starts; each pause height gets its own file
  const raisedOut = out.filter((p) => p.pauseZ);
  if (raisedOut.length) {
    /** @type {Map<string, string[]>} */
    const byZ = new Map();
    for (const p of raisedOut) {
      const z = /** @type {number} */ (p.pauseZ).toFixed(2);
      if (!byZ.has(z)) byZ.set(z, []);
      /** @type {string[]} */ (byZ.get(z)).push(p.name);
    }
    const lines = [...byZ].map(([z, names]) => `${names.join(', ')}: pause at ${Number(z).toFixed(2)} mm`);
    info.push({ text: `Raised labels: print in one filament and add a pause (filament change) in your slicer at the layer where the text starts. ${lines.join('; ')}. Use the first layer at or above that height.`, kind: 'ok' });
    const files = byZ.size + (out.length > raisedOut.length ? 1 : 0);
    if (files > 1) info.push({ text: `Print parts with the same pause height together. Save 3MF saves ${files} files: one for each pause height${out.length > raisedOut.length ? ', and one for the parts with no raised text' : ''}, so each print needs only one pause.`, kind: 'caution' });
    if (parts.some((p) => p.pauseZ && p.below)) info.push({ text: 'Raised labels on the lock’s strap or a printed plate with frames built on sit lower than the frame, so the frame above the pause prints in the label’s filament too. Inlaid or cut labels avoid that.', kind: 'caution' });
    if (parts.some((p) => p.pauseZ && p.role === 'arm' && p.faceUp)) info.push({ text: 'Arms and lids with raised labels print face up, so the hinge knuckle hangs below them: turn on supports in your slicer under the arm or lid.', kind: 'ok' });
  }
  const anyLabel = out.some((p) => p.pieces.some((q) => q.filament === 2));
  if (anyLabel) info.push({ text: 'Each label is its own part named Label, set to filament 2. If your slicer doesn’t pick that up, set the Label part’s filament by hand.', kind: 'ok' });
  if (!out.length) info.push({ text: 'Nothing to print yet: add a lock to a switch, or print a wall plate.', kind: 'wip' });
  return {
    labelRooms: rooms.map((r) => (r.length ? Math.max(...r) : null)),
    labelRoom: rooms.flat().length ? Math.max(...rooms.flat()) : null,
    parts,
    stockPlates,
    switches: s.gangs.map((g, i) => ({ x: xs[i], y: ys[i], kind: g.kind, ports: g.ports })),
    plates: lay.plates,
    plateW: s.printPlate ? P.w : lay.w,
    plateH: s.printPlate ? P.h : lay.h,
    depth,
    info,
    out,
  };
}
