// The Vande Bharat Express (Train 18): a semi-high-speed electric multiple unit in the white and navy
// livery. Two driving trailer cars with the long aerodynamic nose, one at each end of the train, and
// flush-sided chair cars between them. Everything is generated here; the coach windows keep the exact
// openings of COACH in consist.js, so the furnished saloon, its glass and the window light still line up.
//
// Local frame as consist.js: origin on the rail head at mid length, +z forward, +x the sun side.
import { Part, slab, box, cyl, rodBetween, surface, polygon, strip, roundedRect, Bucket, sphere, torus } from './geo.js';
import { PAINT, look, paintBucket, lampBucket } from './livery.js';
import { COACH, VEHICLE_SPECS } from './consist.js';
import { OHE } from '../world/config.js';
import { windowOutline } from './coach.js';

const HALF = 1.4;
const smooth = (t) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------------------------------------
// The driving car. ζ is the distance back from the tip of the nose; θ runs round a superellipse
// section from the bottom centre (-π/2) up the side to the roof centre (+π/2).

export const DTC = {
  length: VEHICLE_SPECS.loco.length,
  nose: 5.6,
  bottom: 1.12,
  top: 3.95,
  // the windscreen spans these distances behind the tip
  screen: [1.25, 3.9],
  // the driver's seat, for the cab camera: eye height of a seated man, on the left (+x) side
  eyeZeta: 4.55,
};
const L = DTC.length;
const TIP = L / 2;
const END_Z = L - 0.15;            // the body stops short of the coupling plane, the bellows close the gap
const BAND = [2.02, 3.05];
const STRIPE = [1.42, 1.51];
const SCREEN_THETA = 0.2;          // where the windscreen's lower edge sits on the nose section

/** The nose section at ζ: half width, bottom, top and the superellipse exponent. */
function section(zeta) {
  const N = DTC.nose;
  if (zeta >= N) return { a: HALF, yB: DTC.bottom, yT: DTC.top, n: 6 };
  const s = zeta / N;
  let a = 0.62 + (HALF - 0.62) * (1 - (1 - s) ** 2.2);
  const yT = 1.45 + (DTC.top - 1.45) * (1 - (1 - s) ** 1.6);
  const yB = 0.42 + (DTC.bottom - 0.42) * smooth((zeta - 2.2) / 0.9);
  const n = 2.6 + 3.4 * s ** 1.5;
  let yc = (yT + yB) / 2, b = (yT - yB) / 2;
  // the very tip rounds over into a blunt snout
  const R = 0.55;
  if (zeta < R) {
    const k = Math.sqrt(Math.max(0, 1 - (1 - zeta / R) ** 2));
    a *= k; b *= k;
  }
  return { a, yB: yc - b, yT: yc + b, n };
}

function point(zeta, theta) {
  const { a, yB, yT, n } = section(zeta);
  const yc = (yT + yB) / 2, b = (yT - yB) / 2;
  const c = Math.cos(theta), s = Math.sin(theta);
  const x = a * Math.abs(c) ** (2 / n);
  const y = yc + b * Math.sign(s) * Math.abs(s) ** (2 / n);
  return [x, y, TIP - zeta];
}

/** θ at which the section at ζ reaches height y (clamped to the section). */
function thetaAt(zeta, y) {
  const { yB, yT, n } = section(zeta);
  const yc = (yT + yB) / 2, b = Math.max(1e-6, (yT - yB) / 2);
  const r = Math.max(-1, Math.min(1, (y - yc) / b));
  return Math.asin(Math.sign(r) * Math.abs(r) ** (n / 2));
}

/** The livery lines at ζ, as section angles from the bottom centre to the roof centre. */
function breaks(zeta) {
  const N = DTC.nose;
  const drop = Math.max(0, N - zeta) * 0.16;                 // the band sweeps down toward the tip
  const fade = smooth((zeta - 0.75) / 1.3);                  // and closes up before it gets there
  const mid = (BAND[0] + BAND[1]) / 2 - drop;
  const half = ((BAND[1] - BAND[0]) / 2) * fade;
  const sDrop = Math.max(0, N - zeta) * 0.12;
  const sHalf = ((STRIPE[1] - STRIPE[0]) / 2) * smooth((zeta - 0.5) / 1.0);
  const sMid = (STRIPE[0] + STRIPE[1]) / 2 - sDrop;
  const { yB } = section(zeta);
  const top = zeta >= N ? thetaAt(zeta, 3.45) : lerp(SCREEN_THETA, thetaAt(zeta, 3.45), smooth((zeta - DTC.screen[1]) / (N - DTC.screen[1])));
  const raw = [
    -Math.PI / 2,
    thetaAt(zeta, yB + 0.16),
    thetaAt(zeta, sMid - sHalf),
    thetaAt(zeta, sMid + sHalf),
    thetaAt(zeta, mid - half),
    thetaAt(zeta, mid + half),
    top,
    Math.PI / 2,
  ];
  // keep them in order, with a hair between, and the band never past the windscreen edge
  raw[5] = Math.min(raw[5], top);
  for (let i = 1; i < raw.length; i++) raw[i] = Math.max(raw[i], raw[i - 1] + 1e-4);
  raw[raw.length - 1] = Math.PI / 2;
  for (let i = raw.length - 2; i > 0; i--) raw[i] = Math.min(raw[i], raw[i + 1] - 1e-4);
  return raw;
}
const SEG_DIVS = [3, 3, 1, 3, 4, 4, 12];

/** Outward normal of the skin at (ζ, θ), by finite differences. */
function normalAt(zeta, theta) {
  const e = 1e-3;
  if (zeta < 0.004) return [0, 0, 1];
  const p0 = point(zeta, theta);
  const pz = point(zeta + e, theta);
  const pt = point(zeta, Math.min(Math.PI / 2, theta + e));
  const pt2 = point(zeta, Math.max(-Math.PI / 2, theta - e));
  const du = [pz[0] - p0[0], pz[1] - p0[1], pz[2] - p0[2]];
  const dv = [pt[0] - pt2[0], pt[1] - pt2[1], pt[2] - pt2[2]];
  let n = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]];
  let l = Math.hypot(...n);
  if (l < 1e-12) {
    // on the centre line the θ derivative can vanish: fall back to the section's own outward direction
    const { yB, yT } = section(zeta);
    n = [p0[0], p0[1] - (yT + yB) / 2, 0];
    l = Math.hypot(...n) || 1;
  }
  n = n.map((v) => v / l);
  const { yB, yT } = section(zeta);
  const out = [p0[0], p0[1] - (yT + yB) / 2, zeta < 0.6 ? 0.6 - zeta : 0];
  if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = n.map((v) => -v);
  return n;
}

/** A patch of skin over ζ rows and θ between two break indices, smooth-shaded from the true surface. */
function skin(zetas, seg, { inset = 0, inside = false } = {}) {
  const part = new Part();
  const rows = zetas.length;
  const cols = SEG_DIVS[seg] + 1;
  for (const zeta of zetas) {
    const br = breaks(zeta);
    for (let j = 0; j < cols; j++) {
      const theta = lerp(br[seg], br[seg + 1], j / (cols - 1));
      const p = point(zeta, theta);
      const n = normalAt(zeta, theta);
      const sign = inside ? -1 : 1;
      part.vert(p[0] - n[0] * inset, p[1] - n[1] * inset, p[2] - n[2] * inset, n[0] * sign, n[1] * sign, n[2] * sign, zeta, theta);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = r * cols + j, b = a + 1, c = a + cols + 1, d = a + cols;
      // wind each quad to agree with its normal
      const P = (k) => [part.p[k * 3], part.p[k * 3 + 1], part.p[k * 3 + 2]];
      const [pa, pb, pd] = [P(a), P(b), P(d)];
      const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], v = [pd[0] - pa[0], pd[1] - pa[1], pd[2] - pa[2]];
      const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const nn = [part.n[a * 3] + part.n[c * 3], part.n[a * 3 + 1] + part.n[c * 3 + 1], part.n[a * 3 + 2] + part.n[c * 3 + 2]];
      if (g[0] * nn[0] + g[1] * nn[1] + g[2] * nn[2] >= 0) part.quad(a, b, c, d);
      else part.quad(a, d, c, b);
    }
  }
  return part;
}

const range = (a, b, step) => {
  const out = [];
  const n = Math.max(1, Math.ceil((b - a) / step));
  for (let i = 0; i <= n; i++) out.push(a + ((b - a) * i) / n);
  return out;
};

export function buildDrivingCar(textures) {
  const B = paintBucket();
  const G = paintBucket();                 // the windscreen: its own transparent material
  const I = paintBucket();                 // the cab inside
  const head = lampBucket(), tail = lampBucket(), screens = lampBucket();
  const N = DTC.nose, [w0, w1] = DTC.screen;

  const tipRows = [0, 0.015, 0.05, 0.1, 0.17, 0.26, 0.37, 0.5, 0.65, 0.82, 1.02, w0];
  const zones = [
    { rows: tipRows, top: PAINT.vbWhite },
    { rows: range(w0, w1, 0.22), top: null },                   // windscreen
    { rows: range(w1, N, 0.25), top: PAINT.vbWhite },
    { rows: range(N, N + 0.6, 0.3).concat(range(N + 1.6, END_Z, 1.0)), top: PAINT.vbRoof },
  ];
  const colours = [PAINT.vbSkirt, PAINT.vbWhite, PAINT.vbBlue, PAINT.vbWhite, PAINT.vbNavy, PAINT.vbWhite];
  for (const zone of zones) {
    for (let seg = 0; seg < 7; seg++) {
      const part = skin(zone.rows, seg);
      if (seg < 6) B.pair(part, colours[seg]);
      else if (zone.top) B.pair(part, zone.top);
      else G.pair(part, look(PAINT.glass, {}));
    }
  }

  // ---- the end of the body at the coupling and its bellows
  {
    const br = breaks(END_Z);
    const outline = [];
    for (let k = 0; k <= 40; k++) { const p = point(END_Z, -Math.PI / 2 + (Math.PI * k) / 40); outline.push([p[0], p[1]]); }
    for (let k = 39; k > 0; k--) outline.push([-outline[k][0], outline[k][1]]);
    void br;
    B.add(polygon(outline, [], (x, y) => [x, y, TIP - END_Z], [0, 0, -1]), PAINT.vbSkirt);
    bellows(B, TIP - END_Z, -1, 0.4);
  }

  // ---- underframe: skirts between the bogies, the equipment boxes behind them
  const front = TIP - VEHICLE_SPECS.loco.pivotFront, rear = TIP - VEHICLE_SPECS.loco.pivotRear;
  for (const s of [1, -1]) {
    B.add(slab(s * 1.3, s * 1.335, 0.6, DTC.bottom + 0.02, rear + 1.95, front - 1.95, 0.02), PAINT.vbSkirt);
    B.add(slab(s * 1.3, s * 1.335, 0.6, DTC.bottom + 0.02, -TIP + 0.15, rear - 1.95, 0.02), PAINT.vbSkirt);
  }
  B.add(slab(-1.28, 1.28, 0.62, DTC.bottom + 0.01, rear + 1.9, front - 1.9, 0.03), PAINT.vbSkirt);
  B.add(slab(-1.28, 1.28, 0.62, DTC.bottom + 0.01, -TIP + 0.15, rear - 1.9, 0.03), PAINT.vbSkirt);
  // the floor of the body over the bogies
  B.add(slab(-1.3, 1.3, DTC.bottom - 0.02, DTC.bottom + 0.02, -TIP + 0.15, TIP - 3.0), PAINT.vbSkirt);

  // ---- roof: the air-conditioning package units and a horn grille
  for (const z of [-7.6, -1.0]) roofUnit(B, z, DTC.top);
  B.add(box(0.5, 0.08, 0.22, 0.03).at(0, DTC.top - 0.02, TIP - 5.2), PAINT.vbSkirt);

  // ---- lettering on the flanks
  const rect = textures.decals.rects;
  for (const s of [1, -1]) {
    const decal = (zc, yc, w, h, name) => {
      const [u0, v0, u1, v1] = rect[name];
      B.add(surface((u, v) => [s * (HALF + 0.004), yc - h / 2 + h * v, zc + s * (w / 2 - w * u)], 1, 1, () => [s, 0, 0]),
        look(PAINT.vbWhite, { uv: (x, y, z, nx, ny, nz, a, b) => [u0 + (u1 - u0) * a, v0 + (v1 - v0) * b] }));
    };
    decal(-4.2, 1.76, 3.05, 0.229, 'letterboard');
  }

  // ---- lamps: headlight clusters low on the nose, the marker lamp over the windscreen; the same
  // housings carry the red tail lamps, which burn on the car that is leading backwards.
  const lens = (bucket, zeta, theta, w, h, colour) => {
    const p = point(zeta, theta), n = normalAt(zeta, theta);
    for (const sx of theta === Math.PI / 2 ? [1] : [1, -1]) {
      const at = [p[0] * sx + n[0] * sx * 0.012, p[1] + n[1] * 0.012, p[2] + n[2] * 0.012];
      const part = sphere(1, 16, 10).scale(w, h, 0.05);
      // turn the flattened disc to face along the skin's normal
      const yaw = Math.atan2(n[0] * sx, n[2]), pitch = -Math.asin(Math.max(-1, Math.min(1, n[1])));
      part.rx(pitch).ry(yaw).at(...at);
      bucket.add(part, { color: colour });
      B.add(sphere(1, 16, 10).scale(w + 0.03, h + 0.03, 0.03).rx(pitch).ry(yaw).at(at[0] - n[0] * sx * 0.008, at[1] - n[1] * 0.008, at[2] - n[2] * 0.008), PAINT.vbNavy);
    }
  };
  const lowTheta = thetaAt(0.75, 1.02);
  lens(head, 0.75, lowTheta, 0.17, 0.07, [9, 8.2, 6.6]);
  lens(tail, 0.95, thetaAt(0.95, 1.22), 0.09, 0.045, [9, 0.3, 0.12]);
  lens(head, w1 + 0.12, Math.PI / 2, 0.2, 0.06, [9, 8.2, 6.6]);

  // ---- wipers parked along the foot of the windscreen
  for (const sx of [0.36, -0.36]) {
    const z0 = w0 + 0.2;
    const p = point(z0, thetaAt(z0, 2.02));
    B.add(rodBetween([sx - 0.32, p[1] + 0.03, p[2] + 0.01], [sx + 0.28, p[1] + 0.05, p[2] - 0.02], 0.012, 5), PAINT.vbSkirt);
  }

  // ---- the cab: lined walls, a floor, the desk under the windscreen, two seats and a back bulkhead
  const cabRows = range(0.35, N + 1.4, 0.25);
  for (let seg = 0; seg < 7; seg++) {
    const rows = seg < 6 ? cabRows : cabRows.filter((z) => z <= w0 + 1e-6 || z >= w1 - 1e-6);
    if (seg === 6) {
      I.pair(skin(range(0.35, w0, 0.2), seg, { inset: 0.05, inside: true }), PAINT.vbCab);
      I.pair(skin(range(w1, N + 1.4, 0.25), seg, { inset: 0.05, inside: true }), PAINT.vbCab);
    } else I.pair(skin(rows, seg, { inset: 0.05, inside: true }), PAINT.vbCab);
  }
  const floorY = 1.4;
  I.add(slab(-1.3, 1.3, floorY - 0.04, floorY, TIP - (N + 1.4), TIP - 1.6), PAINT.vbDesk);
  // under the hood ahead of the desk the nose is closed off, so nothing outside shows through its inside
  I.add(surface((u, v) => { const z = lerp(0.3, 1.7, v); const p = point(z, -0.6); return [lerp(-p[0], p[0], u), p[1], TIP - z]; }, 6, 8, () => [0, 1, 0]), PAINT.vbDesk);
  {
    // back bulkhead with a door
    const zb = TIP - (N + 1.4);
    const outline = [];
    for (let k = 0; k <= 30; k++) { const p = point(N + 1.4, -Math.PI / 2 + (Math.PI * k) / 30); outline.push([p[0] - 0.05, p[1]]); }
    for (let k = 29; k > 0; k--) outline.push([-outline[k][0], outline[k][1]]);
    I.add(polygon(outline, [], (x, y) => [x, y, zb], [0, 0, 1]), PAINT.vbCab);
    I.add(slab(-0.38, 0.38, floorY, 3.35, zb + 0.005, zb + 0.03, 0.01), PAINT.vbDesk);
  }
  // the dashboard cowl: closes the hollow of the nose under the windscreen's lower edge
  I.add(surface((u, v) => {
    const zeta = lerp(0.9, 2.7, v);
    const [ex, ey, ez] = point(zeta, SCREEN_THETA);
    return [lerp(-ex, ex, u) * 0.97, ey - 0.04, ez];
  }, 8, 10, () => [0, 1, 0]), PAINT.vbDesk);
  // the desk: a sloping console right across the cab under the glass
  {
    const zf = TIP - 2.55, zr = TIP - 3.55;
    const deskTop = (x, t) => [x, lerp(2.18, 2.08, t), lerp(zf, zr, t)];
    I.add(surface((u, v) => deskTop(lerp(-1.05, 1.05, u), v), 6, 2, () => [0, 1, 0.3]), PAINT.vbDesk);
    I.add(surface((u, v) => [lerp(-1.05, 1.05, u), lerp(floorY, 2.08, v), zr], 6, 2, () => [0, 0, -1]), PAINT.vbDesk);
    // a bulkhead at the desk's front edge, up to the cowl, so the hollow nose never shows under the glass
    I.add(surface((u, v) => [lerp(-1.25, 1.25, u), lerp(floorY - 0.2, 2.34, v), zf + 0.01], 6, 4, () => [0, 0, -1]), PAINT.vbDesk);
    for (const sx of [1, -1]) I.add(surface((u, v) => [sx * 1.05, lerp(floorY, lerp(2.18, 2.08, u), v), lerp(zf, zr, u)], 2, 2, () => [sx, 0, 0]), PAINT.vbDesk);
    // the driver's screens and the controller
    for (const [x, w] of [[0.78, 0.36], [0.36, 0.36], [-0.5, 0.42]]) {
      screens.add(slab(x - w / 2, x + w / 2, 2.115, 2.13, zr + 0.12, zr + 0.42).rx(0).at(0, 0, 0), { color: x > 0 ? [0.03, 0.08, 0.2] : [0.05, 0.16, 0.1] });
    }
    I.add(rodBetween([0.25, 2.12, zr + 0.25], [0.25, 2.26, zr + 0.2], 0.025, 8), PAINT.vbSteel);
    I.add(sphere(0.045, 10, 8).at(0.25, 2.28, zr + 0.2), PAINT.vbDesk);
  }
  for (const sx of [0.5, -0.5]) {
    const z = TIP - DTC.eyeZeta - 0.35;
    I.add(box(0.5, 0.12, 0.5, 0.04).at(sx, floorY + 0.52, z), PAINT.vbSeat);
    I.add(box(0.5, 0.62, 0.1, 0.04).rx(-0.12).at(sx, floorY + 0.92, z - 0.26), PAINT.vbSeat);
    I.add(cyl(0.05, 0.45, 10, 'y').at(sx, floorY + 0.24, z), PAINT.vbSteel);
  }

  return {
    body: B.build(), windscreen: G.build(), cab: I.build(),
    headLamps: head.build(), tailLamps: tail.build(), screens: screens.build(),
    anchors: {
      headlamp: point(w1 + 0.12, Math.PI / 2).map((v, i) => (i === 1 ? v + 0.02 : v)),
      lowLamp: (() => { const p = point(0.75, lowTheta); return [p[0], p[1], p[2] + 0.04]; })(),
      tailLamp: (() => { const p = point(0.95, thetaAt(0.95, 1.22)); return [p[0], p[1], p[2] + 0.04]; })(),
    },
  };
}

/** Low rounded package unit on the roof. */
function roofUnit(B, z, y) {
  B.add(box(2.0, 0.34, 2.9, 0.12, 3).at(0, y + 0.08, z), PAINT.vbRoof);
  for (const s of [1, -1]) {
    for (let k = 0; k < 6; k++) B.add(slab(s * 0.98, s * 1.004, y + 0.02, y + 0.18, z - 1.2 + k * 0.48, z - 1.0 + k * 0.48), PAINT.vbSkirt);
  }
  B.add(cyl(0.32, 0.03, 20, 'y').at(0.45, y + 0.26, z + 0.6), PAINT.vbSkirt);
  B.add(cyl(0.32, 0.03, 20, 'y').at(-0.45, y + 0.26, z + 0.6), PAINT.vbSkirt);
}

/** Full-width rubber gangway bellows from an end face at z, reaching `reach` outward (dir = ±1). */
function bellows(B, z, dir, reach) {
  const ribs = 6;
  const loop = (i) => {
    const big = i % 2 === 0;
    return roundedRect(0, 2.42, big ? 2.5 : 2.42, big ? 2.5 : 2.42, 0.34, 6).map(([x, y]) => [x, y, z + dir * (i / ribs) * reach]);
  };
  for (let i = 0; i < ribs; i++) B.add(strip(loop(i), loop(i + 1), (x, y) => [x, y - 2.42, 0]), PAINT.vbBellows);
  B.add(polygon(roundedRect(0, 2.42, 2.5, 2.5, 0.34, 6), [roundedRect(0, 2.3, 0.9, 2.0, 0.1, 4)], (x, y) => [x, y, z + dir * reach], [0, 0, dir]), PAINT.vbBellows);
  B.add(polygon(roundedRect(0, 2.3, 0.9, 2.0, 0.1, 4), [], (x, y) => [x, y, z + dir * (reach - 0.06)], [0, 0, dir]), PAINT.vbSkirt);
}

// ------------------------------------------------------------------------------------------------
// The chair car body. Flat sides, the navy band through the windows, the blue stripe, a grey roof.

const END = COACH.bodyHalfLength;
const BOTTOM = 1.18;
const CANT = 3.32;
const ROOF = (() => {
  const half = [[1.4, CANT], [1.392, 3.39], [1.36, 3.49], [1.29, 3.6], [1.16, 3.72], [0.95, 3.82], [0.66, 3.885], [0.33, 3.915], [0, 3.925]];
  return half.concat(half.slice(0, -1).reverse().map(([x, y]) => [-x, y]));
})();

export function buildVBCoachBody(textures) {
  const B = paintBucket();
  const rect = textures.decals.rects;
  const [b0, b1] = BAND;
  const doorZ = 8.56, doorHalf = 0.42;

  for (const s of [1, -1]) {
    const out = [s, 0, 0];
    const flat = (z, y) => [s * HALF, y, z];
    const wall = (z0, z1, y0, y1, recipe) => B.add(surface((u, v) => [s * HALF, y0 + (y1 - y0) * v, z0 + (z1 - z0) * u], 1, 1, () => out), recipe);

    wall(-END, END, BOTTOM, STRIPE[0], PAINT.vbWhite);
    wall(-END, END, STRIPE[0], STRIPE[1], PAINT.vbBlue);
    wall(-END, END, STRIPE[1], b0, PAINT.vbWhite);
    wall(-END, END, b1, CANT, PAINT.vbWhite);

    // the band: one cell per window so the openings are true rounded rectangles
    const centres = COACH.windowCentres;
    for (const zk of centres) {
      B.add(polygon([[zk - 0.8, b0], [zk + 0.8, b0], [zk + 0.8, b1], [zk - 0.8, b1]], [windowOutline(zk)], flat, out), PAINT.vbNavy);
      B.add(strip(windowOutline(zk).map(([z, y]) => [s * HALF, y, z]), windowOutline(zk).map(([z, y]) => [s * 1.352, y, z]),
        (x, y, z) => [0, (b0 + b1) / 2 - y, zk - z]), PAINT.vbNavy);
    }
    for (let k = 0; k < centres.length - 1; k++) wall(centres[k] + 0.8, centres[k + 1] - 0.8, b0, b1, PAINT.vbNavy);
    wall(centres[centres.length - 1] + 0.8, END, b0, b1, PAINT.vbNavy);
    wall(-END, centres[0] - 0.8, b0, b1, PAINT.vbNavy);

    // plug doors at both ends: a fine shut line drawn proud of the skin, and a grab handle
    for (const e of [1, -1]) {
      const zd = e * doorZ;
      const line = (z0, z1, y0, y1) => B.add(slab(s * (HALF - 0.002), s * (HALF + 0.006), y0, y1, z0, z1), PAINT.vbSkirt);
      for (const zz of [zd - doorHalf, zd + doorHalf]) line(zz - 0.008, zz + 0.008, BOTTOM + 0.05, 3.18);
      line(zd - doorHalf, zd + doorHalf, 3.172, 3.188);
      B.add(rodBetween([s * (HALF + 0.03), 1.55, zd - e * (doorHalf + 0.09)], [s * (HALF + 0.03), 2.0, zd - e * (doorHalf + 0.09)], 0.014, 6), PAINT.vbSteel);
      // a step under the door
      B.add(slab(s * 1.2, s * 1.36, 0.92, 0.96, zd - 0.4, zd + 0.4, 0.01), PAINT.vbSkirt);
    }

    // lettering
    const decal = (zc, yc, w, h, name) => {
      const [u0, v0, u1, v1] = rect[name];
      const named = name === 'name' ? 2 : 0;
      B.add(surface((u, v) => [s * (HALF + 0.004), yc - h / 2 + h * v, zc + s * (w / 2 - w * u)], 1, 1, () => out),
        look(PAINT.vbWhite, { uv: (x, y, z, nx, ny, nz, a, b) => [u0 + (u1 - u0) * a + named, v0 + (v1 - v0) * b] }));
    };
    decal(0, 1.76, 3.05, 0.229, 'letterboard');
    for (const e of [1, -1]) decal(e * 7.35, 1.76, 0.95, 0.12, 'name');
  }

  // ---- roof in two shades: white shoulders, grey crown
  const roofPart = (i0, i1, recipe) => {
    B.add(surface((u, v) => {
      const i = Math.round(i0 + u * (i1 - i0));
      const [x, y] = ROOF[i];
      return [x, y, -END + 2 * END * v];
    }, i1 - i0, 1, (x, y) => [x * 0.4, y - 3.0, 0]), recipe);
  };
  roofPart(0, 3, PAINT.vbWhite);
  roofPart(3, ROOF.length - 4, PAINT.vbRoof);
  roofPart(ROOF.length - 4, ROOF.length - 1, PAINT.vbWhite);
  for (const z of [-6.2, 6.2]) roofUnit(B, z, 3.86);

  // ---- ends: a closing face and the gangway bellows
  for (const e of [1, -1]) {
    const outline = [[HALF, BOTTOM]];
    for (const [x, y] of ROOF) outline.push([x, y]);
    outline.push([-HALF, BOTTOM]);
    B.add(polygon(outline.slice().reverse().map(([x, y]) => [x, y]), [], (x, y) => [x, y, e * END], [0, 0, e]), PAINT.vbSkirt);
    bellows(B, e * END, e, 0.4);
  }

  // ---- underframe: skirts between the bogies and an equipment box
  for (const s of [1, -1]) {
    B.add(slab(s * 1.3, s * 1.335, 0.62, BOTTOM + 0.02, -4.75, 4.75, 0.02), PAINT.vbSkirt);
    for (const e of [1, -1]) B.add(slab(s * 1.3, s * 1.335, 0.62, BOTTOM + 0.02, e * 8.45 - 0.0, e * (END - 0.02), 0.02), PAINT.vbSkirt);
  }
  B.add(slab(-1.28, 1.28, 0.64, BOTTOM + 0.01, -4.7, 4.7, 0.03), PAINT.vbSkirt);
  B.add(slab(-1.32, 1.32, BOTTOM - 0.02, BOTTOM + 0.02, -END, END), PAINT.vbSkirt);
  return B.build();
}

/** A raised single-arm pantograph for the roof of a motor car, its pan head pressed up to the contact wire. */
export function buildPantograph() {
  const B = paintBucket();
  const y = 3.93;
  const top = OHE.contact - 0.006;               // the carbon strips touch the underside of the wire
  for (const [x, z] of [[0.55, -0.9], [-0.55, -0.9], [0.55, 0.9], [-0.55, 0.9]]) {
    B.add(cyl(0.07, 0.22, 12, 'y').at(x, y + 0.11, z), PAINT.vbInsulator);
    for (let k = 0; k < 3; k++) B.add(torus(0.085, 0.018, 5, 16).rx(Math.PI / 2).at(x, y + 0.05 + k * 0.06, z), PAINT.vbInsulator);
  }
  // base frame
  B.add(slab(-0.65, 0.65, y + 0.22, y + 0.28, -1.0, 1.0, 0.02), PAINT.vbSteel);
  B.add(cyl(0.09, 0.4, 12, 'y').at(0, y + 0.4, -0.75).rz(0), PAINT.vbSkirt);          // the raising cylinder
  // the arms: lower arm forward and up to the knee, upper arm back to the head
  const hinge = [0, y + 0.32, -0.78], knee = [0, top - 0.6, 0.78], head = [0, top - 0.12, -0.12];
  for (const s of [1, -1]) {
    B.add(rodBetween([s * 0.3, hinge[1], hinge[2]], [s * 0.06, knee[1], knee[2]], 0.035, 8), PAINT.vbSteel);
    B.add(rodBetween([s * 0.06, knee[1], knee[2]], [s * 0.28, head[1], head[2]], 0.025, 8), PAINT.vbSteel);
  }
  B.add(rodBetween([0, hinge[1] + 0.05, hinge[2] - 0.12], [0, knee[1] - 0.06, knee[2] - 0.1], 0.016, 6), PAINT.vbSteel);   // push rod
  B.add(cyl(0.045, 0.2, 10, 'x').at(...knee), PAINT.vbSteel);
  B.add(rodBetween([-0.3, head[1], head[2]], [0.3, head[1], head[2]], 0.025, 6), PAINT.vbSteel);
  // the pan head: two carbon collector strips on springs, with horns turned down at the ends
  for (const dz of [-0.16, 0.16]) {
    B.add(slab(-0.62, 0.62, top - 0.045, top, head[2] + dz - 0.03, head[2] + dz + 0.03, 0.008), PAINT.vbSkirt);
    for (const sx of [1, -1]) {
      B.add(rodBetween([sx * 0.62, top - 0.02, head[2] + dz], [sx * 0.86, top - 0.12, head[2] + dz], 0.016, 5), PAINT.vbSteel);
      B.add(rodBetween([sx * 0.86, top - 0.12, head[2] + dz], [sx * 0.95, top - 0.3, head[2] + dz], 0.014, 5), PAINT.vbSteel);
      B.add(rodBetween([sx * 0.3, head[1], head[2]], [sx * 0.42, top - 0.045, head[2] + dz], 0.014, 5), PAINT.vbSteel);
    }
  }
  return B.build();
}

export { END_Z };
void Bucket;
