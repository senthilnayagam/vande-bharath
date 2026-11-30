// Inside the camera coach: a Vande Bharat chair car (CC). Reclining seats in rows of five, two on the sun
// side of the aisle and three on the other, all facing the way the train runs; light grey wall panels and
// wide fixed windows with their roller blinds rolled up; continuous luggage racks with the reading lights
// under them; a white curved ceiling with two LED light lines and the air-conditioning grille between them;
// glass sliding doors at the ends under the passenger information displays.
// Everything is in the coach's local frame, built to the COACH constants. Light is baked per vertex.
import * as THREE from 'three/webgpu';
import { Part, slab, box, cyl, rodBetween, surface, strip, polygon, moulding, fromGeometry, roundedRect, Bucket } from './geo.js';
import { createBaker, bakeGeometry } from './bake.js';
import { windowOutline } from './coach.js';
import { COACH, SEAT_ROWS } from './consist.js';

const LAYOUT = {
  color: [3, [1, 1, 1]],
  bake: [4, [1, 0, 0, 0]],
  uv: [2, [0, 0]],
  sr: [2, [0.5, 0.04]],            // roughness, reflectance (or glow strength for the lights)
};

const FLOOR = COACH.floorY;
const WALL = COACH.innerHalf;      // 1.31
const SILL = COACH.sillY, HEAD = COACH.headY;
const ENDZ = COACH.saloonHalfLength;
const BAYS = COACH.windowCentres;
const RACK_Y = 3.05, RACK_X = 0.97;
const CEIL = [[1.31, 3.34], [1.22, 3.47], [1.06, 3.575], [0.82, 3.655], [0.55, 3.7], [0.27, 3.722], [0, 3.728]];

/** The seat positions: [x, z] of every cushion centre. */
export function seatPlaces() {
  const out = [];
  const w = COACH.seatWidth;
  const blocks = [[COACH.threeBlock, 3], [COACH.twoBlock, 2]];
  for (const z of SEAT_ROWS) {
    for (const [[x0, x1], n] of blocks) {
      const gap = (x1 - x0 - n * w) / 2;
      for (let i = 0; i < n; i++) out.push([x0 + gap + w * (i + 0.5), z]);
    }
  }
  return out;
}

/** A rounded box with vertices over every face, so it can be lit per vertex. */
function pillow(w, h, d, r, step = 0.07) {
  const n = (v) => Math.max(2, Math.ceil(v / step));
  const g = new THREE.BoxGeometry(w, h, d, n(w), n(h), n(d));
  const pos = g.attributes.position, nor = g.attributes.normal;
  const radius = Math.min(r, w * 0.49, h * 0.49, d * 0.49);
  const half = [w / 2, h / 2, d / 2];
  for (let i = 0; i < pos.count; i++) {
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (let k = 0; k < 3; k++) { const t = p[k] / half[k]; p[k] = Math.sign(t) * Math.abs(t) ** 0.7 * half[k]; }
    const c = p.map((v, k) => Math.max(-(half[k] - radius), Math.min(half[k] - radius, v)));
    const e = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    const l = Math.hypot(...e);
    if (l > 1e-6) {
      pos.setXYZ(i, c[0] + (e[0] / l) * radius, c[1] + (e[1] / l) * radius, c[2] + (e[2] / l) * radius);
      nor.setXYZ(i, e[0] / l, e[1] / l, e[2] / l);
    }
  }
  return fromGeometry(g);
}

const RECLINE = 0.2;     // backrest lean, radians

/** One seat about its own cushion centre on the floor (+z is the way it faces). */
function seatParts() {
  const cushion = pillow(0.405, 0.12, 0.47, 0.045).at(0, 0.47, 0.03);
  const back = pillow(0.4, 0.66, 0.11, 0.045).rx(-RECLINE).at(0, 0.88, -0.24);
  const head = pillow(0.34, 0.19, 0.12, 0.05).rx(-RECLINE).at(0, 1.29, -0.33);
  const shell = new Part();
  // the moulded grey shell behind the back, with the folding table and the magazine net on it
  shell.append(slab(-0.205, 0.205, 0.52, 1.26, -0.345, -0.315, 0.02).rx(0).at(0, 0, 0));
  shell.apply(new THREE.Matrix4().makeTranslation(0, -0.88, 0.24).premultiply(new THREE.Matrix4().makeRotationX(-RECLINE)).premultiply(new THREE.Matrix4().makeTranslation(0, 0.88, -0.24)));
  const table = slab(-0.17, 0.17, 0.98, 1.2, -0.36, -0.345, 0.01);
  table.apply(new THREE.Matrix4().makeTranslation(0, -0.88, 0.24).premultiply(new THREE.Matrix4().makeRotationX(-RECLINE)).premultiply(new THREE.Matrix4().makeTranslation(0, 0.88, -0.24)));
  const base = new Part();
  base.append(slab(-0.17, 0.17, 0.34, 0.41, -0.2, 0.22, 0.015));
  base.append(slab(-0.03, 0.03, 0.0, 0.36, -0.12, 0.12));
  base.append(slab(-0.16, 0.16, 0.0, 0.03, -0.2, 0.2, 0.01));
  const foot = rodBetween([-0.15, 0.12, 0.32], [0.15, 0.12, 0.32], 0.012, 6);
  return { cushion, back, head, shell, table, base, foot };
}

export function buildChairCar(ctx, textures, materials) {
  const names = ['matte', 'velvet', 'metal', 'shade'];
  const bk = Object.fromEntries(names.map((n) => [n, new Bucket(LAYOUT)]));
  const paint = (color, rough = 0.55, f0 = 0.04) => ({ color, sr: [rough, f0] });
  const glow = (color, strength) => ({ color, sr: [strength, 0], uv: (x, y, z, nx, ny, nz, u, v) => [u, v] });
  const panel = paint([0.6, 0.6, 0.58], 0.5, 0.04);           // warm light grey laminate
  const dado = paint([0.28, 0.3, 0.33], 0.6);
  const charcoal = paint([0.05, 0.052, 0.058], 0.6);
  const ceiling = paint([0.74, 0.74, 0.72], 0.6, 0.03);
  const floorTone = paint([0.11, 0.115, 0.13], 0.75, 0.03);
  const steel = { color: [0.6, 0.61, 0.62], sr: [0.3, 1] };
  const fabric = { color: [0.03, 0.06, 0.19] };                 // the blue seat moquette
  const headCloth = { color: [0.05, 0.085, 0.24] };

  // ---------------------------------------------------------------- floor, with a lighter aisle runner
  bk.matte.add(surface((u, v) => [-WALL + 2 * WALL * u, FLOOR + 0.001, -ENDZ + 2 * ENDZ * v], 16, 90, () => [0, 1, 0]), floorTone);
  const aisle = [COACH.threeBlock[1] + 0.03, COACH.twoBlock[0] - 0.03];
  bk.matte.add(surface((u, v) => [aisle[0] + (aisle[1] - aisle[0]) * u, FLOOR + 0.004, -ENDZ + 2 * ENDZ * v], 2, 90, () => [0, 1, 0]), paint([0.17, 0.18, 0.2], 0.7, 0.03));

  // ---------------------------------------------------------------- side walls with the window openings
  for (const s of [1, -1]) {
    const map = (z, y) => [s * WALL, y, z];
    const holes = BAYS.map((zk) => windowOutline(zk, 0.02));
    // lower wall to the sill, upper wall to the cantrail: the openings cut through the middle band
    bk.matte.add(surface((u, v) => [s * WALL, FLOOR + 0.12 + (SILL - 0.05 - FLOOR - 0.12) * v, -ENDZ + 2 * ENDZ * u], 40, 6, () => [-s, 0, 0]), panel);
    bk.matte.add(polygon([[-ENDZ, SILL - 0.05], [ENDZ, SILL - 0.05], [ENDZ, HEAD + 0.08], [-ENDZ, HEAD + 0.08]], holes, map, [-s, 0, 0]), panel);
    bk.matte.add(surface((u, v) => [s * WALL, HEAD + 0.08 + (3.34 - HEAD - 0.08) * v, -ENDZ + 2 * ENDZ * u], 40, 3, () => [-s, 0, 0]), panel);
    // skirting and the dado band of the lower wall
    bk.matte.add(slab(s * (WALL - 0.02), s * WALL, FLOOR, FLOOR + 0.12, -ENDZ, ENDZ), dado);
    for (const zk of BAYS) {
      // the reveal from the lining to the glass, a dark rubber gasket, the sill ledge and the blind cassette
      const loop = (x, grow) => windowOutline(zk, grow, 6).map(([z, y]) => [s * x, y, z]);
      bk.matte.add(strip(loop(WALL, 0.02), loop(1.352, 0.0), (x, y, z) => [0, (SILL + HEAD) / 2 - y, zk - z]), paint([0.5, 0.5, 0.49], 0.5));
      bk.matte.add(moulding((o) => windowOutline(zk, 0.02 + o, 6), [[0.03, 0], [0.024, 0.012], [0.004, 0.012], [-0.004, 0.002]], (z, y, lift) => [s * (WALL - lift), y, z], [-s, 0, 0]), charcoal);
      bk.matte.add(slab(s * (WALL - 0.075), s * WALL, SILL - 0.07, SILL - 0.04, zk - 0.8, zk + 0.8, 0.012, 1), dado);
      bk.matte.add(slab(s * (WALL - 0.07), s * WALL, HEAD + 0.03, HEAD + 0.1, zk - 0.8, zk + 0.8, 0.02, 1), charcoal);
      // a charging socket under each window
      bk.matte.add(slab(s * (WALL - 0.012), s * WALL, FLOOR + 0.42, FLOOR + 0.5, zk - 0.05, zk + 0.05, 0.005, 1), charcoal);
    }
  }

  // ---------------------------------------------------------------- luggage racks with the reading lights
  for (const s of [1, -1]) {
    bk.matte.add(slab(s * RACK_X, s * WALL, RACK_Y, RACK_Y + 0.025, -ENDZ, ENDZ), panel);
    bk.metal.add(slab(s * (RACK_X - 0.025), s * RACK_X, RACK_Y - 0.06, RACK_Y + 0.11, -ENDZ, ENDZ, 0.008, 1), steel);
    bk.matte.add(slab(s * RACK_X, s * WALL, RACK_Y - 0.07, RACK_Y - 0.06, -ENDZ, ENDZ), paint([0.42, 0.43, 0.44], 0.5));
    bk.matte.add(slab(s * (RACK_X + 0.15), s * WALL, RACK_Y - 0.06, RACK_Y, -ENDZ, ENDZ), panel);
    // the service unit over each row: reading lamp, call button and the air vent
    const [x0, x1] = s > 0 ? COACH.twoBlock : COACH.threeBlock;
    for (const z of SEAT_ROWS) {
      for (const x of s > 0 ? [0.65, 1.08] : [-0.43, -0.86]) {
        if (Math.abs(x) < RACK_X) continue;
        bk.shade.add(cyl(0.028, 0.006, 12, 'y').at(x, RACK_Y - 0.073, z + 0.15), glow([1, 0.95, 0.85], 0.25));
      }
      bk.matte.add(slab(s * (RACK_X + 0.02), s * (RACK_X + 0.14), RACK_Y - 0.075, RACK_Y - 0.07, z + 0.05, z + 0.25), charcoal);
      void x0; void x1;
    }
  }
  // a few bags up on the racks
  const bags = [[1, -4.6, 0.55, [0.07, 0.03, 0.02]], [1, 1.3, 0.45, [0.02, 0.02, 0.025]], [-1, -2.2, 0.62, [0.09, 0.012, 0.012]], [-1, 3.6, 0.5, [0.03, 0.05, 0.08]], [1, 5.4, 0.38, [0.12, 0.1, 0.07]]];
  for (const [s, z, len, color] of bags) bk.matte.add(pillow(0.28, 0.2, len, 0.05).at(s * 1.13, RACK_Y + 0.125, z), paint(color, 0.6));

  // ---------------------------------------------------------------- ceiling: two light lines, the grille
  {
    const profile = CEIL.concat(CEIL.slice(0, -1).reverse().map(([x, y]) => [-x, y]));
    const at = (u) => {
      const f = u * (profile.length - 1), i = Math.min(profile.length - 2, Math.floor(f)), t = f - i;
      return [profile[i][0] + (profile[i + 1][0] - profile[i][0]) * t, profile[i][1] + (profile[i + 1][1] - profile[i][1]) * t];
    };
    bk.matte.add(surface((u, v) => { const [x, y] = at(u); return [x, y, -ENDZ + 2 * ENDZ * v]; }, 36, 60, (x) => [-x * 0.4, -1, 0]), ceiling);
    const yAt = (x) => {
      const ax = Math.abs(x);
      for (let i = 0; i < CEIL.length - 1; i++) {
        const [xa, ya] = CEIL[i], [xb, yb] = CEIL[i + 1];
        if (ax <= xa && ax >= xb) return ya + ((xa - ax) / (xa - xb)) * (yb - ya);
      }
      return CEIL[0][1];
    };
    for (const s of [1, -1]) {
      const x = s * 0.62;
      bk.shade.add(slab(x - 0.06, x + 0.06, yAt(x) - 0.03, yAt(x) - 0.012, -ENDZ + 0.2, ENDZ - 0.2), glow([1, 0.97, 0.92], 1.3));
      bk.matte.add(slab(x - 0.075, x + 0.075, yAt(x) - 0.014, yAt(x) + 0.005, -ENDZ + 0.18, ENDZ - 0.18), paint([0.5, 0.5, 0.5], 0.4));
    }
    bk.matte.add(slab(-0.11, 0.11, 3.705, 3.722, -ENDZ + 0.3, ENDZ - 0.3), paint([0.3, 0.31, 0.32], 0.7));
    for (let z = -ENDZ + 0.4; z < ENDZ - 0.3; z += 0.05) bk.matte.add(slab(-0.1, 0.1, 3.7, 3.706, z, z + 0.018), charcoal);
    // the cove over the racks
    for (const s of [1, -1]) bk.matte.add(surface((u, v) => [s * (RACK_X + (WALL - RACK_X) * u), 3.34 - 0.004, -ENDZ + 2 * ENDZ * v], 2, 4, () => [0, -1, 0]), ceiling);
  }

  // ---------------------------------------------------------------- end partitions: door and display
  for (const e of [1, -1]) {
    const z = e * ENDZ;
    const pts = [[-WALL, FLOOR], [WALL, FLOOR], ...CEIL, ...CEIL.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
    const door = roundedRect(0, FLOOR + 1.0, 0.86, 1.98, 0.04, 3);
    bk.matte.add(polygon(pts, [door], (x, y) => [x, y, z], [0, 0, -e]), panel);
    // the glass sliding door, its frame and the vestibule seen dimly through it
    bk.matte.add(surface((u, v) => [-0.43 + 0.86 * u, FLOOR + 1.98 * v, z + e * 0.08], 2, 4, () => [0, 0, -e]), paint([0.035, 0.045, 0.06], 0.15, 0.06));
    bk.metal.add(moulding((o) => roundedRect(0, FLOOR + 1.0, 0.86 + 2 * o, 1.98 + 2 * o, 0.04 + o, 3), [[0.035, 0], [0.03, 0.02], [0.004, 0.02], [-0.004, 0.004]], (x, y, lift) => [x, y, z - e * lift], [0, 0, -e]), steel);
    for (const x of [-0.42, 0, 0.42]) bk.metal.add(slab(x - 0.012, x + 0.012, FLOOR + 0.02, FLOOR + 1.96, z + e * 0.07, z + e * 0.09), steel);
    // the passenger information display: amber text on black
    bk.matte.add(slab(-0.52, 0.52, 3.02, 3.2, z - e * 0.04, z), charcoal);
    for (let k = 0; k < 14; k++) {
      const x = -0.44 + k * 0.064 + (k % 3) * 0.006;
      bk.shade.add(slab(x, x + 0.04 + (k % 4) * 0.008, 3.085, 3.135, z - e * 0.045, z - e * 0.041), glow([1, 0.45, 0.06], 1.6));
    }
    // a fire extinguisher and a litter bin by the door
    bk.matte.add(cyl(0.07, 0.5, 14, 'y').at(-0.9, FLOOR + 0.55, z - e * 0.1), paint([0.32, 0.012, 0.01], 0.4, 0.05));
    bk.matte.add(slab(0.6, 0.95, FLOOR, FLOOR + 0.7, z - e * 0.25, z - e * 0.01, 0.02), paint([0.3, 0.31, 0.32], 0.5));
  }

  // ---------------------------------------------------------------- the seats
  const seat = seatParts();
  const places = seatPlaces();
  const m = new THREE.Matrix4();
  const put = (part, x, z) => part.clone().apply(m.makeTranslation(x, FLOOR, z));
  for (const [x, z] of places) {
    bk.velvet.add(put(seat.cushion, x, z), fabric);
    bk.velvet.add(put(seat.back, x, z), fabric);
    bk.velvet.add(put(seat.head, x, z), headCloth);
    bk.matte.add(put(seat.shell, x, z), paint([0.16, 0.17, 0.18], 0.45));
    bk.matte.add(put(seat.table, x, z), paint([0.09, 0.095, 0.1], 0.45));
    bk.matte.add(put(seat.base, x, z), charcoal);
    bk.metal.add(put(seat.foot, x, z), steel);
  }
  // armrests between seats and at the ends of each block
  for (const z of SEAT_ROWS) {
    for (const [[x0, x1], n] of [[COACH.threeBlock, 3], [COACH.twoBlock, 2]]) {
      const w = COACH.seatWidth, gap = (x1 - x0 - n * w) / 2;
      for (let i = 0; i <= n; i++) {
        const x = x0 + gap + w * i;
        bk.matte.add(pillow(0.05, 0.05, 0.4, 0.02, 0.1).at(x, FLOOR + 0.66, z - 0.02), paint([0.08, 0.085, 0.09], 0.5));
        bk.matte.add(slab(x - 0.015, x + 0.015, FLOOR + 0.42, FLOOR + 0.64, z - 0.2, z - 0.12), charcoal);
      }
    }
  }

  // ---------------------------------------------------------------- bake the light
  const boxes = [];
  for (const [x, z] of places) {
    boxes.push([x - 0.2, FLOOR + 0.36, z - 0.21, x + 0.2, FLOOR + 0.53, z + 0.27]);
    boxes.push([x - 0.2, FLOOR + 0.55, z - 0.36, x + 0.2, FLOOR + 1.36, z - 0.2]);
  }
  for (const s of [1, -1]) boxes.push([s > 0 ? RACK_X : -WALL, RACK_Y - 0.07, -ENDZ, s > 0 ? WALL : -RACK_X, RACK_Y + 0.03, ENDZ]);
  const lamps = [];
  for (let z = -ENDZ + 0.9; z < ENDZ - 0.5; z += 1.5) {
    for (const s of [1, -1]) lamps.push({ x: s * 0.62, y: 3.62, z, power: 0.55, soft: 0.3, range: 3.0, reach: 0.2, down: true });
  }
  const baker = createBaker({ boxes, lamps });

  const out = [];
  for (const name of names) {
    const geometry = bk[name].build();
    if (!geometry.index || geometry.index.count === 0) continue;
    if (name !== 'shade') bakeGeometry(baker, geometry, name === 'matte');
    out.push({ name: `saloon-${name}`, geometry, material: materials.saloon[name], cast: false, receive: true, order: -4 });
  }
  out.push({ name: 'saloon-shadow', geometry: shadowProxy(places), material: materials.shadowOnly, cast: true, receive: false, order: 5 });
  return out;
}

/** What casts the seats' shadows: a box or two per seat. */
function shadowProxy(places) {
  const b = new Bucket({});
  for (const [x, z] of places) {
    b.add(slab(x - 0.2, x + 0.2, FLOOR + 0.4, FLOOR + 0.53, z - 0.2, z + 0.26));
    const back = slab(x - 0.2, x + 0.2, FLOOR + 0.55, FLOOR + 1.38, z - 0.33, z - 0.22);
    b.add(back);
  }
  for (const s of [1, -1]) b.add(slab(s > 0 ? RACK_X : -WALL, s > 0 ? WALL : -RACK_X, RACK_Y - 0.07, RACK_Y + 0.03, -ENDZ, ENDZ));
  return b.build();
}
void box;
