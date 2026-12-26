/**
 * Everything SwitchForge makes from one set of choices: the lock covers, the
 * printed plate, the preview scene and the parts for the 3MF. No page code here,
 * so the tests and the test-print maker use it too.
 */
import { plateSize, gangCenters, STOCK_PLATE_DEPTH, SWITCHES, KEYSTONE, GANG } from './dims.js';
import { buildLock, LOCK_DEFAULTS, pinLength } from './lock.js';
import { buildPlate, PLATE_DEFAULTS, gangLabelBox } from './plate.js';
import { buildTags, TAG_DEFAULTS } from './tags.js';

/**
 * @typedef {object} GangChoice
 * @property {'toggle'|'decora'|'blank'|'keystone'} kind
 * @property {number} ports keystone ports: 1, 2, 3, 4 or 6
 * @property {string[]} portTexts a label for each keystone port
 * @property {'joined'|'separate'|'none'} tags keystone on the plate you have: tags above and below the ports
 * @property {'ring'|'screw'} tagHold tags ring the screw heads (stuck on) or the screws go through them
 * @property {'beside'|'aboveBelow'} portLabelStyle keystone on a printed plate: a label beside each port, or one above and one below the ports
 * @property {string} tagTop label on the top tag, or above the ports on a printed plate
 * @property {string} tagBottom label on the bottom tag, or below the ports on a printed plate
 * @property {'right'|'left'} portSide where a single column's port labels go
 * @property {boolean} lock
 * @property {'left'|'right'} hinge
 * @property {'arm'|'full'|'top'|'bottom'} cover toggle: arm or full; Decora: top half, bottom half or full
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
 * @property {'inlay'|'cut'} labelMode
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
 * @property {number} latch latch grip, mm (0: none)
 * @property {'filament'|'printed'} hingePin
 * @property {number} pinBase filament pin hole in the frame's knuckles, mm
 * @property {number} pinArm filament pin hole in the arm's knuckle, mm
 * @property {number} strapT strap thickness, mm
 */

/** @param {string} kind @returns {LockSet} */
export function defaultLockSet(kind) {
  return kind === 'decora'
    ? { armHeight: 7, fullHeight: 7, windowW: 34, windowH: 67.4, armW: 0, coverFrac: 0.45, reach: 6, latchStyle: 'slim', latch: 0.5, hingePin: 'printed', pinBase: 1.95, pinArm: 2.05, strapT: 2.4 }
    : { armHeight: 4, fullHeight: 10, windowW: 16, windowH: 32, armW: 8, coverFrac: 0.45, reach: 6, latchStyle: 'slim', latch: 0.5, hingePin: 'printed', pinBase: 1.95, pinArm: 2.05, strapT: 2.4 };
}

export const BED = { x: 270, y: 270 }; // Snapmaker U1

/** Quick picks for a label. */
export const LABEL_PICKS = ['Ring {cctv}', 'Hue {smart-bulb}', 'Internet {house-wifi}'];

/** @returns {GangChoice} */
export function newGang(kind = /** @type {'toggle'|'decora'|'blank'|'keystone'} */ ('toggle')) {
  return {
    kind, lock: kind === 'toggle' || kind === 'decora', hinge: 'right', cover: kind === 'decora' ? 'bottom' : 'arm', armText: 'Ring {cctv}', panel: 'none', panelText: '',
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
  if (out.hinge !== 'left' && out.hinge !== 'right') out.hinge = 'left';
  if (!['arm', 'full', 'top', 'bottom'].includes(out.cover)) out.cover = d.cover;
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
  plate: { depth: 5.5, face: 2.6, jackPanel: 1.8, jackFit: 0 },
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
  const kind = g.kind === 'decora' ? 'decora' : 'toggle';
  const base = LOCK_DEFAULTS[kind];
  let cover = g.cover;
  if (kind === 'toggle' && cover !== 'full') cover = 'arm';
  if (kind === 'decora' && cover === 'arm') cover = 'bottom';
  const L = g.lockSet ?? defaultLockSet(kind);
  /** @type {import('./lock.js').LockOptions} */
  const o = {
    ...base,
    windowW: kind === 'toggle' ? L.windowW : base.windowW,
    windowH: kind === 'toggle' ? L.windowH : base.windowH,
    armW: kind === 'toggle' ? L.armW : base.armW,
    reach: L.reach,
    armHeight: kind === 'toggle' && cover === 'full' ? L.fullHeight : L.armHeight,
    coverFrac: L.coverFrac,
    cover,
    hinge: g.hinge === 'left' ? 'left' : 'right',
    maxHalf: inPlate > 1 ? GANG / 2 - 0.2 : Infinity,
    pinBase: L.pinBase,
    pinArm: L.pinArm,
    hingePin: L.hingePin,
    latch: L.latch,
    latchStyle: L.latchStyle,
    strapT: L.strapT,
    panel: kind === 'toggle' && !s.printPlate ? g.panel : 'none',
    mount: s.printPlate ? 'plate' : 'cover',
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
  /** @type {{ text: string, kind: 'ok'|'warn'|'wip' }[]} */
  const info = [];
  const tag = (/** @type {number} */ i) => (n > 1 ? `Gang ${i + 1}: ` : '');
  /** @type {import('./viewer.js').ViewPart[]} */
  const parts = [];
  /** @type {import('./export3mf.js').OutPart[]} */
  const out = [];
  /** @type {(number[] | null)[]} */
  const covered = [];
  /** @type {{ i: number, plate: number, box: number[], reach: number[], open: number[], hingeX: number }[]} */
  /** @type {number[][][]} */
  const dowels = s.gangs.map(() => []);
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
        out.push({ name: p.name + label, pieces: p.pieces.map((q) => ({ name: q.name, positions: q.print.positions, indices: q.print.indices, filament: q.filament })) });
      }
      if (!res.parts.length) info.push({ text: `${tag(i)}Type a label for the top or bottom tag to make one.`, kind: 'wip' });
      else info.push({ text: `${tag(i)}${g.tags === 'separate' ? (res.parts.length > 1 ? 'Top and bottom tags' : res.parts[0].name) : 'One keystone tag, top and bottom joined by bars beside the ports'}, ${TAG_DEFAULTS.thick} mm thick, for the plate you have. ${g.tagHold === 'ring'
        ? `A ring around each screw head holds ${g.tags === 'separate' && res.parts.length > 1 ? 'them' : 'it'} in place; stick ${g.tags === 'separate' && res.parts.length > 1 ? 'them' : 'it'} on with double-sided tape or a little glue.`
        : `The plate’s screws go through ${g.tags === 'separate' && res.parts.length > 1 ? 'the tags' : 'it'}, so use screws about 1/16 in (2 mm) longer if yours are short.`}`, kind: 'ok' });
      return;
    }
    if (g.kind === 'blank' || g.kind === 'keystone' || !g.lock) return;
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
    strapBoxes.push({ i, plate: lay.gangs[i].plate, box: [xs[i] + L.strap[0], L.strap[1], xs[i] + L.strap[2], L.strap[3]], reach: [xs[i] + L.reachBox[0], L.reachBox[1], xs[i] + L.reachBox[2], L.reachBox[3]], open: [xs[i] + L.openEnd[0], L.openEnd[1]], hingeX: xs[i] + (o.hinge === 'right' ? -L.axisX : L.axisX) });
    dowels[i] = L.dowels.map(([x, y]) => [xs[i] + x, y]);
    const label = n > 1 ? ` (gang ${i + 1})` : '';
    for (const p of res.parts) {
      parts.push({ ...p, offset: [xs[i], ys[i], depth] });
      out.push({ name: p.name + label, pieces: p.pieces.map((q) => ({ name: q.name, positions: q.print.positions, indices: q.print.indices, filament: q.filament })) });
    }
    pins++;
    const lid = g.kind === 'decora' || o.cover === 'full' ? 'a lid' : 'an arm';
    const pinText = o.hingePin === 'printed'
      ? `The ${lid.slice(lid.indexOf(' ') + 1)}'s printed hinge pins snap down the slots in the frame's knuckles, once, and then it turns.`
      : `The hinge pin is a ${pinLength(o)} mm piece of 1.75 mm filament.`;
    info.push({ text: L.plate
      ? `${tag(i)}${SWITCHES[g.kind].name} lock: a frame that sits on the printed plate and ${lid}. ${pinText} 4 pieces of 1.75 mm filament, 4 mm each, are dowels that hold the frame to the plate (add a drop of glue if you like).`
      : `${tag(i)}${SWITCHES[g.kind].name} lock: a base and ${lid}. ${pinText}`, kind: 'ok' });

  });
  // neighbors: covers that touch, or an arm that opens onto the next cover
  for (const a of strapBoxes) for (const b of strapBoxes) {
    if (b.i !== a.i + 1 || b.plate !== a.plate) continue;
    const over = Math.max(a.reach[2] - b.box[0], a.box[2] - b.reach[0]);
    if (over > 0.01) info.push({ text: `The locks on gangs ${a.i + 1} and ${b.i + 1} run into each other by ${over.toFixed(1)} mm. Try one hinge on the other side.`, kind: 'warn' });
  }
  for (const a of strapBoxes) {
    // the open arm lies across [lo, hi] in X; the nearest neighbor there holds it short of flat
    const lo = Math.min(a.open[0], a.hingeX), hi = Math.max(a.open[0], a.hingeX);
    const hits = strapBoxes.filter((b) => b.i !== a.i && b.plate === a.plate && lo < b.box[2] && hi > b.box[0]).sort((p, q) => Math.abs(p.i - a.i) - Math.abs(q.i - a.i));
    if (hits.length) info.push({ text: `Gang ${a.i + 1}'s ${s.gangs[a.i].kind === 'decora' || s.gangs[a.i].cover === 'full' ? 'lid' : 'arm'} opens onto gang ${hits[0].i + 1}'s lock and rests on it, short of fully open. A hinge on the other side opens it the other way.`, kind: 'wip' });
  }
  /** @type {import('./viewer.js').ViewPart[]} the plates you have, for the preview */
  const stockPlates = [];
  const plateOpts = { ...PLATE_DEFAULTS, size: s.plateSize, depth, face: s.plate.face, jackPanel: s.plate.jackPanel, jackFit: s.plate.jackFit };
  if (s.printPlate) {
    const plateText = (/** @type {GangChoice} */ g) => (g.lock && (g.kind === 'toggle' || g.kind === 'decora') ? (g.labelOn === 'plate' ? g.armText : '')
      : g.kind === 'keystone' && g.portLabelStyle === 'aboveBelow' ? '' : g.plateText);
    const gangs = s.gangs.map((g, i) => ({ kind: g.kind, label: labelSpec(g, plateText(g)), labelPos: g.platePos, covered: covered[i], dowels: dowels[i], dowelD: g.lockSet?.pinBase ?? 1.95, ports: g.ports, portSide: g.portSide, portLabels: g.kind === 'keystone' && g.portLabelStyle !== 'aboveBelow' ? g.portTexts.slice(0, g.ports).map((t) => labelSpec(g, t)) : [],
      aboveBelow: g.kind === 'keystone' && g.portLabelStyle === 'aboveBelow' ? [labelSpec(g, g.tagTop), labelSpec(g, g.tagBottom)] : undefined }));
    gangs.forEach((g, i) => {
      const used = g.label?.text.trim() || g.aboveBelow?.some((a) => a?.text.trim());
      if (!used) return;
      const b = gangLabelBox(g, xs[i], n, plateOpts);
      if (b) rooms[i].push(b[3] - b[1]);
    });
    const res = buildPlate(wasm, gangs, plateOpts);
    for (const note of res.notes) info.push({ text: note, kind: 'warn' });
    parts.push({ ...res.part, offset: [0, 0, 0] });
    out.push({ name: res.part.name, pieces: res.part.pieces.map((q) => ({ name: q.name, positions: q.print.positions, indices: q.print.indices, filament: q.filament })) });
    info.push({ text: `Wall plate: ${n}-gang ${s.plateSize}, ${P.w.toFixed(1)} × ${P.h.toFixed(1)} mm, for the usual plate screws. It prints face down.`, kind: 'ok' });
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
