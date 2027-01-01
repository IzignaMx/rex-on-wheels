// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Escultor: convierte volúmenes simples (conos redondeados, elipsoides, cajas) en una
// sola piel continua, con pesos para cada hueso.
//
// 1. Cada volumen es una función de distancia y pertenece a un hueso. Se funden con
//    una unión suave, como si fueran de barro.
// 2. La superficie se saca con "surface nets" y solo se evalúa cerca de ella.
// 3. Los pesos de cada vértice salen de qué tan cerca está de los volúmenes de cada
//    hueso: por eso las articulaciones se doblan sin cortes.

const hyp = Math.hypot;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// Cono con puntas redondas de a hacia b (fórmula de Inigo Quilez).
export function cone(bone, a, b, ra, rb, k = 0.07) {
  const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2 || 1e-9;
  const rr = ra - rb;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return {
    bone, k, c, r: Math.sqrt(l2) / 2 + Math.max(ra, rb),
    d(x, y, z) {
      const px = x - a[0], py = y - a[1], pz = z - a[2];
      const q = px * ba[0] + py * ba[1] + pz * ba[2];
      const w = q - l2;
      const ex = px * l2 - ba[0] * q, ey = py * l2 - ba[1] * q, ez = pz * l2 - ba[2] * q;
      const x2 = ex * ex + ey * ey + ez * ez;
      const y2 = q * q * l2;
      const z2 = w * w * l2;
      const s = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(w) * a2 * z2 > s) return Math.sqrt(x2 + z2) * il2 - rb;
      if (Math.sign(q) * a2 * y2 < s) return Math.sqrt(x2 + y2) * il2 - ra;
      return (Math.sqrt(x2 * a2 * il2) + q * rr) * il2 - ra;
    },
  };
}

export function ball(bone, c, rad, k = 0.06) {
  const [rx, ry, rz] = rad;
  return {
    bone, k, c, r: Math.max(rx, ry, rz),
    d(x, y, z) {
      const px = x - c[0], py = y - c[1], pz = z - c[2];
      const k0 = hyp(px / rx, py / ry, pz / rz);
      const k1 = hyp(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
      return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
    },
  };
}

// Caja de orillas redondas que se adelgaza a lo largo de Z: hocico y mandíbula.
// `at(t)` da { w, h, y } para t de 0 (atrás) a 1 (punta). `flat` corta en plano por
// debajo (o por encima, si `side` es -1) de una altura: el paladar.
export function snout(bone, o, z0, z1, at, round, { k = 0.05, flat = null, side = 1 } = {}) {
  const len = z1 - z0;
  return {
    bone, k, c: [o[0], o[1], o[2] + (z0 + z1) / 2], r: len / 2 + 0.3,
    d(x, y, z) {
      const q = z - o[2];
      const s = at(clamp01((q - z0) / len));
      const dx = Math.abs(x - o[0]) - (s.w - round), dy = Math.abs(y - o[1] - s.y) - (s.h - round);
      const dz = Math.abs(q - (z0 + z1) / 2) - (len / 2 - round);
      const d = Math.min(Math.max(dx, dy, dz), 0) + hyp(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) - round;
      if (flat === null) return d;
      const e = (flat - y) * side;
      const m = Math.max(0.025 - Math.abs(d - e), 0) / 0.025;
      return Math.max(d, e) + m * m * 0.00625;
    },
  };
}

// Unión suave de una lista de volúmenes.
function f(list, x, y, z) {
  let d = 1e3;
  for (const p of list) {
    const dx = x - p.c[0], dy = y - p.c[1], dz = z - p.c[2];
    const far = d + p.k + p.r; // más lejos que esto ya no cambia nada
    if (far > 0 ? dx * dx + dy * dy + dz * dz > far * far : d < -p.k - p.r) continue;
    const e = p.d(x, y, z);
    const h = Math.max(p.k - Math.abs(d - e), 0) / p.k;
    d = Math.min(d, e) - h * h * p.k * 0.25;
  }
  return d;
}

// Devuelve { position, normal, ao, index, weights(x, y, z) } de la piel.
export function skin(parts, cell) {
  const adds = parts;
  const lo = [1e3, 1e3, 1e3], hi = [-1e3, -1e3, -1e3];
  for (const p of adds) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i], p.c[i] - p.r - 0.06);
    hi[i] = Math.max(hi[i], p.c[i] + p.r + 0.06);
  }
  const B = 8;
  const blocks = lo.map((v, i) => Math.ceil((hi[i] - v) / (cell * B)));
  const [NX, NY, NZ] = blocks.map((b) => b * B + 1);
  const grid = new Float32Array(NX * NY * NZ).fill(NaN);
  const half = (cell * B * Math.sqrt(3)) / 2;
  const active = [];

  // Por bloque: solo los volúmenes que le quedan cerca.
  const near = new Map();
  const close = (x, y, z, reach) => adds.map((p) => [Math.sqrt((x - p.c[0]) ** 2 + (y - p.c[1]) ** 2 + (z - p.c[2]) ** 2) - p.r, p])
    .filter((q) => q[0] < reach + 0.12).sort((a, b) => a[0] - b[0]).map((q) => q[1]);
  for (let bk = 0; bk < blocks[2]; bk++) for (let bj = 0; bj < blocks[1]; bj++) for (let bi = 0; bi < blocks[0]; bi++) {
    const x = lo[0] + (bi + 0.5) * B * cell, y = lo[1] + (bj + 0.5) * B * cell, z = lo[2] + (bk + 0.5) * B * cell;
    const list = close(x, y, z, half);
    if (!list.length || Math.abs(f(list, x, y, z)) > half * 1.6) continue;
    near.set(bi + blocks[0] * (bj + blocks[1] * bk), list);
    let inside = false, outside = false;
    for (let k = 0; k <= B; k++) for (let j = 0; j <= B; j++) for (let i = 0; i <= B; i++) {
      const gi = bi * B + i, gj = bj * B + j, gk = bk * B + k;
      const n = gi + NX * (gj + NY * gk);
      if (grid[n] !== grid[n]) grid[n] = f(list, lo[0] + gi * cell, lo[1] + gj * cell, lo[2] + gk * cell);
      if (grid[n] < 0) inside = true;
      else outside = true;
    }
    if (inside && outside) active.push([bi, bj, bk]);
  }

  const pos = [];
  const index = [];
  const slot = (x, y, z) => Math.floor((x - lo[0]) / (B * cell)) + blocks[0] * (Math.floor((y - lo[1]) / (B * cell)) + blocks[1] * Math.floor((z - lo[2]) / (B * cell)));
  const listAt = (x, y, z) => near.get(slot(x, y, z)) ?? adds;
  // Vecinos a medio metro, para la oclusión y los pesos: se calculan una vez por bloque.
  const broad = new Map();
  const around = (x, y, z) => {
    const k = slot(x, y, z);
    let list = broad.get(k);
    if (!list) {
      const mid = [x, y, z].map((v, i) => lo[i] + (Math.floor((v - lo[i]) / (B * cell)) + 0.5) * B * cell);
      broad.set(k, (list = close(...mid, half + 0.3)));
    }
    return list;
  };

  // Un vértice por celda que la superficie atraviesa, en el promedio de los cruces.
  const STEP = [1, NX, NX * NY];
  const vert = new Int32Array(NX * NY * NZ).fill(-1);
  const EDGE = [];
  for (let a = 0; a < 8; a++) for (let b = 0; b < 3; b++) if (!(a & (1 << b))) EDGE.push(a, b);
  const at = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => (c & 1) + ((c >> 1) & 1) * NX + (c >> 2) * NX * NY);
  for (const [bi, bj, bk] of active) for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
    const gi = bi * B + i, gj = bj * B + j, gk = bk * B + k;
    const n0 = gi + NX * (gj + NY * gk);
    let mask = 0;
    for (let c = 0; c < 8; c++) if (grid[n0 + at[c]] < 0) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, n = 0;
    for (let q = 0; q < EDGE.length; q += 2) {
      const a = EDGE[q], ax = EDGE[q + 1], b = a | (1 << ax);
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const va = grid[n0 + at[a]], vb = grid[n0 + at[b]];
      const t = va / (va - vb);
      x += (a & 1) + (ax === 0 ? t : 0);
      y += ((a >> 1) & 1) + (ax === 1 ? t : 0);
      z += (a >> 2) + (ax === 2 ? t : 0);
      n++;
    }
    vert[n0] = pos.length / 3;
    pos.push(lo[0] + (gi + x / n) * cell, lo[1] + (gj + y / n) * cell, lo[2] + (gk + z / n) * cell);
  }

  // Un cuadro por cada arista de la cuadrícula que cruza la superficie.
  for (const [bi, bj, bk] of active) for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
    const n0 = bi * B + i + NX * (bj * B + j + NY * (bk * B + k));
    const s = grid[n0] < 0;
    for (let ax = 0; ax < 3; ax++) {
      if (grid[n0 + STEP[ax]] < 0 === s) continue;
      const u = STEP[(ax + 1) % 3], w = STEP[(ax + 2) % 3];
      const a = vert[n0], b = vert[n0 - u], c = vert[n0 - u - w], d = vert[n0 - w];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      if (s) index.push(a, b, c, a, c, d);
      else index.push(d, c, b, d, b, a);
    }
  }

  const count = pos.length / 3;
  const position = new Float32Array(pos);
  const normal = new Float32Array(count * 3);
  const ao = new Float32Array(count);
  const e = cell * 0.5;
  const g = [0, 0, 0];
  const grad = (list, x, y, z) => {
    g[0] = f(list, x + e, y, z) - f(list, x - e, y, z);
    g[1] = f(list, x, y + e, z) - f(list, x, y - e, z);
    g[2] = f(list, x, y, z + e) - f(list, x, y, z - e);
    const l = hyp(...g) || 1;
    g[0] /= l; g[1] /= l; g[2] /= l;
  };
  for (let n = 0; n < count; n++) {
    let [x, y, z] = [position[n * 3], position[n * 3 + 1], position[n * 3 + 2]];
    const list = listAt(x, y, z);
    for (let t = 0; t < 2; t++) { // se asienta justo sobre la superficie
      grad(list, x, y, z);
      const d = Math.max(-cell, Math.min(cell, f(list, x, y, z)));
      x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
    }
    grad(list, x, y, z);
    position.set([x, y, z], n * 3);
    normal.set(g, n * 3);
    // Oclusión: qué tan pronto se topa con otra parte del cuerpo al alejarse.
    let o = 0;
    const wide = around(x, y, z);
    for (const [h, w] of [[0.05, 1], [0.12, 0.6], [0.24, 0.35]]) o += Math.max(0, h - f(wide, x + g[0] * h, y + g[1] * h, z + g[2] * h)) * (w / h);
    ao[n] = clamp01(1 - o * 0.52);
  }

  // Hasta cuatro huesos por vértice.
  const weights = (x, y, z, sharp = 22) => {
    const sum = new Map();
    for (const p of around(x, y, z)) {
      const d = p.d(x, y, z) + (p.shy ?? 0);
      if (d > 0.4) continue;
      const w = Math.exp(-Math.max(d, -0.12) * sharp);
      sum.set(p.bone, Math.max(sum.get(p.bone) ?? 0, w));
    }
    const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = top.reduce((s, q) => s + q[1], 0) || 1;
    return top.map(([b, w]) => [b, w / total]);
  };
  return { position, normal, ao, index, weights, count, distance: (x, y, z) => f(around(x, y, z), x, y, z) };
}
