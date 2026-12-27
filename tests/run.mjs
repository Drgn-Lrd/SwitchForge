/**
 * SwitchForge tests that run without a browser:  node tests/run.mjs
 * mesh-kit must be cloned beside this repo (../mesh-kit). Labels need a canvas:
 * @napi-rs/canvas, found as an installed package or through SWITCHFORGE_CANVAS
 * (a folder that holds node_modules/@napi-rs/canvas). Without it, label tests are skipped.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import Module from '../../mesh-kit/v0.7.1/lib/manifold.js';
import { blobSource } from '../../mesh-kit/v0.7.1/src/byte-source.js';
import { loadModel } from '../../mesh-kit/v0.7.1/src/model-loader.js';
import { configureLabels, loadFonts, labelShape, splitRuns, traceAlpha } from '../js/label.js';
import { loadAllIcons, searchIcons, getIcon } from '../js/icons.js';
import { buildLock, lockLayout, LOCK_DEFAULTS } from '../js/lock.js';
import { buildSwivel, SWIVEL_DEFAULTS } from '../js/swivel.js';
import { buildPlate, PLATE_DEFAULTS, gangLabelBox, portLabelBoxes } from '../js/plate.js';
import { DEFAULT_SETTINGS, newGang, buildAll, BED, lockOptions, defaultLabelSet } from '../js/model.js';
const defaultLabelSetDepth = defaultLabelSet().depth;
import { layoutOnBed, write3mf, splitBeds, splitPrints } from '../js/export3mf.js';
import { SWITCHES, SCREW, KEYSTONE, keystonePorts, gangCenters, receptacleHoles, screwYs } from '../js/dims.js';
import { meshBounds, rot2 } from '../js/geom.js';
import { readFileSync } from 'node:fs';

const here = (/** @type {string} */ p) => fileURLToPath(new URL(p, import.meta.url));
const wasm = await Module();
wasm.setup();

// ---------- canvas for labels
/** @type {any} */
let NC = null;
for (const from of [process.env.SWITCHFORGE_CANVAS, here('../'), '/opt/node-tools']) {
  if (!from) continue;
  try {
    NC = createRequire(from.replace(/\/?$/, '/') + 'node_modules/')('@napi-rs/canvas');
    break;
  } catch { /* try the next */ }
}
if (NC) {
  configureLabels({ makeCanvas: (w, h) => NC.createCanvas(w, h), Path2D: NC.Path2D, loadFont: async (fam, url) => { NC.GlobalFonts.registerFromPath(fileURLToPath(url), fam); } });
  await loadFonts(new URL('../fonts/', import.meta.url).href);
  await loadAllIcons(JSON.parse(readFileSync(here('../icons/lucide.json'), 'utf8')));
} else {
  console.log('  (no @napi-rs/canvas: label tests skipped)');
}

let failed = 0, passed = 0;
/** @param {string} name @param {() => void | Promise<void>} fn */
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e instanceof Error ? e.stack : e)); }
}
/** @param {any} c @param {string} msg */
function assert(c, msg) { if (!c) throw new Error(msg); }

/** @param {{ positions: Float32Array, indices: Uint32Array }} m */
function solid(m) {
  const me = new wasm.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices });
  me.merge();
  return new wasm.Manifold(me);
}
/** Volume two meshes share, mm3. */
function overlap(/** @type {any} */ a, /** @type {any} */ b) {
  const A = solid(a), B = solid(b);
  const i = A.intersect(B);
  const v = i.volume();
  A.delete(); B.delete(); i.delete();
  return v;
}
/** Turn a mesh about an axis through point p along dir, by deg. */
function turnAbout(/** @type {any} */ m, /** @type {number[]} */ p, /** @type {number[]} */ dir, /** @type {number} */ deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const [x, y, z] = dir.map((v) => v / Math.hypot(...dir));
  const R = [
    [c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
    [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
    [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)],
  ];
  const P = new Float32Array(m.positions.length);
  for (let i = 0; i < P.length; i += 3) {
    const v = [m.positions[i] - p[0], m.positions[i + 1] - p[1], m.positions[i + 2] - p[2]];
    for (let k = 0; k < 3; k++) P[i + k] = R[k][0] * v[0] + R[k][1] * v[1] + R[k][2] * v[2] + p[k];
  }
  return { positions: P, indices: m.indices };
}

const style = { font: 'atkinson', iconWeight: 2.4, thicken: 0.06, align: /** @type {'center'} */ ('center') };
const spec = (/** @type {string} */ text) => (NC ? { text, style, depth: 0.6, mode: /** @type {'inlay'} */ ('inlay'), maxH: 7 } : null);

console.log('Labels');
await test('text splits into words, emoji and icons', () => {
  const r = splitRuns('Ring 📹 {webcam}');
  assert(r.length === 4 && r[0].kind === 'text' && r[1].kind === 'emoji' && r[3].kind === 'icon', JSON.stringify(r));
  const z = splitRuns('👨‍👩‍👧 ok');
  assert(z[0].kind === 'emoji' && z[0].s === '👨‍👩‍👧', 'a joined emoji stays one piece');
});
await test('tracing a filled square gives one ring of the right size', () => {
  const w = 20, h = 20, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) d[(y * w + x) * 4 + 3] = 255;
  const rings = traceAlpha(d, w, h);
  assert(rings.length === 1, `${rings.length} rings`);
  const xs = rings[0].map((p) => p[0]);
  assert(Math.abs(Math.max(...xs) - Math.min(...xs) - 10) < 1.1, 'width');
});
await test('icons: built-in set and search of the full set', () => {
  assert(getIcon('webcam') && getIcon('doorbell-camera') && getIcon('smart-bulb'), 'built-in icons');
  if (NC) assert(searchIcons('camera').length > 5, 'search finds cameras');
});
if (NC) {
  for (const t of ['Ring 📹', 'Hue {smart-bulb}', 'Lights\n{lamp-ceiling} 💡', '{webcam}']) {
    await test(`label "${t.replace('\n', ' / ')}" fits its box`, () => {
      const s = /** @type {any} */ (labelShape(t, style, { maxW: 30, maxH: 9 }));
      assert(s && s.rings.length > 0, 'no outline');
      assert(s.width <= 30.01 && s.height <= 9.01, `${s.width} x ${s.height}`);
      assert(s.width > 4 && s.height > 4, 'too small');
      assert(!s.missing.length, 'missing ' + s.missing);
    });
  }
  await test('every font draws', () => {
    for (const font of ['atkinson', 'condensed', 'stencil', 'blackops']) {
      const s = labelShape('Ring 1', { ...style, font }, { maxW: 30, maxH: 8 });
      assert(s && s.rings.length >= 4, font);
    }
  });
  await test('an unknown icon is reported', () => {
    const s = /** @type {any} */ (labelShape('A {no-such-icon}', style, { maxW: 30, maxH: 8 }));
    assert(s.missing[0] === 'no-such-icon', 'not reported');
  });
}

console.log('Lock covers');
const combos = [];
for (const kind of /** @type {('toggle'|'decora')[]} */ (['toggle', 'decora'])) {
  for (const hinge of /** @type {('left'|'right')[]} */ (['left', 'right'])) {
    for (const cover of /** @type {any[]} */ (kind === 'decora' ? ['bottom', 'top', 'full'] : ['arm', 'full'])) {
      for (const mount of /** @type {('cover'|'plate')[]} */ (['cover', 'plate'])) {
        const panel = /** @type {'none'|'both'} */ (kind === 'toggle' && mount === 'cover' && cover === 'arm' && hinge === 'left' ? 'both' : 'none');
        combos.push({ kind, hinge, cover, mount, panel });
        combos.push({ kind, hinge, cover, mount, panel: 'none', latchStyle: 'slim' }, { kind, hinge, cover, mount, panel: 'none', hingePin: 'printed' });
        if (kind === 'toggle' && cover === 'arm') combos.push({ kind, hinge, cover, mount, panel: 'none', armHeight: 3.5 }, { kind, hinge, cover, mount, panel: 'none', armHeight: 9 });
        if (mount === 'cover') combos.push({ kind, hinge, cover, mount, panel: 'none', tabDir: hinge === 'left' ? 'up' : 'down' }, { kind, hinge, cover, mount, panel: 'none', latchStyle: 'slim', tabDir: hinge === 'left' ? 'down' : 'up' });
      }
    }
  }
}
for (const c of combos) {
  await test(`${c.kind} lock, ${c.cover}, hinge ${c.hinge}, ${c.mount}${c.panel !== 'none' ? ', panels' : ''}${/** @type {any} */ (c).armHeight ? `, arm at ${/** @type {any} */ (c).armHeight} mm` : ''}${/** @type {any} */ (c).latchStyle ? ', slim snap' : ''}${/** @type {any} */ (c).hingePin ? ', printed hinge pins' : ''}${/** @type {any} */ (c).tabDir ? `, finger tab ${/** @type {any} */ (c).tabDir}` : ''}`, () => {
    const o = { ...LOCK_DEFAULTS[c.kind], hinge: c.hinge, panel: c.panel, cover: c.cover, mount: c.mount, armHeight: /** @type {any} */ (c).armHeight ?? (c.kind === 'toggle' && c.cover === 'full' ? 10 : LOCK_DEFAULTS[c.kind].armHeight), latchStyle: /** @type {any} */ (c).latchStyle ?? 'hook', hingePin: /** @type {any} */ (c).hingePin ?? 'filament', tabDir: /** @type {any} */ (c).tabDir ?? 'side' };
    const L = lockLayout(o);
    const r = buildLock(wasm, o, { arm: spec(c.kind === 'decora' ? 'Hue {smart-bulb}' : 'Ring {cctv}'), panel: spec('Ring') });
    assert(!r.notes.filter((n) => !/hook's finger/.test(n)).length, r.notes.join(' '));
    const base = r.parts[0], arm = r.parts[1];
    const B = base.pieces[0].wall, A = arm.pieces[0].wall;
    for (const p of [...base.pieces, ...arm.pieces]) {
      const m = solid(p.wall);
      assert(m.status() === 'NoError' && m.volume() > 0, `${p.name} is not a closed solid`);
      m.delete();
      const pb = meshBounds(p.print);
      assert(Math.abs(pb.min[2]) < 0.01 || p.filament === 2, `${p.name} doesn't sit on the bed (${pb.min[2]})`);
      assert(pb.max[0] - pb.min[0] < BED.x && pb.max[1] - pb.min[1] < BED.y, 'too big for the bed');
    }
    // the base sits on the plate face, nothing below it
    assert(Math.abs(meshBounds(B).min[2] + (c.mount === 'plate' ? 0.6 : 0)) < 0.01, 'base not on the plate');
    // the arm clears the base shut and fully open
    assert(overlap(A, B) < 0.05, `arm hits the base when shut: ${overlap(A, B).toFixed(2)} mm3`);
    const h = /** @type {any} */ (arm.hinge);
    // it opens well past 90 degrees, until it meets the frame's ramp on the hinge side
    assert(h.angleMax >= 150, `opens only to ${h.angleMax}°`);
    for (const deg of [45, 90, 135, h.angleMax]) {
      const turned = turnAbout(A, h.point, h.dir, deg);
      const v = overlap(turned, B);
      assert(v < 0.05, `arm hits the base at ${deg}°: ${v.toFixed(2)} mm3`);
    }
    // opening lifts the free end away from the wall first
    const at45 = meshBounds(turnAbout(A, h.point, h.dir, 45));
    assert(at45.max[2] > meshBounds(A).max[2] + 3, 'the arm should swing out from the wall');
    // the latch: a finger hangs below the arm, close to the plate, and its hook sits under the nub
    // the latch: a hook on a finger under the tab, or pegs on the frame's top with a hole in the arm over each one
    if (L.latch.kind === 'hook') assert(meshBounds(A).min[2] < L.latch.hookTop + 0.01 && meshBounds(A).min[2] > 0.2, `latch finger reaches ${meshBounds(A).min[2].toFixed(2)}`);
    else {
      // slim snap: a peg on each side of the arm's tip, each sitting in a dip in a post on the frame, clear of it
      const la = L.latch;
      for (const sy of [-1, 1]) {
        const ye = sy > 0 ? L.band[1] : L.band[0];
        const [px, py] = rot2(la.bx, ye + sy * la.g * 0.5, L.turn);
        const probe = wasm.Manifold.cube([0.3, 0.3, 0.3]).translate([px - 0.15, py - 0.15, la.zp - 0.15]);
        const [qx, qy] = rot2(la.bx, ye + sy * (la.gap + la.pt / 2), L.turn);
        const post = wasm.Manifold.cube([0.6, 0.6, 0.6]).translate([qx - 0.3, qy - 0.3, o.armHeight + 0.2]);
        const SA = solid(A), SB = solid(B);
        const ia = SA.intersect(probe), ib = SB.intersect(post);
        assert(ia.volume() > 0.005, 'no snap peg on the arm');
        assert(ib.volume() > 0.05, 'no snap post on the frame');
        for (const m of [SA, SB, ia, ib, probe, post]) m.delete();
      }
    }
    // a turned finger tab sticks out past the arm's edge, up or down the wall as asked
    if (o.tabDir !== 'side') {
      const ab = meshBounds(A), bandWorld = L.turn === 180 ? [-L.band[1], -L.band[0]] : L.band;
      assert(L.tab, 'no finger tab');
      if (o.tabDir === 'up') assert(ab.max[1] > bandWorld[1] + o.reach - 0.3, `tab doesn't reach up: ${ab.max[1].toFixed(1)}`);
      else assert(ab.min[1] < bandWorld[0] - o.reach + 0.3, `tab doesn't reach down: ${ab.min[1].toFixed(1)}`);
      // with the slim snap the side overhang shrinks to just past the posts; a snap hook still needs the arm to reach its nub
      const sideEnd = lockLayout({ ...o, tabDir: 'side' }).xEnd;
      if (L.latch.kind === 'slim') assert(L.xEnd < sideEnd - 3, `the side overhang should be short: ${L.xEnd.toFixed(1)} vs ${sideEnd.toFixed(1)}`);
      else assert(L.xEnd <= sideEnd + 0.01, 'a turned tab made the arm longer');
    }
    // the strap is as wide on the free side as on the hinge side
    if (c.mount === 'cover') assert(Math.abs(L.strap[0] + L.strap[2]) < 0.01, `strap runs ${L.strap[0].toFixed(1)} to ${L.strap[2].toFixed(1)}`);
    // a half lid leaves the other half of the rocker uncovered
    if (c.kind === 'decora' && c.cover !== 'full') {
      const other = c.cover === 'bottom' ? [-10, 8, 20, 30] : [-10, -30, 20, -8];
      const probe = wasm.Manifold.cube([other[2], other[3] - other[1], 30]).translate([other[0], other[1], 1]);
      const S2 = solid(A);
      const ii = S2.intersect(probe);
      assert(ii.volume() < 0.01, 'the half lid covers the other half');
      S2.delete(); ii.delete(); probe.delete();
    }
    // the pin hole runs clear through both parts (filament pin)
    if (o.hingePin !== 'printed') {
    const pinR = 0.85;
    const pin = wasm.Manifold.cylinder(L.Lh + 2, pinR, pinR, 24).rotate([-90, 0, 0]).translate([L.axisX, L.yH - L.Lh / 2 - 1, L.zc]).rotate([0, 0, L.turn]);
    for (const [nm, m] of [['base', B], ['arm', A]]) {
      const S = solid(/** @type {any} */ (m));
      const i = S.intersect(pin);
      assert(i.volume() < 0.01, `the pin hits the ${nm}: ${i.volume().toFixed(3)} mm3`);
      S.delete(); i.delete();
    }
    pin.delete();
    } else {
      // printed pins: the arm reaches into each frame knuckle
      const ab = meshBounds(A);
      assert(ab.max[1] - ab.min[1] > L.Lh - 2 * 5 - 0.6, 'no printed pins on the arm');
    }
    // the window leaves the switch free
    const sw = SWITCHES[c.kind];
    const op = /** @type {{ w: number, h: number }} */ (sw.opening);
    const win = wasm.Manifold.cube([op.w, op.h, 20]).translate([-op.w / 2, -op.h / 2, -1]);
    const S = solid(B);
    const i = S.intersect(win);
    assert(i.volume() < 0.01, 'the frame covers the switch opening');
    S.delete(); i.delete(); win.delete();
    // the screws go straight through and the driver has room
    for (const sy of [-sw.screwGap / 2, sw.screwGap / 2]) {
      const shaft = wasm.Manifold.cylinder(40, SCREW.hole / 2 - 0.1, SCREW.hole / 2 - 0.1, 24).translate([0, sy, -1]);
      const head = wasm.Manifold.cylinder(30, SCREW.head / 2 - 0.2, SCREW.head / 2 - 0.2, 24).translate([0, sy, o.strapT + 0.05]);
      for (const m of [B, A]) {
        for (const t of [shaft, head]) {
          const M = solid(m);
          const ii = M.intersect(t);
          assert(ii.volume() < 0.01, 'something covers a screw');
          M.delete(); ii.delete();
        }
      }
      shaft.delete(); head.delete();
    }
    // labels: flush with the face, not inside the body
    if (NC) {
      const lab = arm.pieces.find((p) => p.filament === 2);
      assert(lab, 'no arm label');
      assert(overlap(lab.wall, A) < 0.05, 'the label overlaps the arm');
      const lb = meshBounds(lab.wall);
      assert(Math.abs(lb.max[2] - (o.armHeight + o.armT)) < 0.02, `label not flush: ${lb.max[2]}`);
      const pb = meshBounds(lab.print);
      assert(Math.abs(pb.min[2]) < 0.02, 'the arm label should print first, on the bed');
      if (c.panel !== 'none') assert(base.pieces.some((p) => p.filament === 2), 'no panel label');
    }
  });
}
await test('cut-in labels leave a recess and no second part', () => {
  if (!NC) return;
  const r = buildLock(wasm, LOCK_DEFAULTS.toggle, { arm: { .../** @type {any} */ (spec('Ring')), mode: 'cut' }, panel: null });
  assert(r.parts[1].pieces.length === 1, 'a label part was made');
});
await test('two Decora half lids fit side by side whichever way they hinge; full lids need their tabs turned', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('decora'), newGang('decora')];
  s.gangs.forEach((g) => { g.armText = ''; });
  assert(s.gangs[0].lockSet.tabDir === 'auto', 'Decora tabs should default to auto');
  for (const [h1, h2] of [['right', 'right'], ['right', 'left'], ['left', 'right'], ['left', 'left']]) {
    s.gangs[0].hinge = /** @type {any} */ (h1); s.gangs[1].hinge = /** @type {any} */ (h2);
    const r = buildAll(wasm, s);
    assert(!r.info.some((i) => i.kind === 'warn' || i.kind === 'caution'), `${h1}/${h2}: ${r.info.filter((i) => i.kind !== 'ok').map((i) => i.text).join(' | ')}`);
  }
  // full lids: tabs out past the latch reach the neighbor, and the note offers turning them
  s.gangs.forEach((g) => { g.cover = 'full'; g.hinge = 'right'; });
  const w = buildAll(wasm, s).info.find((i) => /run into/.test(i.text));
  assert(w?.fixes?.some((f) => f.set?.[0].key === 'tabDir'), 'no turned-tab fix offered');
  s.gangs[1].lockSet.tabDir = 'up';
  const r2 = buildAll(wasm, s);
  assert(!r2.info.some((i) => i.kind === 'warn'), r2.info.filter((i) => i.kind !== 'ok').map((i) => i.text).join(' | '));
});
await test('a toggle lock\'s finger tab always sticks out past the latch; a Decora tab follows the lid', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  const t = newGang('toggle');
  /** @type {any} */ (t.lockSet).tabDir = 'up';
  assert(lockOptions(s, t).tabDir === 'side', 'toggle tab turned');
  const d = newGang('decora');
  for (const [cover, want] of [['bottom', 'down'], ['top', 'up'], ['full', 'side']]) { d.cover = /** @type {any} */ (cover); assert(lockOptions(s, d).tabDir === want, `${cover}: ${lockOptions(s, d).tabDir}`); }
});
await test('new locks start with printed hinge pins and the slim snap, set per gang', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('toggle'), newGang('decora')];
  for (const g of s.gangs) {
    assert(g.lockSet.hingePin === 'printed' && g.lockSet.latchStyle === 'slim', `${g.kind}: ${g.lockSet.hingePin}, ${g.lockSet.latchStyle}`);
    g.armText = '';
  }
  s.gangs[1].lockSet.hingePin = 'filament';
  s.gangs[1].lockSet.strapT = 3;
  const r = buildAll(wasm, s);
  assert(r.info.some((i) => /printed hinge pins/i.test(i.text)) && r.info.some((i) => /filament/i.test(i.text)), r.info.map((i) => i.text).join(' | '));
});
await test('12 gangs of locks for the plate you have split onto beds, each gang on one bed', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = Array.from({ length: 12 }, (_, i) => Object.assign(newGang(i % 3 === 2 ? 'decora' : 'toggle'), { armText: `G${i + 1}` }));
  const r = buildAll(wasm, s);
  assert(!r.info.some((i) => /run into/.test(i.text)), r.info.filter((i) => i.kind === 'warn').map((i) => i.text).join(' | '));
  const beds = splitBeds(r.out, BED.x ? { bedX: BED.x, bedY: BED.y } : { bedX: 270, bedY: 270 });
  for (const b of beds) assert(layoutOnBed(b, { bedX: BED.x, bedY: BED.y }).fits, 'a bed overflows');
  const seen = new Map();
  beds.forEach((b, i) => { for (const p of b) { const g = /\(gang \d+\)/.exec(p.name)?.[0]; if (seen.has(g)) assert(seen.get(g) === i, `${g} split across beds`); seen.set(g, i); } });
  assert(seen.size === 12, `${seen.size} gangs on the beds`);
});
await test('more than 4 gangs show as faceplates of 4, stacked on one center line', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  for (const n of [6, 9, 12]) {
    s.gangs = Array.from({ length: n }, () => Object.assign(newGang('toggle'), { armText: '' }));
    const r = buildAll(wasm, s);
    const want = Math.ceil(n / 4);
    assert(r.stockPlates.length === want && r.plates.length === want, `${n} gangs: ${r.stockPlates.length} plates`);
    const ys = r.plates.map((p) => p.y);
    assert(ys.every((y, k) => k === 0 || y < ys[k - 1]), `plates not top to bottom: ${ys}`);
    assert(r.plates.every((p) => p.x === 0), 'plates off the center line');
    // gang 5 sits on the second plate, under the first
    assert(r.switches[4].y < r.switches[0].y, 'gang 5 not under gang 1');
    assert(!r.info.some((i) => /run into|opens onto gang 5/.test(i.text) && /gangs 4 and 5|gang 4's/.test(i.text)), 'gangs on different plates checked against each other');
  }
});
await test('locks that clash get a red warning with fixes, and can be marked as on different faceplates', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('decora'), newGang('decora')];
  s.gangs.forEach((g) => { g.armText = ''; g.cover = 'full'; });
  const r = buildAll(wasm, s);
  const w = r.info.find((i) => /run into/.test(i.text));
  assert(w && w.kind === 'warn' && w.fixes?.some((f) => f.set) && w.fixes?.some((f) => f.ignore === '1-2'), JSON.stringify(w));
  // follow the offered fixes until nothing is in the way (a hinge, then a finger tab)
  let left = /** @type {any} */ (w);
  for (let k = 0; k < 3 && left; k++) {
    const fix = left.fixes.find((/** @type {any} */ f) => f.set);
    for (const c of fix.set) { const g = /** @type {any} */ (s.gangs[c.gang]); if (c.where === 'lock') g.lockSet[c.key] = c.value; else g[c.key] = c.value; }
    left = buildAll(wasm, s).info.find((i) => i.kind === 'warn' || i.kind === 'caution');
  }
  assert(!left, `still a warning after the fixes: ${left?.text}`);
  s.gangs.forEach((g) => { g.hinge = 'right'; g.lockSet.tabDir = 'side'; g.lockSet.reach = 6; });
  s.ignoreClash = ['1-2'];
  const r3 = buildAll(wasm, s);
  assert(!r3.info.some((i) => i.kind === 'warn') && r3.info.some((i) => /checks between gangs 1 and 2 are off/.test(i.text)), 'ignore did not stick');
});
await test('two toggle locks side by side open to 90 degrees without touching, whichever way they hinge', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  for (const [h1, h2] of [['right', 'left'], ['left', 'right'], ['right', 'right']]) {
    s.gangs = [Object.assign(newGang('toggle'), { hinge: h1, armText: '' }), Object.assign(newGang('toggle'), { hinge: h2, armText: '' })];
    const r = buildAll(wasm, s);
    assert(!r.info.some((i) => i.kind === 'warn' || i.kind === 'caution'), `${h1}/${h2}: ${r.info.filter((i) => i.kind !== 'ok').map((i) => i.text).join(' | ')}`);
  }
});
await test('joined: the lock bases on a faceplate print as one piece, and the lids still clear it', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('toggle'), newGang('decora'), newGang('toggle'), newGang('decora'), newGang('toggle')];
  s.gangs.forEach((g) => { g.armText = ''; });
  s.joinBases = true;
  const r = buildAll(wasm, s);
  const joined = r.parts.filter((p) => /Lock bases/.test(p.name));
  assert(joined.length === 1 && /gangs 1 to 4/.test(joined[0].name), joined.map((p) => p.name).join(', '));
  assert(r.parts.filter((p) => p.role === 'base').length === 2, 'gang 5 is on the next faceplate and keeps its own base');
  const J = /** @type {any} */ (joined[0]);
  const B = solid(J.pieces[0].wall);
  assert(B.status() === 'NoError' && B.genus() >= 0, 'not a closed solid');
  // one connected piece
  assert(B.decompose().length === 1, `${B.decompose().length} separate pieces`);
  // each lid clears the joined bases shut and open to 90 degrees
  const arms = r.parts.filter((p) => p.role === 'arm').slice(0, 4);
  for (const a of arms) {
    const A = { positions: a.pieces[0].wall.positions.map((v, j) => v + (j % 3 === 0 ? a.offset[0] : j % 3 === 1 ? a.offset[1] - J.offset[1] : 0)), indices: a.pieces[0].wall.indices };
    assert(overlap(A, J.pieces[0].wall) < 0.05, `a lid hits the joined bases: ${overlap(A, J.pieces[0].wall).toFixed(2)}`);
  }
  assert(layoutOnBed(r.out.filter((p) => /Lock bases/.test(p.name)), { bedX: BED.x, bedY: BED.y }).fits, 'joined bases do not fit the bed');
  // the piece joining two straps keeps the straps' profile: chamfered along its top edges, full height inside them
  const xs = gangCenters(4);
  const gx = (xs[0] + xs[1]) / 2, sT = LOCK_DEFAULTS.toggle.strapT;
  const slab = B.intersect(wasm.Manifold.cube([0.2, 400, 0.2]).translate([gx - 0.1, -200, 0.05]));
  const yTop = slab.boundingBox().max[1];
  slab.delete();
  const probe = (/** @type {number} */ y, /** @type {number} */ z) => B.intersect(wasm.Manifold.cube([0.2, 0.1, 0.1]).translate([gx - 0.1, y - 0.05, z - 0.05])).volume() > 0.0005;
  assert(probe(yTop - 1.5, sT - 0.1), 'the join is not full height inside its edge');
  assert(!probe(yTop - 0.15, sT - 0.1), 'the join has a square top edge, not the chamfer the straps have');
  B.delete();
});
await test('the frame ramps down on the hinge side too, with the knuckles part of the ramp', () => {
  for (const kind of /** @type {const} */ (['toggle', 'decora'])) {
    const o = { ...LOCK_DEFAULTS[kind], hinge: /** @type {const} */ ('right'), latchStyle: /** @type {const} */ ('slim'), hingePin: /** @type {const} */ ('printed') };
    const L = lockLayout(o);
    const r = buildLock(wasm, o, { arm: null, panel: null });
    const B = solid(r.parts[0].pieces[0].wall);
    // hinge on the right: halfway down the ramp beside the frame's wall, near a corner, away from the knuckles
    const x = L.Xo + L.ramp / 2, y = L.Yo - 1;
    const col = B.intersect(wasm.Manifold.cube([0.2, 0.2, 20]).translate([x - 0.1, y - 0.1, o.strapT + 0.05]));
    const top = col.boundingBox().max[2];
    assert(top > o.strapT + 0.4 && top < o.armHeight - 0.3, `${kind}: no ramp on the hinge side (top at ${top.toFixed(2)})`);
    col.delete(); B.delete();
  }
});
await test('raised labels: the arm prints face up with its text on top, one filament, and the pause height is given', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('toggle'), Object.assign(newGang('toggle'), { cover: 'swivel' }), newGang('decora')];
  s.gangs.forEach((g) => { g.labelSet.labelMode = 'raised'; });
  s.gangs[2].armText = '';
  const r = buildAll(wasm, s);
  if (!NC) return;
  const arm = r.out.find((p) => /lock arm/.test(p.name));
  assert(arm && arm.pauseZ, 'no pause height on the arm');
  assert(arm.pieces.length === 1 && arm.pieces[0].filament === 1, 'a raised label should be part of the arm, one filament');
  const b = meshBounds(arm.pieces[0]);
  assert(Math.abs(b.min[2]) < 0.01, 'arm not on the bed');
  assert(Math.abs(b.max[2] - (arm.pauseZ + defaultLabelSetDepth)) < 0.05, `raised text should stand ${defaultLabelSetDepth} mm over the pause (${b.max[2].toFixed(2)} vs ${arm.pauseZ.toFixed(2)})`);
  assert(r.info.some((i) => /pause at/.test(i.text)), 'no pause note');
  // the turn lock's text starts at a different height, so it saves on its own, and the parts with no raised text too
  const prints = splitPrints(r.out, { bedX: BED.x, bedY: BED.y });
  const zs = new Set(r.out.map((p) => p.pauseZ ?? null));
  assert(prints.length === zs.size && prints.length >= 3, `${prints.length} prints for ${zs.size} pause heights`);
  const zOf = new Map(r.out.map((p) => [p.name, p.pauseZ ?? null]));
  for (const pr of prints) assert(pr.beds.flat().every((p) => zOf.get(p.name) === pr.pauseZ), 'a print mixes pause heights');
});
await test('raised labels on a printed plate: it prints face up, with the pause at the face', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.printPlate = true;
  s.gangs = [Object.assign(newGang('blank'), { plateText: 'Porch' })];
  s.gangs[0].labelSet.labelMode = 'raised';
  const r = buildAll(wasm, s);
  if (!NC) return;
  const plate = r.out.find((p) => /wall plate/.test(p.name));
  assert(plate && Math.abs(/** @type {number} */ (plate.pauseZ) - PLATE_DEFAULTS.depth) < 0.01, `pause at ${plate?.pauseZ}`);
  const b = meshBounds(plate.pieces[0]);
  assert(b.max[2] > PLATE_DEFAULTS.depth + 0.3, 'the text should stand on top of the face-up plate');
});
await test('one piece: the lock frames are built onto the printed plate, which prints face up', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('decora'), newGang('toggle')];
  s.gangs.forEach((g) => { g.armText = ''; });
  s.printPlate = true;
  s.plate.frames = 'onePiece';
  const r = buildAll(wasm, s);
  assert(!r.parts.some((p) => p.role === 'base'), 'a separate frame is still there');
  assert(r.parts.filter((p) => p.role === 'arm').length === 2, 'the lids should still be separate');
  const plate = /** @type {any} */ (r.parts.find((p) => p.role === 'plate'));
  const w = meshBounds(plate.pieces[0].wall), pr = meshBounds(plate.pieces[0].print);
  assert(w.max[2] > s.plate.depth + 3, 'no frames on the face');
  assert(Math.abs(pr.min[2]) < 0.01 && Math.abs(pr.max[2] - w.max[2]) < 0.01, 'the one-piece plate should print face up');
  assert(solid(plate.pieces[0].wall).status() === 'NoError', 'not a closed solid');
  assert(r.info.some((i) => /supports/.test(i.text)), 'no note about supports');
});
await test('a lock on a printed plate drops its foot into a matching pocket in the plate, with no ears', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  for (const kind of /** @type {const} */ (['toggle', 'decora'])) {
    s.gangs = [newGang(kind)];
    s.gangs[0].armText = '';
    s.printPlate = true;
    const r = buildAll(wasm, s);
    const plate = /** @type {any} */ (r.parts.find((p) => p.role === 'plate'));
    const frame = /** @type {any} */ (r.parts.find((p) => p.role === 'base'));
    assert(frame.pieces[0].name === 'Lock frame', 'no strap-free frame');
    const fb = meshBounds(frame.pieces[0].wall);
    assert(Math.abs(fb.min[2] + 0.6) < 0.02, `the foot should reach 0.6 mm below the face: ${fb.min[2].toFixed(2)}`);
    assert(Math.abs(meshBounds(frame.pieces[0].print).min[2]) < 0.01, 'the frame should sit on the bed');
    // no ears: the frame is no wider than its lid's hinge and the frame itself
    const L = lockLayout({ ...LOCK_DEFAULTS[kind], mount: 'plate', hinge: 'right', cover: kind === 'decora' ? 'bottom' : 'arm' });
    assert(fb.max[1] <= L.Yo + L.ramp + 0.2 && fb.min[1] >= -L.Yo - L.ramp - 0.2, `the frame reaches past its wall: ${fb.min[1].toFixed(1)} to ${fb.max[1].toFixed(1)}`);
    // the frame, foot and all, fits in the plate's pocket without running into it, and the pocket is there
    const P = plate.pieces[0].wall;
    const F = { positions: frame.pieces[0].wall.positions.map((v, j) => (j % 3 === 2 ? v + frame.offset[2] : j % 3 === 0 ? v + frame.offset[0] : v + frame.offset[1])), indices: frame.pieces[0].wall.indices };
    assert(overlap(F, P) < 0.05, `the frame runs into the plate: ${overlap(F, P).toFixed(2)}`);
    const M = solid(P);
    const probe = wasm.Manifold.cube([0.6, 0.6, 0.4]).translate([frame.offset[0] + L.Xo - 1.5, -0.3, frame.offset[2] - 0.5]);
    const i = M.intersect(probe);
    assert(i.volume() < 0.01, 'no pocket under the frame wall');
    i.delete(); probe.delete(); M.delete();
    assert(r.info.some((x) => /pocket/.test(x.text)), 'no note about gluing it in');
  }
});
await test('the letter height tops out at the arm, 1/4 mm in from each edge', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('toggle')];
  const r = buildAll(wasm, s);
  assert(Math.abs(/** @type {number} */ (r.labelRoom) - (s.gangs[0].lockSet.armW - 0.5)) < 0.01, `room ${r.labelRoom}`);
});
/** The arm label's bounds as it sits on the wall. @param {any} r */
const armLabelBounds = (r) => {
  const p = r.parts.find((q) => /arm/.test(q.name));
  const lab = p.pieces.find((q) => q.filament === 2);
  const b = meshBounds(lab.wall);
  return { x0: b.min[0] + p.offset[0], x1: b.max[0] + p.offset[0], y0: b.min[1] + p.offset[1], y1: b.max[1] + p.offset[1] };
};
await test('Max makes the label as tall as the arm allows and follows the arm width', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('toggle')];
  s.gangs[0].armText = 'ON';
  s.gangs[0].labelSet.letterMax = true;
  for (const w of [8, 12]) {
    s.gangs[0].lockSet.armW = w;
    const b = armLabelBounds(buildAll(wasm, s));
    const h = b.y1 - b.y0;
    assert(h > w - 0.5 - 0.35 && h <= w - 0.5 + 0.02, `arm ${w} mm: label ${h.toFixed(2)} mm tall`);
  }
});
await test('a long label stays 1/4 mm in from the rounded end of the arm or lid, not just its straight edges', () => {
  for (const [kind, cover, hinge] of /** @type {const} */ ([['toggle', 'arm', 'right'], ['toggle', 'arm', 'left'], ['decora', 'bottom', 'right'], ['toggle', 'full', 'top']])) for (const h of ['left', 'center', 'right']) {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.gangs = [Object.assign(newGang(kind), { cover, hinge, armText: 'Ring {cctv} Ring' })];
    Object.assign(s.gangs[0].labelSet, { letterMax: true, alignH: h });
    const r = buildAll(wasm, s);
    if (!NC) return;
    const o = lockOptions(s, s.gangs[0]);
    const L = lockLayout(o);
    const rr = Math.min(3, L.bandH / 2);
    const arm = /** @type {any} */ (r.parts.find((p) => p.role === 'arm'));
    const lab = arm.pieces.find((/** @type {any} */ q) => q.filament === 2);
    assert(lab, 'no label');
    let worst = -Infinity;
    for (let j = 0; j < lab.wall.positions.length; j += 3) {
      const [lx, ly] = rot2(lab.wall.positions[j], lab.wall.positions[j + 1], -L.turn);
      for (const cy of [L.band[0] + rr, L.band[1] - rr]) {
        const ox = lx - (L.xEnd - rr), oy = (ly - cy) * (cy < (L.band[0] + L.band[1]) / 2 ? -1 : 1);
        if (ox > 0 && oy > 0) worst = Math.max(worst, Math.hypot(ox, oy) - (rr - 0.25));
      }
    }
    assert(worst < 0.03, `${kind} ${cover} hinge ${hinge}, ${h}: the label reaches ${worst.toFixed(2)} mm into the rounded end's margin`);
  }
});
await test('labels line up left, right, top and bottom in their space', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('toggle')];
  s.gangs[0].armText = 'ON';
  s.gangs[0].lockSet.armW = 14;
  s.gangs[0].labelSet.letter = 5;
  const at = (/** @type {any} */ h, /** @type {any} */ v) => { s.gangs[0].labelSet.alignH = h; s.gangs[0].labelSet.alignV = v; return armLabelBounds(buildAll(wasm, s)); };
  const c = at('center', 'middle'), l = at('left', 'top'), r = at('right', 'bottom');
  assert(l.x0 < c.x0 - 2 && r.x1 > c.x1 + 2, `x: left ${l.x0.toFixed(1)}, center ${c.x0.toFixed(1)}, right ${r.x1.toFixed(1)} vs ${c.x1.toFixed(1)}`);
  assert(l.y1 > c.y1 + 2 && r.y0 < c.y0 - 2, `y: top ${l.y1.toFixed(1)} vs ${c.y1.toFixed(1)}, bottom ${r.y0.toFixed(1)} vs ${c.y0.toFixed(1)}`);
});
await test('with a printed plate the label can go on the plate instead of the arm', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('toggle')];
  s.printPlate = true;
  s.gangs[0].labelOn = 'plate';
  const r = buildAll(wasm, s);
  const arm = /** @type {any} */ (r.parts.find((p) => p.role === 'arm'));
  const plate = /** @type {any} */ (r.parts.find((p) => p.role === 'plate'));
  assert(arm.pieces.length === 1, 'the arm still has a label');
  if (NC) assert(plate.pieces.some((p) => p.filament === 2), 'no label on the plate');
});
for (const ports of [1, 2, 3, 4, 6]) {
  for (const tags of /** @type {('joined'|'separate')[]} */ (['joined', 'separate'])) {
    await test(`keystone tags for the plate you have: ${ports} port${ports > 1 ? 's' : ''}, ${tags}`, () => {
      const s = structuredClone(DEFAULT_SETTINGS);
      s.gangs = [Object.assign(newGang('keystone'), { ports, tags, tagBottom: 'TV' })];
      const r = buildAll(wasm, s);
      const tagParts = r.parts.filter((p) => /tag/i.test(p.name));
      assert(tagParts.length === (tags === 'joined' ? 1 : 2), `${tagParts.length} tag parts`);
      const plate = /** @type {any} */ (r.stockPlates[0]).pieces[0].wall;
      for (const p of tagParts) {
        const body = p.pieces[0].wall;
        const m = solid(body);
        assert(m.status() === 'NoError' && m.volume() > 0, 'not a closed solid');
        m.delete();
        const b = meshBounds(body);
        assert(Math.abs(b.min[2]) < 0.01, 'tag not flat on the plate');
        // the ports stay open
        for (const q of keystonePorts(ports)) {
          const win = wasm.Manifold.cube([KEYSTONE.w - 0.2, KEYSTONE.h - 0.2, 10]).translate([q.x - KEYSTONE.w / 2 + 0.1, q.y - KEYSTONE.h / 2 + 0.1, -1]);
          const M = solid(body);
          const i = M.intersect(win);
          assert(i.volume() < 0.01, 'a tag covers a port');
          M.delete(); i.delete(); win.delete();
        }
        // the screw heads stay clear (ring) and the tag stays on the plate's face
        const pb = meshBounds(plate);
        assert(b.max[1] < pb.max[1] - 5 && b.min[1] > pb.min[1] + 5, 'tag runs off the plate');
        const pr = meshBounds(p.pieces[0].print);
        assert(Math.abs(pr.min[2]) < 0.01, 'tag does not sit on the bed');
      }
    });
  }
}
await test('the page and version.json name the same version', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const j = JSON.parse(readFileSync(new URL('../version.json', import.meta.url), 'utf8'));
  const v = /data-version="([^"]+)"/.exec(html)?.[1], u = /data-updated="([^"]+)"/.exec(html)?.[1];
  assert(v === j.version && u === j.updated, `page ${v} ${u}, version.json ${j.version} ${j.updated}`);
});
console.log('Printed plates');
for (const size of /** @type {('standard'|'midway'|'jumbo')[]} */ (['standard', 'midway', 'jumbo'])) {
  for (const kinds of /** @type {('toggle'|'decora'|'blank')[][]} */ ([['toggle'], ['decora'], ['blank'], ['toggle', 'decora'], ['decora', 'toggle', 'blank', 'toggle']])) {
    await test(`${size} plate: ${kinds.join(', ')}`, () => {
      const gangs = kinds.map((kind) => ({ kind, label: spec(kind === 'blank' ? 'Porch {lightbulb}' : 'Hall'), labelPos: /** @type {'below'} */ ('below'), covered: null }));
      const o = { ...PLATE_DEFAULTS, size };
      const r = buildPlate(wasm, gangs, o);
      assert(!r.notes.length, r.notes.join(' '));
      const body = r.part.pieces[0];
      const m = solid(body.wall);
      assert(m.status() === 'NoError', 'not a closed solid');
      m.delete();
      const pb = meshBounds(body.print);
      assert(Math.abs(pb.min[2]) < 0.01, 'does not sit on the bed');
      assert(pb.max[0] - pb.min[0] <= BED.x && pb.max[1] - pb.min[1] <= BED.y, 'too big for the bed');
      if (NC) {
        const lab = r.part.pieces.find((p) => p.filament === 2);
        assert(lab, 'no labels');
        assert(Math.abs(meshBounds(lab.print).min[2]) < 0.02, 'plate labels should be on the bed');
        assert(overlap(lab.wall, body.wall) < 0.05, 'labels overlap the plate');
      }
      gangs.forEach((g, i) => assert(gangLabelBox(g, 0, gangs.length, o), `gang ${i + 1} has no label room`));
    });
  }
}

for (const ports of [1, 2, 3, 4, 6]) {
  for (const n of [1, 2]) {
    await test(`keystone plate, ${ports} port${ports > 1 ? 's' : ''}, ${n} gang${n > 1 ? 's' : ''}`, () => {
      const g = { kind: /** @type {'keystone'} */ ('keystone'), ports, portSide: /** @type {'right'} */ ('right'), labelPos: /** @type {'below'} */ ('below'), covered: null,
        label: ports <= 2 ? spec('Office {network}') : null,
        portLabels: Array.from({ length: ports }, (_, j) => spec(j % 2 ? 'OUT' : 'IN')) };
      const gangs = n === 1 ? [g] : [g, { ...g }];
      const o = { ...PLATE_DEFAULTS };
      const r = buildPlate(wasm, gangs, o);
      const roomy = n === 1 || ports <= 3;
      if (roomy) assert(!r.notes.length, r.notes.join(' '));
      const body = r.part.pieces[0];
      const m = solid(body.wall);
      assert(m.status() === 'NoError', 'not a closed solid');
      const xs = gangCenters(n);
      for (const cx of xs) for (const q of keystonePorts(ports)) {
        // the opening is clear
        const hole = wasm.Manifold.cube([KEYSTONE.w - 0.1, KEYSTONE.h - 0.1, 20]).translate([cx + q.x - KEYSTONE.w / 2 + 0.05, q.y - KEYSTONE.h / 2 + 0.05, -5]);
        const i = m.intersect(hole);
        assert(i.volume() < 0.01, 'material in a keystone opening');
        i.delete(); hole.delete();
        // the plate is jackPanel thick right at the opening's edge
        // and stays that thin far enough above and below for the latch and hook, and beside it for the jack's shoulders
        for (const [dx, dy] of [[0, KEYSTONE.h / 2 + 0.3], [0, KEYSTONE.h / 2 + 3.5], [0, -KEYSTONE.h / 2 - 3.5], [KEYSTONE.w / 2 + 1.1, 0]]) {
          const probe = wasm.Manifold.cube([0.6, 0.6, 20]).translate([cx + q.x + dx - 0.3, q.y + dy - 0.3, -5]);
          const j = m.intersect(probe);
          const bb = j.boundingBox();
          assert(Math.abs(bb.max[2] - bb.min[2] - o.jackPanel) < 0.05, `plate is ${(bb.max[2] - bb.min[2]).toFixed(2)} mm at the jack (${dx}, ${dy})`);
          j.delete(); probe.delete();
        }
      }
      m.delete();
      if (NC && roomy) {
        const lab = r.part.pieces.find((p) => p.filament === 2);
        assert(lab, 'no port labels');
        assert(overlap(lab.wall, body.wall) < 0.05, 'labels overlap the plate');
        for (const b of portLabelBoxes(g, xs[0], n, o)) assert(b, 'a port has no label room');
      }
    });
  }
}

await test('keystone jacks fit: the standard 14.9 x 19.2 mm cutout, and room behind the panel for each jack and its clips', () => {
  assert(KEYSTONE.w === 14.9 && KEYSTONE.h === 19.2, 'not the standard keystone cutout');
  for (const ports of [1, 2, 3, 4, 6]) for (const n of [1, 2, 3]) for (const size of /** @type {const} */ (['standard', 'midway', 'jumbo'])) {
    const g = { kind: /** @type {'keystone'} */ ('keystone'), ports, portSide: /** @type {'right'} */ ('right'), labelPos: /** @type {'below'} */ ('below'), covered: null, label: null, portLabels: [] };
    const o = { ...PLATE_DEFAULTS, size };
    const r = buildPlate(wasm, Array.from({ length: n }, () => ({ ...g })), o);
    const m = solid(r.part.pieces[0].wall);
    for (const cx of gangCenters(n)) for (const q of keystonePorts(ports)) {
      // the jack's body (16.6 mm wide) and, above and below the cutout, its latch and hook reach 3.5 mm onto the back
      const bw = 16.6, bh = KEYSTONE.h + 7;
      const box = wasm.Manifold.cube([bw, bh, o.depth - o.jackPanel - 0.02]).translate([cx + q.x - bw / 2, q.y - bh / 2, -0.5]);
      const v = m.intersect(box).volume();
      assert(v < 0.01, `${size} ${n}-gang, ${ports} ports: plate in the way behind the port at ${q.x}, ${q.y} (${v.toFixed(2)} mm³)`);
      box.delete();
    }
    m.delete();
  }
});

await test('keystone plate with a label above the ports and one below', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.printPlate = true;
  s.gangs = [Object.assign(newGang('keystone'), { ports: 1, portLabelStyle: 'aboveBelow', tagTop: 'In: Router', tagBottom: 'Out: Office' })];
  const r = buildAll(wasm, s);
  assert(!r.info.some((i) => i.kind === 'warn'), r.info.map((i) => i.text).join(' | '));
  if (NC) {
    const lab = /** @type {any} */ (r.parts[0]).pieces.find((/** @type {any} */ p) => p.filament === 2);
    assert(lab, 'no labels');
    const b = meshBounds(lab.wall);
    assert(b.max[1] > KEYSTONE.h / 2 + 2 && b.min[1] < -KEYSTONE.h / 2 - 2, 'labels should sit above and below the port');
  }
});

for (const kind of /** @type {const} */ (['duplex', 'single', 'combo'])) {
  await test(`${kind} outlet plate: clear round openings, the right screws, labels above and below`, () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.printPlate = true;
    s.gangs = [Object.assign(newGang(kind), { portLabelStyle: 'aboveBelow', tagTop: 'Lamp', tagBottom: 'Always on' })];
    assert(!s.gangs[0].lock, 'an outlet should have no lock');
    const r = buildAll(wasm, s);
    assert(!r.info.some((i) => i.kind === 'warn'), r.info.map((i) => i.text).join(' | '));
    const plate = /** @type {any} */ (r.parts[0]);
    const m = solid(plate.pieces[0].wall);
    assert(m.status() === 'NoError', 'not a closed solid');
    const rh = /** @type {any} */ (receptacleHoles(kind));
    for (const y of rh.ys) {
      // the middle of each outlet is clear, and so is the round part out to just inside its edge
      const probe = wasm.Manifold.cylinder(20, rh.d / 2 - 0.3, rh.d / 2 - 0.3, 48).translate([0, y, -5]);
      const flat = rh.flats ? wasm.Manifold.cube([rh.d, rh.flats - 0.6, 20]).translate([-rh.d / 2, y - rh.flats / 2 + 0.3, -5]) : null;
      const clear = flat ? probe.intersect(flat) : probe;
      assert(m.intersect(clear).volume() < 0.01, 'material in an outlet opening');
      if (rh.flats) {
        // past the flats the plate is solid
        const past = wasm.Manifold.cube([4, 0.6, 20]).translate([-2, y + rh.flats / 2 + 0.4, -5]);
        assert(m.intersect(past).volume() > 0.1, 'the flat above an outlet is missing');
      }
    }
    // screw holes where the device's screws are
    for (const y of screwYs(kind)) {
      const p = wasm.Manifold.cylinder(20, 1, 1, 16).translate([0, y, -5]);
      assert(m.intersect(p).volume() < 0.01, `no screw hole at y ${y.toFixed(1)}`);
    }
    m.delete();
    if (NC) {
      const lab = plate.pieces.find((/** @type {any} */ p) => p.filament === 2);
      assert(lab, 'no labels');
      const b = meshBounds(lab.wall);
      const reach = Math.max(...rh.ys.map((y) => Math.abs(y))) + rh.d / 2;
      assert(b.max[1] > reach - 3 && b.min[1] < -reach + 3, `labels should sit above and below the outlets (${b.min[1].toFixed(1)} to ${b.max[1].toFixed(1)})`);
    }
  });
}

await test('outlets without a printed plate get no lock and a note that labels need a printed plate', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('toggle'), newGang('duplex')];
  const r = buildAll(wasm, s);
  assert(r.info.some((i) => /printed plate/.test(i.text) && /Duplex/.test(i.text)), 'no note');
  assert(!r.parts.some((p) => /gang 2/i.test(p.name)), r.parts.map((p) => p.name).join(', '));
  assert(r.stockPlates.length === 1, 'the stock plate should show');
});

console.log('Top hinges and turn locks');
for (const kind of /** @type {const} */ (['toggle', 'decora'])) for (const hinge of /** @type {const} */ (['top', 'bottom'])) {
  await test(`${kind} full lid hinged at the ${hinge}: flips ${hinge === 'top' ? 'up' : 'down'} on a level pin, within the plate`, () => {
    const o = { ...LOCK_DEFAULTS[kind], cover: /** @type {const} */ ('full'), hinge, armHeight: kind === 'toggle' ? 12 : 7, latchStyle: /** @type {const} */ ('slim'), hingePin: /** @type {const} */ ('printed') };
    const r = buildLock(wasm, o, { arm: null, panel: null });
    assert(!r.notes.length, r.notes.join(' '));
    const lid = r.parts.find((p) => p.role === 'arm');
    const h = /** @type {any} */ (lid).hinge;
    assert(Math.abs(Math.abs(h.dir[0]) - 1) < 1e-6 && Math.abs(h.dir[1]) < 1e-6, `pin runs ${h.dir}`);
    const wh = kind === 'toggle' ? LOCK_DEFAULTS.toggle.windowH : LOCK_DEFAULTS.decora.windowH;
    assert(hinge === 'top' ? h.point[1] > wh / 2 : h.point[1] < -wh / 2, `pin at y ${h.point[1].toFixed(1)}`);
    const S = r.layout.strap;
    assert(S[3] - S[1] < 114.3 - 2 && S[2] - S[0] < 46, `strap ${S.map((v) => v.toFixed(1))}`);
    for (const p of r.parts) assert(solid(p.pieces[0].wall).status() === 'NoError', `${p.name} is not a closed solid`);
    // turning the lid open about its pin lifts its far end out from the wall
    const tipY = hinge === 'top' ? S[1] + 5 : S[3] - 5;
    assert(Math.sign(h.point[1] - tipY) === (hinge === 'top' ? 1 : -1), 'lid reaches the wrong way');
  });
}
await test('lockOptions keeps a top hinge only on a full lid', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  const g = Object.assign(newGang('toggle'), { hinge: 'top' });
  assert(lockOptions(s, g).hinge === 'right', 'an arm should fall back to a side hinge');
  g.cover = 'full';
  assert(lockOptions(s, g).hinge === 'top', 'a full lid keeps its top hinge');
});
for (const kind of /** @type {const} */ (['toggle', 'combo'])) for (const holds of /** @type {const} */ (['up', 'down'])) {
  await test(`${kind} turn lock holding the switch ${holds}: its block stands in the lever's path, clear of where it is now`, () => {
    const r = buildSwivel(wasm, { ...SWIVEL_DEFAULTS, kind, holds }, null);
    const L = r.layout;
    const m = solid(r.parts[0].pieces[0].wall);
    assert(m.status() === 'NoError', 'not a closed solid');
    const ly = L.leverY;
    // where the lever is when set the way it's held, and where it would swing to
    const zone = (/** @type {number} */ s) => wasm.Manifold.cube([3, 6, 3]).translate([-1.5, s > 0 ? ly + 1.5 : ly - 7.5, 0.5]);
    const keep = holds === 'up' ? 1 : -1;
    assert(m.intersect(zone(keep)).volume() < 0.01, 'the lock sits where the lever is');
    assert(m.intersect(zone(-keep)).volume() > 20, 'the lock does not block the lever');
    // the screw goes through it, where the plate's screw is
    const sy = L.screwY;
    assert(screwYs(kind).some((y) => Math.abs(y - sy) < 0.01), `no plate screw at ${sy}`);
    assert(m.intersect(wasm.Manifold.cylinder(10, 1.6, 1.6, 16).translate([0, sy, -2])).volume() < 0.01, 'no screw hole');
    assert(r.parts[0].hinge?.dir[2] === 1, 'it should turn about the screw');
    m.delete();
  });
}
await test('a toggle turn lock, a combo turn lock and a Decora combo lid build together, with no clash notes', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [Object.assign(newGang('toggle'), { cover: 'swivel' }), Object.assign(newGang('combo'), { lock: true }), newGang('dcombo')];
  const r = buildAll(wasm, s);
  assert(!r.info.some((i) => i.kind === 'warn' || i.kind === 'caution'), r.info.map((i) => i.text).join(' | '));
  assert(r.parts.filter((p) => /turn lock/.test(p.name)).length === 2, r.parts.map((p) => p.name).join(', '));
  assert(r.parts.some((p) => /Decora lock lid/.test(p.name)), 'no Decora combo lid');
  const o = lockOptions(s, s.gangs[2]);
  assert(o.kind === 'decora' && o.cover === 'top', 'the Decora combo lid should cover the top');
});
console.log('3MF');
await test('saves and reads back with each label on filament 2', async () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.gangs = [newGang('toggle'), newGang('decora')];
  s.printPlate = true;
  s.gangs[0].labelOn = 'plate';
  s.gangs.push(Object.assign(newGang('blank'), { plateText: NC ? 'Porch' : '' }));
  const r = buildAll(wasm, s);
  const laid = layoutOnBed(r.out, { bedX: BED.x, bedY: BED.y });
  assert(laid.fits, 'does not fit the bed');
  const { blob } = write3mf(laid.parts, 'test');
  const m = await loadModel(blobSource(blob), 'test.3mf');
  const objects = new Set(m.parts.map((p) => p.objectIndex));
  assert(objects.size === r.out.length, `${objects.size} objects for ${r.out.length} parts`);
  if (NC) {
    const labels = m.parts.filter((p) => /label/i.test(p.name));
    assert(labels.length >= 2, `${labels.length} label parts`); // the lid's, and one part for all the plate's labels
    assert(labels.every((p) => p.extruder === 2), 'a label is not on filament 2');
    assert(m.parts.filter((p) => !/label/i.test(p.name)).every((p) => p.extruder === 1), 'a body is not on filament 1');
  }
  for (const p of laid.parts) for (const q of p.pieces) {
    const b = meshBounds(q);
    assert(b.min[0] >= -0.01 && b.max[0] <= BED.x + 0.01 && b.min[1] >= -0.01 && b.max[1] <= BED.y + 0.01, `${q.name} off the bed`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
