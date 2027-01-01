// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Altura del terreno en cualquier punto (x, z). Función pura y determinista:
// el mismo punto da siempre la misma altura, por eso las losetas embonan solas.
//
// 1. El terreno "natural" es un promedio ponderado de las alturas del camino
//    cercano, más la ladera de cada lado, colinas y montañas lejanas.
// 2. Junto al camino se aplana hasta quedar justo debajo de la superficie.
// 3. Al final se excavan ríos y lagos.

import { ROAD } from './config.js';
import { clamp, lerp, makeNoise, smoothstep } from './rng.js';

// A lo lejos el terreno se hunde poco a poco: así nunca se ve un corte en la
// orilla del mundo, sino una loma que se pierde en la bruma.
export const sink = (d) => 135 * smoothstep(148, 232, d) ** 1.4;

export const REACH = 262; // radio de influencia del camino
const REACH2 = REACH * REACH;
const STEP = 6; // se toma una muestra del camino cada 6 m

export class Terrain {
  constructor(route) {
    this.route = route;
    this.noise = makeNoise(route.seed ^ 0x51ab);
    this.rivers = [];
    this.lakes = [];
    this.seen = new Set();
  }

  // Convierte los rasgos de la ruta (río, lago) en geometría del terreno.
  // Hay que llamarla después de extender la ruta y antes de crear losetas.
  sync() {
    for (const f of this.route.features) {
      if (this.seen.has(f)) continue;
      this.seen.add(f);
      if (f.kind === 'river') {
        this.rivers.push({ x: f.x, z: f.z, y: f.y - f.depth, half: f.half, bank: f.bank, s: f.s, ref: f });
      } else if (f.kind === 'lake') {
        const sx = Math.sin(f.h) * f.side;
        const sz = -Math.cos(f.h) * f.side;
        this.lakes.push({
          x: f.x + sx * f.off, z: f.z + sz * f.off, y: f.y - 1.7,
          rx: f.rx, rz: f.rz, c: Math.cos(f.h), n: Math.sin(f.h), s: f.s, ref: f,
        });
      }
    }
  }

  prune(s) {
    const old = (o) => o.s < s - 900;
    for (const list of [this.rivers, this.lakes]) {
      while (list.length && old(list[0])) this.seen.delete(list.shift().ref);
    }
    for (const f of this.seen) if (f.s < s - 900) this.seen.delete(f);
  }

  riverX(r, z) {
    return r.x + 9 * Math.sin((z - r.z) / 38) + 3 * Math.sin((z - r.z) / 15);
  }

  // Distancia normalizada al centro del lago: < 1 es agua.
  lakeE(l, x, z) {
    const dx = x - l.x;
    const dz = z - l.z;
    const u = (dx * l.c + dz * l.n) / l.rx;
    const v = (-dx * l.n + dz * l.c) / l.rz;
    return Math.sqrt(u * u + v * v) + this.noise(x * 0.045, z * 0.045) * 0.09;
  }

  sample(x, z, o = {}) {
    const r = this.route;
    const mask = r.X.length - 1;
    const { X, Y, Z, SX, SZ, CL, CR, CW, MT, BI, SN } = r;
    const lo = Math.ceil(r.indexAtX(x - REACH) / STEP) * STEP;
    const hi = Math.min(r.n - 1, r.indexAtX(x + REACH));

    let sw = 0;
    let sh = 0;
    let sm = 0;
    let sb = 0;
    let ss = 0;
    let best = Infinity;
    let bi = lo;
    for (let i = lo; i <= hi; i += STEP) {
      const k = i & mask;
      const dx = x - X[k];
      const dz = z - Z[k];
      const d2 = dx * dx + dz * dz;
      if (d2 < best) {
        best = d2;
        bi = i;
      }
      if (d2 >= REACH2) continue;
      const t = 1 - d2 / REACH2;
      const w = (t * t) / ((d2 + 14) * (d2 + 14));
      const l = dx * SX[k] + dz * SZ[k];
      const c = l > 0 ? CL[k] : CR[k];
      const a = Math.abs(l);
      const u = a <= 5 ? 0 : a >= 5 + CW[k] ? 1 : (a - 5) / CW[k];
      sw += w;
      sh += w * (Y[k] + c * u * u * (3 - 2 * u));
      sm += w * MT[k];
      sb += w * BI[k];
      ss += w * SN[k];
    }

    // Distancia exacta al camino (proyección sobre la muestra más cercana).
    let d = Math.sqrt(best);
    let near = bi;
    let lat = 0;
    let ry = Y[bi & mask];
    if (d < 34) {
      const a = Math.max(r.first, bi - STEP);
      const b = Math.min(r.n - 1, bi + STEP);
      best = Infinity;
      for (let i = a; i <= b; i++) {
        const k = i & mask;
        const dx = x - X[k];
        const dz = z - Z[k];
        const d2 = dx * dx + dz * dz;
        if (d2 < best) {
          best = d2;
          near = i;
        }
      }
      const k = near & mask;
      const dx = x - X[k];
      const dz = z - Z[k];
      const along = clamp(-dx * SZ[k] + dz * SX[k], -0.75, 0.75);
      lat = dx * SX[k] + dz * SZ[k];
      d = Math.sqrt(Math.max(0, best - along * along));
      ry = Y[k] + r.G[k] * along + clamp(lat, -ROAD.flat, ROAD.flat) * r.B[k];
    }

    const mt = sw > 0 ? sm / sw : 1;
    let h = sw > 0 ? sh / sw : ry;
    const n = this.noise;
    h += n.fbm(x * 0.017, z * 0.017, 3) * 7 * smoothstep(12, 62, d);
    h += n(x * 0.085, z * 0.085) * 0.9 * smoothstep(8, 18, d);
    if (d > 95 && mt > 0.02) {
      const ridge = 1 - Math.abs(n.fbm(x * 0.0085 + 40, z * 0.0085, 3));
      h += ridge * ridge * 74 * smoothstep(95, 158, d) * mt;
    }
    h = lerp(ry - 0.14, h, smoothstep(ROAD.flat, ROAD.flat + 9, d));

    let water = -Infinity;
    for (const l of this.lakes) {
      if (Math.abs(x - l.x) > 150 || Math.abs(z - l.z) > 150) continue;
      const e = this.lakeE(l, x, z);
      if (e > 2) continue;
      const keep = smoothstep(ROAD.flat, 14, d); // no tocar el camino
      let t = h;
      if (e < 1) t = l.y - 3.4 * (1 - e * e) - 0.1;
      else t = lerp(l.y - 0.1, Math.max(h, l.y + 0.9 * (e - 1)), smoothstep(1, 1.6, e));
      h = lerp(h, t, keep);
      if (e < 1.25) water = l.y;
    }
    for (const v of this.rivers) {
      const u = Math.abs(x - this.riverX(v, z));
      if (u > v.half + 60) continue;
      if (h < v.y + 1.4) h = lerp(h, v.y + 1.4, smoothstep(v.half + 60, v.half + 24, u));
      h = lerp(v.y - 1.5, h, smoothstep(v.half, v.half + v.bank, u));
      if (u < v.half + 5) water = v.y;
    }

    o.h = h - sink(d);
    o.d = d;
    o.lat = lat;
    o.near = near;
    o.ry = ry;
    o.bi = sw > 0 ? sb / sw : BI[bi & mask];
    o.snow = sw > 0 ? ss / sw : SN[bi & mask];
    o.open = 1 - mt;
    o.water = water;
    return o;
  }
}
