/**
 * Writes the parts as a 3MF. A part with a label is one object made of two parts
 * (the body and the label), the way OrcaSlicer, Snapmaker Orca and Bambu Studio
 * keep multi-color objects, and model_settings.config gives the label filament 2.
 * No print settings are included, so the slicer uses your own profile.
 */
import { zipSync, strToU8 } from '../../mesh-kit/v0.7.1/lib/fflate.js';

/**
 * @typedef {object} OutPiece
 * @property {string} name
 * @property {Float32Array} positions
 * @property {Uint32Array} indices
 * @property {number} filament
 */
/**
 * @typedef {object} OutPart
 * @property {string} name
 * @property {OutPiece[]} pieces
 * @property {number} [pauseZ] raised text starts this high: pause there to swap filament
 */

/** @param {number} v */
const f = (v) => {
  const s = (Math.round(v * 10000) / 10000).toString();
  return s === '-0' ? '0' : s;
};
/** @param {string} s */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** @param {Float32Array[]} list */
function boundsOf(list) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of list) for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
    if (p[i + k] < min[k]) min[k] = p[i + k];
    if (p[i + k] > max[k]) max[k] = p[i + k];
  }
  return { min, max };
}

/**
 * Lay parts out on the bed in rows, each sitting on z = 0. Pieces of one part move together.
 * @param {OutPart[]} parts @param {{ bedX: number, bedY: number }} bed
 * @returns {{ parts: OutPart[], fits: boolean }}
 */
export function layoutOnBed(parts, bed) {
  const gap = 8;
  const boxes = parts.map((p) => boundsOf(p.pieces.map((q) => q.positions)));
  // simple shelf packing, biggest first
  const order = parts.map((_, i) => i).sort((a, b) => (boxes[b].max[1] - boxes[b].min[1]) - (boxes[a].max[1] - boxes[a].min[1]));
  /** @type {{ x: number, y: number }[]} */
  const at = [];
  let x = 0, y = 0, rowH = 0, usedW = 0;
  for (const i of order) {
    const b = boxes[i];
    const w = b.max[0] - b.min[0], d = b.max[1] - b.min[1];
    if (x > 0 && x + w > bed.bedX) {
      y += rowH + gap;
      x = 0;
      rowH = 0;
    }
    at[i] = { x, y };
    x += w + gap;
    usedW = Math.max(usedW, x - gap);
    rowH = Math.max(rowH, d);
  }
  const usedH = y + rowH;
  const fits = usedW <= bed.bedX + 0.01 && usedH <= bed.bedY + 0.01;
  const ox = Math.max(0, (bed.bedX - usedW) / 2), oy = Math.max(0, (bed.bedY - usedH) / 2);
  const out = parts.map((p, i) => {
    const b = boxes[i];
    const dx = ox + at[i].x - b.min[0], dy = oy + at[i].y - b.min[1], dz = -b.min[2];
    return {
      name: p.name,
      pieces: p.pieces.map((q) => {
        const pos = new Float32Array(q.positions.length);
        for (let k = 0; k < pos.length; k += 3) {
          pos[k] = q.positions[k] + dx;
          pos[k + 1] = q.positions[k + 1] + dy;
          pos[k + 2] = q.positions[k + 2] + dz;
        }
        return { ...q, positions: pos };
      }),
    };
  });
  return { parts: out, fits };
}

/** @param {OutPiece} p @param {number} id */
function meshObject(p, id) {
  const P = p.positions, I = p.indices;
  const out = [`  <object id="${id}" name="${esc(p.name)}" type="model">\n   <mesh>\n    <vertices>\n`];
  for (let k = 0; k < P.length; k += 3) out.push(`     <vertex x="${f(P[k])}" y="${f(P[k + 1])}" z="${f(P[k + 2])}"/>\n`);
  out.push('    </vertices>\n    <triangles>\n');
  for (let k = 0; k < I.length; k += 3) out.push(`     <triangle v1="${I[k]}" v2="${I[k + 1]}" v3="${I[k + 2]}"/>\n`);
  out.push('    </triangles>\n   </mesh>\n  </object>\n');
  return out.join('');
}

/**
 * @param {OutPart[]} parts already laid out on the bed
 * @param {string} title
 * @returns {{ blob: Blob, files: Record<string, Uint8Array> }}
 */
export function write3mf(parts, title) {
  const res = [];
  const build = [];
  const cfg = ['<?xml version="1.0" encoding="UTF-8"?>\n<config>\n'];
  let id = 0;
  for (const part of parts) {
    const pieces = part.pieces.filter((q) => q.indices.length);
    if (!pieces.length) continue;
    if (pieces.length === 1) {
      const oid = ++id;
      res.push(meshObject({ ...pieces[0], name: part.name }, oid));
      build.push(oid);
      cfg.push(`  <object id="${oid}">\n    <metadata key="name" value="${esc(part.name)}"/>\n    <metadata key="extruder" value="${pieces[0].filament}"/>\n  </object>\n`);
      continue;
    }
    const ids = pieces.map((q) => {
      const oid = ++id;
      res.push(meshObject(q, oid));
      return oid;
    });
    const aid = ++id;
    res.push(`  <object id="${aid}" name="${esc(part.name)}" type="model">\n   <components>\n` +
      ids.map((c) => `    <component objectid="${c}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n`).join('') + '   </components>\n  </object>\n');
    build.push(aid);
    cfg.push(`  <object id="${aid}">\n    <metadata key="name" value="${esc(part.name)}"/>\n    <metadata key="extruder" value="1"/>\n`);
    pieces.forEach((q, i) => {
      cfg.push(`    <part id="${ids[i]}" subtype="normal_part">\n      <metadata key="name" value="${esc(q.name)}"/>\n` +
        '      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n' +
        `      <metadata key="extruder" value="${q.filament}"/>\n    </part>\n`);
    });
    cfg.push('  </object>\n');
  }
  cfg.push('</config>\n');
  const model =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n' +
    ' <metadata name="Application">SwitchForge</metadata>\n' +
    ` <metadata name="Title">${esc(title)}</metadata>\n` +
    ' <resources>\n' + res.join('') + ' </resources>\n <build>\n' +
    build.map((b) => `  <item objectid="${b}" printable="1"/>\n`).join('') +
    ' </build>\n</model>\n';
  /** @type {Record<string, Uint8Array>} */
  const files = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
        '<Default Extension="config" ContentType="text/xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
    ),
    '3D/3dmodel.model': strToU8(model),
    'Metadata/model_settings.config': strToU8(cfg.join('')),
  };
  const zipped = zipSync(/** @type {any} */ (Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [v, { level: 6 }]]))));
  return { blob: new Blob([zipped], { type: 'model/3mf' }), files };
}

/**
 * Split parts onto as many beds as they need. A wall plate gets a bed of its own when it has to, and a gang's
 * pieces (a lock's base and arm) stay on one bed.
 * @param {OutPart[]} parts @param {{ bedX: number, bedY: number }} bed
 * @returns {OutPart[][]} the parts for each bed, laid out
 */
export function splitBeds(parts, bed) {
  const all = layoutOnBed(parts, bed);
  if (all.fits) return [all.parts];
  /** @type {Map<string, OutPart[]>} */
  const byGang = new Map();
  for (const p of parts) {
    const key = /wall plate/i.test(p.name) ? 'plate' : (/\(gang \d+\)/.exec(p.name)?.[0] ?? p.name);
    if (!byGang.has(key)) byGang.set(key, []);
    /** @type {OutPart[]} */ (byGang.get(key)).push(p);
  }
  /** @type {OutPart[][]} */
  const beds = [];
  /** @type {OutPart[]} */
  let cur = [];
  for (const [, group] of byGang) {
    if (cur.length && !layoutOnBed([...cur, ...group], bed).fits) { beds.push(cur); cur = []; }
    cur.push(...group);
  }
  if (cur.length) beds.push(cur);
  return beds.map((b) => layoutOnBed(b, bed).parts);
}

/**
 * Parts for raised labels go in groups by where their text starts, so each print needs one pause, and the parts with
 * no raised text in a group of their own. Each group is then split into beds.
 * @param {OutPart[]} parts @param {{ bedX: number, bedY: number }} bed
 * @returns {{ pauseZ: number | null, beds: OutPart[][] }[]}
 */
export function splitPrints(parts, bed) {
  /** @type {Map<string, OutPart[]>} */
  const groups = new Map();
  for (const p of parts) {
    const key = p.pauseZ ? p.pauseZ.toFixed(2) : '';
    if (!groups.has(key)) groups.set(key, []);
    /** @type {OutPart[]} */ (groups.get(key)).push(p);
  }
  return [...groups].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : Number(a) - Number(b)))
    .map(([key, list]) => ({ pauseZ: key ? Number(key) : null, beds: splitBeds(list, bed) }));
}
