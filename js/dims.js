/**
 * Standard US wall plate and switch sizes (NEMA WD 6), in millimeters.
 * Wall coordinates everywhere: X to the right, Y up, Z out of the wall, with
 * the middle of the first gang's switch at X = 0, Y = 0.
 */
export const IN = 25.4;

/** Distance between the centers of two gangs on a multi-gang plate (1-13/16 in). */
export const GANG = 1.8125 * IN;

/** Wall plate outlines for one gang; each extra gang adds GANG to the width. */
export const PLATE_SIZES = {
  standard: { name: 'Standard', w: 2.75 * IN, h: 4.5 * IN },
  midway: { name: 'Midway (oversize)', w: 3.13 * IN, h: 4.88 * IN },
  jumbo: { name: 'Jumbo', w: 3.5 * IN, h: 5.5 * IN },
};

/** Switch types: plate screw spacing and the plate's opening. */
export const SWITCHES = {
  toggle: {
    name: 'Toggle',
    screwGap: 2.375 * IN, // 60.33 mm between the two plate screws
    opening: { w: 0.406 * IN, h: 0.938 * IN }, // 10.3 x 23.8
  },
  decora: {
    name: 'Decora rocker',
    screwGap: 3.8125 * IN, // 96.84 mm
    opening: { w: 1.312 * IN, h: 2.625 * IN }, // 33.3 x 66.7
  },
  blank: {
    name: 'Blank',
    screwGap: 3.28125 * IN, // box mount, 83.3 mm, into the box's own screw ears
    opening: null,
  },
  keystone: {
    name: 'Keystone',
    screwGap: 3.28125 * IN, // box mount, like data and phone plates
    opening: null,
  },
  dcombo: {
    name: 'Decora switch and outlet combo',
    screwGap: 3.8125 * IN, // a Decora-size device: a small rocker on top and an outlet under it, in a Decora opening
    opening: { w: 33.3, h: 66.7 },
  },
  duplex: {
    name: 'Duplex outlet',
    screwGap: 0, // one screw, in the middle between the two outlets
    opening: { w: 34, h: 67.5 },
  },
  single: {
    name: 'Single outlet',
    screwGap: 2.375 * IN, // like a toggle: screws above and below
    opening: { w: 35.7, h: 35.7 },
  },
  combo: {
    name: 'Switch and outlet combo',
    screwGap: 0, // a duplex-style device: fits a duplex plate, with one screw in the middle
    opening: { w: 34, h: 67.5 },
  },
};

/** Kinds that are outlets (no lock cover); combo is a switch and an outlet on one duplex-style device. */
export const OUTLET_KINDS = ['duplex', 'single', 'combo'];

/**
 * Receptacle openings for a gang, as round holes with flats: centers in Y, diameter, and the distance between the
 * flats (or 0 for none). Duplex (and duplex-style combo devices): two 34 mm holes with flats 28.6 mm apart, 38.9 mm
 * between centers (1.531 in). Single receptacle: one 1.406 in (35.7 mm) round hole.
 * @param {string} kind @returns {{ ys: number[], d: number, flats: number } | null}
 */
export function receptacleHoles(kind) {
  if (kind === 'duplex' || kind === 'combo') return { ys: [19.45, -19.45], d: 34, flats: 28.6 };
  if (kind === 'single') return { ys: [0], d: 35.7, flats: 0 };
  return null;
}

/** The plate screws' Y positions for a gang. @param {string} kind */
export function screwYs(kind) {
  const g = /** @type {any} */ (SWITCHES)[kind].screwGap;
  return g ? [-g / 2, g / 2] : [0];
}

/** Keystone jack cutout, the same for every keystone module and mount (14.9 x 19.2 mm). */
export const KEYSTONE = { w: 14.9, h: 19.2, pitchX: 19.2, pitchY: 24 };

/**
 * Where the ports sit in a keystone gang, around the gang's center.
 * 1 to 3 ports stand in one column; 4 and 6 in two columns.
 * @param {number} n @returns {{ x: number, y: number, col: -1 | 0 | 1 }[]}
 */
export function keystonePorts(n) {
  const rows = (/** @type {number} */ k) => (k === 1 ? [0] : k === 2 ? [KEYSTONE.pitchY / 2, -KEYSTONE.pitchY / 2] : [KEYSTONE.pitchY, 0, -KEYSTONE.pitchY]);
  if (n <= 3) return rows(n).map((y) => ({ x: 0, y, col: 0 }));
  const r = rows(n / 2);
  /** @type {{ x: number, y: number, col: -1 | 0 | 1 }[]} */
  const out = [];
  for (const y of r) out.push({ x: -KEYSTONE.pitchX / 2, y, col: -1 }, { x: KEYSTONE.pitchX / 2, y, col: 1 });
  return out;
}

/** Wall plate screw: #6-32 oval head. */
export const SCREW = { hole: 3.6, head: 7.0 };

/** How far a stock wall plate's face stands off the wall, for the preview. */
export const STOCK_PLATE_DEPTH = 5.5;

/** @param {number} n gangs @param {keyof typeof PLATE_SIZES} size */
export function plateSize(n, size) {
  const s = PLATE_SIZES[size] ?? PLATE_SIZES.standard;
  return { w: s.w + (n - 1) * GANG, h: s.h };
}

/** X of each gang's center, with the plate centered on X = 0. @param {number} n */
export function gangCenters(n) {
  return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * GANG);
}
