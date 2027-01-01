// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Modelo de Rex y de su bici. Rex es una sola malla con 28 huesos: la piel se esculpe
// con sculpt.js y los accesorios (placas, garras, tenis, paliacate) se pegan al hueso
// que les toca. La bici es otra malla con cinco piezas que giran.
//
// Todo está en "espacio de la bici": X a la izquierda, Y arriba, Z adelante.

import { BufferAttribute, BufferGeometry, TorusGeometry } from '../vendor/three/three.js';
import { Geo, lin } from './gfx.js';
import { lerp, makeNoise, makeRng, smoothstep } from './rng.js';
import { ball, cone, skin, snout } from './sculpt.js';

const SKIN = lin(0x3fae5e);
const DEEP = lin(0x1f7a4a);
const STRIPE = lin(0x176343);
const BELLY = lin(0xe6eda0);
const SPIKE = lin(0xff8a3d);
const SPIKE_TIP = lin(0xffd27a);
const RED = lin(0xe52f2b);
const WHITE = lin(0xf7f2e8);
const IVORY = lin(0xf6ead0);
const GOLD = lin(0xffc04a);
const DARK = lin(0x24222c);
const FRAME = lin(0xffc21f);
const CHROME = lin(0xdfe5ec);
const TIRE = lin(0x1d1c22);
const MOUTH = lin(0x8f2340);

export const WHEEL = 0.36;
export const BB = [0, 0.33, 0]; // eje de los pedales
export const CRANK = 0.17;
export const HEADSET = [0, 0.82, 0.445];
export const TAIL = 10;

// Articulaciones del tronco en reposo.
export const JOINT = { hips: [0, 1.08, -0.2], spine: [0, 1.3, -0.15], chest: [0, 1.58, -0.03], neck: [0, 1.84, 0.07], head: [0, 2.1, 0.15], jaw: [0, 2.045, 0.15] };
export const tailWidth = (t) => 0.255 * (1 - t) ** 0.9 + 0.014;

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// Acabados: [rugosidad, metal, brillo propio, escamas]
const M = {
  skin: [0.7, 0, 0, 1], horn: [0.42, 0, 0, 0.25], tooth: [0.22, 0, 0, 0], cloth: [0.92, 0, 0, 0], rubber: [0.72, 0, 0, 0], plastic: [0.25, 0, 0, 0],
  gold: [0.28, 0.9, 0, 0], chrome: [0.12, 1, 0, 0], paint: [0.2, 0.05, 0, 0], tire: [0.9, 0, 0, 0], iron: [0.42, 0.85, 0, 0], leather: [0.5, 0, 0, 0], wet: [0.16, 0, 0, 0],
};

// Junta piezas en una malla con huesos.
class Rig {
  constructor(bones) {
    this.names = bones;
    this.position = [];
    this.normal = [];
    this.color = [];
    this.mat = [];
    this.si = [];
    this.sw = [];
    this.index = [];
  }

  vertex(p, n, c, m, w) {
    this.position.push(...p);
    this.normal.push(...n);
    this.color.push(...c);
    this.mat.push(...m);
    for (let i = 0; i < 4; i++) {
      this.si.push(w[i] ? this.names.indexOf(w[i][0]) : 0);
      this.sw.push(w[i] ? w[i][1] : 0);
    }
  }

  // `bone`: nombre, o función (x, y, z) que da [[hueso, peso]...]
  add(geo, bone, finish, { offset = null, crease = 40 } = {}) {
    const g = geo.build ? geo.build({ crease }) : geo;
    const { position: p, normal: n, color: c } = g.attributes;
    const base = this.position.length / 3;
    const m = typeof finish === 'string' ? M[finish] : finish;
    const [ox, oy, oz] = offset ?? [0, 0, 0];
    const seen = new Map(); // los vértices repetidos se guardan una sola vez
    let next = base;
    for (let i = 0; i < p.count; i++) {
      const q = [p.getX(i) + ox, p.getY(i) + oy, p.getZ(i) + oz];
      const u = [n.getX(i), n.getY(i), n.getZ(i)];
      const key = [...q.map((v) => Math.round(v * 4e3)), ...u.map((v) => Math.round(v * 30)), Math.round(c.getX(i) * 12), Math.round(c.getY(i) * 12), Math.round(c.getZ(i) * 12)].join();
      if (!seen.has(key)) {
        seen.set(key, next++);
        this.vertex(q, u, [c.getX(i), c.getY(i), c.getZ(i)], m, typeof bone === 'string' ? [[bone, 1]] : bone(...q));
      }
      this.index.push(seen.get(key));
    }
  }

  build() {
    const g = new BufferGeometry();
    const n = this.position.length / 3;
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.color), 3));
    g.setAttribute('mat', new BufferAttribute(new Uint8Array(this.mat.map((v) => Math.round(v * 255))), 4, true));
    g.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(this.si), 4));
    g.setAttribute('skinWeight', new BufferAttribute(new Uint8Array(this.sw.map((v) => Math.round(v * 255))), 4, true));
    g.setIndex(new BufferAttribute(n > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index), 1));
    return g;
  }
}

// Placa del lomo: aleta curva con base ancha.
function fin(g, o, up, back, s) {
  const at = (u, v) => [0, 1, 2].map((i) => o[i] + back[i] * u * s + up[i] * v * s);
  const side = [1, 0, 0];
  const prof = [[-0.5, -0.12, 0], [-0.34, 0.34, 0.2], [-0.02, 0.78, 0.5], [0.42, 1.08, 1], [0.34, 0.62, 0.6], [0.4, 0.22, 0.2], [0.56, -0.12, 0]];
  const mid = at(0.06, 0.28);
  for (const e of [1, -1]) {
    const hub = mid.map((v, i) => v + side[i] * e * s * 0.13);
    for (let i = 0; i + 1 < prof.length; i++) {
      const [a, b] = [prof[i], prof[i + 1]];
      const col = mix3(SPIKE, SPIKE_TIP, (a[2] + b[2]) / 2);
      g.tri(at(a[0], a[1]), at(b[0], b[1]), hub, col, mid.map((v, k) => v - side[k] * e));
    }
  }
}

// ---------------------------------------------------------------------------

// `rest`: posición de cada articulación en la postura de reposo (la calcula rex.js).
export function rexGeo(rest, bones, cell) {
  const rig = new Rig(bones);
  const P = rest;
  const noise = makeNoise(77);
  const H = JOINT.head;
  const head = (x, y, z) => [H[0] + x, H[1] + y, H[2] + z];

  // --- piel
  const shy = (p, v) => Object.assign(p, { shy: v });
  const parts = [
    cone('hips', [0, 1.13, -0.2], [0, 1.27, -0.165], 0.345, 0.395, 0.1),
    cone('spine', [0, 1.27, -0.165], [0, 1.47, -0.085], 0.395, 0.375, 0.1),
    cone('chest', [0, 1.47, -0.085], [0, 1.68, 0.01], 0.375, 0.265, 0.1),
    ball('chest', [0, 1.55, 0.1], [0.27, 0.2, 0.2], 0.12),
    cone('neck', [0, 1.72, 0.03], [0, 2.0, 0.1], 0.215, 0.172, 0.1),
    // Cráneo, trompa, cejas y cachetes
    ball('head', head(0, 0.1, -0.05), [0.252, 0.225, 0.25], 0.08),
    snout('head', head(0, 0, 0), 0.02, 0.665, (t) => ({ w: lerp(0.212, 0.142, t ** 1.2), h: lerp(0.14, 0.094, t), y: lerp(0.07, 0.042, t) }), 0.072, { k: 0.09, flat: H[1] - 0.034 }),
    ...[1, -1].flatMap((s) => [
      ball('head', head(s * 0.145, 0.275, 0.1), [0.085, 0.05, 0.13], 0.05),
      ball('head', head(s * 0.19, 0.035, -0.02), [0.085, 0.11, 0.13], 0.07),
      cone('head', head(s * 0.1, 0.145, 0.3), head(s * 0.085, 0.112, 0.57), 0.028, 0.034, 0.05),
    ]),
    ...[['L', 1], ['R', -1]].flatMap(([q, s]) => {
      const { [`thigh${q}`]: hip, [`shin${q}`]: knee, [`ankle${q}`]: ankle, [`arm${q}`]: sh, [`fore${q}`]: el, [`hand${q}`]: grip } = P;
      const along = (a, b, t) => mix3(a, b, t);
      return [
        shy(ball(`thigh${q}`, along(hip, knee, 0.12), [0.185, 0.205, 0.2], 0.09), 0.05),
        shy(cone(`thigh${q}`, along(hip, knee, 0.06), along(hip, knee, 0.95), 0.185, 0.112, 0.075), 0.05),
        cone(`shin${q}`, knee, ankle, 0.114, 0.066, 0.05),
        ball(`shin${q}`, along(knee, ankle, 0.3).map((v, i) => v - (i === 2 ? 0.045 : 0)), [0.085, 0.14, 0.085], 0.06),
        shy(cone(`arm${q}`, along(sh, el, -0.15), el, 0.082, 0.056, 0.045), 0.02),
        cone(`fore${q}`, el, grip, 0.055, 0.044, 0.03),
        ball(`hand${q}`, [grip[0], grip[1] + 0.006, grip[2]], [0.052, 0.05, 0.06], 0.03),
        ...[-0.024, 0.024].map((x) => cone(`hand${q}`, [grip[0] + x, grip[1] + 0.02, grip[2] + 0.035], [grip[0] + x, grip[1] - 0.03, grip[2] + 0.06], 0.02, 0.016, 0.02)),
      ];
    }),
  ];
  for (let i = 0; i < TAIL; i++) {
    const a = P[`tail${i}`], b = P[`tail${i + 1}`];
    parts.push(cone(`tail${i}`, a, b, tailWidth(i / TAIL), tailWidth((i + 1) / TAIL), 0.06));
  }

  const s = skin(parts, cell);
  const paint = (x, y, z, n, w) => {
    const bone = w[0][0];
    const wob = noise(x * 5, z * 5 + y * 4) * 0.5 + noise(x * 13 + 9, y * 13 + z * 11) * 0.25;
    const limb = /thigh|shin|arm|fore|hand/.test(bone);
    const tail = bone.startsWith('tail');
    const h = bone === 'head';
    // Panza clara al frente y por debajo de la cola; lomo más oscuro.
    let front = tail ? -n[1] : h ? -n[1] * 0.9 - 0.16 : n[2] * 0.92 - n[1] * 0.3;
    if (limb) front = -1;
    const tip = tail ? Number(bone.slice(4)) / TAIL : 0;
    const belly = smoothstep(0.42 + tip * 0.7, 0.62 + tip * 0.7, front + wob * 0.12 - Math.max(0, Math.abs(x) - 0.2) * 0.9);
    const back = smoothstep(-0.1, 0.9, tail || h ? n[1] : -n[2] * 0.8 + n[1] * 0.4);
    let c = mix3(SKIN, DEEP, back * 0.62 + wob * 0.24 + 0.12);
    // Franjas que salen del lomo.
    const run = tail ? z * 4.3 : h ? z * 5.2 + 0.3 : limb ? (y + z) * 5.2 : y * 4.6 + z;
    const band = Math.sin((run + wob * 0.26) * Math.PI * 2);
    const reach = limb ? smoothstep(0.15, 0.7, Math.abs(n[0]) + n[1] * 0.3) : smoothstep(-0.35, 0.35, tail || h ? n[1] : -n[2]);
    c = mix3(c, STRIPE, smoothstep(0.35, 0.72, band) * reach * 0.86);
    c = mix3(c, mix3(BELLY, mix3(BELLY, SKIN, 0.3), smoothstep(0.55, 0.95, Math.sin((tail ? z : y) * 62))), belly);
    if (h && z > H[2] + 0.07 && y < H[1] - 0.018 && n[1] < -0.55) c = MOUTH;
    return c;
  };
  const base = rig.position.length / 3;
  for (let i = 0; i < s.count; i++) {
    const [x, y, z] = [s.position[i * 3], s.position[i * 3 + 1], s.position[i * 3 + 2]];
    const n = [s.normal[i * 3], s.normal[i * 3 + 1], s.normal[i * 3 + 2]];
    const w = s.weights(x, y, z);
    const k = lerp(0.42, 1, s.ao[i]);
    rig.vertex([x, y, z], n, paint(x, y, z, n, w).map((c) => c * k), M.skin, w);
  }
  for (const i of s.index) rig.index.push(base + i);

  // --- mandíbula: pieza aparte para que la boca abra de verdad
  const J = JOINT.jaw;
  const jaw = skin([
    snout('jaw', J, -0.06, 0.605, (t) => ({ w: lerp(0.19, 0.125, t ** 1.3), h: lerp(0.07, 0.05, t), y: lerp(-0.032, -0.022, t) }), 0.045, { k: 0.02, flat: J[1] + 0.004, side: -1 }),
    ball('jaw', [J[0], J[1] - 0.055, J[2] + 0.44], [0.1, 0.045, 0.13], 0.05),
  ], cell * 0.92);
  const jb = rig.position.length / 3;
  for (let i = 0; i < jaw.count; i++) {
    const p = [jaw.position[i * 3], jaw.position[i * 3 + 1], jaw.position[i * 3 + 2]];
    const n = [jaw.normal[i * 3], jaw.normal[i * 3 + 1], jaw.normal[i * 3 + 2]];
    const top = n[1] > 0.7 && p[1] > J[1] - 0.02;
    const side = smoothstep(0.25, -0.35, n[1]) * smoothstep(0.02, -0.05, p[1] - J[1]);
    rig.vertex(p, n, top ? MOUTH : mix3(mix3(SKIN, DEEP, 0.2), BELLY, side), top ? M.wet : M.skin, [['jaw', 1]]);
  }
  for (const i of jaw.index) rig.index.push(jb + i);

  // --- placas del lomo y de la cola, apoyadas sobre la piel
  const along = [];
  const spineLine = [[JOINT.head[0], JOINT.head[1] + 0.12, JOINT.head[2] + 0.04], [0, 2.12, 0.08], [0, 1.95, 0.085], [0, 1.72, 0.03], [0, 1.47, -0.085], [0, 1.27, -0.165], ...Array.from({ length: TAIL + 1 }, (_, i) => P[`tail${i}`])];
  for (let i = 0; i + 1 < spineLine.length; i++) {
    const a = spineLine[i], b = spineLine[i + 1];
    const l = Math.hypot(b[1] - a[1], b[2] - a[2]);
    for (let t = 0; t < l; t += 0.02) along.push([mix3(a, b, t / l), [0, (b[1] - a[1]) / l, (b[2] - a[2]) / l]]);
  }
  const sizes = [0.13, 0.15, 0.17, 0.2, 0.235, 0.26, 0.27, 0.26, 0.24, 0.215, 0.19, 0.165, 0.145, 0.125, 0.105, 0.085, 0.07];
  let walk = 0;
  for (const size of sizes) {
    const i = Math.round(walk / 0.02);
    if (!along[i]) break;
    const [o, dir] = along[i];
    const up = [0, -dir[2], dir[1]];
    const sgn = up[1] - up[2] * 0.6 < 0 ? -1 : 1;
    const u = up.map((v) => v * sgn);
    let d = 0;
    while (d < 0.6 && s.distance(o[0] + u[0] * d, o[1] + u[1] * d, o[2] + u[2] * d) < -0.004) d += 0.006;
    const q = [0, o[1] + u[1] * d, o[2] + u[2] * d];
    const one = new Geo(makeRng(200 + i));
    one.jitter = 0.03;
    fin(one, q, u, dir, size * 0.92);
    const w = s.weights(...q);
    rig.add(one, () => w, 'horn', { crease: 30 });
    walk += size * 0.98 + 0.035;
  }

  // --- dientes
  const teeth = new Geo(makeRng(103));
  const low = new Geo(makeRng(104));
  for (const e of [1, -1]) {
    for (let k = 0; k < 9; k++) {
      const t = k / 8, z = 0.13 + t * 0.465, x = e * lerp(0.186, 0.118, t ** 1.5);
      const l = 0.036 + 0.03 * (k % 3 === 1) + 0.01 * Math.sin(k * 2.1);
      teeth.tube(head(x, -0.012, z), head(x - e * 0.008, -0.03 - l, z + 0.004), 0.02, 0.002, 6, IVORY, false);
      if (k < 7) low.tube(head(e * lerp(0.158, 0.104, t ** 1.4), -0.056, z + 0.03), head(e * lerp(0.15, 0.098, t ** 1.4), 0.004 + 0.012 * (k % 2), z + 0.032), 0.016, 0.002, 6, IVORY, false);
    }
    teeth.tube(head(e * 0.045, -0.014, 0.632), head(e * 0.042, -0.075, 0.628), 0.017, 0.002, 6, IVORY, false);
  }
  rig.add(teeth, 'head', 'tooth');
  rig.add(low, 'jaw', 'tooth');
  const tongue = new Geo(makeRng(105));
  tongue.loft([{ z: 0.02, y: 0.004, w: 0.07, h: 0.02 }, { z: 0.16, y: 0.014, w: 0.084, h: 0.026 }, { z: 0.32, y: 0.018, w: 0.08, h: 0.025 }, { z: 0.44, y: 0.016, w: 0.05, h: 0.018 }], 10, lin(0xff6f8d));
  rig.add(tongue, 'jaw', 'wet', { offset: J, crease: 70 });
  const nose = new Geo(makeRng(106));
  for (const e of [1, -1]) nose.blob(...head(e * 0.088, 0.13, 0.625), 0.021, 0.014, 0.02, lin(0x12332a), { detail: 1 });
  rig.add(nose, 'head', 'wet', { crease: 80 });

  // --- lentes (la mica va aparte)
  const spec = new Geo(makeRng(107));
  let prev = null;
  for (let i = 0; i <= 20; i++) {
    const f = -1.38 + (i / 20) * 2.76;
    const p = head(Math.sin(f) * 0.285, 0.3 - Math.abs(f) * 0.014, 0.018 + Math.cos(f) * 0.282);
    if (prev) spec.tube(prev, p, 0.021, 0.021, 7, WHITE);
    prev = p;
  }
  for (const e of [1, -1]) {
    spec.tube(head(e * 0.276, 0.22, 0.1), head(e * 0.285, 0.2, -0.17), 0.019, 0.013, 7, WHITE);
    spec.tube(head(e * 0.285, 0.2, -0.17), head(e * 0.27, 0.13, -0.235), 0.013, 0.011, 7, WHITE);
  }
  rig.add(spec, 'head', 'plastic', { crease: 60 });

  // --- cadena, medallón y paliacate
  const chain = new Geo(makeRng(108));
  const loop = (f) => {
    const q = (1 + Math.cos(f)) / 2;
    const o = [Math.sin(f) * 0.3, 1.75 - q * 0.2, 0.05 + Math.cos(f) * 0.3];
    // Se acomoda sobre el pecho.
    const c = [0, 1.72 - q * 0.12, 0.03];
    const dir = [o[0] - c[0], o[1] - c[1], o[2] - c[2]];
    const l = Math.hypot(...dir);
    let d = 0.1;
    while (d < 0.6 && s.distance(c[0] + (dir[0] / l) * d, c[1] + (dir[1] / l) * d, c[2] + (dir[2] / l) * d) < 0.008) d += 0.005;
    return c.map((v, i) => v + (dir[i] / l) * d);
  };
  for (let i = 0; i < 46; i++) chain.blob(...loop((i / 46) * Math.PI * 2), 0.0195, 0.0195, 0.0195, GOLD);
  const med = loop(0);
  chain.tube([0, med[1] - 0.075, med[2] - 0.004], [0, med[1] - 0.07, med[2] + 0.026], 0.07, 0.07, 18, GOLD);
  chain.tube([0, med[1] - 0.07, med[2] + 0.026], [0, med[1] - 0.069, med[2] + 0.033], 0.052, 0.048, 18, lin(0xffe08a));
  rig.add(chain, 'chest', 'gold', { crease: 50 });

  const scarf = new Geo(makeRng(109));
  const ring = (f, out, y) => {
    const c = [0, y, 0.085];
    let d = 0.08;
    while (d < 0.5 && s.distance(c[0] + Math.sin(f) * d, c[1], c[2] + Math.cos(f) * d) < 0) d += 0.005;
    return [c[0] + Math.sin(f) * (d + out), y - Math.cos(f) * 0.045, c[2] + Math.cos(f) * (d + out)];
  };
  const seg = 22;
  const folds = [[-0.004, 1.845], [0.03, 1.862], [0.036, 1.9], [0.022, 1.925], [0.034, 1.945], [0.03, 1.985], [0.0, 2.0]];
  for (let i = 0; i < seg; i++) for (let k = 0; k + 1 < folds.length; k++) {
    const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
    const wave = (f) => 0.008 * Math.sin(f * 5 + k);
    const [o0, y0] = folds[k], [o1, y1] = folds[k + 1];
    const tone = RED.map((c) => c * (k === 2 ? 0.7 : 1));
    scarf.quad(ring(a, o0 + wave(a), y0), ring(b, o0 + wave(b), y0), ring(b, o1 + wave(b), y1), ring(a, o1 + wave(a), y1), tone, [0, 1.92, 0.085]);
  }
  const bib = (u, v) => { // punta que cae al frente
    const y = 1.89 - v * 0.25;
    let d = 0.05;
    const x = u * 0.17 * (1 - v);
    while (d < 0.6 && s.distance(x, y, 0.05 + d) < 0.014) d += 0.005;
    return [x, y, 0.05 + d + 0.006 + 0.012 * Math.sin(u * 5 + v * 4) * (1 - v)];
  };
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    const u0 = i / 3 - 1, u1 = (i + 1) / 3 - 1, v0 = j / 6, v1 = (j + 1) / 6;
    const spot = (i + j) % 2 === 0 && j < 5;
    scarf.quad(bib(u0, v0), bib(u1, v0), bib(u1, v1), bib(u0, v1), spot ? RED : RED.map((c) => c * 0.86), [0, 1.8, -1]);
  }
  for (const [x, y, z, r] of [[0, 1.93, -0.15, 0.05], [0.035, 1.915, -0.165, 0.036], [-0.035, 1.945, -0.16, 0.036]]) scarf.blob(x, y, z, r, r * 0.9, r * 0.8, RED, { detail: 1 });
  rig.add(scarf, (x, y, z) => s.weights(x, y, z), 'cloth', { crease: 62 });

  // --- muñequeras, garras y tenis
  for (const [q, e] of [['L', 1], ['R', -1]]) {
    const el = P[`fore${q}`], grip = P[`hand${q}`];
    const band = new Geo(makeRng(110));
    const at = (t) => mix3(el, grip, t);
    band.tube(at(0.42), at(0.52), 0.062, 0.066, 12, WHITE);
    band.tube(at(0.52), at(0.6), 0.067, 0.067, 12, RED, false);
    band.tube(at(0.6), at(0.7), 0.066, 0.06, 12, WHITE);
    rig.add(band, `fore${q}`, 'cloth', { crease: 50 });
    const claw = new Geo(makeRng(111));
    for (const x of [-0.024, 0.024]) claw.tube([grip[0] + x, grip[1] - 0.03, grip[2] + 0.062], [grip[0] + x, grip[1] - 0.085, grip[2] + 0.05], 0.014, 0.001, 7, IVORY, false);
    rig.add(claw, `hand${q}`, 'tooth');
    const f = P[`foot${q}`];
    for (const [part, finish, crease] of shoe(e)) rig.add(part, `foot${q}`, finish, { offset: f, crease });
  }
  return rig.build();
}

function shoe(e) {
  const upper = new Geo(makeRng(112));
  upper.jitter = 0.015;
  const red = (q) => (q[2] > 0.118 ? WHITE : q[1] > 0.06 ? RED.map((c) => c * 0.9) : RED);
  upper.loft([
    { z: -0.128, y: 0.0, w: 0.05, h: 0.05, n: 2.3 }, { z: -0.105, y: 0.015, w: 0.072, h: 0.078, n: 2.5 }, { z: -0.05, y: 0.022, w: 0.082, h: 0.088, n: 2.5 },
    { z: 0.01, y: 0.008, w: 0.083, h: 0.074, n: 2.5 }, { z: 0.07, y: -0.01, w: 0.087, h: 0.058, n: 2.6 }, { z: 0.13, y: -0.024, w: 0.088, h: 0.046, n: 2.6 },
    { z: 0.175, y: -0.032, w: 0.076, h: 0.036, n: 2.4 }, { z: 0.2, y: -0.038, w: 0.05, h: 0.024, n: 2.2 },
  ], 20, red);
  upper.tube([0, 0.05, -0.04], [0, 0.118, -0.04], 0.082, 0.085, 16, RED, false);
  const sock = new Geo(makeRng(113));
  sock.tube([0, 0.09, -0.038], [0, 0.185, -0.036], 0.074, 0.078, 16, WHITE, false);
  sock.tube([0, 0.185, -0.036], [0, 0.198, -0.036], 0.078, 0.07, 16, WHITE, false);
  sock.tube([0, 0.14, -0.037], [0, 0.162, -0.037], 0.0785, 0.0785, 16, RED, false);
  const sole = new Geo(makeRng(114));
  sole.loft([
    { z: -0.142, y: -0.07, w: 0.05, h: 0.026, n: 3 }, { z: -0.12, y: -0.072, w: 0.076, h: 0.03, n: 4 }, { z: -0.04, y: -0.072, w: 0.09, h: 0.03, n: 4 },
    { z: 0.06, y: -0.072, w: 0.096, h: 0.028, n: 4 }, { z: 0.15, y: -0.07, w: 0.096, h: 0.027, n: 4 }, { z: 0.2, y: -0.066, w: 0.078, h: 0.025, n: 3.4 }, { z: 0.222, y: -0.062, w: 0.046, h: 0.02, n: 3 },
  ], 20, (q) => (q[1] < -0.088 ? lin(0xd8483e) : WHITE));
  for (let k = 0; k < 4; k++) sole.tube([-0.05, 0.072 - k * 0.021, 0.004 + k * 0.032], [0.05, 0.072 - k * 0.021, 0.004 + k * 0.032], 0.008, 0.008, 6, WHITE);
  sole.tri([e * 0.0905, -0.004, -0.06], [e * 0.0905, 0.03, 0.045], [e * 0.0915, -0.03, 0.07], WHITE, [0, 0, 0]);
  const claw = new Geo(makeRng(115));
  for (const x of [-0.045, 0, 0.045]) claw.tube([x, -0.036, 0.185], [x * 1.15, -0.058, 0.262], 0.019, 0.001, 8, IVORY, false);
  const pedal = new Geo(makeRng(116));
  pedal.box(0, -0.115, 0.03, 0.15, 0.022, 0.1, DARK);
  for (const s of [1, -1]) pedal.box(s * 0.05, -0.115, 0.084, 0.03, 0.018, 0.006, SPIKE);
  return [[upper, 'leather', 50], [sock, 'cloth', 50], [sole, 'rubber', 36], [claw, 'tooth', 50], [pedal, 'iron', 10]];
}

// Mica envolvente de los lentes.
export function lensGeo() {
  const pos = [], nor = [], idx = [];
  const N = 30;
  const rows = [0, 0.25, 0.5, 0.75, 1];
  for (let i = 0; i <= N; i++) {
    const f = -1.36 + (i / N) * 2.72;
    const nose = Math.exp(-((f / 0.3) ** 2));
    const top = 0.294 - Math.abs(f) * 0.014;
    const bot = 0.13 + nose * 0.07 + Math.max(0, Math.abs(f) - 0.85) * 0.12;
    for (const t of rows) {
      const y = top + (bot - top) * t, r = 1.03 + 0.03 * Math.sin(t * Math.PI) - t * 0.02;
      pos.push(Math.sin(f) * 0.275 * r, y, 0.018 + Math.cos(f) * 0.272 * r);
      const v = (0.5 - t) * 0.46;
      const l = Math.hypot(1, v);
      nor.push(Math.sin(f) / l, v / l, Math.cos(f) / l);
    }
    if (i < N) for (let o = 0; o < rows.length - 1; o++) { const k = i * rows.length + o, m = k + rows.length; idx.push(k, k + 1, m, m, k + 1, m + 1); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(idx);
  return g;
}

// --- bici ------------------------------------------------------------------

export const BIKE_BONES = ['frame', 'bars', 'wheelF', 'wheelR', 'crank'];

export function bikeGeo() {
  const rig = new Rig(BIKE_BONES);
  const o = HEADSET;
  const rear = [0, WHEEL, -0.58], front = [0, WHEEL, 0.6];

  const paint = new Geo(makeRng(105));
  paint.jitter = 0.01;
  const metal = new Geo(makeRng(106));
  metal.jitter = 0.01;
  const black = new Geo(makeRng(107));
  const T = (g, a, b, r0, r1, c, seg = 14) => g.tube(a, b, r0, r1 ?? r0, seg, c, true);
  const seat = [0, 0.9, -0.17];
  T(paint, BB, seat, 0.033, 0.03, FRAME);
  T(paint, BB, [0, 0.74, 0.455], 0.04, 0.038, FRAME);
  T(paint, [0, 0.84, -0.15], [0, 0.885, 0.42], 0.031, 0.033, FRAME);
  T(paint, [0, 0.7, 0.475], [0, 0.93, 0.415], 0.046, 0.046, FRAME);
  T(black, [0, 0.915, 0.42], [0, 0.945, 0.411], 0.052, 0.052, DARK);
  T(black, [0, 0.68, 0.48], [0, 0.71, 0.472], 0.052, 0.052, DARK);
  for (const s of [1, -1]) {
    T(paint, [s * 0.05, BB[1], -0.03], [s * 0.066, rear[1], rear[2]], 0.02, 0.016, FRAME, 10);
    T(paint, [s * 0.03, 0.86, -0.18], [s * 0.066, rear[1], rear[2]], 0.017, 0.014, FRAME, 10);
    T(metal, [s * 0.05, rear[1], rear[2]], [s * 0.084, rear[1], rear[2]], 0.02, 0.016, CHROME, 8);
    paint.box(s * 0.041, 0.53, 0.24, 0.004, 0.05, 0.16, DARK);
  }
  T(metal, [0, 0.9, -0.17], [0, 1.0, -0.2], 0.024, 0.024, CHROME);
  T(metal, [-0.055, BB[1], BB[2]], [0.055, BB[1], BB[2]], 0.05, 0.05, CHROME);
  const saddle = new Geo(makeRng(108));
  saddle.loft([
    { z: -0.38, y: 1.05, w: 0.07, h: 0.026, n: 2.4 }, { z: -0.35, y: 1.05, w: 0.108, h: 0.036, n: 2.6 }, { z: -0.28, y: 1.047, w: 0.125, h: 0.04, n: 2.6 }, { z: -0.2, y: 1.04, w: 0.095, h: 0.037, n: 2.5 },
    { z: -0.11, y: 1.035, w: 0.05, h: 0.031, n: 2.4 }, { z: -0.03, y: 1.03, w: 0.034, h: 0.025 }, { z: 0.0, y: 1.026, w: 0.018, h: 0.014 },
  ], 18, lin(0x7a3f22));
  const bottle = new Geo(makeRng(109));
  T(bottle, [0, 0.5, 0.115], [0, 0.66, 0.2], 0.043, 0.043, lin(0x2fb4ee));
  T(bottle, [0, 0.66, 0.2], [0, 0.695, 0.218], 0.026, 0.022, WHITE);
  const tail = new Geo(makeRng(110));
  tail.box(0, 0.93, -0.245, 0.05, 0.075, 0.03, lin(0xff2a1c));
  rig.add(paint, 'frame', 'paint');
  rig.add(metal, 'frame', 'chrome');
  rig.add(black, 'frame', 'iron');
  rig.add(saddle, 'frame', 'leather', { crease: 60 });
  rig.add(bottle, 'frame', 'plastic');
  rig.add(tail, 'frame', [0.3, 0, 0.6, 0]);

  // Horquilla y manubrio alto, tipo chopper: los bracitos no dan para más.
  const bar = new Geo(makeRng(111));
  bar.jitter = 0.01;
  const grips = new Geo(makeRng(112));
  const fringe = new Geo(makeRng(113));
  for (const s of [1, -1]) {
    T(bar, [s * 0.06, 0.66, 0.485], [s * 0.066, WHEEL, 0.6], 0.022, 0.018, CHROME);
    const path = [[0.1, 1.03, 0.43], [0.155, 1.032, 0.43], [0.18, 1.06, 0.431], [0.19, 1.1, 0.432], [0.215, 1.47, 0.44], [0.22, 1.51, 0.43], [0.225, 1.528, 0.4]];
    for (let i = 0; i + 1 < path.length; i++) T(bar, [s * path[i][0], path[i][1], path[i][2]], [s * path[i + 1][0], path[i + 1][1], path[i + 1][2]], 0.019, 0.019, CHROME, 12);
    for (let i = 0; i < 6; i++) {
      const a = [0.225, 1.528, 0.4], b = [0.257, 1.53, 0.262], t = i / 6;
      const p = mix3(a, b, t), q = mix3(a, b, t + 0.13);
      T(grips, [s * p[0], p[1], p[2]], [s * q[0], q[1], q[2]], 0.029, 0.031, DARK, 12);
    }
    for (let i = 0; i < 7; i++) { // flecos
      const a = [s * 0.258, 1.528, 0.262];
      fringe.tube(a, [s * (0.262 + i * 0.008), 1.39 - (i % 3) * 0.022, 0.215 - i * 0.008], 0.005, 0.003, 5, [RED, WHITE, SPIKE, FRAME][i % 4]);
    }
  }
  T(bar, [-0.1, 1.03, 0.43], [0.1, 1.03, 0.43], 0.021, 0.021, CHROME);
  T(bar, [0, 0.94, 0.413], [0, 1.03, 0.43], 0.027, 0.027, CHROME);
  T(bar, [-0.06, 0.67, 0.483], [0.06, 0.67, 0.483], 0.026, 0.026, CHROME);
  T(bar, [0, 0.9, 0.45], [0, 0.9, 0.5], 0.03, 0.06, CHROME, 18);
  T(bar, [0, 0.9, 0.5], [0, 0.9, 0.55], 0.062, 0.066, CHROME, 18);
  const lamp = new Geo(makeRng(114));
  T(lamp, [0, 0.9, 0.548], [0, 0.9, 0.558], 0.056, 0.05, lin(0xffe9b0), 18);
  const ding = new Geo(makeRng(115));
  ding.blob(0.1, 1.068, 0.44, 0.036, 0.028, 0.036, GOLD, { detail: 2 });
  rig.add(bar, 'bars', 'chrome', { crease: 50 });
  rig.add(grips, 'bars', 'rubber');
  rig.add(fringe, 'bars', 'plastic');
  rig.add(lamp, 'bars', [0.2, 0, 1, 0]);
  rig.add(ding, 'bars', 'gold', { crease: 60 });

  for (const [bone, at] of [['wheelF', front], ['wheelR', rear]]) wheel(rig, bone, at);

  const crank = new Geo(makeRng(116));
  for (const s of [1, -1]) crank.tube([s * 0.075, 0, 0], [s * 0.095, 0, s * CRANK], 0.022, 0.017, 10, CHROME);
  rig.add(crank, 'crank', 'chrome', { offset: BB });
  const ring = new Geo(makeRng(117));
  const torus = new TorusGeometry(0.105, 0.012, 8, 34).toNonIndexed();
  const p = torus.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    const q = (k) => [p.getZ(i + k) + 0.068, p.getY(i + k), p.getX(i + k)];
    ring.tri(q(0), q(2), q(1), lin(0x5b6068));
  }
  for (let k = 0; k < 5; k++) { const f = k * 1.2566; ring.tube([0.068, 0, 0], [0.068, Math.cos(f) * 0.1, Math.sin(f) * 0.1], 0.013, 0.01, 6, lin(0x5b6068), false); }
  rig.add(ring, 'crank', 'iron', { offset: BB, crease: 50 });
  return rig.build();
}

function wheel(rig, bone, at) {
  const N = 48;
  const p = (f, r, x) => [x, Math.cos(f) * r, Math.sin(f) * r];
  // Perfil de la llanta: se gira alrededor del eje.
  const lathe = (profile, col, seed) => {
    const g = new Geo(makeRng(seed));
    g.jitter = 0.01;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2, mid = (a + b) / 2;
      for (let k = 0; k + 1 < profile.length; k++) {
        const [r0, x0] = profile[k], [r1, x1] = profile[k + 1];
        const c = typeof col === 'function' ? col(k) : col;
        g.quad(p(a, r0, x0), p(b, r0, x0), p(b, r1, x1), p(a, r1, x1), c, p(mid, (r0 + r1) / 2 < 0.312 && profile.length < 5 ? 0.33 : 0.33, 0));
      }
    }
    return g;
  };
  const tire = [[0.305, 0.022], [0.318, 0.036], [0.336, 0.039], [0.352, 0.03], [0.36, 0.012], [0.36, -0.012], [0.352, -0.03], [0.336, -0.039], [0.318, -0.036], [0.305, -0.022]];
  rig.add(lathe(tire, (k) => (k === 1 || k === 7 ? WHITE : TIRE), 120), bone, 'tire', { offset: at, crease: 50 });
  const rim = [[0.306, 0.024], [0.3, 0.026], [0.284, 0.014], [0.284, -0.014], [0.3, -0.026], [0.306, -0.024]];
  const g = new Geo(makeRng(121));
  g.jitter = 0.01;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
    for (let k = 0; k + 1 < rim.length; k++) {
      const [r0, x0] = rim[k], [r1, x1] = rim[k + 1];
      g.quad(p(a, r0, x0), p(b, r0, x0), p(b, r1, x1), p(a, r1, x1), CHROME, p((a + b) / 2, 0.308, 0));
    }
  }
  for (let k = 0; k < 20; k++) {
    const f = (k / 20) * Math.PI * 2, x = k % 2 ? 0.035 : -0.035;
    g.tube([x, Math.cos(f + 0.25) * 0.04, Math.sin(f + 0.25) * 0.04], [0, Math.cos(f) * 0.29, Math.sin(f) * 0.29], 0.0045, 0.0045, 4, CHROME, false);
  }
  g.tube([-0.055, 0, 0], [0.055, 0, 0], 0.036, 0.036, 14, CHROME);
  rig.add(g, bone, 'chrome', { offset: at, crease: 46 });
  // Tira de LED en el rin: se enciende al oscurecer.
  const led = new Geo(makeRng(122));
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
    const c = mix3(lin(0x19d3ff), lin(0xff3fb4), 0.5 + 0.5 * Math.sin(a * 2));
    for (const e of [1, -1]) led.quad(p(a, 0.298, e * 0.0275), p(b, 0.298, e * 0.0275), p(b, 0.289, e * 0.021), p(a, 0.289, e * 0.021), c, [0, 0, 0]);
  }
  rig.add(led, bone, [0.4, 0, 0.5, 0], { offset: at });
}
