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
  ['pin-base', 'pinBase', 'o-pin-base', (v) => `${v.toFixed(2)} mm`],
  ['pin-arm', 'pinArm', 'o-pin-arm', (v) => `${v.toFixed(2)} mm`],
  ['strap', 'strapT', 'o-strap', (v) => `${v.toFixed(1)} mm`],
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
for (const [id, path, outId, fmt] of SLIDERS) {
  const el = /** @type {HTMLInputElement} */ ($(id));
  el.value = String(getPath(path));
  $(outId).textContent = fmt(Number(el.value));
  el.addEventListener('input', () => {
    setPath(path, Number(el.value));
    $(outId).textContent = fmt(Number(el.value));
    schedule();
  });
}
const fontSel = /** @type {HTMLSelectElement} */ ($('font'));
for (const f of FONTS) fontSel.add(new Option(f.name, f.id));
fontSel.value = S.font;
fontSel.onchange = () => { S.font = fontSel.value; schedule(); };
const pinSel = /** @type {HTMLSelectElement} */ ($('hinge-pin'));
pinSel.value = S.hingePin;
$('pin-holes').hidden = S.hingePin === 'printed';
pinSel.onchange = () => { S.hingePin = /** @type {any} */ (pinSel.value); $('pin-holes').hidden = S.hingePin === 'printed'; schedule(); };
const modeSel = /** @type {HTMLSelectElement} */ ($('label-mode'));
modeSel.value = S.labelMode;
modeSel.onchange = () => { S.labelMode = /** @type {any} */ (modeSel.value); schedule(); };
const gangSel = /** @type {HTMLSelectElement} */ ($('gangs'));
gangSel.value = String(S.gangs.length);
gangSel.onchange = () => {
  const n = Number(gangSel.value);
  while (S.gangs.length < n) S.gangs.push(newGang('toggle'));
  S.gangs.length = n;
  renderGangs();
  schedule();
};
const sizeSel = /** @type {HTMLSelectElement} */ ($('plate-size'));
sizeSel.value = S.plateSize;
sizeSel.onchange = () => { S.plateSize = /** @type {any} */ (sizeSel.value); schedule(); };
const printPlate = /** @type {HTMLInputElement} */ ($('print-plate'));
printPlate.checked = S.printPlate;
printPlate.onchange = () => { S.printPlate = printPlate.checked; renderGangs(); schedule(); };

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

/**
 * A slider that updates the model as it moves, without redrawing the card.
 * @param {string} label @param {number} min @param {number} max @param {number} step @param {number} value
 * @param {(v: number) => string} fmt @param {(v: number) => void} set
 */
function sliderField(label, min, max, step, value, fmt, set) {
  const wrap = document.createElement('label');
  const out = document.createElement('output');
  out.textContent = fmt(value);
  const el = document.createElement('input');
  el.type = 'range';
  el.min = String(min); el.max = String(max); el.step = String(step); el.value = String(value);
  el.addEventListener('input', () => { const v = Number(el.value); out.textContent = fmt(v); set(v); schedule(); });
  wrap.append(label + ' ', out, el);
  return wrap;
}
/** @param {string} text */
function note(text) {
  const p = document.createElement('p');
  p.className = 'small mk-muted';
  p.textContent = text;
  return p;
}

/** Which switches have Lock sizes and latch unfolded, so it stays open when the card redraws. */
const openSizes = new Set();
/** A switch's lock sizes and latch, folded away. @param {import('./model.js').GangChoice} g */
function lockSizes(g) {
  const L = g.lockSet;
  const mm = (/** @type {number} */ v) => `${v} mm`;
  const d = document.createElement('details');
  d.className = 'sub';
  d.open = openSizes.has(g);
  d.ontoggle = () => { if (d.open) openSizes.add(g); else openSizes.delete(g); };
  const sum = document.createElement('summary');
  sum.textContent = 'Lock sizes and latch';
  d.append(sum);
  const lid = g.kind === 'decora' || g.cover === 'full';
  if (g.kind === 'toggle') {
    if (g.cover === 'full') {
      d.append(sliderField('Lid height above the plate', 7, 24, 0.5, L.fullHeight, mm, (v) => { L.fullHeight = v; }));
      d.append(note('Set it a little more than the toggle’s tip sticks out, so the lid covers the toggle without touching it.'));
    } else {
      d.append(sliderField('Arm height above the plate', 3.5, 14, 0.5, L.armHeight, mm, (v) => { L.armHeight = v; }));
      d.append(note('The arm sits lower than the lever’s tip and bears on the lever, so it can’t swing past. If the arm won’t close over the lever, make it narrower or raise it a little.'));
      d.append(sliderField('Arm width', 6, 20, 0.5, L.armW, mm, (v) => { L.armW = v; }));
    }
    d.append(sliderField('Window width', 12, 24, 0.5, L.windowW, mm, (v) => { L.windowW = v; }));
    d.append(sliderField('Window height', 24, 40, 0.5, L.windowH, mm, (v) => { L.windowH = v; }));
  } else {
    d.append(sliderField('Lid height above the plate', 4, 14, 0.5, L.armHeight, mm, (v) => { L.armHeight = v; }));
    d.append(note('Measure how far the raised end of the rocker sticks out from the plate, and set this 1 to 2 mm more.'));
    if (g.cover !== 'full') d.append(sliderField('Half lid covers', 0.25, 0.6, 0.05, L.coverFrac, (v) => `${Math.round(v * 100)}% of the rocker`, (v) => { L.coverFrac = v; }));
  }
  d.append(sliderField('Finger tab', 0, 16, 1, L.reach, mm, (v) => { L.reach = v; }));
  d.append(selectField('Latch', [['hook', 'Snap hook on the tab'], ['slim', 'Slim snap: pegs on the tab into posts']], L.latchStyle, (v) => { L.latchStyle = /** @type {any} */ (v); }));
  d.append(sliderField('Latch grip', 0, 0.9, 0.1, L.latch, (v) => (v ? `${v.toFixed(1)} mm` : 'off'), (v) => { L.latch = v; }));
  d.append(note(L.latchStyle === 'slim'
    ? `How far the pegs stand out from the ${lid ? 'lid' : 'arm'}'s sides (the slim snap uses up to 0.35 mm). 0 leaves the latch off.`
    : 'How far the hook reaches under its nub. More holds tighter; 0 leaves the latch off.'));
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
    head.textContent = S.gangs.length > 1 ? `Gang ${i + 1}` : 'The switch';
    card.append(head);
    card.append(selectField('Switch', [['toggle', 'Toggle'], ['decora', 'Decora rocker'], ['keystone', 'Keystone ports (network, coax, HDMI)'], ['blank', 'Blank (no switch)']], g.kind, (v) => {
      const kind = /** @type {'toggle'|'decora'|'blank'|'keystone'} */ (v);
      if (kind !== g.kind && (g.armText === newGang(g.kind).armText)) g.armText = newGang(kind).armText;
      if (kind !== g.kind) g.lockSet = defaultLockSet(kind);
      g.kind = kind;
      if (kind === 'blank' || kind === 'keystone') g.lock = false;
      if (kind === 'toggle' && g.hinge === 'top') g.hinge = 'left';
    }));
    if (g.kind === 'keystone') {
      if (!S.printPlate) {
        card.append(selectField('Ports on your plate', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4 (two columns)'], ['6', '6 (two columns)']], String(g.ports), (v) => { g.ports = Number(v); }));
        card.append(selectField('Tags for your plate', [['joined', 'Top and bottom, joined by bars beside the ports'], ['separate', 'Separate top and bottom tags'], ['none', 'No tags']], g.tags, (v) => { g.tags = /** @type {any} */ (v); }));
        if (g.tags !== 'none') {
          card.append(selectField('Held on by', [['ring', 'A ring around each screw head, with tape or glue'], ['screw', 'The plate’s screws, through a hole']], g.tagHold, (v) => { g.tagHold = /** @type {any} */ (v); }));
          card.append(textField('Top tag', g.tagTop, (v) => { g.tagTop = v; }, 'Internet {house-wifi}', LABEL_PICKS));
          card.append(textField('Bottom tag', g.tagBottom, (v) => { g.tagBottom = v; }, g.tags === 'joined' ? 'Leave empty for a plain bottom tag' : 'Leave empty for no bottom tag'));
        }
        const p = document.createElement('p');
        p.className = 'small mk-muted';
        p.textContent = 'For a label beside each port, tick Print a new wall plate above.';
        card.append(p);
      } else {
        card.append(selectField('Ports', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4 (two columns)'], ['6', '6 (two columns)']], String(g.ports), (v) => { g.ports = Number(v); }));
        card.append(selectField('Labels', [['beside', 'Beside each port'], ['aboveBelow', 'One above the ports, one below']], g.portLabelStyle, (v) => { g.portLabelStyle = /** @type {any} */ (v); }));
      }
      if (S.printPlate && g.portLabelStyle === 'aboveBelow') {
        card.append(textField('Label above the ports', g.tagTop, (v) => { g.tagTop = v; }, 'In: Router', LABEL_PICKS));
        card.append(textField('Label below the ports', g.tagBottom, (v) => { g.tagBottom = v; }, 'Out: Office'));
      } else if (S.printPlate) {
        if (g.ports <= 3) card.append(selectField('Port labels go', [['right', 'Right of the ports'], ['left', 'Left of the ports']], g.portSide, (v) => { g.portSide = /** @type {any} */ (v); }));
        for (let j = 0; j < g.ports; j++) {
          const where = g.ports > 3 ? ` (${j % 2 ? 'right' : 'left'} column)` : '';
          card.append(textField(`Port ${j + 1} label${where}`, g.portTexts[j] ?? '', (v) => { g.portTexts[j] = v; }, j === 0 ? 'IN' : j === 1 ? 'OUT' : 'TV {tv-minimal}'));
        }
      }
    }
    if (g.kind === 'toggle' || g.kind === 'decora') {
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
        card.append(selectField('Covers', covers, g.cover, (v) => { g.cover = /** @type {any} */ (v); }));
        if (g.kind === 'decora' && g.cover !== 'full') {
          const p = document.createElement('p');
          p.className = 'small mk-muted';
          p.textContent = 'Cover the half that sticks out when the switch is set the way you want to keep it. Pressing that half is what would flip it.';
          card.append(p);
        }
        card.append(selectField('Hinge', [['right', 'Hinge on the right'], ['left', 'Hinge on the left']], g.hinge, (v) => { g.hinge = /** @type {any} */ (v); }));
        const bar = g.kind === 'decora' || g.cover === 'full' ? 'lid' : 'arm';
        if (S.printPlate) {
          card.append(selectField('Label goes', [['lock', `On the lock’s ${bar}`], ['plate', 'On the plate']], g.labelOn, (v) => { g.labelOn = /** @type {any} */ (v); }));
          card.append(textField('Label', g.armText, (v) => { g.armText = v; }, 'Ring {cctv}', LABEL_PICKS));
          if (g.labelOn === 'plate') card.append(selectField('Plate label goes', [['below', 'Below the switch'], ['above', 'Above the switch']], g.platePos, (v) => { g.platePos = /** @type {any} */ (v); }));
        } else {
          card.append(textField(`Label on the ${bar}`, g.armText, (v) => { g.armText = v; }, 'Ring {cctv}', LABEL_PICKS));
        }
        card.append(lockSizes(g));
        if (g.kind === 'toggle' && !S.printPlate) {
          card.append(selectField('Label panel on the strap', [['none', 'None'], ['below', 'Below the switch'], ['above', 'Above the switch'], ['both', 'Above and below']], g.panel, (v) => { g.panel = /** @type {any} */ (v); }));
          if (g.panel !== 'none') card.append(textField('Panel label', g.panelText, (v) => { g.panelText = v; }, 'Same as the arm', LABEL_PICKS));
        }
      }
    }
    if (S.printPlate && !(g.lock && (g.kind === 'toggle' || g.kind === 'decora')) && !(g.kind === 'keystone' && g.portLabelStyle === 'aboveBelow')) {
      card.append(textField(g.kind === 'keystone' ? 'Label for the whole gang' : 'Label on the printed plate', g.plateText, (v) => { g.plateText = v; }, g.kind === 'blank' ? 'Porch {lightbulb}' : g.kind === 'keystone' ? 'Office {network}' : '', LABEL_PICKS));
      if (g.kind !== 'blank') card.append(selectField('Plate label goes', [['below', 'Below the switch'], ['above', 'Above the switch']], g.platePos, (v) => { g.platePos = /** @type {any} */ (v); }));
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
  letterEl.value = String(Math.min(S.letter, maxH));
  $('o-letter').textContent = `${Math.min(S.letter, maxH)} mm`;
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
