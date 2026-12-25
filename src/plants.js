// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Plantas y rocas low-poly. Cada función devuelve una sola geometría con sus
// colores, lista para dibujarse cientos de veces con instancias.

import { Matrix4 } from '../vendor/three/three.js';
import { Geo, lin } from './gfx.js';
import { makeRng } from './rng.js';

const W = [1, 1, 1];
const TRUNK = lin(0x6b4a36);

// Capa de pino: cono con orilla dentada y panza oscura.
function skirt(g, y0, y1, r, seg, col, turn, droop = 0.16) {
  const tip = [0, y1, 0];
  const ring = [];
  for (let i = 0; i < seg * 2; i++) {
    const f = turn + (i / (seg * 2)) * Math.PI * 2;
    const out = i % 2 === 0;
    const q = r * (out ? 1 : 0.7);
    ring.push([Math.cos(f) * q, y0 + (out ? -droop * r : droop * r * 0.7), Math.sin(f) * q]);
  }
  const belly = [0, y0 + r * 0.24, 0];
  const dark = col.map((c) => c * 0.5);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    g.tri(a, b, tip, col, [0, y0 + 0.1, 0]);
    g.tri(a, belly, b, dark, [0, y1, 0]);
  }
}

export function pine(seed = 1, { h = 7.2, r = 1.75, layers = 4, seg = 6 } = {}) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.09;
  g.aux = (q) => Math.max(0, q[1] / h) ** 1.6;
  g.tube([0, -0.6, 0], [0, h * 0.4, 0], 0.2, 0.12, 5, TRUNK, false);
  for (let i = 0; i < layers; i++) {
    const t = i / layers;
    const y0 = h * (0.17 + t * 0.62);
    const rr = r * (1 - t * 0.74);
    const k = 0.78 + t * 0.3;
    skirt(g, y0, y0 + h * 0.36 * (1 - t * 0.28), rr, seg, [k, k, k], i * 0.9);
  }
  return g.build({ aux: true });
}

export function broadleaf(seed = 2) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.1;
  g.aux = (q) => Math.max(0, (q[1] - 1) / 5);
  g.tube([0, -0.5, 0], [0.1, 2.5, 0.05], 0.24, 0.15, 6, TRUNK, false);
  g.tube([0.08, 1.7, 0.03], [0.95, 3, 0.3], 0.1, 0.06, 4, TRUNK, false);
  g.tube([0.08, 1.9, 0.03], [-0.8, 3.1, -0.4], 0.1, 0.06, 4, TRUNK, false);
  const c = (k) => (q) => { const v = k * (0.7 + 0.13 * Math.max(0, q[1] - 2)); return [v, v, v]; };
  g.blob(0.05, 4.2, 0, 1.7, 1.45, 1.6, c(1), { detail: 1, rough: 0.09 });
  g.blob(1.15, 3.3, 0.4, 1.05, 0.9, 1.0, c(0.96), { rough: 0.08 });
  g.blob(-1.05, 3.4, -0.45, 1.1, 0.95, 1.05, c(0.98), { rough: 0.08 });
  g.blob(0.2, 3.2, -1.05, 0.95, 0.8, 0.9, c(0.9), { rough: 0.08 });
  return g.build({ aux: true });
}

export function birch(seed = 3) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.08;
  g.aux = (q) => Math.max(0, (q[1] - 1) / 5);
  const white = lin(0xece6da), mark = lin(0x4a4440);
  let y = -0.4;
  for (let i = 0; i < 9; i++) {
    const n = y + (i % 3 === 2 ? 0.16 : 0.62);
    g.tube([Math.sin(y) * 0.05, y, 0], [Math.sin(n) * 0.05, n, 0], 0.13 - i * 0.007, 0.123 - i * 0.007, 5, i % 3 === 2 ? mark : white, false);
    y = n;
  }
  const c = (q) => { const v = 0.74 + 0.1 * Math.max(0, q[1] - 2.4); return [v, v, v]; };
  g.blob(0, 5, 0, 1.0, 1.5, 1.0, c, { detail: 1, rough: 0.1 });
  g.blob(0.55, 3.8, 0.25, 0.8, 0.85, 0.75, c, { rough: 0.1 });
  g.blob(-0.5, 3.6, -0.3, 0.78, 0.8, 0.72, c, { rough: 0.1 });
  return g.build({ aux: true });
}

// Helecho arborescente: el árbol jurásico por excelencia.
export function treefern(seed = 4) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.09;
  g.aux = (q) => Math.max(0, (q[1] - 2) / 4);
  let p = [0, -0.5, 0];
  for (let i = 0; i < 5; i++) {
    const n = [Math.sin(i * 0.5) * 0.28, p[1] + 1.02, Math.cos(i * 0.6) * 0.14 - 0.14];
    g.tube(p, n, 0.27 - i * 0.025, 0.19 - i * 0.02, 6, lin(i % 2 ? 0x5a4334 : 0x6e533f), false);
    p = n;
  }
  frond(g, p, 11, 2.75, 0.44, 0.75, 1);
  frond(g, [p[0], p[1] + 0.12, p[2]], 7, 1.9, 0.36, 1.25, 1.18);
  return g.build({ aux: true });
}

// Hojas largas que salen de un centro y se doblan por su peso.
function frond(g, c, n, len, wid, lift, k) {
  for (let i = 0; i < n; i++) {
    const f = (i / n) * Math.PI * 2 + g.rng() * 0.3;
    const cs = Math.cos(f), sn = Math.sin(f);
    const pts = [0, 0.34, 0.7, 1].map((t) => [c[0] + cs * len * t, c[1] + lift * Math.sin(t * 2.5) * 0.9 - t * t * 0.75, c[2] + sn * len * t]);
    const ws = [0.08, wid, wid * 0.8, 0.02];
    for (let j = 0; j < 3; j++) {
      const a = pts[j], b = pts[j + 1];
      const wa = ws[j], wb = ws[j + 1];
      const drop = 0.16;
      const L = (q, w) => [q[0] - sn * w, q[1] - drop * (w / wid), q[2] + cs * w];
      const R = (q, w) => [q[0] + sn * w, q[1] - drop * (w / wid), q[2] - cs * w];
      const v = k * (0.72 + j * 0.16);
      const v2 = v * 0.82;
      g.tri(a, b, L(b, wb), [v, v, v]);
      g.tri(a, L(b, wb), L(a, wa), [v, v, v]);
      g.tri(a, R(b, wb), b, [v2, v2, v2]);
      g.tri(a, R(a, wa), R(b, wb), [v2, v2, v2]);
    }
  }
}

export function fern(seed = 5) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.12;
  g.aux = (q) => Math.hypot(q[0], q[2]) * 0.6;
  frond(g, [0, 0.02, 0], 8, 0.95, 0.17, 0.75, 1);
  return g.build({ aux: true });
}

export function bush(seed = 6) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.12;
  g.aux = (q) => q[1] * 0.5;
  const c = (q) => { const v = 0.72 + 0.34 * q[1]; return [v, v, v]; };
  g.blob(0, 0.32, 0, 0.72, 0.56, 0.68, c, { rough: 0.14 });
  g.blob(0.5, 0.22, 0.24, 0.44, 0.38, 0.42, c, { rough: 0.14 });
  g.blob(-0.42, 0.2, 0.3, 0.4, 0.34, 0.4, c, { rough: 0.14 });
  return g.build({ aux: true });
}

export function maguey(seed = 7) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.08;
  const leaf = (f, tilt, len, w, k) => {
    const cs = Math.cos(f), sn = Math.sin(f);
    const at = (t, s, up) => {
      const o = Math.sin(tilt) * len * t, y = Math.cos(tilt) * len * t + up;
      return [cs * o - sn * s, y + 0.05, sn * o + cs * s];
    };
    const m = at(0.42, 0, -0.05), tip = at(1, 0, 0.03);
    const a = at(0, w * 0.6, 0), b = at(0, -w * 0.6, 0), c = at(0.45, w, 0.07), d = at(0.45, -w, 0.07);
    const l = [k, k, k], r = [k * 0.84, k * 0.84, k * 0.84];
    const base = at(0, 0, -0.05);
    g.tri(base, a, c, l); g.tri(base, c, m, l); g.tri(m, c, tip, l);
    g.tri(base, d, b, r); g.tri(base, m, d, r); g.tri(m, tip, d, r);
  };
  for (let i = 0; i < 9; i++) leaf(i * 0.698 + 0.1, 1.12, 1.35, 0.17, 0.86);
  for (let i = 0; i < 7; i++) leaf(i * 0.897 + 0.4, 0.72, 1.45, 0.16, 1);
  for (let i = 0; i < 4; i++) leaf(i * 1.57, 0.26, 1.4, 0.13, 1.12);
  return g.build();
}

export function nopal(seed = 8) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.07;
  // Penca: óvalo de diez lados con dos caras abombadas.
  const pad = (x, y, z, s, lean, turn) => {
    const m = new Matrix4().makeRotationY(turn).setPosition(x, y, z).multiply(new Matrix4().makeRotationZ(lean));
    g.at(m, () => {
      const rim = Array.from({ length: 9 }, (_, i) => {
        const f = (i / 9) * Math.PI * 2 - Math.PI / 2;
        return [Math.cos(f) * s * (0.6 + 0.1 * Math.sin(f)), s * 0.88 + Math.sin(f) * s * 0.92, 0];
      });
      for (const e of [1, -1]) {
        const c = [0, s * 0.95, e * s * 0.2];
        for (let i = 0; i < 9; i++) {
          const v = 0.8 + 0.2 * (rim[i][1] / s) - (e < 0 ? 0.08 : 0);
          g.tri(rim[i], rim[(i + 1) % 9], c, [v, v, v], [0, s * 0.9, 0]);
        }
      }
    });
  };
  pad(0, -0.1, 0, 0.62, 0, 0.2);
  pad(0.22, 0.86, 0.05, 0.5, -0.42, 0.5);
  pad(-0.24, 0.84, -0.04, 0.52, 0.48, -0.1);
  pad(0.62, 1.5, 0.12, 0.38, -0.7, 0.9);
  pad(-0.42, 1.58, -0.1, 0.4, 0.22, 0.4);
  const tuna = lin(0xd9365f);
  for (const [x, y, z] of [[-0.62, 2.28, -0.12], [-0.42, 2.38, -0.12], [1.12, 1.98, 0.2], [0.42, 1.76, 0.05], [-0.72, 1.6, -0.05]]) g.tube([x, y - 0.09, z], [x, y + 0.1, z], 0.075, 0.045, 5, tuna);
  return g.build();
}

export function rock(seed = 9) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.1;
  const c = (q) => { const v = 0.8 + 0.24 * q[1]; return [v, v, v]; };
  g.blob(0, 0.28, 0, 0.8, 0.62, 0.7, c, { detail: 1, rough: 0.16 });
  g.blob(0.66, 0.1, 0.3, 0.36, 0.3, 0.34, c, { rough: 0.16 });
  return g.build();
}

export function grass(seed = 10) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.12;
  g.aux = (q) => Math.max(0, q[1]) * 1.6;
  for (let i = 0; i < 7; i++) {
    const f = (i / 7) * Math.PI * 2 + g.rng();
    const o = 0.05 + g.rng() * 0.1;
    const h = 0.3 + g.rng() * 0.3;
    const w = 0.035 + g.rng() * 0.02;
    const cs = Math.cos(f), sn = Math.sin(f);
    const a = [cs * o - sn * w, -0.03, sn * o + cs * w];
    const b = [cs * o + sn * w, -0.03, sn * o - cs * w];
    const t = [cs * (o + h * 0.42), h, sn * (o + h * 0.42)];
    const k = 0.74 + g.rng() * 0.2;
    // Base más oscura que la punta: da profundidad sin sombras.
    const s = g.c.length;
    g.tri(a, b, t, [k, k, k]);
    for (let v = 0; v < 3; v++) if (g.p[s + v * 3 + 1] > 0.1) for (let q = 0; q < 3; q++) g.c[s + v * 3 + q] *= 1.45;
  }
  const geo = g.build({ aux: true });
  const n = geo.attributes.normal; // luz como la del suelo: el pasto se integra
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return geo;
}

export function flower(seed = 11) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.06;
  g.aux = (q) => Math.max(0, q[1]) * 1.4;
  const stem = lin(0x4f8a3c), eye = lin(0xffd23f);
  for (let k = 0; k < 4; k++) {
    const x = (g.rng() - 0.5) * 0.6, z = (g.rng() - 0.5) * 0.6, h = 0.24 + g.rng() * 0.2;
    g.tri([x - 0.014, 0, z], [x + 0.014, 0, z], [x, h, z], stem);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.283, b = a + 0.95;
      g.tri([x, h, z], [x + Math.cos(b) * 0.095, h + 0.035, z + Math.sin(b) * 0.095], [x + Math.cos(a) * 0.095, h + 0.035, z + Math.sin(a) * 0.095], W);
    }
    g.blob(x, h + 0.015, z, 0.03, 0.024, 0.03, eye);
  }
  return g.build({ aux: true });
}

export function mushroom(seed = 12) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.05;
  const stem = lin(0xefe3cf), dot = lin(0xfff6e6), gill = lin(0xd9b999);
  const one = (x, z, s, lean) => {
    const top = [x + lean * s, 1.05 * s, z];
    g.tube([x, -0.1, z], top, 0.17 * s, 0.11 * s, 6, stem, false);
    const ring = (r, y) => Array.from({ length: 8 }, (_, i) => [top[0] + Math.cos(i * 0.7854) * r * s, top[1] + y * s, z + Math.sin(i * 0.7854) * r * s]);
    const A = ring(0.66, -0.06), B = ring(0.46, 0.24), tip = [top[0], top[1] + 0.4 * s, z];
    const ref = [top[0], top[1] - 0.05 * s, z];
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      g.quad(A[i], A[j], B[j], B[i], W, ref);
      g.tri(B[i], B[j], tip, W, ref);
      g.tri(A[i], [top[0], top[1] - 0.02 * s, z], A[j], gill);
      if (i % 2 === 0) g.blob((A[i][0] + B[i][0]) / 2, (A[i][1] + B[i][1]) / 2 + 0.02 * s, (A[i][2] + B[i][2]) / 2, 0.075 * s, 0.05 * s, 0.075 * s, dot);
    }
  };
  one(0, 0, 1, 0.08);
  one(0.62, 0.3, 0.55, -0.1);
  one(-0.4, 0.45, 0.42, 0.12);
  return g.build();
}

export function stump(seed = 13) {
  const g = new Geo(makeRng(seed));
  g.tube([0, -0.3, 0], [0, 0.55, 0], 0.46, 0.34, 8, TRUNK, false);
  g.tube([0, 0.5, 0], [0, 0.552, 0], 0.34, 0.335, 8, lin(0xd9b078), true);
  g.tube([0.3, 0.1, 0.1], [0.75, -0.15, 0.3], 0.13, 0.06, 5, TRUNK, false);
  g.tube([-0.3, 0.1, -0.05], [-0.7, -0.15, -0.2], 0.13, 0.06, 5, TRUNK, false);
  return g.build();
}

// --- versiones simples para la distancia -----------------------------------

const grey = (k) => [k, k, k];

export function pineFar(h = 7.2, r = 1.75) {
  const g = new Geo(makeRng(41));
  g.jitter = 0.06;
  g.tube([0, -0.6, 0], [0, h * 0.2, 0], 0.2, 0.16, 3, TRUNK, false);
  for (let i = 0; i < 3; i++) g.tube([0, h * (0.15 + i * 0.25), 0], [0, h * (0.58 + i * 0.21), 0], r * (0.92 - i * 0.25), 0, 5, grey(0.7 + i * 0.13), false);
  return g.build({ aux: true });
}

export function broadleafFar(tall = false) {
  const g = new Geo(makeRng(42));
  g.jitter = 0.07;
  g.tube([0, -0.5, 0], [0, 3, 0], 0.22, 0.14, 3, tall ? lin(0xece6da) : TRUNK, false);
  const c = (q) => grey(0.72 + 0.11 * Math.max(0, q[1] - 2.4));
  if (tall) g.blob(0, 4.5, 0, 1.05, 1.95, 1.0, c, { rough: 0.1 });
  else {
    g.blob(0, 4, 0, 1.95, 1.5, 1.8, c, { rough: 0.1 });
    g.blob(0.9, 3.1, 0.4, 1.1, 0.8, 1, c, { rough: 0.1 });
  }
  return g.build({ aux: true });
}

export function treefernFar() {
  const g = new Geo(makeRng(43));
  g.jitter = 0.08;
  g.tube([0, -0.5, 0], [0.1, 4.6, -0.3], 0.26, 0.15, 3, lin(0x634a39), false);
  for (let i = 0; i < 8; i++) {
    const f = i * 0.785, cs = Math.cos(f), sn = Math.sin(f), c = [0.1, 4.6, -0.3];
    const a = [c[0] + cs * 1.5 - sn * 0.5, 5.15, c[2] + sn * 1.5 + cs * 0.5], b = [c[0] + cs * 1.5 + sn * 0.5, 5.15, c[2] + sn * 1.5 - cs * 0.5];
    g.tri(c, a, b, grey(0.9));
    g.tri(a, b, [c[0] + cs * 2.8, 4.3, c[2] + sn * 2.8], grey(1.05));
  }
  return g.build({ aux: true });
}

export function blobFar(rx, ry, y) {
  const g = new Geo(makeRng(44));
  g.jitter = 0.08;
  g.blob(0, y, 0, rx, ry, rx * 0.9, (q) => grey(0.8 + 0.24 * q[1]), { rough: 0.14 });
  return g.build({ aux: true });
}

export function magueyFar() {
  const g = new Geo(makeRng(45));
  g.jitter = 0.08;
  for (let i = 0; i < 9; i++) {
    const f = i * 0.698, t = i % 2 ? 0.5 : 1.05, cs = Math.cos(f), sn = Math.sin(f), o = Math.sin(t) * 1.35, y = Math.cos(t) * 1.35;
    g.tri([-sn * 0.17, 0, cs * 0.17], [sn * 0.17, 0, -cs * 0.17], [cs * o, y, sn * o], grey(0.9 + (i % 2) * 0.16));
  }
  return g.build({ aux: true });
}

export function nopalFar() {
  const g = new Geo(makeRng(46));
  g.jitter = 0.06;
  for (const [x, y, s, l] of [[0, 0.5, 0.62, 0], [0.4, 1.4, 0.5, -0.4], [-0.42, 1.45, 0.52, 0.4]]) {
    const top = [x - l * 0.7, y + s, 0], bot = [x + l * 0.7, y - s, 0];
    g.tri(bot, [x + s * 0.62, y, 0.05], top, grey(1));
    g.tri(bot, top, [x - s * 0.62, y, -0.05], grey(0.88));
  }
  return g.build({ aux: true });
}
