// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Obstáculos y premios: modelos, movimiento y choques.

import { Color, DoubleSide, Group, Matrix4, Mesh, Quaternion, Vector3 } from '../vendor/three/three.js';
import { ROAD } from './config.js';
import { biomeAt } from './biomes.js';
import { Geo, lin, lit } from './gfx.js';
import { clamp, makeRng, smoothstep } from './rng.js';
import { SPEC, planRow } from './spawner.js';

const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _m = new Matrix4();
const _q = new Quaternion();

function rockGeo(seed) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.08;
  const c = (q) => { const v = 0.76 + 0.2 * q[1]; return [v, v, v]; };
  g.blob(0, 0.58, 0, 0.84, 0.86, 0.76, c, { detail: 1, rough: 0.11 });
  g.blob(0.6, 0.2, 0.3, 0.4, 0.36, 0.38, c, { rough: 0.12 });
  g.blob(-0.55, 0.16, 0.36, 0.32, 0.28, 0.3, c, { rough: 0.12 });
  // Musgo encima: contrasta con la tierra y se distingue de lejos.
  g.blob(-0.08, 1.3, -0.05, 0.5, 0.17, 0.46, lin(0x86b84a), { rough: 0.14 });
  return g.build();
}

function boulderGeo() {
  const g = new Geo(makeRng(9));
  g.jitter = 0.12;
  g.blob(0, 0, 0, 0.86, 0.86, 0.86, [0.86, 0.86, 0.86], { detail: 1, rough: 0.07 });
  return g.build();
}

function logGeo() {
  const g = new Geo(makeRng(10));
  const bark = [lin(0x7a4f33), lin(0x6a432b)];
  const L = 4.35;
  for (let i = 0; i < 7; i++) {
    const a = -L + (i * 2 * L) / 7, b = -L + ((i + 1) * 2 * L) / 7;
    g.tube([a, 0.3, 0], [b, 0.3, 0], 0.3 + (i % 2) * 0.018, 0.31, 9, bark[i % 2], false);
  }
  for (const e of [1, -1]) {
    g.tube([e * L, 0.3, 0], [e * (L + 0.02), 0.3, 0], 0.3, 0.295, 9, lin(0xe5bd86));
    g.tube([e * (L + 0.02), 0.3, 0], [e * (L + 0.03), 0.3, 0], 0.17, 0.165, 9, lin(0xc6935c));
  }
  g.tube([1.4, 0.5, 0], [1.62, 0.95, 0.1], 0.08, 0.05, 6, bark[0]);
  g.tube([-2.1, 0.45, 0.1], [-2.3, 0.78, 0.36], 0.075, 0.045, 6, bark[1]);
  // Franja reflejante: dice "aquí se salta".
  for (const x of [-1.6, 0, 1.6]) {
    g.tube([x - 0.24, 0.3, 0], [x + 0.24, 0.3, 0], 0.325, 0.325, 9, lin(0xffc72b), false);
    g.tube([x - 0.08, 0.3, 0], [x + 0.08, 0.3, 0], 0.33, 0.33, 9, lin(0x24201a), false);
  }
  return g.build();
}

function mudGeo() {
  const g = new Geo(makeRng(11));
  g.jitter = 0.05;
  const dark = lin(0x4d3322), wet = lin(0x6b4a33), shine = lin(0xa88b72);
  const blot = (x, z, rx, rz, y, c, n = 13) => {
    const p = Array.from({ length: n }, (_, i) => { const f = (i / n) * 6.2832, k = 0.84 + g.rng() * 0.3; return [x + Math.cos(f) * rx * k, y, z + Math.sin(f) * rz * k]; });
    for (let i = 0; i < n; i++) g.tri(p[i], p[(i + 1) % n], [x, y + 0.012, z], c, [x, y - 1, z]);
  };
  blot(0, 0, 1.18, 1.75, 0.03, dark);
  blot(0.12, 0.2, 0.86, 1.25, 0.045, wet);
  blot(-0.3, 0.5, 0.26, 0.4, 0.06, shine, 8);
  blot(0.36, -0.5, 0.2, 0.3, 0.06, shine, 8);
  return g.build();
}

function rampGeo() {
  const g = new Geo(makeRng(12));
  g.jitter = 0.07;
  const w = 1.2, h = 0.78, d = 1.5;
  const wood = [lin(0xb07a4a), lin(0xc48c58)];
  const N = 7;
  const y = (t) => h * t ** 1.45;
  for (let i = 0; i < N; i++) {
    const a = i / N, b = (i + 1) / N;
    const za = -d + a * 2 * d, zb = -d + b * 2 * d - 0.025;
    const c = i === N - 1 ? lin(0xffc72b) : wood[i % 2];
    g.quad([-w, y(a), za], [w, y(a), za], [w, y(b), zb], [-w, y(b), zb], c, [0, -5, 0]);
    for (const e of [1, -1]) g.quad([e * w, 0, za], [e * w, 0, zb], [e * w, y(b), zb], [e * w, y(a), za], wood[0].map((q) => q * 0.72), [0, 0.2, 0]);
  }
  g.quad([-w, 0, d], [w, 0, d], [w, h, d], [-w, h, d], wood[0].map((q) => q * 0.6), [0, 0.2, 0]);
  // Flechas
  for (const z of [-0.75, -0.1]) {
    const t = (z + d) / (2 * d), t2 = (z + 0.5 + d) / (2 * d);
    const p = (x, zz, k) => [x, y(k) + 0.03, zz];
    g.tri(p(-0.5, z, t), p(0, z + 0.5, t2), p(-0.2, z, t), lin(0xfffaf0), [0, -5, 0]);
    g.tri(p(0.5, z, t), p(0.2, z, t), p(0, z + 0.5, t2), lin(0xfffaf0), [0, -5, 0]);
  }
  return g.build();
}

function coinGeo() {
  const g = new Geo(makeRng(13));
  g.jitter = 0.03;
  const gold = lin(0xffc531), edge = lin(0xf0a01c), light = lin(0xffe58a);
  const N = 16;
  g.tube([0, 0, -0.045], [0, 0, 0.045], 0.38, 0.38, N, edge);
  for (const e of [1, -1]) {
    g.tube([0, 0, e * 0.045], [0, 0, e * 0.05], 0.325, 0.32, N, gold);
    // Huella de tres dedos
    g.tube([0, -0.1, e * 0.05], [0, -0.1, e * 0.06], 0.095, 0.09, 8, light);
    for (const [x, y] of [[-0.135, 0.075], [0, 0.145], [0.135, 0.075]]) g.tube([x, y, e * 0.05], [x, y, e * 0.06], 0.056, 0.05, 7, light);
  }
  return g.build();
}

function bananaGeo() {
  const g = new Geo(makeRng(14));
  g.jitter = 0.04;
  const skin = lin(0xffd92e), tip = lin(0x6e5423), light = lin(0xffee8c);
  for (const [off, turn] of [[0, 0], [0.1, 0.5], [-0.1, -0.5]]) {
    const pts = Array.from({ length: 7 }, (_, i) => {
      const f = -1.05 + (i / 6) * 2.0;
      const x = Math.sin(f) * 0.36, y = -Math.cos(f) * 0.36 + 0.2;
      return [x * Math.cos(turn), y, x * Math.sin(turn) + off];
    });
    const r = [0.03, 0.062, 0.08, 0.084, 0.076, 0.055, 0.028];
    for (let i = 0; i < 6; i++) g.tube(pts[i], pts[i + 1], r[i], r[i + 1], 6, i === 0 || i === 5 ? tip : i % 2 ? skin : light, i === 0 || i === 5);
  }
  return g.build();
}

function heartGeo() {
  const g = new Geo(makeRng(15));
  g.jitter = 0.04;
  const c = lin(0xff3d5e), hi = lin(0xff8aa0);
  const N = 20;
  const pt = (i) => {
    const t = (i / N) * Math.PI * 2;
    return [0.021 * 16 * Math.sin(t) ** 3, 0.021 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)), 0];
  };
  for (let i = 0; i < N; i++) {
    const a = pt(i), b = pt(i + 1);
    for (const e of [1, -1]) g.tri(a, b, [0, 0.03, e * 0.16], a[1] > 0.12 && a[0] < 0 ? hi : c, [0, 0, 0]);
  }
  return g.build();
}

export class Course {
  constructor(scene) {
    this.root = new Group();
    scene.add(this.root);
    const stone = lit({});
    const glow = lit({ emissive: 0x8a5200, rim: 0.5 });
    this.kit = {
      rock: [rockGeo(21), rockGeo(35)], boulder: [boulderGeo()], log: [logGeo()], mud: [mudGeo()], ramp: [rampGeo()],
      coin: [coinGeo()], banana: [bananaGeo()], heart: [heartGeo()],
    };
    this.mats = { default: stone, coin: glow, banana: lit({ emissive: 0x3a2c00, rim: 0.35 }), heart: lit({ emissive: 0x4a0010, rim: 0.4, side: DoubleSide }), ramp: lit({ side: DoubleSide }) };
    this.stones = new Map();
    this.items = [];
    this.free = {};
  }

  reset(route, seed) {
    for (const o of this.items) this.#release(o);
    this.items.length = 0;
    this.route = route;
    this.rng = makeRng(seed);
    this.next = Infinity;
  }

  begin(s) {
    this.next = s;
  }

  // Quita lo que quedó del intento anterior.
  clear() {
    for (const o of this.items) this.#release(o);
    this.items.length = 0;
    this.next = Infinity;
  }

  extend(s, ctx) {
    while (this.next < s + 165) {
      const row = planRow(this.route, this.next, this.rng, ctx);
      for (const i of row.items) this.#add(i);
      this.next += row.gap;
    }
  }

  #stoneMat(bi) {
    const [A, B, f] = biomeAt(bi);
    const b = f > 0.5 ? B : A;
    if (!this.stones.has(b.key)) {
      const c = b.pal.rockA;
      this.stones.set(b.key, lit({ color: new Color(c[0] * 1.35, c[1] * 1.35, c[2] * 1.35) }));
    }
    return this.stones.get(b.key);
  }

  #add(i) {
    const list = (this.free[i.type] ??= []);
    const mesh = list.pop() ?? new Mesh(this.kit[i.type][Math.floor(this.rng() * this.kit[i.type].length)], this.mats[i.type] ?? this.mats.default);
    mesh.castShadow = i.type !== 'mud';
    mesh.receiveShadow = i.type === 'mud' || i.type === 'log' || i.type === 'ramp';
    if (i.type === 'rock' || i.type === 'boulder') mesh.material = this.#stoneMat(this.route.at(i.s).bi);
    mesh.scale.setScalar(1);
    mesh.visible = true;
    this.root.add(mesh);
    const o = { ...i, ...SPEC[i.type], mesh, alive: true, fly: null, roll: 0, turn: this.rng() * 6.28, passed: false };
    this.#place(o, 0);
    this.items.push(o);
  }

  #release(o) {
    this.root.remove(o.mesh);
    (this.free[o.type] ??= []).push(o.mesh);
  }

  #place(o, time) {
    const p = this.route.point(o.s, clamp(o.lat, -ROAD.edge, ROAD.edge), this._p ?? (this._p = {}));
    const m = o.mesh;
    if (o.type === 'coin' || o.type === 'banana' || o.type === 'heart') {
      m.position.set(p.px, p.py + o.y + Math.sin(time * 3 + o.s) * 0.07, p.pz);
      m.rotation.set(0, -p.h + Math.PI / 2 + time * (o.type === 'coin' ? 3.2 : 1.8) - o.s * 0.22, 0);
      return;
    }
    // Lo que descansa en el suelo sigue la pendiente y el peralte.
    _z.set(p.tx, p.ty, p.tz);
    _x.set(p.sx, p.bank, p.sz).normalize();
    _y.crossVectors(_z, _x).normalize();
    _x.crossVectors(_y, _z);
    _m.makeBasis(_x, _y, _z);
    m.quaternion.setFromRotationMatrix(_m);
    m.position.set(p.px, p.py, p.pz);
    if (o.type === 'boulder') {
      m.position.y += 0.82 + Math.abs(Math.sin(o.roll * 0.9)) * 0.1;
      m.quaternion.multiply(_q.setFromAxisAngle(_x.set(1, 0, 0), -o.roll));
    } else if (o.type === 'rock') m.quaternion.multiply(_q.setFromAxisAngle(_y.set(0, 1, 0), o.turn));
  }

  // Mueve todo y avisa de los choques con `hit(tipo, objeto)`.
  update(dt, time, rider, hit) {
    const list = this.items;
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i];
      if (o.fly) {
        o.fly.t += dt;
        const f = o.fly;
        o.mesh.position.addScaledVector(f.v, dt);
        if (f.solid) {
          f.v.y -= 17 * dt;
          o.mesh.rotateX(dt * 5);
          o.mesh.rotateZ(dt * 3);
        }
        o.mesh.scale.setScalar(Math.max(0.01, 1 - smoothstep(f.solid ? 0.35 : 0.05, f.solid ? 0.95 : 0.32, f.t)));
        if (f.t > (f.solid ? 0.95 : 0.32)) {
          this.#release(o);
          list.splice(i, 1);
        }
        continue;
      }
      if (o.vs && o.s - rider.s < 95) {
        o.s += o.vs * dt;
        o.roll += (-o.vs * dt) / 0.84;
      }
      if (o.s < rider.s - 9) {
        this.#release(o);
        list.splice(i, 1);
        continue;
      }
      if (o.vs || !o.hurts) { if (o.type !== 'mud' && o.type !== 'ramp') this.#place(o, time); }
      if (rider.solid && o.alive) this.#touch(o, rider, hit);
    }
  }

  #touch(o, r, hit) {
    const ds = o.s - r.s;
    const dl = Math.abs(o.lat - r.lat);
    if (o.type === 'ramp') { // la bici sube por la rampa y sale volando al final
      const t = (1.5 - ds) / 3;
      if (r.air || dl > o.w + 0.1 || t <= 0 || t >= 1.05) return;
      r.lift = 0.78 * Math.min(1, t) ** 1.45;
      if (t > 0.92) { o.alive = false; hit('ramp', o); }
      return;
    }
    if (Math.abs(ds) <= o.d + 0.5 && dl <= o.w + 0.3) {
      if (o.type === 'coin' || o.type === 'banana' || o.type === 'heart') {
        if (Math.abs(o.y - (r.jy + 1.05)) < 1.05) {
          o.alive = false;
          o.fly = { t: 0, v: new Vector3(0, 6, 0), solid: false };
          hit(o.type, o);
        }
        return;
      }
      if (r.jy > o.h) { o.cleared = true; return; }
      if (o.type === 'mud') { o.alive = false; hit('mud', o); return; }
      if (r.invulnerable) return;
      this.knock(o, r.lat);
      hit('crash', o);
      return;
    }
    // Pasar rozando tiene premio.
    if (!o.passed && ds < -(o.d + 0.5)) {
      o.passed = true;
      if (o.hurts && !o.cleared && o.type !== 'log' && dl < o.w + 0.95) hit('close', o);
      if (o.type === 'log' && o.cleared) hit('jumped', o);
    }
  }

  knock(o, from = 0, up = 6) {
    const p = this.route.at(o.s);
    const side = o.lat >= from ? 1 : -1;
    const push = 2.5 + Math.random() * 3;
    o.alive = false;
    o.fly = { t: 0, solid: true, v: new Vector3(p.sx * side * push + p.tx * 5, up, p.sz * side * push + p.tz * 5) };
  }

  // El rugido barre lo que haya enfrente.
  blast(s, reach) {
    let n = 0;
    for (const o of this.items) {
      if (!o.alive || !['rock', 'boulder', 'log', 'mud'].includes(o.type)) continue;
      if (o.s < s - 1 || o.s > s + reach) continue;
      this.knock(o, 0, 8);
      n++;
    }
    return n;
  }
}
