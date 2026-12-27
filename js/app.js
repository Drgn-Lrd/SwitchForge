/**
 * SwitchForge page: the choices on the left and right, the preview in the middle,
 * and Save 3MF. All geometry comes from model.js.
 */
import { loadManifold } from '../../mesh-kit/v0.7.1/src/csg.js';
import { saveBlob } from '../../mesh-kit/v0.7.1/src/save-file.js';
import { FONTS, loadFonts } from './label.js';
import { ICON_GROUPS, getIcon, isBuiltIn, loadAllIcons, allLoaded, searchIcons, iconTokens } from './icons.js';
import { DEFAULT_SETTINGS, newGang, defaultLockSet, defaultLabelSet, buildAll, BED, LABEL_PICKS } from './model.js';
import { splitBeds, splitPrints, write3mf } from './export3mf.js';
import { Viewer } from './viewer.js';

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const STORE = 'switchforge-settings-v1';

/** @type {import('./model.js').Settings} */
// every visit starts from the defaults; settings are not kept between visits
const S = structuredClone(DEFAULT_SETTINGS);
try { localStorage.removeItem(STORE); } catch { /* private mode */ }
const save = () => {};

/** @type {any} */
let wasm = null;
let last = /** @type {ReturnType<typeof buildAll> | null} */ (null);
const plateCache = new Map();
/** @type {any} */
let viewer;
try {
  viewer = new Viewer($('viewport'));
} catch (e) {
  // no WebGL here: everything but the 3D preview still works
  const note = document.createElement('p');
  note.className = 'small mk-muted no-3d';
  note.textContent = 'The 3D preview needs WebGL, which this browser has turned off. Everything else, Save 3MF included, still works.';
  $('viewport').append(note);
  viewer = { colors: {}, applyTheme() {}, show() {}, setMode() {}, frame() {}, focusOn() {}, setOpen() {}, setPrintOnly() {} };
}

// ---------- sliders bound to settings
/** @type {[string, string, string, (v: number) => string][]} id, settings path, output id, format */
const SLIDERS = [
  ['p-depth', 'plate.depth', 'o-p-depth', (v) => `${v} mm`],
  ['p-face', 'plate.face', 'o-p-face', (v) => `${v.toFixed(1)} mm`],
  ['p-jack', 'plate.jackPanel', 'o-p-jack', (v) => `${v.toFixed(1)} mm`],
  ['p-jackfit', 'plate.jackFit', 'o-p-jackfit', (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)} mm`],
];
/** @param {string} path */
const getPath = (path) => path.split('.').reduce((o, k) => /** @type {any} */ (o)[k], /** @type {any} */ (S));
/** @param {string} path @param {any} v */
const setPath = (path, v) => {
  const keys = path.split('.');
  const lastKey = /** @type {string} */ (keys.pop());
  keys.reduce((o, k) => o[k], /** @type {any} */ (S))[lastKey] = v;
};
const getDefault = (/** @type {string} */ path) => path.split('.').reduce((o, k) => o[k], /** @type {any} */ (DEFAULT_SETTINGS));
/** A ↺ button after a page setting's name that puts it back to its default. @param {HTMLElement} after @param {string} path @param {string} label */
function staticReset(after, path, label) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'freset';
  b.textContent = '↺';
  b.title = 'Back to the default';
  b.setAttribute('aria-label', `${label}: back to the default`);
  b.onclick = (ev) => { ev.preventDefault(); setPath(path, getDefault(path)); syncStatic(); renderGangs(); schedule(); };
  after.after(b);
  return b;
}
/** @type {(() => void)[]} */
const syncers = [];
/** Put every page setting back in step with S (after undo, redo or a reset). */
function syncStatic() { for (const f of syncers) f(); }
for (const [id, path, outId, fmt] of SLIDERS) {
  const el = /** @type {HTMLInputElement} */ ($(id));
  const reset = staticReset($(outId), path, id);
  const sync = () => {
    el.value = String(getPath(path));
    $(outId).textContent = fmt(Number(getPath(path)));
    reset.hidden = getPath(path) === getDefault(path);
  };
  syncers.push(sync);
  sync();
  el.addEventListener('input', () => {
    setPath(path, Number(el.value));
    $(outId).textContent = fmt(Number(el.value));
    reset.hidden = getPath(path) === getDefault(path);
    schedule();
  });
}
/** A page drop-down or checkbox bound to a setting, with its ↺ button. @param {string} id @param {string} path @param {() => void} [after] */
function bindStatic(id, path, after) {
  const el = /** @type {HTMLInputElement | HTMLSelectElement} */ ($(id));
  const isCheck = el instanceof HTMLInputElement && el.type === 'checkbox';
  // after a checkbox's words, or just before a drop-down (after its name)
  const reset = staticReset(isCheck ? /** @type {HTMLElement} */ (el.parentElement?.lastChild ?? el) : el, path, id);
  if (!isCheck) el.before(reset);
  const sync = () => {
    if (isCheck) /** @type {HTMLInputElement} */ (el).checked = getPath(path); else el.value = String(getPath(path));
    reset.hidden = getPath(path) === getDefault(path);
  };
  syncers.push(sync);
  sync();
  el.onchange = () => {
    setPath(path, isCheck ? /** @type {HTMLInputElement} */ (el).checked : el.value);
    reset.hidden = getPath(path) === getDefault(path);
    after?.();
    schedule();
  };
}
bindStatic('plate-size', 'plateSize');
bindStatic('plate-frames', 'plate.frames');
bindStatic('join-bases', 'joinBases');
bindStatic('print-plate', 'printPlate', () => renderGangs());
/** A printed plate goes up to 4 gangs; locks and tags for the plate you have go up to 12. */
function gangLimits() {
  const pp = /** @type {HTMLInputElement} */ ($('print-plate'));
  pp.disabled = S.gangs.length > 4 && !S.printPlate;
  for (const o of /** @type {HTMLSelectElement} */ ($('gangs')).options) o.disabled = S.printPlate && Number(o.value) > 4;
  $('plate-limit').hidden = !(S.gangs.length > 4 || S.printPlate);
  $('join-row').hidden = S.printPlate || S.gangs.length < 2;
}
const gangSel = /** @type {HTMLSelectElement} */ ($('gangs'));
syncers.push(() => { gangSel.value = String(S.gangs.length); });
gangSel.value = String(S.gangs.length);
gangSel.onchange = () => {
  const n = Number(gangSel.value);
  while (S.gangs.length < n) {
    const g = newGang('toggle');
    S.gangs.push(g);
    adoptShared(g);
  }
  S.gangs.length = n;
  if (focusGang >= n) focusGang = n - 1;
  renderGangs();
  schedule();
};

// ---------- undo and redo
/** @type {string[]} */
const past = [];
/** @type {string[]} */
const future = [];
const snap = () => JSON.stringify(S);
let current = '';
let histTimer = 0;
const undoBtn = /** @type {HTMLButtonElement} */ ($('btn-undo'));
const redoBtn = /** @type {HTMLButtonElement} */ ($('btn-redo'));
const histButtons = () => { undoBtn.disabled = !past.length; redoBtn.disabled = !future.length; };
/** Note a change for undo, once the settings have been still for a moment (so a slider drag is one step). */
function record() {
  clearTimeout(histTimer);
  histTimer = window.setTimeout(() => {
    const now = snap();
    if (now === current) return;
    past.push(current);
    if (past.length > 100) past.shift();
    future.length = 0;
    current = now;
    histButtons();
  }, 350);
}
/** @param {string} state */
function restore(state) {
  const o = JSON.parse(state);
  for (const k of Object.keys(S)) delete /** @type {any} */ (S)[k];
  Object.assign(S, o);
  current = state;
  syncStatic();
  renderGangs();
  histButtons();
  clearTimeout(timer);
  timer = window.setTimeout(rebuild, 60);
}
undoBtn.onclick = () => {
  clearTimeout(histTimer);
  const now = snap();
  if (now !== current) { past.push(current); current = now; }
  const prev = past.pop();
  if (prev === undefined) return;
  future.push(current);
  restore(prev);
};
redoBtn.onclick = () => {
  const next = future.pop();
  if (next === undefined) return;
  past.push(current);
  restore(next);
};
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || /** @type {HTMLElement} */ (e.target).tagName === 'TEXTAREA') return;
  if (e.key === 'z' && !e.shiftKey) { e.preventDefault(); undoBtn.click(); }
  else if (e.key === 'y' || (e.key === 'Z' && e.shiftKey) || (e.key === 'z' && e.shiftKey)) { e.preventDefault(); redoBtn.click(); }
});

// ---------- the switch cards
/** @type {HTMLTextAreaElement | null} */
let iconTarget = null;

/** @param {string} label @param {string} value @param {(v: string) => void} set @param {string} [placeholder] @param {string[]} [picks] */
function textField(label, value, set, placeholder = '', picks = []) {
  const wrap = document.createElement('label');
  wrap.append(label);
  const row = document.createElement('div');
  row.className = 'text-row';
  const ta = document.createElement('textarea');
  ta.className = 'mk-input';
  ta.rows = 1;
  ta.value = value;
  ta.placeholder = placeholder;
  ta.addEventListener('input', () => { set(ta.value); schedule(); });
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mk-btn';
  btn.textContent = 'Icons';
  btn.onclick = () => openIcons(ta);
  row.append(ta, btn);
  wrap.append(row);
  if (picks.length) {
    const chips = document.createElement('div');
    chips.className = 'picks';
    for (const pk of picks) {
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'pick';
      c.textContent = pk.replace(/\{([a-z0-9-]+)\}/g, '').trim();
      c.prepend(...(/\{([a-z0-9-]+)\}/.exec(pk) ? [iconSvg(/** @type {string[]} */ (/\{([a-z0-9-]+)\}/.exec(pk))[1])] : []));
      c.title = pk;
      c.onclick = (ev) => { ev.preventDefault(); ta.value = pk; ta.dispatchEvent(new Event('input')); };
      chips.append(c);
    }
    wrap.append(chips);
  }
  return wrap;
}

/** @param {string} label @param {[string, string][]} opts @param {string} value @param {(v: string) => void} set */
function selectField(label, opts, value, set) {
  const wrap = document.createElement('label');
  wrap.append(label);
  const sel = document.createElement('select');
  sel.className = 'mk-input';
  for (const [v, t] of opts) sel.add(new Option(t, v));
  sel.value = value;
  sel.onchange = () => { set(sel.value); renderGangs(); schedule(); };
  wrap.append(sel);
  return wrap;
}
// ---------- gang settings: each gang has its own, kept the same across gangs unless unticked
const LOCK_KINDS = ['toggle', 'decora', 'dcombo'];
/** @typedef {import('./model.js').GangChoice} Gang */
/**
 * @typedef {object} FieldSpec
 * @property {'lock'|'gang'|'label'} where lock: g.lockSet; label: g.labelSet; gang: the gang itself
 * @property {string} key
 * @property {'kind'|'all'} scope kind: kept the same among gangs of the same kind; all: among every gang it applies to
 * @property {boolean} lock only gangs with a lock cover have it
 */
/** @returns {FieldSpec} */
const F = (/** @type {'lock'|'gang'|'label'} */ where, /** @type {string} */ key, /** @type {'kind'|'all'} */ scope, lock = where === 'lock') => ({ where, key, scope, lock });
const FIELDS = {
  font: F('label', 'font', 'all'), labelMode: F('label', 'labelMode', 'all'), letter: F('label', 'letterSize', 'all'), align: F('label', 'align', 'all'),
  depth: F('label', 'depth', 'all'), iconWeight: F('label', 'iconWeight', 'all'), thicken: F('label', 'thicken', 'all'),
  hinge: F('gang', 'hinge', 'all', true), labelOn: F('gang', 'labelOn', 'all', true), platePos: F('gang', 'platePos', 'all'),
  cover: F('gang', 'cover', 'kind', true), panel: F('gang', 'panel', 'kind', true),
  reach: F('lock', 'reach', 'all'), tabDir: F('lock', 'tabDir', 'kind'), latchStyle: F('lock', 'latchStyle', 'all'), latch: F('lock', 'latch', 'all'),
  hingePin: F('lock', 'hingePin', 'all'), pinBase: F('lock', 'pinBase', 'all'), pinArm: F('lock', 'pinArm', 'all'), strapT: F('lock', 'strapT', 'all'),
  armHeight: F('lock', 'armHeight', 'kind'), fullHeight: F('lock', 'fullHeight', 'kind'), armW: F('lock', 'armW', 'kind'),
  windowW: F('lock', 'windowW', 'kind'), windowH: F('lock', 'windowH', 'kind'), coverFrac: F('lock', 'coverFrac', 'kind'),
  ports: F('gang', 'ports', 'kind'), tags: F('gang', 'tags', 'kind'), tagHold: F('gang', 'tagHold', 'kind'),
  portLabelStyle: F('gang', 'portLabelStyle', 'kind'), portSide: F('gang', 'portSide', 'kind'),
  holds: F('gang', 'holds', 'all', false), swivelH: F('lock', 'swivelH', 'all', false),
};
const lockish = (/** @type {Gang} */ h) => LOCK_KINDS.includes(h.kind) && h.lock;
/** Does this setting apply to gang h (for a kind-wide setting, to gangs of kind K)? */
const applies = (/** @type {Gang} */ h, /** @type {FieldSpec} */ f, /** @type {string} */ K) => (!f.lock || lockish(h)) && (f.scope !== 'kind' || h.kind === K);
const syncKey = (/** @type {FieldSpec} */ f) => `${f.where}.${f.key}`;
const synced = (/** @type {Gang} */ h, /** @type {FieldSpec} */ f) => !h.unsync.includes(syncKey(f));
/** @param {Gang} g @param {FieldSpec} f */
function fieldGet(g, f) {
  if (f.where === 'label') {
    const L = /** @type {any} */ (g.labelSet);
    if (f.key === 'letterSize') return L.letterMax ? 'max' : L.letter;
    if (f.key === 'align') return `${L.alignV} ${L.alignH}`;
    return L[f.key];
  }
  return f.where === 'lock' ? /** @type {any} */ (g.lockSet)[f.key] : /** @type {any} */ (g)[f.key];
}
/** @param {Gang} g @param {FieldSpec} f @param {any} v */
function fieldSet(g, f, v) {
  if (f.where === 'label') {
    const L = /** @type {any} */ (g.labelSet);
    if (f.key === 'letterSize') { if (v === 'max') L.letterMax = true; else { L.letterMax = false; L.letter = v; } }
    else if (f.key === 'align') { const [vv, hh] = String(v).split(' '); L.alignV = vv; L.alignH = hh; }
    else L[f.key] = v;
  } else if (f.where === 'lock') /** @type {any} */ (g.lockSet)[f.key] = v;
  else /** @type {any} */ (g)[f.key] = v;
}
/** @param {string} K kind @param {FieldSpec} f */
function fieldDefault(K, f) {
  if (f.where === 'label') {
    const d = defaultLabelSet();
    if (f.key === 'letterSize') return d.letter;
    if (f.key === 'align') return `${d.alignV} ${d.alignH}`;
    return /** @type {any} */ (d)[f.key];
  }
  return f.where === 'lock' ? /** @type {any} */ (defaultLockSet(/** @type {any} */ (K)))[f.key] : /** @type {any} */ (newGang(/** @type {any} */ (K)))[f.key];
}
/** The gangs kept the same for this setting, for a gang of kind K. */
const group = (/** @type {FieldSpec} */ f, /** @type {string} */ K) => S.gangs.filter((h) => applies(h, f, K) && synced(h, f));
/** Set a gang's setting, and on the gangs it's kept the same as. */
function applyField(/** @type {Gang} */ g, /** @type {FieldSpec} */ f, /** @type {any} */ v) {
  fieldSet(g, f, v);
  if (synced(g, f)) for (const h of group(f, g.kind)) fieldSet(h, f, v);
}
/** A gang that's new, or changed kind, takes on the settings the other gangs keep the same. @param {Gang} g */
function adoptShared(g) {
  for (const f of Object.values(FIELDS)) {
    if (!synced(g, f) || !applies(g, f, g.kind)) continue;
    const src = group(f, g.kind).find((h) => h !== g);
    if (src) fieldSet(g, f, fieldGet(src, f));
  }
}

/**
 * Where a control reads and writes: one gang, or every gang kept the same (the shared settings).
 * @typedef {object} Binding
 * @property {() => any} get
 * @property {() => any} def
 * @property {(v: any) => void} set
 * @property {{ checked: boolean, toggle: (on: boolean) => void, title: string } | null} link
 * @property {() => number | null} room for the letter height: the tallest the labels have room for
 */
/** @param {Gang} g @param {FieldSpec} f @returns {Binding} */
function gangBind(g, f) {
  const gi = S.gangs.indexOf(g);
  const others = S.gangs.some((h) => h !== g && applies(h, f, g.kind));
  return {
    get: () => fieldGet(g, f),
    def: () => fieldDefault(g.kind, f),
    set: (v) => applyField(g, f, v),
    link: others ? {
      checked: synced(g, f),
      title: f.scope === 'kind' ? `Keep this the same as the other ${g.kind === 'decora' ? 'Decora' : g.kind === 'dcombo' ? 'Decora combo' : g.kind} gangs, through Shared settings` : 'Keep this the same as the other gangs, through Shared settings',
      toggle: (on) => {
        g.unsync = g.unsync.filter((k) => k !== syncKey(f));
        if (on) { const src = group(f, g.kind).find((h) => h !== g); if (src) fieldSet(g, f, fieldGet(src, f)); }
        else g.unsync.push(syncKey(f));
      },
    } : null,
    room: () => last?.labelRooms?.[gi] ?? null,
  };
}
/** @param {FieldSpec} f @param {string} K @returns {Binding} */
function sharedBind(f, K) {
  const targets = () => group(f, K);
  return {
    get: () => { const t = targets(); return t.length ? fieldGet(t[0], f) : fieldDefault(K, f); },
    def: () => fieldDefault(K, f),
    set: (v) => { for (const h of targets()) fieldSet(h, f, v); },
    link: null,
    room: () => { const r = targets().map((h) => last?.labelRooms?.[S.gangs.indexOf(h)]).filter((x) => x != null); return r.length ? Math.min(.../** @type {number[]} */ (r)) : null; },
  };
}

/** @param {string} text */
function note(text) {
  const p = document.createElement('p');
  p.className = 'small mk-muted';
  p.textContent = text;
  return p;
}
/** @type {(() => void)[]} keep the letter height sliders in step with the room the labels have, after each build */
let letterUpdaters = [];
/** A setting's name line: name, value, back to default, and the box that keeps it the same as the other gangs. */
function fieldHead(/** @type {Binding} */ b, /** @type {string} */ label) {
  const head = document.createElement('span');
  head.className = 'fhead';
  const name = document.createElement('span');
  name.textContent = label;
  const out = document.createElement('output');
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'freset';
  reset.textContent = '↺';
  reset.title = 'Back to the default';
  reset.setAttribute('aria-label', `${label}: back to the default`);
  reset.hidden = b.get() === b.def();
  reset.onclick = (ev) => { ev.preventDefault(); b.set(b.def()); renderGangs(); schedule(); };
  head.append(name, out, reset);
  if (b.link) {
    const lk = document.createElement('label');
    lk.className = 'flink';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = b.link.checked;
    cb.onchange = () => { b.link?.toggle(cb.checked); renderGangs(); schedule(); };
    lk.title = b.link.title;
    lk.append(cb, ' Same on all');
    head.append(lk);
  }
  return { head, out, reset };
}
/** @param {Binding} b @param {string} label @param {[string, string][]} opts */
function bSelect(b, label, opts) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const { head, out } = fieldHead(b, label);
  out.remove();
  const sel = document.createElement('select');
  sel.className = 'mk-input';
  sel.setAttribute('aria-label', label);
  for (const [v, t] of opts) sel.add(new Option(t, v));
  sel.value = String(b.get());
  sel.onchange = () => { b.set(typeof b.def() === 'number' ? Number(sel.value) : sel.value); renderGangs(); schedule(); };
  wrap.append(head, sel);
  return wrap;
}
/** A slider that updates as it moves, without redrawing the cards until it's let go. */
function bSlider(/** @type {Binding} */ b, /** @type {string} */ label, /** @type {number} */ min, /** @type {number} */ max, /** @type {number} */ step, /** @type {(v: number) => string} */ fmt) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const { head, out, reset } = fieldHead(b, label);
  out.textContent = fmt(b.get());
  const el = document.createElement('input');
  el.type = 'range';
  el.setAttribute('aria-label', label);
  el.min = String(min); el.max = String(max); el.step = String(step); el.value = String(b.get());
  el.addEventListener('input', () => { const v = Number(el.value); out.textContent = fmt(v); b.set(v); reset.hidden = v === b.def(); schedule(); });
  el.addEventListener('change', () => { if (S.gangs.length > 1) renderGangs(); });
  wrap.append(head, el);
  return wrap;
}
/** Letter height, with Max, topped out at the room the labels have. @param {Binding} b */
function bLetter(b) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const { head, out, reset } = fieldHead(b, 'Letter height');
  const maxBtn = document.createElement('button');
  maxBtn.type = 'button';
  maxBtn.className = 'mk-btn tiny';
  maxBtn.textContent = 'Max';
  maxBtn.title = 'As tall as the label’s space allows, and it stays that way when sizes change';
  reset.after(maxBtn);
  const el = document.createElement('input');
  el.type = 'range';
  el.setAttribute('aria-label', 'Letter height');
  el.min = '3'; el.step = '0.5';
  const show = () => {
    const v = b.get();
    const room = b.room();
    const top = Math.max(3, Math.floor((room ?? 30) * 2) / 2);
    el.max = String(top);
    el.value = String(v === 'max' ? top : Math.min(v, top));
    out.textContent = v === 'max' ? (room ? `Max (${top} mm)` : 'Max') : `${Math.min(v, top)} mm`;
    maxBtn.setAttribute('aria-pressed', String(v === 'max'));
    reset.hidden = v === b.def();
  };
  show();
  letterUpdaters.push(() => { if (el.isConnected) show(); });
  el.addEventListener('input', () => { b.set(Number(el.value)); show(); schedule(); });
  el.addEventListener('change', () => { if (S.gangs.length > 1) renderGangs(); });
  maxBtn.onclick = (ev) => {
    ev.preventDefault();
    const room = b.room();
    b.set(b.get() === 'max' ? (room ? Math.max(3, Math.floor(room * 2) / 2) : fieldDefault('toggle', FIELDS.letter)) : 'max');
    renderGangs();
    schedule();
  };
  wrap.append(head, el);
  return wrap;
}
/** Alignment: a 3 by 3 grid, like a spreadsheet's. @param {Binding} b */
function bAlign(b) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const { head, out } = fieldHead(b, 'Alignment');
  out.remove();
  const grid = document.createElement('div');
  grid.className = 'align-grid';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Where labels sit in their space');
  for (const v of ['top', 'middle', 'bottom']) for (const h of ['left', 'center', 'right']) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = `acell a-${h} a-${v}`;
    c.title = `${v[0].toUpperCase() + v.slice(1)} ${h}`;
    c.setAttribute('aria-label', c.title);
    c.setAttribute('aria-pressed', String(b.get() === `${v} ${h}`));
    c.append(document.createElement('i'));
    c.onclick = (ev) => { ev.preventDefault(); b.set(`${v} ${h}`); renderGangs(); schedule(); };
    grid.append(c);
  }
  wrap.append(head, grid);
  return wrap;
}

/** Which folded sections are open (by gang number, or 'shared-…'), so they stay open when the cards redraw. */
const openSubs = new Set();
/** @param {string} key @param {string} title */
function fold(key, title) {
  const d = document.createElement('details');
  d.className = 'sub';
  d.open = openSubs.has(key);
  d.ontoggle = () => { if (d.open) openSubs.add(key); else openSubs.delete(key); };
  const sum = document.createElement('summary');
  sum.textContent = title;
  d.append(sum);
  return d;
}
const mm = (/** @type {number} */ v) => `${v} mm`;
const mm1 = (/** @type {number} */ v) => `${v.toFixed(1)} mm`;
const mm2 = (/** @type {number} */ v) => `${v.toFixed(2)} mm`;

/** Label style settings. @param {HTMLElement} d @param {(f: FieldSpec) => Binding} bind */
function labelStyleFields(d, bind) {
  d.append(bSelect(bind(FIELDS.font), 'Font', FONTS.map((f) => [f.id, f.name])));
  d.append(bSelect(bind(FIELDS.labelMode), 'Label', [['inlay', 'Inlaid, in a second color (flush)'], ['cut', 'Cut in, one color'], ['raised', 'Raised, one filament with a pause to swap color']]));
  d.append(bLetter(bind(FIELDS.letter)));
  d.append(note('A label never goes past its space, 1/4 mm in from each edge. Max keeps it as tall as its space allows as sizes change.'));
  d.append(bAlign(bind(FIELDS.align)));
  d.append(bSlider(bind(FIELDS.depth), 'Depth', 0.4, 1.2, 0.2, mm1));
  d.append(bSlider(bind(FIELDS.iconWeight), 'Icon line weight', 1.5, 3.5, 0.1, (v) => v.toFixed(1)));
  d.append(bSlider(bind(FIELDS.thicken), 'Thicken thin lines', 0, 0.3, 0.02, (v) => (v ? mm2(v) : 'off')));
}
/** Latch, hinge and strap, for any lock. @param {HTMLElement} d @param {(f: FieldSpec) => Binding} bind @param {any} L @param {boolean} lid */
function latchFields(d, bind, L, lid) {
  d.append(bSlider(bind(FIELDS.reach), 'Finger tab', 0, 16, 1, mm));

  d.append(bSelect(bind(FIELDS.latchStyle), 'Latch', [['slim', 'Slim snap: pegs on the tab into posts'], ['hook', 'Snap hook on the tab']]));
  d.append(bSlider(bind(FIELDS.latch), 'Latch grip', 0, 0.9, 0.1, (v) => (v ? `${v.toFixed(1)} mm` : 'off')));
  d.append(note(L.latchStyle === 'slim'
    ? `How far the pegs stand out from the ${lid ? 'lid' : 'arm'}'s sides (the slim snap uses up to 0.35 mm). 0 leaves the latch off.`
    : 'How far the hook reaches under its nub. More holds tighter; 0 leaves the latch off.'));
  d.append(bSelect(bind(FIELDS.hingePin), 'Hinge pin', [['printed', 'Printed pins that snap in once'], ['filament', 'A piece of 1.75 mm filament']]));
  if (L.hingePin === 'filament') {
    d.append(bSlider(bind(FIELDS.pinBase), 'Pin hole, frame', 1.8, 2.2, 0.05, mm2));
    d.append(bSlider(bind(FIELDS.pinArm), 'Pin hole, arm', 1.9, 2.3, 0.05, mm2));
  }
  if (!S.printPlate) d.append(bSlider(bind(FIELDS.strapT), 'Strap thickness', 2, 4, 0.2, mm1));
}
/** Toggle lock sizes. @param {HTMLElement} d @param {(f: FieldSpec) => Binding} bind @param {string} cover 'arm', 'full' or 'any' */
function toggleSizes(d, bind, cover) {
  if (cover !== 'arm') {
    d.append(bSlider(bind(FIELDS.fullHeight), 'Lid height above the plate', 7, 24, 0.5, mm));
    d.append(note('Set it a little more than the toggle’s tip sticks out, so the lid covers the toggle without touching it.'));
  }
  if (cover !== 'full') {
    d.append(bSlider(bind(FIELDS.armHeight), 'Arm height above the plate', 3.5, 14, 0.5, mm));
    d.append(note('The arm sits lower than the lever’s tip and bears on the lever, so it can’t swing past. If the arm won’t close over the lever, make it narrower or raise it a little.'));
    d.append(bSlider(bind(FIELDS.armW), 'Arm width', 6, 20, 0.5, mm));
  }
  d.append(bSlider(bind(FIELDS.windowW), 'Window width', 12, 24, 0.5, mm));
  d.append(bSlider(bind(FIELDS.windowH), 'Window height', 24, 40, 0.5, mm));
}
/** A turn lock's choices. @param {HTMLElement} card @param {(f: FieldSpec) => Binding} bind @param {Gang} g */
function swivelFields(card, bind, g) {
  card.append(bSelect(bind(FIELDS.holds), 'Keeps the switch', [['up', 'On (up)'], ['down', 'Off (down)']]));
  card.append(note(g.kind === 'combo'
    ? 'It swivels on the middle screw. Turned in, its block stands in the switch’s path; turn it aside to flip the switch.'
    : `It swivels on the ${g.holds === 'down' ? 'top' : 'bottom'} screw. Turned in, its block stands in the lever’s path; turn it aside to flip the switch.`));
}
/** Decora lid sizes. @param {HTMLElement} d @param {(f: FieldSpec) => Binding} bind @param {boolean} half */
function decoraSizes(d, bind, half) {
  d.append(bSlider(bind(FIELDS.armHeight), 'Lid height above the plate', 4, 14, 0.5, mm));
  d.append(note('Measure how far the raised end of the rocker sticks out from the plate, and set this 1 to 2 mm more.'));
  if (half) d.append(bSlider(bind(FIELDS.coverFrac), 'Half lid covers', 0.25, 0.6, 0.05, (v) => `${Math.round(v * 100)}% of the rocker`));
  d.append(bSelect(bind(FIELDS.tabDir), 'Finger tab points', [['auto', 'Auto: up on a top lid, down on a bottom lid, out on a full lid'], ['side', 'Out past the latch'], ['up', 'Up, from the free end'], ['down', 'Down, from the free end']]));
  d.append(note('Up or down keeps the lid narrow beside its neighbor and still gives you something to grab.'));
}
const COVERS = /** @type {Record<string, [string, string][]>} */ ({
  decora: [['bottom', 'Lid over the bottom half'], ['top', 'Lid over the top half'], ['full', 'Lid over the whole rocker']],
  dcombo: [['top', 'Lid over the rocker, outlet left open']],
  toggle: [['arm', 'An arm across the middle'], ['full', 'A lid over the whole toggle'], ['swivel', 'A turn lock on one screw, that swivels aside']],
});
const PORTS = /** @type {[string, string][]} */ ([['1', '1'], ['2', '2'], ['3', '3'], ['4', '4 (two columns)'], ['6', '6 (two columns)']]);

/** The gang whose card shows (-1: all of them). */
let focusGang = 0;
const KIND_NAMES = /** @type {Record<string, string>} */ ({ toggle: 'Toggle', decora: 'Decora', dcombo: 'Decora combo', keystone: 'Keystone', blank: 'Blank', duplex: 'Duplex outlet', single: 'Single outlet', combo: 'Switch and outlet' });
const OUTLETS = ['duplex', 'single', 'combo'];
/** One line about a gang for the menu. @param {Gang} g */
function gangSummary(g) {
  const text = (lockish(g) ? g.armText : g.kind === 'keystone' ? (S.printPlate ? g.portTexts.slice(0, g.ports).filter(Boolean).join(', ') || g.tagTop : g.tagTop) : OUTLETS.includes(g.kind) && g.portLabelStyle === 'aboveBelow' ? [g.tagTop, g.tagBottom].filter(Boolean).join(', ') : g.plateText) || '';
  const words = text.replace(/\{[a-z0-9-]+\}/g, '').replace(/\s+/g, ' ').trim();
  return `${KIND_NAMES[g.kind]}${lockish(g) ? ' lock' : ''}${words ? ' · ' + words : ''}`;
}
/** Show one gang's card and center the preview on it. @param {number} i -1 for all */
function pickGang(i) {
  focusGang = i;
  closeGangMenu();
  renderGangs();
  if (i >= 0 && last) {
    if ($('v-bed').getAttribute('aria-pressed') === 'true') $('v-wall').click();
    const sw = last.switches[i];
    viewer.focusOn?.(sw?.x ?? 0, sw?.y ?? 0);
  } else viewer.frame();
}
function closeGangMenu() {
  $('gang-menu').hidden = true;
  $('gang-menu-btn').setAttribute('aria-expanded', 'false');
}
function renderGangMenu() {
  const n = S.gangs.length;
  $('gang-nav').hidden = n < 2;
  $('gang-menu-name').textContent = focusGang < 0 ? 'All gangs' : `Gang ${focusGang + 1}`;
  const menu = $('gang-menu');
  menu.textContent = '';
  const item = (/** @type {number} */ i, /** @type {string} */ title, /** @type {string} */ sub) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.className = 'gang-item' + (i === focusGang ? ' on' : '');
    const t = document.createElement('b');
    t.textContent = title;
    const s = document.createElement('span');
    s.textContent = sub;
    b.append(t, s);
    b.onclick = () => pickGang(i);
    menu.append(b);
  };
  S.gangs.forEach((g, i) => item(i, `Gang ${i + 1}`, gangSummary(g)));
  item(-1, 'All gangs', 'Every card, one after another');
}
$('gang-menu-btn').onclick = (ev) => {
  ev.stopPropagation();
  const m = $('gang-menu');
  m.hidden = !m.hidden;
  $('gang-menu-btn').setAttribute('aria-expanded', String(!m.hidden));
};
document.addEventListener('click', (ev) => { if (!$('gang-nav').contains(/** @type {Node} */ (ev.target))) closeGangMenu(); });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeGangMenu(); });
$('gang-prev').onclick = () => pickGang(focusGang <= 0 ? S.gangs.length - 1 : focusGang - 1);
$('gang-next').onclick = () => pickGang(focusGang < 0 || focusGang >= S.gangs.length - 1 ? 0 : focusGang + 1);

function renderGangs() {
  letterUpdaters = [];
  gangLimits();
  if (focusGang >= S.gangs.length) focusGang = S.gangs.length - 1;
  renderGangMenu();
  const list = $('gang-list');
  list.textContent = '';
  S.gangs.forEach((g, i) => {
    if (S.gangs.length > 1 && focusGang >= 0 && i !== focusGang) return;
    const bind = (/** @type {FieldSpec} */ f) => gangBind(g, f);
    const card = document.createElement('div');
    card.className = 'item';
    const head = document.createElement('div');
    head.className = 'item-head';
    head.textContent = `Gang ${i + 1}`;
    card.append(head);
    card.append(selectField('In this gang', [['toggle', 'Toggle switch'], ['decora', 'Decora rocker switch'], ['duplex', 'Duplex outlet'], ['single', 'Single outlet (one round receptacle)'], ['combo', 'Switch and outlet combo (duplex style)'], ['dcombo', 'Switch and outlet combo (Decora style)'], ['keystone', 'Keystone ports (network, coax, HDMI)'], ['blank', 'Blank']], g.kind, (v) => {
      const kind = /** @type {'toggle'|'decora'|'dcombo'|'blank'|'keystone'|'duplex'|'single'|'combo'} */ (v);
      if (kind === g.kind) return;
      if (g.armText === newGang(g.kind).armText) g.armText = newGang(kind).armText;
      g.lockSet = defaultLockSet(kind);
      g.cover = newGang(kind).cover;
      g.kind = kind;
      g.lock = LOCK_KINDS.includes(kind);
      adoptShared(g);
    }));
    if (g.kind === 'keystone') {
      if (!S.printPlate) {
        card.append(bSelect(bind(FIELDS.ports), 'Ports on your plate', PORTS));
        card.append(bSelect(bind(FIELDS.tags), 'Tags for your plate', [['joined', 'Top and bottom, joined by bars beside the ports'], ['separate', 'Separate top and bottom tags'], ['none', 'No tags']]));
        if (g.tags !== 'none') {
          card.append(bSelect(bind(FIELDS.tagHold), 'Held on by', [['ring', 'A ring around each screw head, with tape or glue'], ['screw', 'The plate’s screws, through a hole']]));
          card.append(textField('Top tag', g.tagTop, (v) => { g.tagTop = v; }, 'Internet {house-wifi}', LABEL_PICKS));
          card.append(textField('Bottom tag', g.tagBottom, (v) => { g.tagBottom = v; }, g.tags === 'joined' ? 'Leave empty for a plain bottom tag' : 'Leave empty for no bottom tag'));
        }
        card.append(note('For a label beside each port, tick Print a new wall plate.'));
      } else {
        card.append(bSelect(bind(FIELDS.ports), 'Ports', PORTS));
        card.append(bSelect(bind(FIELDS.portLabelStyle), 'Labels', [['beside', 'Beside each port'], ['aboveBelow', 'One above the ports, one below']]));
      }
      if (S.printPlate && g.portLabelStyle === 'aboveBelow') {
        card.append(textField('Label above the ports', g.tagTop, (v) => { g.tagTop = v; }, 'In: Router', LABEL_PICKS));
        card.append(textField('Label below the ports', g.tagBottom, (v) => { g.tagBottom = v; }, 'Out: Office'));
      } else if (S.printPlate) {
        if (g.ports <= 3) card.append(bSelect(bind(FIELDS.portSide), 'Port labels go', [['right', 'Right of the ports'], ['left', 'Left of the ports']]));
        for (let j = 0; j < g.ports; j++) {
          const where = g.ports > 3 ? ` (${j % 2 ? 'right' : 'left'} column)` : '';
          card.append(textField(`Port ${j + 1} label${where}`, g.portTexts[j] ?? '', (v) => { g.portTexts[j] = v; }, j === 0 ? 'IN' : j === 1 ? 'OUT' : 'TV {tv-minimal}'));
        }
      }
    }
    if (OUTLETS.includes(g.kind)) {
      if (!S.printPlate) card.append(note('Outlets have no lock cover. Their labels go on a printed plate: tick Print a new wall plate.'));
      else {
        card.append(bSelect(bind(FIELDS.portLabelStyle), 'Labels', [['beside', 'One label'], ['aboveBelow', 'One above, one below']]));
        if (g.portLabelStyle === 'aboveBelow') {
          const what = g.kind === 'single' ? 'outlet' : 'outlets';
          card.append(textField(`Label above the ${what}`, g.tagTop, (v) => { g.tagTop = v; }, g.kind === 'combo' ? 'Disposal {zap}' : 'Top: Lamp {lamp-floor}', LABEL_PICKS));
          card.append(textField(`Label below the ${what}`, g.tagBottom, (v) => { g.tagBottom = v; }, 'Bottom: Always on {plug}'));
        }
        if (g.kind === 'combo') card.append(note('A combo device (a switch and an outlet on one duplex-style device, like Leviton 5225) fits the same plate as a duplex outlet.'));
      }
      if (g.kind === 'combo') {
        const lock = document.createElement('label');
        lock.className = 'check';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = g.lock;
        cb.onchange = () => { g.lock = cb.checked; renderGangs(); schedule(); };
        lock.append(cb, ' Turn lock on the switch');
        card.append(lock);
        if (g.lock) {
          swivelFields(card, bind, g);
          card.append(textField('Label on the turn lock', g.armText, (v) => { g.armText = v; }, 'Disposal {zap}', LABEL_PICKS));
          card.append(bSlider(bind(FIELDS.swivelH), 'Block height above the plate', 4, 12, 0.5, mm));
        }
      }
    }
    if (LOCK_KINDS.includes(g.kind)) {
      const lock = document.createElement('label');
      lock.className = 'check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = g.lock;
      cb.onchange = () => { g.lock = cb.checked; if (g.lock) adoptShared(g); renderGangs(); schedule(); };
      lock.append(cb, ' Lock cover');
      card.append(lock);
      if (g.lock) {
        if (!COVERS[g.kind].some(([v]) => v === g.cover)) g.cover = /** @type {any} */ (COVERS[g.kind][0][0]);
        card.append(bSelect(bind(FIELDS.cover), 'Covers', COVERS[g.kind]));
        if (g.kind === 'decora' && g.cover !== 'full') card.append(note('Cover the half that sticks out when the switch is set the way you want to keep it. Pressing that half is what would flip it.'));
        if (g.kind === 'dcombo') card.append(note('The lid covers the small rocker at the top and leaves the outlet under it open. Set how much it covers under Lock sizes.'));
        const swivel = g.cover === 'swivel';
        if (swivel) swivelFields(card, bind, g);
        else {
          if (g.cover !== 'full' && (g.hinge === 'top' || g.hinge === 'bottom')) g.hinge = 'right';
          card.append(bSelect(bind(FIELDS.hinge), 'Hinge', g.cover === 'full'
            ? [['right', 'Hinge on the right'], ['left', 'Hinge on the left'], ['top', 'Hinge at the top (flips up)'], ['bottom', 'Hinge at the bottom (flips down)']]
            : [['right', 'Hinge on the right'], ['left', 'Hinge on the left']]));
        }
        const bar = swivel ? 'turn lock' : g.kind !== 'toggle' || g.cover === 'full' ? 'lid' : 'arm';
        if (S.printPlate) {
          card.append(bSelect(bind(FIELDS.labelOn), 'Label goes', [['lock', `On the lock’s ${bar}`], ['plate', 'On the plate']]));
          card.append(textField('Label', g.armText, (v) => { g.armText = v; }, 'Ring {cctv}', LABEL_PICKS));
          if (g.labelOn === 'plate') card.append(bSelect(bind(FIELDS.platePos), 'Plate label goes', [['below', 'Below the switch'], ['above', 'Above the switch']]));
        } else {
          card.append(textField(`Label on the ${bar}`, g.armText, (v) => { g.armText = v; }, 'Ring {cctv}', LABEL_PICKS));
        }
        if (g.kind === 'toggle' && !S.printPlate && !swivel) {
          card.append(bSelect(bind(FIELDS.panel), 'Label panel on the strap', [['none', 'None'], ['below', 'Below the switch'], ['above', 'Above the switch'], ['both', 'Above and below']]));
          if (g.panel !== 'none') card.append(textField('Panel label', g.panelText, (v) => { g.panelText = v; }, 'Same as the arm', LABEL_PICKS));
        }
      }
    }
    if (S.printPlate && !lockish(g) && !((g.kind === 'keystone' || OUTLETS.includes(g.kind)) && g.portLabelStyle === 'aboveBelow')) {
      card.append(textField(g.kind === 'keystone' ? 'Label for the whole gang' : 'Label on the printed plate', g.plateText, (v) => { g.plateText = v; }, g.kind === 'blank' ? 'Porch {lightbulb}' : g.kind === 'keystone' ? 'Office {network}' : OUTLETS.includes(g.kind) ? 'Counter {plug}' : '', LABEL_PICKS));
      const thing = OUTLETS.includes(g.kind) ? (g.kind === 'duplex' ? 'outlets' : g.kind === 'single' ? 'outlet' : 'device') : 'switch';
      if (g.kind !== 'blank') card.append(bSelect(bind(FIELDS.platePos), 'Plate label goes', [['below', `Below the ${thing}`], ['above', `Above the ${thing}`]]));
    }
    const style = fold(`${i}-style`, 'Label style');
    labelStyleFields(style, bind);
    card.append(style);
    if (lockish(g)) {
      const d = fold(`${i}-lock`, 'Lock sizes, latch, hinge and strap');
      if (g.cover === 'swivel') {
        d.querySelector('summary').textContent = 'Turn lock size';
        d.append(bSlider(bind(FIELDS.swivelH), 'Block height above the plate', 4, 12, 0.5, mm));
        d.append(note('The block stands in the lever’s path near the plate. Taller is easier to grab.'));
      } else {
        if (g.kind === 'toggle') toggleSizes(d, bind, g.cover === 'full' ? 'full' : 'arm');
        else decoraSizes(d, bind, g.cover !== 'full');
        latchFields(d, bind, g.lockSet, g.kind !== 'toggle' || g.cover === 'full');
      }
      card.append(d);
    }
    list.append(card);
  });
  renderShared();
  $('plate-settings').hidden = !S.printPlate;
}

/** Shared settings: one control per setting, changing it on every gang that keeps it the same. */
function renderShared() {
  const box = $('shared-body');
  box.textContent = '';
  if (S.gangs.length < 2) {
    box.append(note('With one gang, all its settings are in its card. With two or more, the settings here change them all at once.'));
    return;
  }
  box.append(note('Changes here go to every gang, except where a gang has Same on all unticked for that setting.'));
  const all = (/** @type {FieldSpec} */ f) => sharedBind(f, 'toggle');
  const style = fold('shared-style', 'Label style');
  labelStyleFields(style, all);
  box.append(style);
  const locks = S.gangs.filter(lockish);
  if (locks.length) {
    const d = fold('shared-lock', 'Locks: latch, hinge and strap');
    d.append(bSelect(all(FIELDS.hinge), 'Hinge', [['right', 'Hinge on the right'], ['left', 'Hinge on the left']]));
    if (S.printPlate) d.append(bSelect(all(FIELDS.labelOn), 'Label goes', [['lock', 'On the lock'], ['plate', 'On the plate']]));
    const first = group(FIELDS.latchStyle, 'toggle')[0] ?? locks[0];
    latchFields(d, all, first.lockSet, false);
    box.append(d);
  }
  for (const K of ['toggle', 'decora', 'dcombo']) {
    const ks = locks.filter((h) => h.kind === K);
    if (!ks.length) continue;
    const k = (/** @type {FieldSpec} */ f) => sharedBind(f, K);
    const d = fold(`shared-${K}`, K === 'toggle' ? 'Toggle locks' : K === 'decora' ? 'Decora locks' : 'Decora combo locks');
    d.append(bSelect(k(FIELDS.cover), 'Covers', COVERS[K]));
    if (K === 'toggle') {
      const covers = new Set(ks.map((h) => (h.cover === 'full' ? 'full' : 'arm')));
      toggleSizes(d, k, covers.size > 1 ? 'any' : [...covers][0]);
    } else decoraSizes(d, k, ks.some((h) => h.cover !== 'full'));
    box.append(d);
  }
  if (S.gangs.some((h) => h.kind === 'keystone')) {
    const k = (/** @type {FieldSpec} */ f) => sharedBind(f, 'keystone');
    const d = fold('shared-keystone', 'Keystone');
    d.append(bSelect(k(FIELDS.ports), 'Ports', PORTS));
    if (S.printPlate) {
      d.append(bSelect(k(FIELDS.portLabelStyle), 'Labels', [['beside', 'Beside each port'], ['aboveBelow', 'One above the ports, one below']]));
      d.append(bSelect(k(FIELDS.portSide), 'Port labels go (1 to 3 ports)', [['right', 'Right of the ports'], ['left', 'Left of the ports']]));
    } else {
      d.append(bSelect(k(FIELDS.tags), 'Tags for your plate', [['joined', 'Top and bottom, joined by bars beside the ports'], ['separate', 'Separate top and bottom tags'], ['none', 'No tags']]));
      d.append(bSelect(k(FIELDS.tagHold), 'Held on by', [['ring', 'A ring around each screw head, with tape or glue'], ['screw', 'The plate’s screws, through a hole']]));
    }
    box.append(d);
  }
  if (S.printPlate) box.append(bSelect(all(FIELDS.platePos), 'Plate label goes', [['below', 'Below the switch'], ['above', 'Above the switch']]));
}

// ---------- icon picker
/** @param {string} name */
function iconSvg(name) {
  const nodes = getIcon(name);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const [tag, attrs] of nodes ?? []) {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}
/** @param {string} name */
function iconButton(name) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'icon-btn';
  b.title = `{${name}}`;
  const label = document.createElement('span');
  label.textContent = name.replace(/-/g, ' ');
  b.append(iconSvg(name), label);
  b.onclick = () => insertIcon(name);
  return b;
}
function showIconGroups() {
  const grid = $('icon-grid');
  grid.textContent = '';
  for (const g of ICON_GROUPS) {
    const h = document.createElement('h3');
    h.textContent = g.name;
    grid.append(h);
    for (const n of g.icons) grid.append(iconButton(n));
  }
}
/** @param {HTMLTextAreaElement} ta */
function openIcons(ta) {
  iconTarget = ta;
  const search = /** @type {HTMLInputElement} */ ($('icon-search'));
  search.value = '';
  showIconGroups();
  /** @type {HTMLDialogElement} */ ($('icon-dialog')).showModal();
  search.focus();
}
/** @param {string} name */
function insertIcon(name) {
  const ta = iconTarget;
  /** @type {HTMLDialogElement} */ ($('icon-dialog')).close();
  if (!ta) return;
  const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
  const before = ta.value.slice(0, a), after = ta.value.slice(b);
  const tok = (before && !/\s$/.test(before) ? ' ' : '') + `{${name}}`;
  ta.value = before + tok + after;
  ta.dispatchEvent(new Event('input'));
  ta.focus();
  ta.selectionStart = ta.selectionEnd = (before + tok).length;
}
let searchTimer = 0;
$('icon-search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(async () => {
    const q = /** @type {HTMLInputElement} */ ($('icon-search')).value.trim();
    if (!q) { showIconGroups(); return; }
    const grid = $('icon-grid');
    if (!allLoaded()) {
      grid.textContent = 'Loading the full icon list…';
      try { await loadAllIcons(); } catch (e) { grid.textContent = e instanceof Error ? e.message : String(e); return; }
    }
    const hits = searchIcons(q);
    grid.textContent = '';
    if (!hits.length) grid.textContent = 'No icons match. Try a shorter word.';
    for (const n of hits) grid.append(iconButton(n));
  }, 180);
});

// ---------- views
const setPressed = (/** @type {string} */ id, /** @type {boolean} */ on) => $(id).setAttribute('aria-pressed', String(on));
$('v-wall').onclick = () => { viewer.setMode('wall'); setPressed('v-wall', true); setPressed('v-bed', false); $('open-bar').hidden = false; };
$('v-bed').onclick = () => { viewer.setMode('bed'); setPressed('v-wall', false); setPressed('v-bed', true); $('open-bar').hidden = true; };
$('v-frame').onclick = () => viewer.frame();
const printOnlyBtn = $('v-print-only');
printOnlyBtn.onclick = () => {
  const on = printOnlyBtn.getAttribute('aria-pressed') !== 'true';
  printOnlyBtn.setAttribute('aria-pressed', String(on));
  viewer.setPrintOnly(on);
};
const openEl = /** @type {HTMLInputElement} */ ($('open'));
openEl.addEventListener('input', () => viewer.setOpen(Number(openEl.value) / 100));
for (const [id, key] of /** @type {[string, 'body'|'label'][]} */ ([['col-body', 'body'], ['col-label', 'label']])) {
  const el = /** @type {HTMLInputElement} */ ($(id));
  el.addEventListener('input', () => { viewer.colors[key] = el.value; if (last) showLast(); });
}

// ---------- theme
const themeBtn = $('btn-theme');
function applyTheme() {
  let t = null;
  try { t = localStorage.getItem('drgn-theme'); } catch { /* none */ }
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  themeBtn.textContent = 'Theme: ' + (t || 'system');
  viewer.applyTheme();
}
themeBtn.onclick = () => {
  const order = ['', 'dark', 'light'];
  let cur = '';
  try { cur = localStorage.getItem('drgn-theme') || ''; } catch { /* none */ }
  const next = order[(order.indexOf(cur) + 1) % order.length];
  try { if (next) localStorage.setItem('drgn-theme', next); else localStorage.removeItem('drgn-theme'); } catch { /* none */ }
  applyTheme();
};

// ---------- building
let timer = 0;
function schedule() {
  save();
  record();
  clearTimeout(timer);
  timer = window.setTimeout(rebuild, 160);
}

async function rebuild() {
  if (!wasm) return;
  // icons from the full set that aren't loaded yet
  const tokens = S.gangs.flatMap((g) => [g.armText, g.panelText, g.plateText, g.tagTop, g.tagBottom, ...(g.portTexts ?? [])].flatMap((t) => iconTokens(t || '')));
  if (tokens.some((t) => !isBuiltIn(t)) && !allLoaded()) {
    try { await loadAllIcons(); } catch { /* the label will say the icon is unknown */ }
  }
  const t0 = performance.now();
  try {
    last = buildAll(wasm, S, plateCache);
  } catch (e) {
    const msg = 'Could not build this: ' + (e instanceof Error ? e.message : String(e));
    $('status').textContent = msg;
    const res = $('result');
    res.textContent = '';
    const li = document.createElement('li');
    li.className = 'warn';
    li.textContent = msg;
    res.append(li);
    console.error(e);
    return;
  }
  // each letter height slider tops out at the room its labels have (a taller setting is kept, and comes back with more room)
  for (const f of letterUpdaters) f();
  showLast();
  const res = $('result');
  res.textContent = '';
  const prints = splitPrints(last.out, { bedX: BED.x, bedY: BED.y });
  const nBeds = prints.reduce((a, p) => a + p.beds.length, 0);
  if (nBeds > 1 && prints.length === 1) last.info.push({ text: `This takes ${nBeds} beds. Save 3MF saves one file for each, keeping each gang's pieces together; On the bed shows the first.`, kind: 'wip' });
  for (const i of last.info) {
    const li = document.createElement('li');
    li.className = i.kind;
    li.textContent = i.text;
    if (i.fixes?.length) {
      const row = document.createElement('div');
      row.className = 'fixes';
      for (const f of i.fixes) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mk-btn tiny';
        b.textContent = f.label;
        b.onclick = () => applyFix(f);
        row.append(b);
      }
      li.append(row);
    }
    res.append(li);
  }
  /** @type {HTMLButtonElement} */ ($('btn-export')).disabled = !last.out.length;
  $('status').textContent = `Built in ${Math.round(performance.now() - t0)} ms`;
}

/**
 * A fix offered for two locks that get in each other's way. A setting it changes is set on that gang alone, so
 * Same on all doesn't carry it to the neighbor too.
 * @param {{ set?: { gang: number, key: string, where: 'gang'|'lock', value: any }[], ignore?: string, unignore?: string }} f
 */
function applyFix(f) {
  for (const c of f.set ?? []) {
    const g = S.gangs[c.gang];
    if (!g) continue;
    const key = `${c.where}.${c.key}`;
    if (!g.unsync.includes(key)) g.unsync.push(key);
    if (c.where === 'lock') /** @type {any} */ (g.lockSet)[c.key] = c.value; else /** @type {any} */ (g)[c.key] = c.value;
  }
  if (f.ignore && !S.ignoreClash.includes(f.ignore)) S.ignoreClash.push(f.ignore);
  if (f.unignore) S.ignoreClash = S.ignoreClash.filter((p) => p !== f.unignore);
  renderGangs();
  schedule();
}

function showLast() {
  if (!last) return;
  const beds = splitBeds(last.out, { bedX: BED.x, bedY: BED.y });
  const laid = { parts: beds[0] ?? [] };
  viewer.show({
    plateW: last.plateW,
    plateH: last.plateH,
    depth: last.depth,
    switches: last.switches,
    parts: last.parts,
    stockPlates: last.stockPlates,
    plates: last.plates,
    bed: { parts: laid.parts, x: BED.x, y: BED.y },
  });
}

const fileBase = () => (S.gangs.length > 4 ? `${S.gangs.length}-gang` : S.gangs.map((g) => g.kind).join('-'));
$('btn-export').onclick = async () => {
  if (!last || !last.out.length) return;
  const base = fileBase();
  const prints = splitPrints(last.out, { bedX: BED.x, bedY: BED.y });
  for (const pr of prints) for (let i = 0; i < pr.beds.length; i++) {
    const pause = pr.pauseZ != null ? `-pause-at-${pr.pauseZ.toFixed(2)}mm` : prints.length > 1 ? '-no-pause' : '';
    const tagName = pause + (pr.beds.length > 1 ? `-bed-${i + 1}-of-${pr.beds.length}` : '');
    const r = await saveBlob(write3mf(pr.beds[i], `SwitchForge ${base}${tagName}`).blob, `switchforge-${base}${tagName}.3mf`);
    $('status').textContent = r.message;
  }
};

// ---------- start
renderGangs();
current = snap();
applyTheme();
$('busy').hidden = false;
Promise.all([loadManifold(), loadFonts()])
  .then(([w]) => {
    wasm = w;
    $('busy').hidden = true;
    rebuild();
  })
  .catch((e) => {
    $('busy-text').textContent = 'Something did not load: ' + (e instanceof Error ? e.message : String(e));
  });
