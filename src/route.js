// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Generador de la ruta. No depende de Three.js, así que se puede probar en Node.
//
// La ruta es una lista de muestras cada metro. Un "director" encadena bloques
// (subida larga, herraduras, muro, cresta, bajada, eses, puente...) y cada bloque
// se traduce en tramos con curvatura y pendiente. Al integrarlos sale el camino.
//
// Convenciones:
//   rumbo h: dirección (cos h, sin h) en el plano XZ. Siempre avanza hacia +X.
//   k > 0: curva a la derecha. g: pendiente (0.10 = 10 %).
//   lateral > 0: a la izquierda de quien pedalea.

import { ROAD, ROUTE } from './config.js';
import { clamp, lerp, makeRng, smoothstep } from './rng.js';

const CAP = 1 << 13;
const MASK = CAP - 1;
const RAD = Math.PI / 180;
const MAX_H = ROUTE.maxHeading * RAD;
const HAIRPIN_H = ROUTE.hairpin * RAD;

export const SURFACE = { dirt: 0, cobble: 1, wood: 2 };

// Orden de los bloques en cada etapa. La primera es corta para que en el
// primer minuto ya aparezcan subida, herraduras y muro.
const STAGES = [
  ['warm', 'climb', 'hairpins', 'wall', 'ridge', 'descent', 'esses', 'bridge', 'sweepers'],
  ['lake', 'climb', 'canyon', 'hairpins', 'wall', 'ridge', 'descent', 'hairpinsDown', 'rollers', 'bridge'],
  ['rollers', 'canyon', 'climb', 'wall', 'climb', 'hairpins', 'ridge', 'descent', 'esses', 'lake', 'sweepers'],
  ['hairpins', 'climb', 'wall', 'ridge', 'hairpinsDown', 'descent', 'canyon', 'esses', 'bridge', 'rollers', 'lake'],
];

export class Route {
  constructor(seed = 1) {
    this.seed = seed >>> 0;
    this.rng = makeRng(this.seed);
    this.X = new Float64Array(CAP);
    this.Y = new Float64Array(CAP);
    this.Z = new Float64Array(CAP);
    this.H = new Float64Array(CAP); // rumbo
    this.K = new Float32Array(CAP); // curvatura
    this.G = new Float32Array(CAP); // pendiente
    this.B = new Float32Array(CAP); // peralte (pendiente lateral)
    this.SX = new Float32Array(CAP); // vector lateral (izquierda)
    this.SZ = new Float32Array(CAP);
    this.CL = new Float32Array(CAP); // cuánto sube (+) o cae (-) la ladera izquierda
    this.CR = new Float32Array(CAP);
    this.CW = new Float32Array(CAP); // en cuántos metros ocurre ese cambio
    this.MT = new Float32Array(CAP); // peso de las montañas lejanas
    this.BI = new Float32Array(CAP); // paisaje (índice con mezcla)
    this.SN = new Float32Array(CAP); // altura a la que empieza la nieve
    this.SU = new Uint8Array(CAP); // superficie

    this.n = 0; // siguiente muestra a escribir
    this.cur = { x: 0, y: 6, z: 0, h: 0, k: 0, g: 0, cl: 4, cr: 4, cw: 60, mt: 1, bi: 0, sn: 60, su: 0 };
    this.queue = [];
    this.sections = [];
    this.features = [];
    this.planH = 0;
    this.planY = this.cur.y;
    this.stage = -1;
    this.order = [];
    this.biome0 = this.rng.int(0, 3);
    this.cur.bi = this.biome0;
    this.biome = this.biome0;
    this.baseY = 6;
    this.snow = 60;
    this.decks = []; // altura del mar de nubes de cada etapa
  }

  get first() {
    return Math.max(0, this.n - CAP + 8);
  }

  // --- consulta -----------------------------------------------------------

  ensure(s) {
    while (this.n <= s + 2) this.#step();
  }

  ensureX(x) {
    while (this.n < 2 || this.X[(this.n - 1) & MASK] < x) this.#step();
  }

  // Primera muestra con X >= x (la ruta siempre avanza en X: búsqueda binaria).
  indexAtX(x) {
    let lo = this.first;
    let hi = this.n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.X[mid & MASK] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  // Marco de referencia interpolado en la distancia s.
  at(s, o = {}) {
    this.ensure(s);
    const i = Math.max(this.first, Math.floor(s));
    const f = clamp(s - i, 0, 1);
    const a = i & MASK;
    const b = (i + 1) & MASK;
    o.s = s;
    o.x = lerp(this.X[a], this.X[b], f);
    o.y = lerp(this.Y[a], this.Y[b], f);
    o.z = lerp(this.Z[a], this.Z[b], f);
    o.h = lerp(this.H[a], this.H[b], f);
    o.k = lerp(this.K[a], this.K[b], f);
    o.g = lerp(this.G[a], this.G[b], f);
    o.bank = lerp(this.B[a], this.B[b], f);
    o.bi = lerp(this.BI[a], this.BI[b], f);
    o.su = this.SU[a];
    const c = 1 / Math.sqrt(1 + o.g * o.g);
    o.tx = Math.cos(o.h) * c;
    o.ty = o.g * c;
    o.tz = Math.sin(o.h) * c;
    o.sx = Math.sin(o.h);
    o.sz = -Math.cos(o.h);
    return o;
  }

  // Punto sobre el camino a `lat` metros del centro (incluye el peralte).
  point(s, lat, o = {}) {
    this.at(s, o);
    o.px = o.x + o.sx * lat;
    o.py = o.y + clamp(lat, -ROAD.flat, ROAD.flat) * o.bank;
    o.pz = o.z + o.sz * lat;
    return o;
  }

  // Curvatura más fuerte entre s y s + len.
  maxCurve(s, len) {
    this.ensure(s + len);
    let m = 0;
    for (let i = Math.floor(s); i <= s + len; i += 2) m = Math.max(m, Math.abs(this.K[i & MASK]));
    return m;
  }

  sectionAt(s) {
    for (let i = this.sections.length - 1; i >= 0; i--) if (this.sections[i].s0 <= s) return this.sections[i];
    return this.sections[0];
  }

  deckAt(s) {
    let d = this.decks[0]?.y ?? 40;
    for (const k of this.decks) if (k.s <= s) d = k.y;
    return d;
  }

  // Olvida lo que ya quedó muy atrás.
  prune(s) {
    while (this.sections.length > 2 && this.sections[1].s0 < s - 400) this.sections.shift();
    while (this.features.length && this.features[0].s < s - 700) this.features.shift();
    while (this.decks.length > 1 && this.decks[1].s < s - 400) this.decks.shift();
  }

  // --- integración --------------------------------------------------------

  #step() {
    while (!this.queue.length || this.queue[0].mark) {
      if (!this.queue.length) this.#plan();
      else this.#mark(this.queue.shift());
    }
    const p = this.queue[0];
    const c = this.cur;
    if (p.j === undefined) {
      p.j = 0;
      p.from = { g: c.g, cl: c.cl, cr: c.cr, cw: c.cw, mt: c.mt, bi: c.bi, sn: c.sn };
    }
    const j = p.j;

    // La curvatura entra y sale con suavidad dentro del mismo tramo, así el
    // giro total es exacto y siempre termina recto.
    c.k = p.k ? p.k * Math.min(smoothstep(0, p.e, j + 0.5), smoothstep(0, p.e, p.len - j - 0.5)) : 0;
    c.g = lerp(p.from.g, p.g, smoothstep(0, p.ge, j));
    const w = smoothstep(0, p.ce, j);
    c.cl = lerp(p.from.cl, p.cl, w);
    c.cr = lerp(p.from.cr, p.cr, w);
    c.cw = lerp(p.from.cw, p.cw, w);
    c.mt = lerp(p.from.mt, p.mt, w);
    c.bi = lerp(p.from.bi, this.biome, smoothstep(0, 90, j));
    c.sn = lerp(p.from.sn, this.snow, smoothstep(0, 90, j));
    c.su = p.su;

    const i = this.n & MASK;
    const g = c.g;
    this.X[i] = c.x;
    this.Y[i] = c.y;
    this.Z[i] = c.z;
    this.H[i] = c.h;
    this.K[i] = c.k;
    this.G[i] = g;
    this.B[i] = clamp(c.k * 3.4, -0.17, 0.17);
    this.SX[i] = Math.sin(c.h);
    this.SZ[i] = -Math.cos(c.h);
    this.CL[i] = c.cl;
    this.CR[i] = c.cr;
    this.CW[i] = c.cw;
    this.MT[i] = c.mt;
    this.BI[i] = c.bi;
    this.SN[i] = c.sn;
    this.SU[i] = c.su;

    const mid = c.h + c.k * 0.5;
    const cg = 1 / Math.sqrt(1 + g * g);
    c.x += Math.cos(mid) * cg;
    c.z += Math.sin(mid) * cg;
    c.y += g * cg;
    c.h += c.k;
    this.n++;
    if (++p.j >= p.len) this.queue.shift();
  }

  #mark(m) {
    if (m.mark === 'section') {
      const last = this.sections[this.sections.length - 1];
      if (last) last.s1 = this.n;
      this.sections.push({ type: m.type, s0: this.n, s1: this.n + Math.round(m.len), g: m.g ?? 0, count: m.count ?? 0, stage: this.stage });
    } else if (m.mark === 'deck') {
      this.decks.push({ s: this.n, y: m.y });
    } else {
      const c = this.cur;
      this.features.push({ ...m, mark: undefined, kind: m.kind, s: this.n + (m.ds ?? 0), x: c.x, y: c.y, z: c.z, h: c.h });
      this.features.sort((a, b) => a.s - b.s);
    }
  }

  // --- piezas -------------------------------------------------------------

  #piece(o) {
    const p = {
      len: Math.max(4, Math.round(o.len)),
      k: 0,
      e: 1,
      g: o.g ?? 0,
      ge: o.ge ?? 30,
      cl: o.cl ?? 4,
      cr: o.cr ?? 4,
      cw: o.cw ?? 60,
      ce: o.ce ?? 40,
      mt: o.mt ?? 1,
      su: o.su ?? SURFACE.dirt,
    };
    this.queue.push(p);
    this.planY += p.len * p.g;
    return p;
  }

  #straight(len, o) {
    return this.#piece({ ...o, len });
  }

  // Gira dh radianes con radio r.
  #turn(dh, r, o = {}) {
    const arc = Math.abs(dh) * r;
    const e = Math.min(o.e ?? clamp(r * 0.32, 6, 24), arc);
    const p = this.#piece({ ...o, len: arc + e });
    p.e = e;
    p.k = dh / (p.len - e);
    this.planH += dh;
    return p;
  }

  // Sentido del siguiente giro para no salirse del abanico permitido.
  #dir() {
    if (this.planH > 0.3) return -1;
    if (this.planH < -0.3) return 1;
    return this.rng.sign();
  }

  // Giro de unos `deg` grados, recortado para respetar el rumbo máximo.
  #bend(deg, r, o) {
    const dir = this.#dir();
    const room = MAX_H * 0.94 - dir * this.planH;
    return this.#turn(dir * Math.min(deg * RAD, Math.max(0.2, room)), r, o);
  }

  #open(type, o = {}) {
    this.queue.push({ mark: 'section', type, len: o.len ?? 150, g: o.g, count: o.count });
  }

  #feature(kind, o = {}) {
    this.queue.push({ mark: 'feature', kind, ...o });
  }

  // --- director -----------------------------------------------------------

  #plan() {
    this.planH = this.cur.h;
    this.planY = this.cur.y;
    if (!this.order.length) {
      this.stage++;
      let pick = 0;
      if (this.stage > 0) do pick = this.rng.int(1, STAGES.length - 1); while (pick === this.lastPick);
      this.lastPick = pick;
      this.order = [...STAGES[pick]];
      this.baseY = this.rng.range(0, 14);
      this.snow = this.stage === 0 ? 60 : this.rng.range(84, 100);
      this.queue.push({ mark: 'deck', y: this.stage === 0 ? 33 : this.rng.range(56, 74) });
    }
    const block = this.order.shift();
    this[`_${block}`](this.stage);
  }

  // Ladera: `side` = +1 si la montaña queda a la izquierda.
  #hill(side, up = 40, down = 52) {
    return side > 0 ? { cl: up, cr: -down } : { cl: -down, cr: up };
  }

  _warm() {
    this.#open('warm', { len: 170 });
    this.#straight(96, { g: 0.01, cl: 6, cr: 6 });
    this.#bend(30, 88, { g: 0.03, cl: 14, cr: -4 });
  }

  _sweepers(st) {
    const n = st === 0 ? 2 : this.rng.int(3, 4);
    this.#open('sweepers', { len: 90 * n });
    for (let i = 0; i < n; i++) {
      const g = st === 0 ? this.rng.range(0.02, 0.045) : this.rng.range(-0.02, 0.045);
      const side = this.rng.sign();
      this.#bend(this.rng.range(46, 74), this.rng.range(64, 104), { g, ge: 40, cl: side > 0 ? 18 : -10, cr: side > 0 ? -10 : 18 });
    }
  }

  // Subida larga: pendiente sostenida, curvas abiertas y desplome de un lado.
  _climb(st) {
    const rng = this.rng;
    const total = st === 0 ? rng.range(195, 225) : rng.range(430, 700);
    const g = st === 0 ? rng.range(0.082, 0.095) : rng.range(0.078, 0.112);
    this.#open('climb', { len: total, g });
    this.#feature('sign', { sign: 'climb', pct: Math.round(g * 100), ds: 4 });
    let side = rng.sign();
    let left = total;
    while (left > 0) {
      // La pendiente respira: ratos más duros y, a veces, un descanso corto.
      const push = g * (st > 0 && rng.chance(0.16) ? 0.35 : rng.range(0.84, 1.2));
      left -= this.#bend(rng.range(26, 58), rng.range(52, 112), { g: push, ge: 34, ce: 60, ...this.#hill(side) }).len;
      if (left > 45) left -= this.#straight(rng.range(18, 46), { g, ce: 60, ...this.#hill(side) }).len;
      if (rng.chance(0.4)) side = -side;
    }
  }

  // Herraduras: vueltas cerradas de casi 180° con piernas rectas entre ellas.
  #switchbacks(n, g, legs) {
    const rng = this.rng;
    let dir = this.planH > 0 ? 1 : -1;
    const first = dir * HAIRPIN_H - this.planH;
    if (Math.abs(first) > 0.12) this.#turn(first, 27, { g: g * 0.8, cl: 0, cr: 0 });
    for (let i = 0; i < n; i++) {
      this.#straight(rng.range(...legs), { g, ge: 14, cl: 0, cr: 0 });
      this.#feature('hairpin', { dir: -dir, ds: 0 }); // +1: gira a la derecha, el exterior es la izquierda
      this.#turn(-dir * 2 * HAIRPIN_H, rng.range(13.2, 16.5), { g: g * 0.5, ge: 12, e: 8, cl: 0, cr: 0 });
      dir = -dir;
    }
    this.#straight(rng.range(18, 28), { g, ge: 14, cl: 0, cr: 0 });
    this.#turn(-this.planH + rng.range(-0.15, 0.15), 27, { g: g * 0.8, cl: 2, cr: 2 });
  }

  _hairpins(st) {
    const n = st === 0 ? 3 : this.rng.int(4, 6);
    const g = this.rng.range(0.085, 0.105);
    this.#open('hairpins', { len: n * 92, g, count: n });
    this.#feature('sign', { sign: 'hairpins', ds: 2 });
    this.#switchbacks(n, g, st === 0 ? [38, 46] : [42, 62]);
  }

  _hairpinsDown(st) {
    const n = this.rng.int(3, 4 + Math.min(1, st));
    const g = -this.rng.range(0.07, 0.092);
    this.#open('hairpinsDown', { len: n * 92, g, count: n });
    this.#feature('sign', { sign: 'hairpins', ds: 2 });
    this.#switchbacks(n, g, [44, 62]);
  }

  // Muro: poca distancia, muchísima pendiente. Empedrado y con porra.
  _wall(st) {
    const rng = this.rng;
    const len = st === 0 ? rng.range(92, 112) : rng.range(125, 185);
    const g = st === 0 ? rng.range(0.178, 0.198) : rng.range(0.19, 0.235);
    const spur = rng.chance(0.5) ? { cl: -20, cr: -20, cw: 46 } : { cl: 16, cr: -30, cw: 50 };
    const o = { g, ge: 24, mt: 0.5, su: SURFACE.cobble, ...spur };
    this.#open('wall', { len, g });
    this.#feature('sign', { sign: 'wall', pct: Math.round(g * 100), ds: 0 });
    this.#feature('fans', { len: len - 14, ds: 16 });
    this.#feature('paint', { text: 0, ds: Math.round(len * 0.32) });
    this.#feature('paint', { text: 1, ds: Math.round(len * 0.62) });
    const a = this.#dir() * rng.range(0.16, 0.26);
    const first = this.#turn(a, 110, { ...o });
    this.#turn(-a * 1.4, 110, o);
    const rest = len - first.len * 2.2;
    if (rest > 6) this.#straight(rest, o);
  }

  // Cresta: la cima. Desplome a los dos lados y vista abierta.
  _ridge(st) {
    const rng = this.rng;
    this.#open('ridge', { len: st === 0 ? 150 : 230 });
    this.#feature('summit', { ds: 16 });
    const o = { cl: -58, cr: -58, cw: 58, mt: 0.08, ge: 26, ce: 34 };
    this.#straight(34, { ...o, g: 0.01 });
    const n = st === 0 ? 2 : 3;
    for (let i = 0; i < n; i++) {
      this.#bend(rng.range(40, 62), rng.range(42, 66), { ...o, g: i % 2 ? 0.035 : -0.035 });
    }
  }

  // Bajada larga: de regreso al valle, rápida y con curvas de todo tipo.
  _descent(st) {
    const rng = this.rng;
    const share = this.order.includes('hairpinsDown') ? 0.62 : 1;
    const drop = Math.max(26, (this.planY - this.baseY) * share);
    const g = -(st === 0 ? rng.range(0.1, 0.118) : rng.range(0.092, 0.132));
    const total = drop / -g;
    this.#open('descent', { len: total, g });
    this.#feature('sign', { sign: 'descent', pct: Math.round(-g * 100), ds: 4 });
    let side = rng.sign();
    let left = total;
    while (left > 0) {
      const tight = rng.chance(st === 0 ? 0.2 : 0.34);
      const r = tight ? rng.range(24, 32) : rng.range(50, 96);
      if (tight) this.#feature('chevrons', { ds: 0 });
      const fall = tight ? g * 0.62 : g * rng.range(0.8, 1.3);
      left -= this.#bend(tight ? rng.range(60, 95) : rng.range(34, 68), r, { g: fall, ge: 32, ce: 60, mt: 0.6, ...this.#hill(side, 36, 60) }).len * (fall / g);
      if (left > 60 && rng.chance(0.65)) left -= this.#straight(rng.range(22, 58), { g: g * 1.15, ce: 60, mt: 0.6, ...this.#hill(side, 36, 60) }).len * 1.15;
      if (rng.chance(0.35)) side = -side;
    }
  }

  // Eses: curvas cerradas encadenadas, casi planas.
  _esses(st) {
    const rng = this.rng;
    const n = st === 0 ? 4 : rng.int(4, 6);
    this.#open('esses', { len: n * 38, count: n });
    let dir = this.#dir();
    for (let i = 0; i < n; i++) {
      const target = dir * rng.range(40, 50) * RAD;
      this.#turn(target - this.planH, rng.range(21, 28), { g: rng.range(-0.03, 0.02), cl: 8, cr: 8, cw: 40 });
      dir = -dir;
    }
    this.#turn(-this.planH, 30, { g: 0, cl: 5, cr: 5 });
  }

  // Toboganes: sube y baja varias veces seguidas.
  _rollers(st) {
    const rng = this.rng;
    const n = st === 0 ? 3 : rng.int(3, 5);
    this.#open('rollers', { len: n * 84, count: n });
    for (let i = 0; i < n; i++) {
      const g = rng.range(0.085, 0.12);
      const len = rng.range(38, 46);
      const o = { ge: 22, cl: 10, cr: 10 };
      this.#bend(rng.range(10, 18), 130, { ...o, g });
      this.#straight(len * 0.35, { ...o, g });
      this.#straight(len * 0.55, { ...o, g: -g });
      this.#bend(rng.range(10, 18), 130, { ...o, g: -g });
    }
  }

  // Puente de madera sobre una barranca con río.
  _bridge() {
    const rng = this.rng;
    this.biome += 1;
    const target = rng.range(-10, 10) * RAD;
    const o = { g: 0, cl: 3, cr: 3, mt: 0.9 };
    if (Math.abs(target - this.planH) > 0.1) this.#turn(target - this.planH, 40, o);
    this.#open('bridge', { len: 120 });
    this.#straight(36, o);
    this.#straight(25, { ...o, su: SURFACE.wood });
    this.#feature('river', { half: 5, bank: 17, depth: rng.range(13, 17) });
    this.#straight(25, { ...o, su: SURFACE.wood });
    this.#straight(38, o);
  }

  // Lago junto al camino.
  _lake(st) {
    const rng = this.rng;
    if (st > 0 && !this.order.includes('bridge')) this.biome += 1;
    const side = rng.sign();
    const o = { g: 0, ge: 40, cl: side > 0 ? 0 : 22, cr: side > 0 ? 22 : 0, mt: 0.8 };
    this.#open('lake', { len: 250 });
    // El camino se curva muy poco, alejándose del agua en los extremos.
    if (Math.abs(this.planH) > 0.7) this.#turn(-this.planH * 0.6, 60, o);
    const dh = side * 0.32;
    this.#turn(dh, 380, { ...o, e: 30 });
    this.#feature('lake', { side, rx: 72, rz: 38, off: 64 });
    this.#turn(dh, 380, { ...o, e: 30 });
  }

  // Cañón: paredes de roca a los dos lados y arcos naturales.
  _canyon(st) {
    const rng = this.rng;
    const n = 3 + Math.min(2, st);
    this.#open('canyon', { len: n * 60 });
    const o = { cl: 30, cr: 30, cw: 21, ce: 36, mt: 0.7, ge: 34 };
    for (let i = 0; i < n; i++) {
      this.#bend(rng.range(44, 72), rng.range(36, 56), { ...o, g: rng.range(-0.02, 0.05) });
      if (i < n - 1) {
        this.#feature('rockarch', { ds: 9 });
        this.#straight(18, { ...o, g: 0.02 });
      }
    }
  }
}
