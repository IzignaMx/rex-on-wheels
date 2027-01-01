// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Obstáculos y premios: modelos, movimiento y choques.

import { Color, DoubleSide, Group, Matrix4, Mesh, Quaternion, Vector3 } from '../vendor/three/three.js';
import { ROAD } from './config.js';
import { biomeAt } from './biomes.js';
import { Geo, lin } from './gfx.js';
import { pbr } from './materials.js';
import { clamp, makeRng, smoothstep } from './rng.js';
import { SPEC, planRow } from './spawner.js';

const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _m = new Matrix4();
const _q = new Quaternion();

const MATTE = [0.9, 0, 0, 1];
const REFLECT = [0.35, 0, 0.15, 0]; // cinta reflejante

function rockGeo(seed) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.05;
  const c = (q) => { const v = 0.62 + 0.3 * q[1]; return [v, v, v]; };
  g.blob(0, 0.58, 0, 0.84, 0.86, 0.76, c, { detail: 2, rough: 0.05 });
  g.blob(0.6, 0.2, 0.3, 0.4, 0.36, 0.38, c, { detail: 1, rough: 0.1 });
  g.blob(-0.55, 0.16, 0.36, 0.32, 0.28, 0.3, c, { detail: 1, rough: 0.1 });
  // Musgo encima: contrasta con la tierra y se distingue de lejos.
  g.blob(-0.08, 1.3, -0.05, 0.5, 0.17, 0.46, lin(0x86b84a), { detail: 1, rough: 0.1 });
  return g.build({ crease: 30 });
}

function boulderGeo() {
  const g = new Geo(makeRng(9));
  g.jitter = 0.05;
  g.blob(0, 0, 0, 0.86, 0.86, 0.86, [0.82, 0.82, 0.82], { detail: 2, rough: 0.045 });
  return g.build({ crease: 30 });
}

function logGeo() {
  const g = new Geo(makeRng(10));
  g.jitter = 0.04;
  g.finish = MATTE;
  const bark = [lin(0x93643f), lin(0x825536)];
  const L = 4.35;
  for (let i = 0; i < 9; i++) {
    const a = -L + (i * 2 * L) / 9, b = -L + ((i + 1) * 2 * L) / 9;
    g.tube([a, 0.3, 0], [b, 0.3, 0], 0.3 + (i % 2) * 0.014, 0.3 + ((i + 1) % 2) * 0.014, 16, bark[i % 2], false);
  }
  for (const [x, y, z, r0, r1, c] of [[1.4, 0.5, 0, 0.08, 0.05, [1.62, 0.95, 0.1]], [-2.1, 0.45, 0.1, 0.075, 0.045, [-2.3, 0.78, 0.36]]]) g.tube([x, y, z], c, r0, r1, 9, bark[0]);
  g.finish = [0.8, 0, 0, 0.12];
  for (const e of [1, -1]) {
    g.tube([e * L, 0.3, 0], [e * (L + 0.02), 0.3, 0], 0.3, 0.295, 18, lin(0xe5bd86));
    g.tube([e * (L + 0.02), 0.3, 0], [e * (L + 0.026), 0.3, 0], 0.2, 0.195, 18, lin(0xcf9f67));
    g.tube([e * (L + 0.026), 0.3, 0], [e * (L + 0.032), 0.3, 0], 0.09, 0.085, 14, lin(0xa97547));
  }
  // Franja reflejante: dice "aquí se salta".
  g.finish = REFLECT;
  for (const x of [-3.2, -1.6, 0, 1.6, 3.2]) {
    g.tube([x - 0.28, 0.3, 0], [x + 0.28, 0.3, 0], 0.327, 0.327, 18, lin(0xffc72b), false);
    g.finish = [0.5, 0, 0, 0];
    g.tube([x - 0.08, 0.3, 0], [x + 0.08, 0.3, 0], 0.331, 0.331, 18, lin(0x24201a), false);
    g.finish = REFLECT;
  }
  return g.build({ crease: 40, parts: true });
}

// Lodo espeso: café, brillante y con burbujas. No se confunde con un charco.
function mudGeo() {
  const g = new Geo(makeRng(11));
  g.jitter = 0.02;
  const N = 30, R = 7;
  const lobe = Array.from({ length: N }, (_, i) => 0.84 + 0.1 * Math.sin(i * 0.62 + 1) + 0.07 * Math.sin(i * 1.47));
  const bumps = Array.from({ length: 9 }, () => [(g.rng() - 0.5) * 1.3, (g.rng() - 0.5) * 2.2, 0.16 + g.rng() * 0.2, 0.02 + g.rng() * 0.035]);
  const at = (i, k) => {
    const f = (i / N) * Math.PI * 2, r = (k / R) * lobe[i % N];
    const x = Math.cos(f) * 1.2 * r, z = Math.sin(f) * 1.78 * r;
    let y = 0.012 + 0.05 * (1 - (k / R) ** 4);
    for (const [bx, bz, br, bh] of bumps) y += bh * Math.exp(-((x - bx) ** 2 + (z - bz) ** 2) / (br * br));
    return [x, y, z];
  };
  const tone = (q) => { const v = 0.75 + q[1] * 4; return [0.12 * v, 0.058 * v, 0.024 * v]; };
  for (let i = 0; i < N; i++) for (let k = 0; k < R; k++) g.quad(at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1), tone, [0, -5, 0]);
  return g.build({ crease: 80 });
}

function rampGeo() {
  const g = new Geo(makeRng(12));
  g.jitter = 0.06;
  g.finish = MATTE;
  const w = 1.2, h = 0.78, d = 1.5;
  const wood = [lin(0xc08a58), lin(0xd49c68)];
  const N = 7;
  const y = (t) => h * t ** 1.45;
  for (let i = 0; i < N; i++) {
    const a = i / N, b = (i + 1) / N;
    const za = -d + a * 2 * d, zb = -d + b * 2 * d - 0.025;
    g.finish = i === N - 1 ? REFLECT : MATTE;
    g.quad([-w, y(a), za], [w, y(a), za], [w, y(b), zb], [-w, y(b), zb], i === N - 1 ? lin(0xffc72b) : wood[i % 2], [0, -5, 0]);
    g.finish = MATTE;
    for (const e of [1, -1]) g.quad([e * w, 0, za], [e * w, 0, zb], [e * w, y(b), zb], [e * w, y(a), za], wood[0].map((q) => q * 0.72), [0, 0.2, 0]);
  }
  g.quad([-w, 0, d], [w, 0, d], [w, h, d], [-w, h, d], wood[0].map((q) => q * 0.6), [0, 0.2, 0]);
  // Flechas
  g.finish = [0.4, 0, 0.07, 0];
  for (const z of [-0.75, -0.1]) {
    const t = (z + d) / (2 * d), t2 = (z + 0.5 + d) / (2 * d);
    const p = (x, zz, k) => [x, y(k) + 0.03, zz];
    g.tri(p(-0.5, z, t), p(0, z + 0.5, t2), p(-0.2, z, t), lin(0xfffaf0), [0, -5, 0]);
    g.tri(p(0.5, z, t), p(0.2, z, t), p(0, z + 0.5, t2), lin(0xfffaf0), [0, -5, 0]);
  }
  return g.build({ parts: true });
}

// Moneda de oro: refleja el cielo mientras gira y suelta destellos.
function coinGeo() {
  const g = new Geo(makeRng(13));
  g.jitter = 0.01;
  const gold = lin(0xffb52e), edge = lin(0xffa41f), light = lin(0xffd667);
  const N = 32;
  g.finish = [0.27, 0.8, 0.05, 0];
  g.tube([0, 0, -0.04], [0, 0, 0.04], 0.385, 0.385, N, edge, false);
  for (const e of [1, -1]) {
    g.tube([0, 0, e * 0.04], [0, 0, e * 0.052], 0.385, 0.365, N, edge, false);
    g.tube([0, 0, e * 0.052], [0, 0, e * 0.034], 0.325, 0.31, N, edge, false);
    for (let i = 0; i < N; i++) { // canto y fondo
      const p = (f, r, z) => [Math.cos(f) * r, Math.sin(f) * r, e * z];
      const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
      g.quad(p(a, 0.365, 0.052), p(b, 0.365, 0.052), p(b, 0.325, 0.052), p(a, 0.325, 0.052), light, [0, 0, 0]);
      g.tri(p(a, 0.31, 0.034), p(b, 0.31, 0.034), [0, 0, e * 0.034], gold, [0, 0, 0]);
    }
    // Huella de tres dedos
    g.finish = [0.3, 0.75, 0.075, 0];
    g.tube([0, -0.1, e * 0.034], [0, -0.1, e * 0.052], 0.098, 0.085, 16, light);
    for (const [x, y] of [[-0.135, 0.075], [0, 0.145], [0.135, 0.075]]) g.tube([x, y, e * 0.034], [x, y, e * 0.052], 0.058, 0.048, 12, light);
    g.finish = [0.27, 0.8, 0.05, 0];
  }
  return g.build({ crease: 34, parts: true });
}

function bananaGeo() {
  const g = new Geo(makeRng(14));
  g.jitter = 0.02;
  const peel = lin(0xffd21f), tip = lin(0x6e5423), light = lin(0xffe566);
  for (const [off, turn] of [[0, 0], [0.1, 0.5], [-0.1, -0.5]]) {
    const n = 11;
    const pts = Array.from({ length: n }, (_, i) => {
      const f = -1.05 + (i / (n - 1)) * 2.0;
      const x = Math.sin(f) * 0.36, y = -Math.cos(f) * 0.36 + 0.2;
      return [x * Math.cos(turn), y, x * Math.sin(turn) + off];
    });
    const r = (i) => 0.026 + 0.06 * Math.sin((i / (n - 1)) * Math.PI) ** 0.7;
    for (let i = 0; i + 1 < n; i++) {
      const end = i === 0 || i === n - 2;
      g.finish = [0.38, 0, end ? 0 : 0.03, 0];
      g.tube(pts[i], pts[i + 1], r(i), r(i + 1), 9, end ? tip : i % 2 ? peel : light, end);
    }
  }
  return g.build({ crease: 50, parts: true });
}

function heartGeo() {
  const g = new Geo(makeRng(15));
  g.jitter = 0.01;
  g.finish = [0.16, 0, 0.09, 0];
  const c = lin(0xff2448);
  const N = 40, R = 5;
  const at = (i, k, e) => {
    const t = (i / N) * Math.PI * 2, f = (k / R) * Math.PI * 0.5;
    const q = Math.cos(f);
    return [0.021 * 16 * Math.sin(t) ** 3 * q, 0.021 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * q + 0.02 * (1 - q), e * Math.sin(f) * 0.17];
  };
  for (const e of [1, -1]) for (let i = 0; i < N; i++) for (let k = 0; k < R; k++) {
    if (k === R - 1) g.tri(at(i, k, e), at(i + 1, k, e), at(i, k + 1, e), c, [0, 0.03, 0]);
    else g.quad(at(i, k, e), at(i + 1, k, e), at(i + 1, k + 1, e), at(i, k + 1, e), c, [0, 0.03, 0]);
  }
  return g.build({ crease: 70, parts: true });
}

export class Course {
  constructor(scene) {
    this.root = new Group();
    scene.add(this.root);
    const stone = pbr({ surf: 'rock', tile: 0.55, bump: 0.9 });
    this.kit = {
      rock: [rockGeo(21), rockGeo(35)], boulder: [boulderGeo()], log: [logGeo()], mud: [mudGeo()], ramp: [rampGeo()],
      coin: [coinGeo()], banana: [bananaGeo()], heart: [heartGeo()],
    };
    const prize = pbr({ parts: true, rim: 0.3, day: 0.7 });
    this.mats = {
      default: stone, coin: prize, banana: prize, heart: prize,
      log: pbr({ surf: 'bark', tile: 0.9, axis: 'z', parts: true, rim: 0.4 }),
      ramp: pbr({ surf: 'wood', tile: 0.55, parts: true, side: DoubleSide }),
      mud: pbr({ surf: 'dirt', tile: 0.7, bump: 0.5, tint: 0.6, roughness: 0.5, reflect: 0.35 }),
    };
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
      this.stones.set(b.key, pbr({ surf: 'rock', tile: 0.55, bump: 0.9, color: new Color(c[0] * 1.7, c[1] * 1.7, c[2] * 1.7) }));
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
