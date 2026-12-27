/**
 * Label tags for a keystone plate you already have: a tag above the ports and
 * a tag below them, either as two separate tags or as one piece joined by bars
 * that run beside the ports, which keeps both tags centered. Each tag reaches
 * out to the plate's screw and either rings the screw head (stick it on with
 * tape or glue; the ring holds it in place) or has a hole the screw goes
 * through. Wall coordinates: z = 0 on the plate's face. Tags print face down.
 */
import { SWITCHES, SCREW, KEYSTONE, GANG, plateSize, keystonePorts } from './dims.js';
import { makeKit, toMesh } from './geom.js';
import { labelShape, labelSolid, labelCenter, placeLabel } from './label.js';

/**
 * @typedef {object} TagOptions
 * @property {'joined'|'separate'} style
 * @property {'ring'|'screw'} hold ring: a ring around the screw head, stuck on; screw: the screw goes through it
 * @property {number} thick tag thickness, mm
 * @property {number} bar width of the joining bars, mm
 */
export const TAG_DEFAULTS = /** @type {TagOptions} */ ({ style: 'joined', hold: 'ring', thick: 1.6, bar: 2.4 });

const EDGE = 0.25; // labels stay 1/4 mm in from every edge
const RIM = 2.2; // tag material around the screw ring

/**
 * Where the tags go, for a gang with this many ports.
 * @param {number} ports @param {number} n gangs on the plate @param {string} size plate size
 * @param {TagOptions} o
 */
export function tagLayout(ports, n, size, o) {
  const P = plateSize(n, /** @type {any} */ (size));
  const q = keystonePorts(ports);
  const px = Math.max(...q.map((p) => Math.abs(p.x))) + KEYSTONE.w / 2;
  const py = Math.max(...q.map((p) => Math.abs(p.y))) + KEYSTONE.h / 2;
  const sy = SWITCHES.keystone.screwGap / 2;
  const ringR = (o.hold === 'ring' ? SCREW.head / 2 + 0.4 : SCREW.hole / 2 + 0.1);
  const halfW = Math.min(22, (n === 1 ? P.w : GANG) / 2 - 3);
  const inner = py + 1; // the tag's edge next to the ports
  const outer = sy + (o.hold === 'ring' ? SCREW.head / 2 + 0.4 : SCREW.head / 2) + RIM; // past the screw
  const barX = px + 1 + o.bar / 2;
  // label space: between the ports and the screw ring, across the tag
  const lab = [-halfW + EDGE, inner + EDGE, halfW - EDGE, sy - ringR - EDGE];
  return { halfW, inner, outer, sy, ringR, barX, lab, labH: lab[3] - lab[1] };
}

/**
 * @param {any} wasm
 * @param {{ ports: number, n: number, size: string, top: import('./lock.js').LabelSpec | null, bottom: import('./lock.js').LabelSpec | null }} g
 * @param {TagOptions} o
 * @returns {{ parts: import('./lock.js').Part[], notes: string[], layout: ReturnType<typeof tagLayout> }}
 */
export function buildTags(wasm, g, o) {
  const k = makeKit(wasm);
  const L = tagLayout(g.ports, g.n, g.size, o);
  const { halfW, inner, outer, sy, ringR, barX } = L;
  /** @type {string[]} */
  const notes = [];
  try {
    /** One tag, above (s = 1) or below (s = -1). @param {number} s */
    const tagBody = (s) => {
      const y0 = s > 0 ? inner : -outer, y1 = s > 0 ? outer : -inner;
      return k.rbox(-halfW, y0, halfW, y1, 0, o.thick, 2.5);
    };
    const holes = [-1, 1].map((s) => k.cyl(0, s * sy, -1, o.thick + 2, ringR));
    /** @type {{ name: string, body: any, labels: any[] }[]} */
    const pieces = [];
    const both = o.style === 'joined';
    const want = [1, -1].filter((s) => both || (s > 0 ? g.top : g.bottom)?.text.trim());
    if (both) {
      const bars = [-1, 1].map((sx) => k.box([sx * barX - o.bar / 2, -inner - 0.01, 0], [sx * barX + o.bar / 2, inner + 0.01, o.thick]));
      pieces.push({ name: 'Keystone tag', body: k.cut(k.union([tagBody(1), tagBody(-1), ...bars]), holes), labels: [], raised: false });
    } else {
      for (const s of want) pieces.push({ name: s > 0 ? 'Top tag' : 'Bottom tag', body: k.cut(tagBody(s), holes), labels: [], raised: false });
    }
    // labels, inlaid flush in the face
    for (const s of [1, -1]) {
      const spec = s > 0 ? g.top : g.bottom;
      if (!spec?.text.trim()) continue;
      if (L.labH < 3) {
        notes.push(`With ${g.ports} ports there's no room for a label on the ${s > 0 ? 'top' : 'bottom'} tag, between the ports and the screw.`);
        continue;
      }
      const box = s > 0 ? L.lab : [L.lab[0], -L.lab[3], L.lab[2], -L.lab[1]];
      const shape = labelShape(spec.text, spec.style, { maxW: box[2] - box[0], maxH: Math.min(spec.maxH, box[3] - box[1]) });
      if (!shape) continue;
      if (shape.missing.length) notes.push(`Unknown icon: ${shape.missing.map((m) => `{${m}}`).join(', ')}.`);
      const piece = both ? pieces[0] : pieces.find((p) => p.name === (s > 0 ? 'Top tag' : 'Bottom tag'));
      if (!piece) continue;
      const solid = k.keep(labelSolid(wasm, shape, spec.style, ...labelCenter(box, shape, spec.align), spec.depth + 0.01));
      const r = placeLabel(k, piece.body, solid, o.thick, spec);
      piece.body = r.body;
      if (r.label) piece.labels.push(r.label);
      if (spec.mode === 'raised') piece.raised = true;
    }
    // face down, or face up when a tag has raised text on it
    const flip = (/** @type {any} */ m, /** @type {boolean} */ up) => (up ? m : k.keep(k.keep(m.rotate([180, 0, 0])).translate([0, 0, o.thick])));
    /** @type {import('./lock.js').Part[]} */
    const parts = pieces.map((p) => {
      const out = [{ name: p.name, wall: toMesh(p.body), print: toMesh(flip(p.body, !!p.raised)), filament: 1 }];
      if (p.labels.length) {
        const lab = k.union(p.labels);
        out.push({ name: 'Label', wall: toMesh(lab), print: toMesh(flip(lab, !!p.raised)), filament: 2 });
      }
      return { name: p.name, role: /** @type {'plate'} */ ('plate'), pieces: out, hinge: null, ...(p.raised ? { pauseZ: o.thick } : {}) };
    });
    return { parts, notes, layout: L };
  } finally {
    k.free();
  }
}
