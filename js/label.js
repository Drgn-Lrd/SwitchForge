/**
 * Turns a label (text, emoji and {icon} names) into flat outlines in millimeters,
 * ready to extrude. The label is drawn on a canvas with fonts that ship with the
 * tool, so it comes out the same on every computer and phone: emoji use Noto
 * Emoji, a one-color outline emoji font, so a phone's color emoji become clean
 * printable line art. The drawing is then traced back into outlines.
 */
import { getIcon } from './icons.js';

export const FONTS = [
  { id: 'atkinson', name: 'Atkinson Hyperlegible Bold', family: 'SF Atkinson', file: 'AtkinsonHyperlegible-Bold.ttf' },
  { id: 'condensed', name: 'Roboto Condensed Bold (narrow)', family: 'SF Roboto Condensed', file: 'RobotoCondensed-Bold.ttf' },
  { id: 'stencil', name: 'Allerta Stencil', family: 'SF Allerta Stencil', file: 'AllertaStencil-Regular.ttf' },
  { id: 'blackops', name: 'Black Ops One', family: 'SF Black Ops One', file: 'BlackOpsOne-Regular.ttf' },
];
export const EMOJI_FONT = { family: 'SF Noto Emoji', file: 'NotoEmoji-SemiBold.ttf' };

/** Pixels per millimeter for tracing. */
const RES = 24;
/** Size of a drawn icon, as a share of the font size. */
const ICON_EM = 0.92;

/**
 * @typedef {object} LabelStyle
 * @property {string} font id from FONTS
 * @property {number} iconWeight icon line width on the 24 grid (Lucide's own is 2)
 * @property {number} thicken mm added around every outline (0 for none)
 * @property {'center'|'left'|'right'} align
 */

/**
 * @typedef {object} LabelShape
 * @property {[number, number][][]} rings outlines in mm, centered on 0,0 (even-odd fill)
 * @property {number} width mm
 * @property {number} height mm
 * @property {string[]} missing icon names that aren't known
 */

// ---------- platform: canvas and fonts (browser by default; tests swap these in)
/** @type {(w: number, h: number) => any} */
let makeCanvas = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
/** @type {(family: string, url: string) => Promise<void>} */
let loadFont = async (family, url) => {
  const f = new FontFace(family, `url(${url})`);
  await f.load();
  /** @type {any} */ (document.fonts).add(f);
};
/** @type {any} */
let Path2DImpl = typeof Path2D !== 'undefined' ? Path2D : null;

/** @param {{ makeCanvas?: typeof makeCanvas, loadFont?: typeof loadFont, Path2D?: any }} p */
export function configureLabels(p) {
  if (p.makeCanvas) makeCanvas = p.makeCanvas;
  if (p.loadFont) loadFont = p.loadFont;
  if (p.Path2D) Path2DImpl = p.Path2D;
}

/** @type {Promise<void> | null} */
let fontsReady = null;
/** Load every bundled font once. @param {string} [base] folder URL holding the fonts */
export function loadFonts(base) {
  const dir = base ?? new URL('../fonts/', import.meta.url).href;
  fontsReady ??= Promise.all([...FONTS, EMOJI_FONT].map((f) => loadFont(f.family, dir + f.file))).then(() => undefined);
  return fontsReady;
}

// ---------- splitting text into runs
/**
 * @typedef {{ kind: 'text', s: string } | { kind: 'emoji', s: string } | { kind: 'icon', name: string }} Run
 */
const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;

/** @param {string} line @returns {Run[]} */
export function splitRuns(line) {
  /** @type {Run[]} */
  const runs = [];
  const push = (/** @type {'text'|'emoji'} */ kind, /** @type {string} */ s) => {
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) /** @type {any} */ (last).s += s;
    else runs.push({ kind, s });
  };
  const parts = line.split(/(\{[a-z0-9-]+\})/);
  for (const part of parts) {
    if (!part) continue;
    const m = /^\{([a-z0-9-]+)\}$/.exec(part);
    if (m) {
      runs.push({ kind: 'icon', name: m[1] });
      continue;
    }
    const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
    const graphemes = seg ? [...seg.segment(part)].map((g) => g.segment) : [...part];
    for (const g of graphemes) {
      if (EMOJI_RE.test(g)) push('emoji', g.replace(/\ufe0f/g, ''));
      else push('text', g);
    }
  }
  return runs;
}

// ---------- drawing
/** @param {any} ctx @param {import('./icons.js').IconNodes} nodes @param {number} x @param {number} y top-left @param {number} size @param {number} weight */
function drawIcon(ctx, nodes, x, y, size, weight) {
  const k = size / 24;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.lineWidth = weight;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000';
  for (const [tag, a] of nodes) {
    const n = (/** @type {string} */ key, d = 0) => (a[key] === undefined ? d : Number(a[key]));
    if (tag === 'path') {
      ctx.stroke(new Path2DImpl(a.d));
    } else if (tag === 'circle') {
      ctx.beginPath();
      ctx.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2);
      ctx.stroke();
    } else if (tag === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (tag === 'rect') {
      const rx = Math.min(n('rx', n('ry')), n('width') / 2, n('height') / 2);
      ctx.beginPath();
      if (rx > 0 && ctx.roundRect) ctx.roundRect(n('x'), n('y'), n('width'), n('height'), rx);
      else ctx.rect(n('x'), n('y'), n('width'), n('height'));
      ctx.stroke();
    } else if (tag === 'line') {
      ctx.beginPath();
      ctx.moveTo(n('x1'), n('y1'));
      ctx.lineTo(n('x2'), n('y2'));
      ctx.stroke();
    } else if (tag === 'polyline' || tag === 'polygon') {
      const p = (a.points || '').trim().split(/[\s,]+/).map(Number);
      ctx.beginPath();
      for (let i = 0; i + 1 < p.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, p[i], p[i + 1]);
      if (tag === 'polygon') ctx.closePath();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Lay out and draw the label at a font size, onto a canvas sized to fit.
 * @param {string} text @param {LabelStyle} style @param {number} F font size, px
 * @returns {{ canvas: any, w: number, h: number, missing: string[] }}
 */
function drawLabel(text, style, F) {
  const font = FONTS.find((f) => f.id === style.font) ?? FONTS[0];
  const textFont = `${F}px "${font.family}"`;
  const emojiFont = `${F}px "${EMOJI_FONT.family}"`;
  const lines = text.split('\n').map((l) => l.trim()).filter((l, i, arr) => l || arr.length === 1);
  const probe = makeCanvas(8, 8).getContext('2d');
  /** @type {string[]} */
  const missing = [];
  const gap = F * 0.12;
  const laid = lines.map((line) => {
    const runs = splitRuns(line);
    let x = 0;
    const items = runs.map((r, i) => {
      let w;
      if (r.kind === 'icon') {
        w = F * ICON_EM;
        if (i > 0) x += gap;
      } else {
        probe.font = r.kind === 'emoji' ? emojiFont : textFont;
        w = probe.measureText(r.s).width;
        if (i > 0 && runs[i - 1].kind === 'icon') x += gap;
      }
      const it = { r, x, w };
      x += w;
      return it;
    });
    return { items, width: x };
  });
  const lineH = F * 1.18;
  const maxW = Math.max(1, ...laid.map((l) => l.width));
  const pad = Math.ceil(F * 0.35 + style.iconWeight * F / 24);
  const w = Math.ceil(maxW + pad * 2), h = Math.ceil(lineH * laid.length + pad * 2);
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';
  laid.forEach((l, li) => {
    const x0 = pad + (style.align === 'left' ? 0 : style.align === 'right' ? maxW - l.width : (maxW - l.width) / 2);
    const base = pad + li * lineH + F * 0.9;
    for (const it of l.items) {
      if (it.r.kind === 'icon') {
        const nodes = getIcon(it.r.name);
        if (!nodes) {
          missing.push(it.r.name);
          continue;
        }
        const size = F * ICON_EM;
        // icons sit on the text's baseline and reach a little above capital letters
        drawIcon(ctx, nodes, x0 + it.x, base - size * 0.9, size, style.iconWeight);
      } else {
        ctx.font = it.r.kind === 'emoji' ? emojiFont : textFont;
        ctx.fillText(it.r.s, x0 + it.x, base);
      }
    }
  });
  return { canvas, w, h, missing };
}

/** Ink bounds of a canvas (alpha over half), or null when empty. @param {any} canvas @param {number} w @param {number} h */
function inkBounds(canvas, w, h) {
  const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] >= 128) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/**
 * Marching squares on the alpha channel. Returns closed outlines in canvas pixels.
 * @param {Uint8ClampedArray} data RGBA @param {number} w @param {number} h
 * @returns {[number, number][][]}
 */
export function traceAlpha(data, w, h) {
  const T = 0.5;
  const val = (/** @type {number} */ i, /** @type {number} */ j) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : data[(j * w + i) * 4 + 3] / 255);
  const W2 = w + 3;
  // edge keys: horizontal edge from corner (i,j) to (i+1,j) -> 2*((j+1)*W2+(i+1)); vertical (i,j)-(i,j+1) -> that + 1
  const hk = (/** @type {number} */ i, /** @type {number} */ j) => 2 * ((j + 1) * W2 + (i + 1));
  const vk = (/** @type {number} */ i, /** @type {number} */ j) => 2 * ((j + 1) * W2 + (i + 1)) + 1;
  /** @type {Map<number, number[]>} */
  const adj = new Map();
  /** @type {Map<number, [number, number]>} */
  const pos = new Map();
  const point = (/** @type {number} */ key, /** @type {number} */ x, /** @type {number} */ y) => {
    if (!pos.has(key)) pos.set(key, [x + 0.5, y + 0.5]);
    return key;
  };
  const lerp = (/** @type {number} */ a, /** @type {number} */ b) => (Math.abs(b - a) < 1e-9 ? 0.5 : (T - a) / (b - a));
  const link = (/** @type {number} */ a, /** @type {number} */ b) => {
    let la = adj.get(a);
    if (!la) adj.set(a, (la = []));
    la.push(b);
    let lb = adj.get(b);
    if (!lb) adj.set(b, (lb = []));
    lb.push(a);
  };
  for (let j = -1; j < h; j++) {
    for (let i = -1; i < w; i++) {
      const tl = val(i, j), tr = val(i + 1, j), br = val(i + 1, j + 1), bl = val(i, j + 1);
      const c = (tl >= T ? 8 : 0) | (tr >= T ? 4 : 0) | (br >= T ? 2 : 0) | (bl >= T ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const Tp = () => point(hk(i, j), i + lerp(tl, tr), j);
      const Bp = () => point(hk(i, j + 1), i + lerp(bl, br), j + 1);
      const Lp = () => point(vk(i, j), i, j + lerp(tl, bl));
      const Rp = () => point(vk(i + 1, j), i + 1, j + lerp(tr, br));
      const mid = (tl + tr + br + bl) / 4 >= T;
      switch (c) {
        case 1: case 14: link(Lp(), Bp()); break;
        case 2: case 13: link(Bp(), Rp()); break;
        case 3: case 12: link(Lp(), Rp()); break;
        case 4: case 11: link(Tp(), Rp()); break;
        case 6: case 9: link(Tp(), Bp()); break;
        case 7: case 8: link(Lp(), Tp()); break;
        case 5:
          if (mid) { link(Lp(), Tp()); link(Bp(), Rp()); } else { link(Lp(), Bp()); link(Tp(), Rp()); }
          break;
        case 10:
          if (mid) { link(Tp(), Rp()); link(Lp(), Bp()); } else { link(Lp(), Tp()); link(Bp(), Rp()); }
          break;
      }
    }
  }
  /** @type {[number, number][][]} */
  const rings = [];
  const seen = new Set();
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    /** @type {[number, number][]} */
    const ring = [];
    let prev = -1, cur = start;
    for (let guard = 0; guard < 1e7; guard++) {
      seen.add(cur);
      ring.push(/** @type {[number, number]} */ (pos.get(cur)));
      const n = /** @type {number[]} */ (adj.get(cur));
      const next = n[0] !== prev ? n[0] : n[1];
      prev = cur;
      cur = next;
      if (cur === start || cur === undefined || seen.has(cur)) break;
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

/** Drop points that stray less than tol from the straight line (Ramer-Douglas-Peucker, closed ring). @param {[number, number][]} ring @param {number} tol */
export function simplifyRing(ring, tol) {
  if (ring.length < 8) return ring;
  const n = ring.length;
  const keep = new Uint8Array(n);
  // split at the two points farthest apart for a stable start
  let far = 0, best = -1;
  for (let i = 0; i < n; i++) {
    const d = (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2;
    if (d > best) { best = d; far = i; }
  }
  keep[0] = keep[far] = 1;
  const stack = [[0, far], [far, n]];
  while (stack.length) {
    const [a, b] = /** @type {number[]} */ (stack.pop());
    const A = ring[a], B = ring[b % n];
    const dx = B[0] - A[0], dy = B[1] - A[1];
    const L = Math.hypot(dx, dy) || 1e-9;
    let mi = -1, md = tol;
    for (let i = a + 1; i < b; i++) {
      const P = ring[i];
      const d = Math.abs((P[0] - A[0]) * dy - (P[1] - A[1]) * dx) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (mi >= 0) {
      keep[mi] = 1;
      stack.push([a, mi], [mi, b]);
    }
  }
  /** @type {[number, number][]} */
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(ring[i]);
  return out.length >= 3 ? out : ring;
}

/** @type {Map<string, LabelShape | null>} */
const cache = new Map();

/** How a label sits in its space: left, center or right, and top, middle or bottom (as seen on the wall). */
/** @typedef {{ h: 'left'|'center'|'right', v: 'top'|'middle'|'bottom' }} LabelAlign */

/**
 * The center to give labelSolid so the label sits in box the way align says.
 * @param {number[]} box [x0, y0, x1, y1] @param {LabelShape} shape @param {LabelAlign} [align]
 * @returns {[number, number]}
 */
export function labelCenter(box, shape, align) {
  const h = align?.h ?? 'center', v = align?.v ?? 'middle';
  const w2 = Math.min(shape.width, box[2] - box[0]) / 2, h2 = Math.min(shape.height, box[3] - box[1]) / 2;
  const cx = h === 'left' ? box[0] + w2 : h === 'right' ? box[2] - w2 : (box[0] + box[2]) / 2;
  const cy = v === 'top' ? box[3] - h2 : v === 'bottom' ? box[1] + h2 : (box[1] + box[3]) / 2;
  return [cx, cy];
}

/**
 * Build the outlines of a label that fits in a box.
 * @param {string} text
 * @param {LabelStyle} style
 * @param {{ maxW: number, maxH: number }} box mm; the label is as large as fits, up to maxH tall
 * @returns {LabelShape | null} null when the text is empty
 */
export function labelShape(text, style, box) {
  const t = text.replace(/\r/g, '').trim();
  if (!t || box.maxW < 2 || box.maxH < 1.5) return null;
  const key = JSON.stringify([t, style, Math.round(box.maxW * 100), Math.round(box.maxH * 100)]);
  if (cache.has(key)) return /** @type {LabelShape | null} */ (cache.get(key));
  // 1. draw large to find the ink's size
  const F0 = 120;
  const a = drawLabel(t, style, F0);
  const ink = inkBounds(a.canvas, a.w, a.h);
  if (!ink) {
    cache.set(key, null);
    return null;
  }
  const grow = style.thicken * 2;
  const inkW = ink.x1 - ink.x0, inkH = ink.y1 - ink.y0;
  const mmPerPx = 0.985 * Math.min((box.maxW - grow) / inkW, (box.maxH - grow) / inkH);
  // 2. draw again so the ink lands at RES pixels per mm, then trace
  const F1 = Math.max(8, Math.min(1600, F0 * mmPerPx * RES));
  const b = drawLabel(t, style, F1);
  const data = b.canvas.getContext('2d').getImageData(0, 0, b.w, b.h).data;
  const ink2 = inkBounds(b.canvas, b.w, b.h);
  if (!ink2) {
    cache.set(key, null);
    return null;
  }
  const cx = (ink2.x0 + ink2.x1) / 2, cy = (ink2.y0 + ink2.y1) / 2;
  const rings = traceAlpha(data, b.w, b.h).map((r) =>
    simplifyRing(r, 0.35).map(([x, y]) => /** @type {[number, number]} */ ([(x - cx) / RES, -(y - cy) / RES])),
  );
  /** @type {LabelShape} */
  const shape = {
    rings,
    width: (ink2.x1 - ink2.x0) / RES + grow,
    height: (ink2.y1 - ink2.y0) / RES + grow,
    missing: [...new Set(a.missing)],
  };
  if (cache.size > 200) cache.clear();
  cache.set(key, shape);
  return shape;
}

/**
 * A label as a Manifold solid, standing on z = 0 up to z = depth, centered on cx, cy.
 * @param {any} wasm @param {LabelShape} shape @param {LabelStyle} style
 * @param {number} cx @param {number} cy @param {number} depth
 * @param {number} [turn] degrees to turn the label in the plane
 */
export function labelSolid(wasm, shape, style, cx, cy, depth, turn = 0) {
  const { CrossSection } = wasm;
  let cs = CrossSection.evenOdd(shape.rings);
  if (style.thicken > 0) {
    const t = cs.offset(style.thicken, 'Round', 2, 16);
    cs.delete();
    cs = t;
  }
  const s = cs.simplify(0.01);
  cs.delete();
  let m = s.extrude(depth);
  s.delete();
  if (turn) {
    const r = m.rotate([0, 0, turn]);
    m.delete();
    m = r;
  }
  const out = m.translate([cx, cy, 0]);
  m.delete();
  return out;
}

/**
 * Put a label solid (from labelSolid, depth + 0.01 tall) on a body's face at faceZ, the way its mode asks:
 * inlay: cut into the face and handed back as its own piece, flush, for a second color; cut: cut into the face;
 * raised: standing on the face, part of the body, for one filament swapped at a pause where the text starts.
 * @param {{ keep: (m: any) => any }} k @param {any} body @param {any} solid @param {number} faceZ
 * @param {{ mode: 'inlay'|'cut'|'raised', depth: number }} spec
 * @returns {{ body: any, label: any }}
 */
export function placeLabel(k, body, solid, faceZ, spec) {
  if (spec.mode === 'raised') return { body: k.keep(body.add(k.keep(solid.translate([0, 0, faceZ - 0.01])))), label: null };
  const placed = k.keep(solid.translate([0, 0, faceZ - spec.depth]));
  const label = spec.mode === 'inlay' ? k.keep(placed.intersect(body)) : null;
  return { body: k.keep(body.subtract(placed)), label };
}

/**
 * @typedef {object} RoundCorner a rounded corner of the face a label sits on
 * @property {number[]} c the corner's center of rounding
 * @property {number} r its radius
 * @property {number} dx which way the corner points across: 1 or -1
 * @property {number} dy which way the corner points up or down: 1 or -1
 */
/**
 * A label that fits its box and stays 1/4 mm in from the face's rounded corners too, not only its straight edges:
 * where the outline reaches into a rounded corner, the label is made smaller until it clears.
 * @param {string} text @param {LabelStyle} style @param {number[]} box [x0, y0, x1, y1], already 1/4 mm in from the edges
 * @param {number} maxH @param {LabelAlign | undefined} align @param {RoundCorner[]} corners
 * @returns {{ shape: LabelShape, cx: number, cy: number } | null}
 */
export function fitLabel(text, style, box, maxH, align, corners) {
  const b = [...box];
  for (let i = 0; i < 40; i++) {
    const shape = labelShape(text, style, { maxW: b[2] - b[0], maxH: Math.min(maxH, b[3] - b[1]) });
    if (!shape) return null;
    const [cx, cy] = labelCenter(b, shape, align);
    let worst = 0, side = 0;
    for (const ring of shape.rings) for (const [px, py] of ring) {
      const x = px + cx, y = py + cy;
      for (const k of corners) {
        const ox = (x - k.c[0]) * k.dx, oy = (y - k.c[1]) * k.dy;
        if (ox <= 0 || oy <= 0) continue;
        const over = Math.hypot(ox, oy) - (k.r - 0.25 - Math.max(0, style.thicken ?? 0)); // the outline grows by thicken
        if (over > worst) { worst = over; side = k.dx; }
      }
    }
    if (worst <= 0.005 || i === 39) return { shape, cx, cy };
    // move the label's space in from that end: aligned labels slide over, and long ones get a little smaller
    if (side > 0) b[2] -= worst + 0.05; else b[0] += worst + 0.05;
  }
  return null;
}
