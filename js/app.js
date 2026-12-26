/**
 * SwitchForge page: the choices on the left and right, the preview in the middle,
 * and Save 3MF. All geometry comes from model.js.
 */
import { loadManifold } from '../../mesh-kit/v0.7.1/src/csg.js';
import { saveBlob } from '../../mesh-kit/v0.7.1/src/save-file.js';
import { FONTS, loadFonts } from './label.js';
import { ICON_GROUPS, getIcon, isBuiltIn, loadAllIcons, allLoaded, searchIcons, iconTokens } from './icons.js';
import { DEFAULT_SETTINGS, newGang, defaultLockSet, buildAll, BED, LABEL_PICKS } from './model.js';
import { layoutOnBed, write3mf } from './export3mf.js';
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
  viewer = { colors: {}, applyTheme() {}, show() {}, setMode() {}, frame() {}, setOpen() {}, setShowSwitches() {} };
}

// ---------- sliders bound to settings
/** @type {[string, string, string, (v: number) => string][]} id, settings path, output id, format */
const SLIDERS = [
  ['letter', 'letter', 'o-letter', (v) => `${v} mm`],
  ['depth', 'depth', 'o-depth', (v) => `${v.toFixed(1)} mm`],
  ['iconw', 'iconWeight', 'o-iconw', (v) => v.toFixed(1)],
  ['thicken', 'thicken', 'o-thicken', (v) => (v ? `${v.toFixed(2)} mm` : 'off')],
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
// letter height: Max, and moving the slider leaves Max
{
  const el = /** @type {HTMLInputElement} */ ($('letter'));
  const maxBtn = /** @type {HTMLButtonElement} */ ($('letter-max'));
  const reset = /** @type {HTMLButtonElement} */ ($('o-letter').nextElementSibling);
  const sync = () => {
    maxBtn.setAttribute('aria-pressed', String(S.letterMax));
    reset.hidden = S.letter === DEFAULT_SETTINGS.letter && !S.letterMax;
    if (S.letterMax) $('o-letter').textContent = 'Max';
  };
  syncers.push(sync);
  el.addEventListener('input', () => { S.letterMax = false; sync(); });
  reset.addEventListener('click', () => { S.letterMax = false; sync(); });
  maxBtn.onclick = () => { S.letterMax = !S.letterMax; if (!S.letterMax) $('o-letter').textContent = `${S.letter} mm`; sync(); schedule(); };
  sync();
}
// alignment: a 3 by 3 grid, like a spreadsheet's
{
  const grid = $('align');
  const H = /** @type {const} */ (['left', 'center', 'right']), V = /** @type {const} */ (['top', 'middle', 'bottom']);
  /** @type {HTMLButtonElement[]} */
  const cells = [];
  for (const v of V) for (const h of H) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `acell a-${h} a-${v}`;
    b.title = `${v === 'middle' ? 'Middle' : v[0].toUpperCase() + v.slice(1)} ${h}`;
    b.setAttribute('aria-label', b.title);
    b.append(document.createElement('i'));
    b.onclick = () => { S.alignH = h; S.alignV = v; sync(); schedule(); };
    b.dataset.h = h; b.dataset.v = v;
    cells.push(b);
    grid.append(b);
  }
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'freset';
  reset.textContent = '↺';
  reset.title = 'Back to the default';
  reset.setAttribute('aria-label', 'Alignment: back to the default');
  reset.onclick = () => { S.alignH = DEFAULT_SETTINGS.alignH; S.alignV = DEFAULT_SETTINGS.alignV; sync(); schedule(); };
  grid.after(reset);
  const sync = () => {
    for (const b of cells) b.setAttribute('aria-pressed', String(b.dataset.h === S.alignH && b.dataset.v === S.alignV));
    reset.hidden = S.alignH === DEFAULT_SETTINGS.alignH && S.alignV === DEFAULT_SETTINGS.alignV;
  };
  syncers.push(sync);
  sync();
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
const fontSel = /** @type {HTMLSelectElement} */ ($('font'));
for (const f of FONTS) fontSel.add(new Option(f.name, f.id));
bindStatic('font', 'font');
bindStatic('label-mode', 'labelMode');
bindStatic('plate-size', 'plateSize');
bindStatic('print-plate', 'printPlate', () => renderGangs());
const gangSel = /** @type {HTMLSelectElement} */ ($('gangs'));
syncers.push(() => { gangSel.value = String(S.gangs.length); });
gangSel.value = String(S.gangs.length);
gangSel.onchange = () => {
  const n = Number(gangSel.value);
  while (S.gangs.length < n) {
    const g = newGang('toggle');
    const same = S.gangs.find((h) => h.kind === 'toggle');
    if (same) { g.lockSet = { ...same.lockSet }; g.hinge = same.hinge; g.cover = same.cover; }
    S.gangs.push(g);
  }
  S.gangs.length = n;
  renderGangs();
  schedule();
};

// ---------- undo and redo
/** @type {string[]} */
const past = [];
/** @type {string[]} */
const future = [];
const snap = () => JSON.stringify({ S, unlinked: [...unlinked] });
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
  Object.assign(S, o.S);
  unlinked.clear();
  for (const k of o.unlinked) unlinked.add(k);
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
/** @param {string} text */
function note(text) {
  const p = document.createElement('p');
  p.className = 'small mk-muted';
  p.textContent = text;
  return p;
}

// ---------- gang settings that can be reset, and kept the same across gangs
/** Settings (by key) that are allowed to differ between gangs; everything else is kept the same. */
const unlinked = new Set();
const LOCK_KINDS = ['toggle', 'decora'];
/**
 * @typedef {object} FieldSpec
 * @property {'lock'|'gang'} where lock: in g.lockSet; gang: on the gang itself
 * @property {string} key
 * @property {boolean} sameKind keep it the same only among gangs of the same kind
 */
/** @param {import('./model.js').GangChoice} g @param {FieldSpec} f */
const fieldGet = (g, f) => (f.where === 'lock' ? /** @type {any} */ (g.lockSet)[f.key] : /** @type {any} */ (g)[f.key]);
/** @param {import('./model.js').GangChoice} g @param {FieldSpec} f @param {any} v */
const fieldSet = (g, f, v) => { if (f.where === 'lock') /** @type {any} */ (g.lockSet)[f.key] = v; else /** @type {any} */ (g)[f.key] = v; };
/** @param {import('./model.js').GangChoice} g @param {FieldSpec} f */
const fieldDefault = (g, f) => (f.where === 'lock' ? /** @type {any} */ (defaultLockSet(g.kind))[f.key] : /** @type {any} */ (newGang(g.kind))[f.key]);
/** The other gangs that share this setting with g. @param {import('./model.js').GangChoice} g @param {FieldSpec} f */
function peers(g, f) {
  const lockish = (/** @type {import('./model.js').GangChoice} */ h) => LOCK_KINDS.includes(h.kind) && h.lock;
  return S.gangs.filter((h) => h !== g && (f.sameKind || !lockish(g) ? h.kind === g.kind && (!lockish(g) || lockish(h)) : lockish(h)));
}
const linkKey = (/** @type {FieldSpec} */ f, /** @type {string} */ kind) => `${f.where}.${f.key}${f.sameKind ? '.' + kind : ''}`;
/** Set a gang setting, and the same on its peers while the setting is kept the same. */
function applyField(/** @type {import('./model.js').GangChoice} */ g, /** @type {FieldSpec} */ f, /** @type {any} */ v) {
  fieldSet(g, f, v);
  if (!unlinked.has(linkKey(f, g.kind))) for (const h of peers(g, f)) fieldSet(h, f, v);
}
/**
 * The top line of a setting: its name, its value, a button back to the default, and (with other gangs that have
 * it) a box to keep it the same on all of them.
 * @param {import('./model.js').GangChoice} g @param {FieldSpec} f @param {string} label @param {() => void} redraw
 */
function fieldHead(g, f, label, redraw) {
  const head = document.createElement('span');
  head.className = 'fhead';
  const name = document.createElement('span');
  name.textContent = label;
  head.append(name);
  const out = document.createElement('output');
  head.append(out);
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'freset';
  reset.textContent = '↺';
  reset.title = 'Back to the default';
  reset.setAttribute('aria-label', `${label}: back to the default`);
  reset.hidden = fieldGet(g, f) === fieldDefault(g, f);
  reset.onclick = (ev) => { ev.preventDefault(); applyField(g, f, fieldDefault(g, f)); redraw(); schedule(); };
  head.append(reset);
  if (peers(g, f).length) {
    const lk = document.createElement('label');
    lk.className = 'flink';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !unlinked.has(linkKey(f, g.kind));
    cb.onchange = () => {
      if (cb.checked) { unlinked.delete(linkKey(f, g.kind)); applyField(g, f, fieldGet(g, f)); } else unlinked.add(linkKey(f, g.kind));
      renderGangs();
      schedule();
    };
    lk.title = f.sameKind ? `Keep this the same on every ${g.kind === 'decora' ? 'Decora' : g.kind} gang` : 'Keep this the same on every gang';
    lk.append(cb, ' Same on all');
    head.append(lk);
  }
  return { head, out, reset };
}
/** A choice that can be reset and kept the same across gangs. */
function gangSelect(/** @type {import('./model.js').GangChoice} */ g, /** @type {FieldSpec} */ f, /** @type {string} */ label, /** @type {[string, string][]} */ opts) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const { head, out } = fieldHead(g, f, label, renderGangs);
  out.remove();
  const sel = document.createElement('select');
  sel.className = 'mk-input';
  sel.setAttribute('aria-label', label);
  for (const [v, t] of opts) sel.add(new Option(t, v));
  sel.value = String(fieldGet(g, f));
  sel.onchange = () => { const raw = sel.value; applyField(g, f, typeof fieldDefault(g, f) === 'number' ? Number(raw) : raw); renderGangs(); schedule(); };
  wrap.append(head, sel);
  return wrap;
}
/** A slider that can be reset and kept the same across gangs; it updates as it moves without redrawing the card. */
function gangSlider(/** @type {import('./model.js').GangChoice} */ g, /** @type {FieldSpec} */ f, /** @type {string} */ label, /** @type {number} */ min, /** @type {number} */ max, /** @type {number} */ step, /** @type {(v: number) => string} */ fmt) {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const { head, out, reset } = fieldHead(g, f, label, renderGangs);
  out.textContent = fmt(fieldGet(g, f));
  const el = document.createElement('input');
  el.type = 'range';
  el.setAttribute('aria-label', label);
  el.min = String(min); el.max = String(max); el.step = String(step); el.value = String(fieldGet(g, f));
  el.addEventListener('input', () => {
    const v = Number(el.value);
    out.textContent = fmt(v);
    applyField(g, f, v);
    reset.hidden = v === fieldDefault(g, f);
    schedule();
  });
  el.addEventListener('change', () => { if (S.gangs.length > 1) renderGangs(); });
  wrap.append(head, el);
  return wrap;
}
const L_ = (/** @type {string} */ key, sameKind = true) => /** @type {FieldSpec} */ ({ where: 'lock', key, sameKind });
const G_ = (/** @type {string} */ key, sameKind = true) => /** @type {FieldSpec} */ ({ where: 'gang', key, sameKind });

/** Which gangs have their lock settings unfolded, so they stay open when the card redraws. */
const openSizes = new Set();
/** A gang's lock sizes, latch, hinge and strap, folded away. @param {import('./model.js').GangChoice} g */
function lockSizes(g) {
  const L = g.lockSet;
  const mm = (/** @type {number} */ v) => `${v} mm`;
  const mm2 = (/** @type {number} */ v) => `${v.toFixed(2)} mm`;
  const d = document.createElement('details');
  d.className = 'sub';
  const gi = S.gangs.indexOf(g);
  d.open = openSizes.has(gi);
  d.ontoggle = () => { if (d.open) openSizes.add(gi); else openSizes.delete(gi); };
  const sum = document.createElement('summary');
  sum.textContent = 'Lock sizes, latch, hinge and strap';
  d.append(sum);
  const lid = g.kind === 'decora' || g.cover === 'full';
  if (g.kind === 'toggle') {
    if (g.cover === 'full') {
      d.append(gangSlider(g, L_('fullHeight'), 'Lid height above the plate', 7, 24, 0.5, mm));
      d.append(note('Set it a little more than the toggle’s tip sticks out, so the lid covers the toggle without touching it.'));
    } else {
      d.append(gangSlider(g, L_('armHeight'), 'Arm height above the plate', 3.5, 14, 0.5, mm));
      d.append(note('The arm sits lower than the lever’s tip and bears on the lever, so it can’t swing past. If the arm won’t close over the lever, make it narrower or raise it a little.'));
      d.append(gangSlider(g, L_('armW'), 'Arm width', 6, 20, 0.5, mm));
    }
    d.append(gangSlider(g, L_('windowW'), 'Window width', 12, 24, 0.5, mm));
    d.append(gangSlider(g, L_('windowH'), 'Window height', 24, 40, 0.5, mm));
  } else {
    d.append(gangSlider(g, L_('armHeight'), 'Lid height above the plate', 4, 14, 0.5, mm));
    d.append(note('Measure how far the raised end of the rocker sticks out from the plate, and set this 1 to 2 mm more.'));
    if (g.cover !== 'full') d.append(gangSlider(g, L_('coverFrac'), 'Half lid covers', 0.25, 0.6, 0.05, (v) => `${Math.round(v * 100)}% of the rocker`));
  }
  d.append(gangSlider(g, L_('reach', false), 'Finger tab', 0, 16, 1, mm));
  d.append(gangSelect(g, L_('latchStyle', false), 'Latch', [['slim', 'Slim snap: pegs on the tab into posts'], ['hook', 'Snap hook on the tab']]));
  d.append(gangSlider(g, L_('latch', false), 'Latch grip', 0, 0.9, 0.1, (v) => (v ? `${v.toFixed(1)} mm` : 'off')));
  d.append(note(L.latchStyle === 'slim'
    ? `How far the pegs stand out from the ${lid ? 'lid' : 'arm'}'s sides (the slim snap uses up to 0.35 mm). 0 leaves the latch off.`
    : 'How far the hook reaches under its nub. More holds tighter; 0 leaves the latch off.'));
  d.append(gangSelect(g, L_('hingePin', false), 'Hinge pin', [['printed', 'Printed pins that snap in once'], ['filament', 'A piece of 1.75 mm filament']]));
  if (L.hingePin === 'filament') {
    d.append(gangSlider(g, L_('pinBase', false), 'Pin hole, frame', 1.8, 2.2, 0.05, mm2));
    d.append(gangSlider(g, L_('pinArm', false), 'Pin hole, arm', 1.9, 2.3, 0.05, mm2));
  }
  if (!S.printPlate) d.append(gangSlider(g, L_('strapT', false), 'Strap thickness', 2, 4, 0.2, (v) => `${v.toFixed(1)} mm`));
  return d;
}

function renderGangs() {
  const list = $('gang-list');
  list.textContent = '';
  S.gangs.forEach((g, i) => {
    const card = document.createElement('div');
    card.className = 'item';
    const head = document.createElement('div');
    head.className = 'item-head';
    head.textContent = `Gang ${i + 1}`;
    card.append(head);
    card.append(selectField('In this gang', [['toggle', 'Toggle switch'], ['decora', 'Decora rocker switch'], ['keystone', 'Keystone ports (network, coax, HDMI)'], ['blank', 'Blank']], g.kind, (v) => {
      const kind = /** @type {'toggle'|'decora'|'blank'|'keystone'} */ (v);
      if (kind !== g.kind && (g.armText === newGang(g.kind).armText)) g.armText = newGang(kind).armText;
      if (kind !== g.kind) {
        // take on the settings other gangs of this kind keep the same, or the defaults
        const same = S.gangs.find((h) => h !== g && h.kind === kind);
        g.lockSet = same ? { ...same.lockSet } : defaultLockSet(kind);
        g.cover = same ? same.cover : newGang(kind).cover;
      }
      g.kind = kind;
      if (kind === 'blank' || kind === 'keystone') g.lock = false;
      else if (!LOCK_KINDS.includes(kind)) g.lock = false;
    }));
    if (g.kind === 'keystone') {
      if (!S.printPlate) {
        card.append(gangSelect(g, G_('ports'), 'Ports on your plate', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4 (two columns)'], ['6', '6 (two columns)']]));
        card.append(gangSelect(g, G_('tags'), 'Tags for your plate', [['joined', 'Top and bottom, joined by bars beside the ports'], ['separate', 'Separate top and bottom tags'], ['none', 'No tags']]));
        if (g.tags !== 'none') {
          card.append(gangSelect(g, G_('tagHold'), 'Held on by', [['ring', 'A ring around each screw head, with tape or glue'], ['screw', 'The plate’s screws, through a hole']]));
          card.append(textField('Top tag', g.tagTop, (v) => { g.tagTop = v; }, 'Internet {house-wifi}', LABEL_PICKS));
          card.append(textField('Bottom tag', g.tagBottom, (v) => { g.tagBottom = v; }, g.tags === 'joined' ? 'Leave empty for a plain bottom tag' : 'Leave empty for no bottom tag'));
        }
        card.append(note('For a label beside each port, tick Print a new wall plate above.'));
      } else {
        card.append(gangSelect(g, G_('ports'), 'Ports', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4 (two columns)'], ['6', '6 (two columns)']]));
        card.append(gangSelect(g, G_('portLabelStyle'), 'Labels', [['beside', 'Beside each port'], ['aboveBelow', 'One above the ports, one below']]));
      }
      if (S.printPlate && g.portLabelStyle === 'aboveBelow') {
        card.append(textField('Label above the ports', g.tagTop, (v) => { g.tagTop = v; }, 'In: Router', LABEL_PICKS));
        card.append(textField('Label below the ports', g.tagBottom, (v) => { g.tagBottom = v; }, 'Out: Office'));
      } else if (S.printPlate) {
        if (g.ports <= 3) card.append(gangSelect(g, G_('portSide'), 'Port labels go', [['right', 'Right of the ports'], ['left', 'Left of the ports']]));
        for (let j = 0; j < g.ports; j++) {
          const where = g.ports > 3 ? ` (${j % 2 ? 'right' : 'left'} column)` : '';
          card.append(textField(`Port ${j + 1} label${where}`, g.portTexts[j] ?? '', (v) => { g.portTexts[j] = v; }, j === 0 ? 'IN' : j === 1 ? 'OUT' : 'TV {tv-minimal}'));
        }
      }
    }
    if (LOCK_KINDS.includes(g.kind)) {
      const lock = document.createElement('label');
      lock.className = 'check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = g.lock;
      cb.onchange = () => { g.lock = cb.checked; renderGangs(); schedule(); };
      lock.append(cb, ' Lock cover');
      card.append(lock);
      if (g.lock) {
        const covers = /** @type {[string, string][]} */ (g.kind === 'decora'
          ? [['bottom', 'Lid over the bottom half'], ['top', 'Lid over the top half'], ['full', 'Lid over the whole rocker']]
          : [['arm', 'An arm across the middle'], ['full', 'A lid over the whole toggle']]);
        if (!covers.some(([v]) => v === g.cover)) g.cover = /** @type {any} */ (covers[0][0]);
        card.append(gangSelect(g, G_('cover'), 'Covers', covers));
        if (g.kind === 'decora' && g.cover !== 'full') card.append(note('Cover the half that sticks out when the switch is set the way you want to keep it. Pressing that half is what would flip it.'));
        card.append(gangSelect(g, G_('hinge', false), 'Hinge', [['right', 'Hinge on the right'], ['left', 'Hinge on the left']]));
        const bar = g.kind === 'decora' || g.cover === 'full' ? 'lid' : 'arm';
        if (S.printPlate) {
          card.append(gangSelect(g, G_('labelOn', false), 'Label goes', [['lock', `On the lock’s ${bar}`], ['plate', 'On the plate']]));
          card.append(textField('Label', g.armText, (v) => { g.armText = v; }, 'Ring {cctv}', LABEL_PICKS));
          if (g.labelOn === 'plate') card.append(gangSelect(g, G_('platePos', false), 'Plate label goes', [['below', 'Below the switch'], ['above', 'Above the switch']]));
        } else {
          card.append(textField(`Label on the ${bar}`, g.armText, (v) => { g.armText = v; }, 'Ring {cctv}', LABEL_PICKS));
        }
        if (g.kind === 'toggle' && !S.printPlate) {
          card.append(gangSelect(g, G_('panel'), 'Label panel on the strap', [['none', 'None'], ['below', 'Below the switch'], ['above', 'Above the switch'], ['both', 'Above and below']]));
          if (g.panel !== 'none') card.append(textField('Panel label', g.panelText, (v) => { g.panelText = v; }, 'Same as the arm', LABEL_PICKS));
        }
        card.append(lockSizes(g));
      }
    }
    if (S.printPlate && !(g.lock && LOCK_KINDS.includes(g.kind)) && !(g.kind === 'keystone' && g.portLabelStyle === 'aboveBelow')) {
      card.append(textField(g.kind === 'keystone' ? 'Label for the whole gang' : 'Label on the printed plate', g.plateText, (v) => { g.plateText = v; }, g.kind === 'blank' ? 'Porch {lightbulb}' : g.kind === 'keystone' ? 'Office {network}' : '', LABEL_PICKS));
      if (g.kind !== 'blank') card.append(gangSelect(g, G_('platePos', false), 'Plate label goes', [['below', 'Below the switch'], ['above', 'Above the switch']]));
    }
    list.append(card);
  });
  $('plate-settings').hidden = !S.printPlate;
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
const swBtn = $('v-switches');
swBtn.onclick = () => {
  const on = swBtn.getAttribute('aria-pressed') !== 'true';
  swBtn.setAttribute('aria-pressed', String(on));
  viewer.setShowSwitches(on);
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
  // the letter height can go as tall as the roomiest label spot in use, no taller
  const letterEl = /** @type {HTMLInputElement} */ ($('letter'));
  const maxH = Math.max(3, Math.floor((last.labelRoom ?? 16) * 2) / 2);
  letterEl.max = String(maxH);
  // a setting taller than that is kept (it comes back if the label moves somewhere roomier) but shows as the top
  letterEl.value = String(S.letterMax ? maxH : Math.min(S.letter, maxH));
  $('o-letter').textContent = S.letterMax ? `Max (${maxH} mm)` : `${Math.min(S.letter, maxH)} mm`;
  showLast();
  const res = $('result');
  res.textContent = '';
  for (const i of last.info) {
    const li = document.createElement('li');
    li.className = i.kind;
    li.textContent = i.text;
    res.append(li);
  }
  /** @type {HTMLButtonElement} */ ($('btn-export')).disabled = !last.out.length;
  $('status').textContent = `Built in ${Math.round(performance.now() - t0)} ms`;
}

function showLast() {
  if (!last) return;
  const laid = layoutOnBed(last.out, { bedX: BED.x, bedY: BED.y });
  viewer.show({
    plateW: last.plateW,
    plateH: last.plateH,
    depth: last.depth,
    switches: last.switches,
    parts: last.parts,
    stockPlate: last.stockPlate,
    bed: { parts: laid.parts, x: BED.x, y: BED.y },
  });
}

$('btn-export').onclick = async () => {
  if (!last || !last.out.length) return;
  const base = S.gangs.map((g) => (g.kind === 'decora' ? 'decora' : g.kind)).join('-');
  const laid = layoutOnBed(last.out, { bedX: BED.x, bedY: BED.y });
  if (laid.fits) {
    const r = await saveBlob(write3mf(laid.parts, 'SwitchForge ' + base).blob, `switchforge-${base}.3mf`);
    $('status').textContent = r.message;
    return;
  }
  // too much for one bed: the plate on its own, the locks together
  const plate = last.out.filter((p) => /wall plate/.test(p.name));
  const locks = last.out.filter((p) => !/wall plate/.test(p.name));
  for (const [list, name] of /** @type {[typeof last.out, string][]} */ ([[plate, 'plate'], [locks, 'locks']])) {
    if (!list.length) continue;
    const l = layoutOnBed(list, { bedX: BED.x, bedY: BED.y });
    const r = await saveBlob(write3mf(l.parts, `SwitchForge ${base} ${name}`).blob, `switchforge-${base}-${name}.3mf`);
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
