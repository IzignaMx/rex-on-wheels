// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// El mundo visible: losetas de terreno, camino, vegetación y rasgos de la ruta.
// Se construye por pedazos adelante de Rex y se recicla lo que queda atrás.

import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, DynamicDrawUsage, Group, Matrix4, Mesh, Quaternion, Sphere, Vector3,
} from '../vendor/three/three.js';
import { ROAD, VIEW } from './config.js';
import { biomeAt } from './biomes.js';
import { Flora } from './flora.js';
import { Grass } from './grass.js';
import { Pool, lin } from './gfx.js';
import { ground, lit, pbr, road } from './materials.js';
import * as plants from './plants.js';
import * as props from './props.js';
import { clamp, hash2, lerp, makeNoise, makeRng, smoothstep } from './rng.js';
import { SURFACE } from './route.js';
import { REACH, sink } from './terrain.js';
import { SKIP, puddleMaterial, tintWater, waterMaterial } from './water.js';

const N = 16; // celdas por loseta
const CELL = 3;
const SIZE = N * CELL;
const V = N + 1;
const CHUNK = 24; // metros de camino por pedazo
const COLS = [-1, -0.86, -0.66, -0.33, 0, 0.33, 0.66, 0.86, 1];

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _c = new Color();
const UP = new Vector3(0, 1, 0);

const SNOW = lin(0xdfe8f4);
const SAND = lin(0xd8c39a);
const MUD = lin(0x7a6148);
const COBBLE = lin(0xc2b3a6);

// Lámina reflejante: las señales se leen también a contraluz y de noche.
const reflective = (map, extra = {}) => lit({ map, emissiveMap: map, emissive: 0x6a6a6a, side: DoubleSide, vertexColors: false, ...extra });

export class World {
  constructor(scene, renderer, { trees = 1, grass = 1, text }) {
    this.scene = scene;
    this.quality = { trees, grass };
    this.text = text;

    this.root = new Group();
    scene.add(this.root);
    this.groundMat = ground();
    this.tiles = new Map();
    this.tilePool = [];
    // Cada camino tiene centro sólido y orillas que se desvanecen.
    const edge = road('dirt'), cobbleEdge = road('cobble');
    this.roadMat = { mid: [road('dirt', true), edge], fade: [edge, edge] };
    this.cobbleMat = { mid: [road('cobble', true), cobbleEdge], fade: [cobbleEdge, cobbleEdge] };
    this.roads = new Map();
    this.roadPool = [];
    this.live = new Map(); // rasgos ya construidos
    this.balloons = [];

    const cap = (n) => Math.round(n * trees);
    const needles = lit({ sway: 0.16, snow: true, leaf: 0.42 });
    const leafy = lit({ sway: 0.16, snow: true, leaf: 0.5 });
    const plainLeaf = lit({ sway: 0.16, snow: true });
    const thin = lit({ sway: 0.16, snow: true, soft: true, side: DoubleSide });
    const stone = pbr({ surf: 'rock', tile: 0.42, snow: true });
    const plainStone = lit({ snow: true });
    const flat = lit({ snow: true, soft: true, side: DoubleSide });
    const f = (this.flora = new Flora(this.root));
    f.define('pine', { near: plants.pine(1), far: plants.pineFar(), mat: needles, farMat: plainLeaf, cap: cap(420), farCap: cap(620) });
    f.define('fir', { near: plants.pine(21, { h: 9.4, r: 1.45, layers: 8, seg: 6 }), far: plants.pineFar(9.4, 1.45), mat: needles, farMat: plainLeaf, cap: cap(260), farCap: cap(420) });
    f.define('broadleaf', { near: plants.broadleaf(), far: plants.broadleafFar(), mat: leafy, farMat: plainLeaf, cap: cap(260), farCap: cap(420) });
    f.define('birch', { near: plants.birch(), far: plants.broadleafFar(true), mat: leafy, farMat: plainLeaf, cap: cap(180), farCap: cap(300) });
    f.define('treefern', { near: plants.treefern(), far: plants.treefernFar(), mat: thin, cap: cap(260), farCap: cap(420) });
    f.define('fern', { near: plants.fern(), mat: thin, cap: cap(420), shadow: false });
    f.define('bush', { near: plants.bush(), far: plants.blobFar(0.8, 0.6, 0.3), mat: lit({ sway: 0.16, snow: true, leaf: 0.5 }), farMat: plainLeaf, cap: cap(320), farCap: cap(320), shadow: false });
    f.define('maguey', { near: plants.maguey(), far: plants.magueyFar(), mat: flat, cap: cap(320), farCap: cap(420) });
    f.define('nopal', { near: plants.nopal(), far: plants.nopalFar(), mat: flat, cap: cap(240), farCap: cap(320) });
    f.define('rock', { near: plants.rock(), far: plants.blobFar(0.85, 0.6, 0.25), mat: stone, farMat: plainStone, cap: cap(420), farCap: cap(620) });
    f.define('mushroom', { near: plants.mushroom(), mat: lit({ snow: true, night: 0.5 }), cap: cap(220) });
    f.define('stump', { near: plants.stump(), mat: pbr({ surf: 'bark', tile: 0.8, axis: 'z', snow: true }), cap: cap(140), shadow: false });
    f.define('flower', { near: plants.flower(), mat: thin, cap: Math.round(900 * grass), shadow: false });
    this.grass = new Grass(this.root, grass);

    const plain = pbr({ parts: true });
    const small = (geo, n, mat = plain, o = {}) => new Pool(this.root, geo, mat, n, o);
    this.pools = {
      post: small(props.postGeo(), 520, pbr({ surf: 'bark', tile: 1.1, axis: 'z' })),
      rail: small(props.railGeo(), 520, pbr({ surf: 'wood', tile: 0.9, axis: 'z', tint: 0.85 })),
      bollard: small(props.bollardGeo(), 160),
      pole: small(props.signGeo(), 60),
      lantern: small(props.lanternGeo(), 260),
      fan: small(props.fanGeo(), 160, lit({ bounce: 0.26 })),
      flag: small(props.flagGeo(), 60, lit({ bounce: 0.18, side: DoubleSide })),
    };

    this.archGeos = [props.archGeo(5), props.archGeo(12)];
    this.gateGeo = props.gateGeo();
    this.balloonGeo = props.balloonGeo();
    this.signs = new Map();
    this.chevronGeo = props.panelGeo(0.92, 1.15, 1.05);
    this.chevronMat = reflective(props.chevronTexture());
    this.panelGeo = props.panelGeo(2.1, 2.1, 2.35);
    this.beamMat = pbr({ surf: 'wood', tile: 0.5, axis: 'x' });
    this.deckMat = pbr({ surf: 'wood', tile: 0.5, axis: 'z' });
    this.airMat = new Map();
    this.archMats = new Map();
    this.makeWater();
  }

  makeWater() {
    this.lakeMat = waterMaterial('lake');
    this.riverMat = waterMaterial('river');
    this.puddleMat = puddleMaterial();
    this.puddles = [];
  }

  // Cambia de ruta: suelta todo.
  setRoute(route, terrain) {
    for (const k of [...this.tiles.keys()]) this.dropTile(k);
    for (const k of [...this.roads.keys()]) this.dropRoad(k);
    for (const f of [...this.live.keys()]) this.dropFeature(f);
    this.route = route;
    this.terrain = terrain;
    this.noise = makeNoise(route.seed ^ 0x77);
  }

  // --- flujo ---------------------------------------------------------------

  // Crea lo que falta y suelta lo que ya no se ve. `budget` en ms por cuadro.
  update(s, camera, budget = 3) {
    const { route, terrain } = this;
    const t0 = performance.now();
    const at = route.at(s);
    const x0 = Math.min(camera.position.x, at.x) - VIEW.behind;
    const x1 = at.x + VIEW.ahead;
    route.ensureX(x1 + SIZE + REACH + 20);
    terrain.sync();

    // Losetas necesarias por columna: siguen al camino hacia los lados.
    if (this.wantX !== Math.floor(at.x / 12)) {
      this.wantX = Math.floor(at.x / 12);
      const want = [];
      const c0 = Math.floor(x0 / SIZE);
      const c1 = Math.floor(x1 / SIZE);
      this.wanted = new Set();
      for (let c = c0; c <= c1; c++) {
        const a = Math.max(route.first, route.indexAtX((c - 0.6) * SIZE));
        const b = Math.min(route.n - 1, route.indexAtX((c + 1.6) * SIZE));
        let z0 = Infinity;
        let z1 = -Infinity;
        for (let i = a; i <= b; i += 6) {
          const z = route.Z[i & (route.Z.length - 1)];
          z0 = Math.min(z0, z);
          z1 = Math.max(z1, z);
        }
        for (let r = Math.floor((z0 - VIEW.side) / SIZE); r <= Math.floor((z1 + VIEW.side) / SIZE); r++) {
          const key = `${c},${r}`;
          this.wanted.add(key);
          if (!this.tiles.has(key)) want.push([Math.hypot((c + 0.5) * SIZE - at.x, (r + 0.5) * SIZE - at.z), c, r, key]);
        }
      }
      want.sort((p, q) => p[0] - q[0]);
      this.want = want;
      for (const key of [...this.tiles.keys()]) if (!this.wanted.has(key)) this.dropTile(key);
    }
    while (this.want.length && performance.now() - t0 < budget) {
      const [, c, r, key] = this.want.shift();
      if (!this.tiles.has(key)) this.makeTile(c, r, key);
    }

    let todo = this.want.length;

    // Pasto y flores: solo cerca.
    for (const tile of this.tiles.values()) {
      if (tile.lawn || !tile.nearRoad) continue;
      if (Math.hypot(tile.x + SIZE / 2 - at.x, tile.z + SIZE / 2 - at.z) > 104) continue;
      if (performance.now() - t0 < budget) this.makeLawn(tile);
      else todo++;
    }

    // Camino
    const k0 = Math.max(0, Math.floor((s - 70) / CHUNK));
    const k1 = Math.floor((s + 470) / CHUNK);
    for (const k of [...this.roads.keys()]) if (k < k0 || k > k1 + 2) this.dropRoad(k);
    for (let k = k0; k <= k1; k++) {
      if (this.roads.has(k)) continue;
      const p = route.at(k * CHUNK);
      if (p.x > x1 + 10) break;
      // El camino inmediato no espera: va primero que el presupuesto.
      if (performance.now() - t0 < budget || k * CHUNK < s + 90) this.makeRoad(k);
      else todo++;
    }

    // Rasgos
    for (const f of route.features) {
      if (this.live.has(f) || f.s < s - 90) continue;
      if (f.x > x1 - 10 && f.kind !== 'lake') break;
      if (f.x > x1 + 60) break;
      this.makeFeature(f);
    }
    for (const f of [...this.live.keys()]) if (f.s < s - (f.kind === 'lake' || f.kind === 'river' ? 260 : 110)) this.dropFeature(f);

    for (const p of Object.values(this.pools)) p.flush();
    this.flora.update(this.tiles, camera, at, this.fresh);
    this.grass.update(camera);
    this.fresh = false;
    route.prune(s);
    terrain.prune(s);
    return todo;
  }

  // Cuántas piezas faltan (para la barra de carga).
  pending() {
    return Math.max(1, (this.want?.length ?? 0) + 30);
  }

  // Todo lo visible, de una vez (al cargar).
  fill(s, camera) {
    this.wantX = null;
    for (let i = 0; i < 40; i++) {
      const left = this.update(s, camera, 1e4);
      if (!left) break;
    }
  }

  // --- terreno -------------------------------------------------------------

  makeTile(c, r, key) {
    const { terrain } = this;
    const ox = c * SIZE;
    const oz = r * SIZE;
    // Un anillo extra alrededor: con él las normales embonan entre losetas.
    const G = this.grid ?? (this.grid = Array.from({ length: (V + 2) ** 2 }, () => ({})));
    const W = V + 2;
    let nearRoad = Infinity;
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const gx = c * N + i - 1;
      const gz = r * N + j - 1;
      // Malla irregular: se nota menos la cuadrícula.
      const x = (gx + (hash2(gx, gz, 11) - 0.5) * 0.62) * CELL;
      const z = (gz + (hash2(gx, gz, 23) - 0.5) * 0.62) * CELL;
      const p = terrain.sample(x, z, G[j * W + i]);
      p.x = x;
      p.z = z;
      nearRoad = Math.min(nearRoad, p.d);
    }

    const mesh = this.tilePool.pop() ?? this.newTileMesh();
    const A = mesh.geometry.attributes;
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
      const g = (j + 1) * W + i + 1;
      const n = j * V + i;
      const p = G[g];
      const a = G[g - 1], b = G[g + 1], d = G[g - W], e = G[g + W];
      const ux = b.x - a.x, uy = b.h - a.h, uz = b.z - a.z;
      const vx = e.x - d.x, vy = e.h - d.h, vz = e.z - d.z;
      let nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      A.position.array[n * 3] = p.x - ox;
      A.position.array[n * 3 + 1] = p.h;
      A.position.array[n * 3 + 2] = p.z - oz;
      A.normal.array[n * 4] = nx * 127;
      A.normal.array[n * 4 + 1] = ny * 127;
      A.normal.array[n * 4 + 2] = nz * 127;
      this.groundColor(A, n, p, ny);
      if (p.h < lo) lo = p.h;
      if (p.h > hi) hi = p.h;
    }
    for (const a of Object.values(A)) a.needsUpdate = true;
    mesh.geometry.boundingSphere.center.set(SIZE / 2, (lo + hi) / 2, SIZE / 2);
    mesh.geometry.boundingSphere.radius = Math.hypot(SIZE * 0.72, (hi - lo) / 2 + 1);
    mesh.position.set(ox, 0, oz);
    mesh.updateMatrixWorld();
    mesh.visible = true;
    const tile = { mesh, plants: null, lawnPlants: null, grass: null, field: null, x: ox, z: oz, nearRoad: nearRoad < 24, lawn: false, c, r };
    if (tile.nearRoad) { // lo que el pasto necesita saber de cada vértice
      const q = (tile.field = new Float32Array(V * V * 3));
      for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
        const p = G[(j + 1) * W + i + 1];
        q.set([p.d, p.bi, p.water > -1e8 ? smoothstep(p.water + 1.1, p.water - 0.1, p.h) : 0], (j * V + i) * 3);
      }
    }
    this.tiles.set(key, tile);
    this.plant(tile, nearRoad);
    this.fresh = true;
  }

  newTileMesh() {
    const g = new BufferGeometry();
    const add = (name, array, size, normalized) => g.setAttribute(name, new BufferAttribute(array, size, normalized).setUsage(DynamicDrawUsage));
    add('position', new Float32Array(V * V * 3), 3, false);
    add('normal', new Int8Array(V * V * 4), 4, true);
    for (const name of ['colA', 'colB', 'kind']) add(name, new Uint8Array(V * V * 4), 4, true);
    if (!this.tileIndex) {
      const idx = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const a = j * V + i, b = a + 1, d = a + V, e = d + 1;
        idx.push(...((i + j) % 2 ? [a, d, b, b, d, e] : [a, d, e, a, e, b]));
      }
      this.tileIndex = new BufferAttribute(new Uint16Array(idx), 1);
    }
    g.setIndex(this.tileIndex);
    g.boundingSphere = new Sphere(new Vector3(), 40);
    const m = new Mesh(g, this.groundMat);
    m.receiveShadow = true;
    m.matrixAutoUpdate = true;
    this.root.add(m);
    return m;
  }

  dropTile(key) {
    const t = this.tiles.get(key);
    this.tiles.delete(key);
    t.mesh.visible = false;
    if (t.grass) this.grass.drop(t.grass);
    this.tilePool.push(t.mesh);
    this.fresh = true;
  }

  // Dos colores por vértice (suelo vivo y suelo desnudo) y cuánto hay de cada cosa.
  // El shader decide el borde exacto según el relieve de las texturas.
  groundColor(A, k, p, ny) {
    const { x, z, h, d } = p;
    const n = this.noise;
    const [Ba, Bb, f] = biomeAt(p.bi);
    const pal = (key, i) => Ba.pal[key][i] + (Bb.pal[key][i] - Ba.pal[key][i]) * f;
    const far = smoothstep(60, 150, d);
    const patch = smoothstep(-0.35, 0.4, n(x * 0.034, z * 0.034));
    const dry = smoothstep(0.12, 0.62, n(x * 0.013 + 30, z * 0.013)) * 0.75;
    const floor = smoothstep(12, 34, d) * 0.42 * smoothstep(-0.2, 0.5, n(x * 0.05 + 70, z * 0.05));
    const edge = smoothstep(ROAD.edge + 3.4, ROAD.edge - 0.6, d + n(x * 0.42, z * 0.42) * 0.9);
    const steep = smoothstep(0.88, 0.7, ny + n(x * 0.12, z * 0.12) * 0.05);
    const band = Math.sin(h * 0.82 + n(x * 0.03, z * 0.03) * 2.4) > 0 ? 1 : 0;
    const shore = p.water > -1e8 ? smoothstep(p.water + 1.5, p.water + 0.15, h) : 0;
    const deep = p.water > -1e8 ? smoothstep(p.water - 0.1, p.water - 1.4, h) : 0;
    const line = p.snow + n(x * 0.045, z * 0.045) * 7;
    const snow = smoothstep(line - 3, line + 5, h) * smoothstep(0.5, 0.74, ny) * (1 - edge * 0.62);
    const sum = steep + edge + shore + 1e-4;
    for (let i = 0; i < 3; i++) {
      let c = lerp(pal('grassA', i), pal('grassB', i), patch);
      c = lerp(c, pal('dry', i), dry);
      c = lerp(c, pal('floor', i), floor);
      let b = (lerp(pal('rockB', i), pal('rockA', i), band ? 1 : far * 0.5) * steep + pal('dirt', i) * edge + lerp(SAND[i], MUD[i] * 0.6, deep) * shore) / sum;
      if (sum < 0.01) b = pal('dirt', i);
      A.colA.array[k * 4 + i] = Math.sqrt(c) * 255;
      A.colB.array[k * 4 + i] = Math.sqrt(b) * 255;
    }
    A.colB.array[k * 4 + 3] = (1 - (1 - steep) * (1 - edge * 0.96) * (1 - shore * 0.95)) * 255;
    A.kind.array[k * 4] = ((edge + shore) / sum) * 255;
    A.kind.array[k * 4 + 1] = snow * 255;
    A.kind.array[k * 4 + 2] = (p.water > -1e8 ? smoothstep(p.water + 0.55, p.water + 0.05, h) : 0) * 255;
  }

  // --- vegetación ----------------------------------------------------------

  #put(raw, name, x, y, z, turn, sx, sy, color, snow) {
    const c = Math.cos(turn) * sx;
    const n = Math.sin(turn) * sx;
    (raw[name] ??= []).push({ m: [c, 0, -n, 0, 0, sy, 0, 0, n, 0, c, 0, x, y, z, 1], r: color.r, g: color.g, b: color.b, s: snow });
  }

  plant(tile, nearRoad) {
    const { terrain, noise } = this;
    const rng = makeRng(Math.imul(tile.c, 73856093) ^ Math.imul(tile.r, 19349663) ^ this.route.seed);
    const far = nearRoad > 95;
    const tries = Math.round((far ? 24 : 46) * this.quality.trees);
    const s = this.spot ?? (this.spot = {});
    const raw = {};
    for (let i = 0; i < tries; i++) {
      const x = tile.x + rng() * SIZE;
      const z = tile.z + rng() * SIZE;
      const roll = rng();
      const turn = rng() * 6.283;
      const size = rng();
      const pickA = rng();
      const pickC = rng();
      terrain.sample(x, z, s);
      if (s.water > -1e8 && s.h < s.water + 0.5) continue;
      if (s.d < ROAD.flat + 0.6) continue;
      const e = terrain.sample(x + 1.6, z, this.spot2 ?? (this.spot2 = {})).h - s.h;
      const w = terrain.sample(x, z + 1.6, this.spot2).h - s.h;
      const slope = Math.hypot(e, w) / 1.6;
      const [A, B, f] = biomeAt(s.bi);
      const bio = rng() < f ? B : A;
      const above = s.h - s.snow;
      const snow = clamp((above + 9) / 14, 0, 1);
      const clump = smoothstep(-0.55, 0.35, noise(x * 0.021 + 5, z * 0.021));

      // Del lado del desplome se dejan pocos árboles para que se vea el valle.
      const drop = s.d < 62 && s.h < s.ry - 3.5 ? 0.2 : 1;
      const open = 1 - s.open * 0.88;
      const alpine = 1 - smoothstep(6, 26, above);
      const shore = s.water > -1e8 ? 0.16 : 1; // que los árboles no tapen el agua
      const dens = bio.trees * (0.24 + 0.76 * clump) * drop * open * alpine * shore;
      if (roll < 0.8 * dens && slope < 1.05) {
        let q = pickA;
        let kind = 'pine';
        for (const [name, p] of Object.entries(bio.mix)) { if (q < p) { kind = name; break; } q -= p; }
        if (above > -8 && kind !== 'fir') kind = pickC < 0.6 ? 'pine' : 'fir';
        if (s.d < ROAD.flat + 1.6 && kind !== 'pine') continue;
        const set = kind === 'pine' || kind === 'fir' ? bio.pines : bio.leaves;
        const k2 = kind === 'treefern' ? 0.85 + size * 0.75 : 0.72 + size * 0.72;
        const near = s.d < 12 ? 0.82 : 1;
        this.#put(raw, kind, x, s.h - 0.12, z, turn, k2 * near, k2 * near * (0.9 + pickC * 0.28), set[Math.floor(pickC * set.length)], snow);
      } else if (roll < 0.97 && slope < 1.25 && (!far || roll < 0.7)) {
        let q = pickA;
        let kind = 'rock';
        for (const [name, p] of Object.entries(bio.under)) { if (q < p) { kind = name; break; } q -= p; }
        if (above > 0) kind = 'rock';
        const big = kind === 'rock' ? 0.45 + size ** 3 * 1.9 : kind === 'mushroom' ? 0.4 + size ** 2 * (bio.key === 'jurasico' ? 2.2 : 0.6) : 0.7 + size * 0.7;
        if (s.d < ROAD.flat + big * 0.9) continue;
        let color;
        if (kind === 'rock') {
          const l = lerp(0.8, 1.1, pickC);
          const c = bio.pal.rockA;
          color = _c.setRGB(c[0] * l, c[1] * l, c[2] * l);
        } else if (kind === 'mushroom') color = MUSH[Math.floor(pickC * MUSH.length)];
        else if (kind === 'maguey') color = MAGUEY[Math.floor(pickC * MAGUEY.length)];
        else if (kind === 'nopal') color = NOPAL[Math.floor(pickC * NOPAL.length)];
        else if (kind === 'stump') color = WHITE;
        else color = bio.bush[Math.floor(pickC * bio.bush.length)];
        this.#put(raw, kind, x, s.h - 0.05, z, turn, big, big * (0.85 + pickC * 0.3), color, snow);
      }
    }
    tile.plants = Flora.pack(raw);
  }

  // Punto cualquiera de una loseta ya construida: se interpola dentro de su triángulo,
  // así las matas quedan justo sobre la superficie que se ve.
  #probe(tile) {
    const A = tile.mesh.geometry.attributes;
    const P = A.position.array, a = A.colA.array, b = A.colB.array, k = A.kind.array, q = tile.field;
    const o = {};
    const inside = (i0, i1, i2, x, z) => {
      const x0 = P[i0 * 3], z0 = P[i0 * 3 + 2], x1 = P[i1 * 3], z1 = P[i1 * 3 + 2], x2 = P[i2 * 3], z2 = P[i2 * 3 + 2];
      const D = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
      const u = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / D, v = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / D, w = 1 - u - v;
      if (u < -1e-3 || v < -1e-3 || w < -1e-3) return false;
      const mix = (arr, n, c) => arr[i0 * n + c] * u + arr[i1 * n + c] * v + arr[i2 * n + c] * w;
      o.h = mix(P, 3, 1);
      o.d = mix(q, 3, 0);
      o.bi = mix(q, 3, 1);
      o.shore = mix(q, 3, 2);
      o.bare = mix(b, 4, 3) / 255;
      o.snow = mix(k, 4, 1) / 255;
      o.r = (mix(a, 4, 0) / 255) ** 2;
      o.g = (mix(a, 4, 1) / 255) ** 2;
      o.b = (mix(a, 4, 2) / 255) ** 2;
      return true;
    };
    const idx = this.tileIndex.array;
    return (x, z) => {
      // La malla es irregular: si no cae en su celda, se busca en las vecinas.
      const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
      for (const [di, dj] of NEAR8) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        const t = (j * N + i) * 6;
        if (inside(idx[t], idx[t + 1], idx[t + 2], x, z) || inside(idx[t + 3], idx[t + 4], idx[t + 5], x, z)) return o;
      }
      return null;
    };
  }

  // Pasto, hojarasca y flores a lo largo de las dos orillas.
  makeLawn(tile) {
    tile.lawn = true;
    const { noise, route } = this;
    const seed = Math.imul(tile.c, 83492791) ^ Math.imul(tile.r, 29868211) ^ route.seed;
    const probe = this.#probe(tile);
    tile.grass = this.grass.sow(tile, SIZE, seed, probe);
    const rng = makeRng(seed ^ 0x5f35);
    const raw = {};
    for (let i = 0; i < 260 * this.quality.grass; i++) {
      const x = rng() * SIZE, z = rng() * SIZE;
      const a = rng(), b = rng(), c = rng();
      const s = probe(x, z);
      if (!s || s.d < ROAD.edge + 0.4 || s.d > 20 || s.bare > 0.3 || s.snow > 0.1) continue;
      const [A, B, f] = biomeAt(s.bi);
      const bio = b < f ? B : A;
      if (a > bio.bloom * smoothstep(-0.25, 0.5, noise((tile.x + x) * 0.06, (tile.z + z) * 0.06))) continue;
      const size = 0.85 + c * 0.6;
      this.#put(raw, 'flower', tile.x + x, s.h - 0.02, tile.z + z, b * 6.28, size, size, bio.flowers[Math.floor(c * bio.flowers.length)], 0);
    }
    tile.lawnPlants = Flora.pack(raw);
    this.fresh = true;
  }

  // --- camino --------------------------------------------------------------

  newRoadMesh() {
    const rows = CHUNK / 2 + 1;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(rows * COLS.length * 3), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(rows * COLS.length * 3), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(rows * COLS.length * 2), 2));
    g.setAttribute('color', new BufferAttribute(new Float32Array(rows * COLS.length * 4), 4));
    g.setAttribute('wet', new BufferAttribute(new Float32Array(rows * COLS.length), 1));
    const idx = [];
    const M = COLS.length;
    for (const mid of [true, false]) {
      const from = idx.length;
      for (let i = 0; i < rows - 1; i++) for (let j = 0; j < M - 1; j++) {
        if ((j > 0 && j < M - 2) !== mid) continue;
        const a = i * M + j;
        idx.push(a, a + M, a + 1, a + 1, a + M, a + M + 1);
      }
      g.addGroup(from, idx.length - from, mid ? 0 : 1);
    }
    g.setIndex(idx);
    g.boundingSphere = new Sphere(new Vector3(), CHUNK);
    const m = new Mesh(g, this.roadMat.mid);
    m.receiveShadow = true;
    this.root.add(m);
    return m;
  }

  paveRoad(k, surface) {
    const { route, noise } = this;
    const mesh = this.roadPool.pop() ?? this.newRoadMesh();
    mesh.renderOrder = surface === SURFACE.cobble ? -4 : -5;
    let full = true;
    const A = mesh.geometry.attributes;
    const s0 = k * CHUNK;
    const o = {};
    const mid = route.at(s0 + CHUNK / 2);
    mesh.position.set(mid.x, mid.y, mid.z);
    const M = COLS.length;
    const wide = ROAD.edge + 0.25;
    for (let i = 0; i <= CHUNK / 2; i++) {
      const s = s0 + i * 2;
      for (let j = 0; j < M; j++) {
        const n = i * M + j;
        let lat = COLS[j] * wide;
        if (j === 0 || j === M - 1) lat += noise(s * 0.31, j * 9.7) * 0.42;
        route.point(s, lat, o);
        A.position.setXYZ(n, o.px - mid.x, o.py - mid.y, o.pz - mid.z);
        // Normal: hacia arriba, inclinada por la pendiente y el peralte.
        const nl = Math.hypot(o.g, 1, o.bank);
        A.normal.setXYZ(n, (-Math.cos(o.h) * o.g - o.sx * o.bank) / nl, 1 / nl, (-Math.sin(o.h) * o.g - o.sz * o.bank) / nl);
        A.uv.setXY(n, -lat, i * 2); // metros: todas las texturas caben enteras en 24 m
        const [B1, B2, f] = biomeAt(o.bi);
        const dry = lerp(B1.wet, B2.wet, f);
        A.wet.setX(n, smoothstep(0.12, 0.62, noise(s * 0.023 + 8, lat * 0.12)) * dry * 0.8);
        const snow = smoothstep(-3, 7, o.y - route.SN[Math.floor(s) & (route.SN.length - 1)]) * (0.62 + 0.3 * Math.abs(COLS[j]));
        const tone = 0.93 + 0.1 * noise(s * 0.05, j * 0.7);
        const col = [0, 1, 2].map((c) => {
          const base = surface === SURFACE.cobble ? COBBLE[c] : lerp(B1.pal.road[c], B2.pal.road[c], f);
          return lerp(base * tone, SNOW[c] * 1.02, snow * (surface === SURFACE.cobble ? 0.5 : 0.85));
        });
        let alpha = j === 0 || j === M - 1 ? 0 : 1;
        const wood = this.#blend(s, SURFACE.wood);
        if (surface === SURFACE.cobble) alpha *= this.#blend(s, SURFACE.cobble);
        else alpha *= 1 - wood;
        if (alpha < 1 && j > 0 && j < M - 1) full = false;
        A.color.setXYZW(n, col[0], col[1], col[2], alpha);
      }
    }
    for (const a of Object.values(A)) a.needsUpdate = true;
    mesh.material = (surface === SURFACE.cobble ? this.cobbleMat : this.roadMat)[full ? 'mid' : 'fade'];
    mesh.userData.full = full;
    mesh.visible = true;
    mesh.updateMatrixWorld();
    return mesh;
  }

  // Qué tanto pertenece s a una superficie, con transición corta.
  #blend(s, surface) {
    const { route } = this;
    const m = route.SU.length - 1;
    let n = 0;
    const span = surface === SURFACE.wood ? 0 : 4;
    for (let i = -span; i <= span; i++) if (route.SU[Math.max(0, Math.round(s) + i) & m] === surface) n++;
    return n / (span * 2 + 1);
  }

  makeRoad(k) {
    const { route, terrain } = this;
    const s0 = k * CHUNK;
    route.ensure(s0 + CHUNK + 40);
    const meshes = [];
    for (let s = s0 - 4; s <= s0 + CHUNK + 4; s++) {
      if (s < 0 || route.SU[s & (route.SU.length - 1)] !== SURFACE.cobble) continue;
      meshes.push(this.paveRoad(k, SURFACE.cobble));
      break;
    }
    if (!meshes[0]?.userData.full) meshes.push(this.paveRoad(k, SURFACE.dirt)); // el empedrado completo tapa la tierra

    // Cercas en curvas con desplome y postes blancos en lo demás.
    const ids = [];
    const rec = { meshes, ids };
    const o = {};
    const t = {};
    const step = 2.4;
    const steps = Math.round(CHUNK / step);
    const pad = 5;
    for (const side of [1, -1]) {
      const need = [];
      const falls = [];
      for (let i = -pad; i <= steps + pad; i++) {
        const s = Math.max(0, s0 + i * step);
        route.point(s, side * (ROAD.flat + 9.5), o);
        const fall = o.y - terrain.sample(o.px, o.pz, t).h;
        const outer = o.k * side > 0;
        falls.push(fall);
        need.push(this.#blend(s, SURFACE.wood) === 0 && outer && Math.abs(o.k) > 0.0085 && (fall > 2.6 || Math.abs(o.k) > 0.045));
      }
      // Un tramo de menos de cinco postes se ve suelto: mejor nada.
      const long = need.map((v, i) => {
        if (!v) return false;
        let a = i, b = i;
        while (a > 0 && need[a - 1]) a--;
        while (b < need.length - 1 && need[b + 1]) b++;
        return b - a >= 4 || (a === 0 && b - a >= 2) || (b === need.length - 1 && b - a >= 2);
      });
      let prev = null;
      for (let i = 0; i <= steps; i++) {
        const s = s0 + i * step;
        const p = route.point(s, side * (ROAD.edge + 0.72), {});
        const y = terrain.sample(p.px, p.pz, t).h;
        if (long[i + pad]) {
          const here = [p.px, y, p.pz];
          if (i < steps) this.#prop(ids, 'post', here[0], here[1], here[2], -p.h, 1, WHITE);
          if (i < steps && (k * steps + i) % 3 === 0) this.#prop(ids, 'lantern', here[0], here[1] + 1.08, here[2], -p.h, 0.95, GLOW[Math.abs(k * steps + i) / 3 % GLOW.length]);
          if (prev) this.#rail(ids, prev, here);
          prev = here;
        } else {
          prev = null;
          if (i < steps && falls[i + pad] > 6 && (k * steps + i) % 5 === 0 && this.#blend(s, SURFACE.wood) === 0) this.#prop(ids, 'bollard', p.px, y, p.pz, -p.h, 1, WHITE);
        }
      }
    }
    this.#puddle(k, rec);
    this.roads.set(k, rec);
  }

  // Charcos: solo donde el camino es casi plano, como en la vida real.
  #puddle(k, rec) {
    const { route } = this;
    const rng = makeRng(Math.imul(k, 2654435761) ^ route.seed);
    for (let t = 0; t < 2; t++) {
      const s = (k + rng.range(0.1, 0.9)) * CHUNK;
      const a = route.at(s, {});
      const [A, B, f] = biomeAt(a.bi);
      const tilt = (d) => Math.max(Math.abs(route.at(s - d, {}).g), Math.abs(a.g), Math.abs(route.at(s + d, {}).g));
      // Donde de plano no hay pendiente, a veces el agua tapa todo el camino.
      const flood = tilt(10) < 0.006 && Math.abs(a.bank) < 0.012 && rng.chance(0.4);
      const rl = flood ? rng.range(6.5, 9.5) : rng.range(1.9, 3.9), rs = flood ? rng.range(5, 6) : rng.range(1.2, 2.4);
      const lat = flood ? rng.range(-0.6, 0.6) : rng.range(-2.3, 2.3);
      const level = tilt(rl);
      if (s < 12 || route.sectionAt(s).type === 'lake' || !rng.chance(0.72 * lerp(A.wet, B.wet, f)) || level > 0.03 || Math.abs(a.bank) > 0.03) continue;
      if (a.y > route.SN[Math.floor(s) & (route.SN.length - 1)] - 4) continue; // arriba ya es nieve
      if ([-rl - 2, 0, rl + 2].some((d) => route.SU[Math.round(s + d) & (route.SU.length - 1)] !== SURFACE.dirt)) continue;
      const pos = [], uv = [], idx = [];
      const M = flood ? 8 : 5, N2 = flood ? 20 : 8;
      const o = {};
      const mid = route.point(s, lat, {});
      for (let i = 0; i <= N2; i++) for (let j = 0; j <= M; j++) {
        const u = (j / M) * 2 - 1, v = (i / N2) * 2 - 1;
        route.point(s + v * rl, lat + u * rs, o);
        pos.push(o.px - mid.px, o.py - mid.py + 0.012, o.pz - mid.pz);
        uv.push(u, v);
        if (i < N2 && j < M) { const q = i * (M + 1) + j; idx.push(q, q + M + 1, q + 1, q + 1, q + M + 1, q + M + 2); }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
      g.setIndex(idx);
      const m = new Mesh(g, this.puddleMat);
      m.position.set(mid.px, mid.py, mid.pz);
      m.renderOrder = 2;
      m.layers.set(SKIP);
      this.root.add(m);
      const p = { s, lat, rl, rs, mesh: m, x: mid.px, y: mid.py + 0.012, z: mid.pz, from: -Infinity };
      (rec.puddles ??= []).push(p);
      this.puddles.push(p);
      if (flood || (t === 0 && !rng.chance(0.4))) break;
    }
  }

  // ¿Rex va pasando por un charco? Avisa una vez por charco, y cada 2.4 m en los grandes.
  wade(s, lat) {
    for (const p of this.puddles) {
      if (s < p.from || Math.abs(s - p.s) > p.rl) continue;
      if (((s - p.s) / p.rl) ** 2 + ((lat - p.lat) / p.rs) ** 2 > 0.5) continue;
      p.from = p.rl > 5 ? s + 2.4 : Infinity;
      return p;
    }
    return null;
  }

  // Altura del agua que más se ve desde la cámara, o null si no hay.
  waterLevel(camera) {
    const c = camera.position;
    camera.getWorldDirection(_z);
    let best = null;
    let cost = Infinity;
    const offer = (y, x, z, reach, extra) => {
      const dx = x - c.x, dz = z - c.z;
      const d = Math.hypot(dx, dz);
      const ahead = dx * _z.x + dz * _z.z;
      if (d > reach || ahead < -3 || (d > 8 && ahead < d * 0.45)) return;
      // La superficie que ya se está reflejando tiene preferencia.
      const k = d + extra - (this.level !== null && Math.abs(y - this.level) < 0.02 ? 7 : 0);
      if (k < cost) { cost = k; best = y; }
    };
    for (const p of this.puddles) offer(p.y, p.x, p.z, 46, 0);
    for (const f of this.live.keys()) {
      if (f.kind === 'lake') {
        const l = this.terrain.lakes.find((q) => q.ref === f);
        if (l) for (const k of [-0.8, 0, 0.8]) offer(l.y, l.x + l.c * l.rx * k, l.z + l.n * l.rx * k, 210, -40); // ocupa más pantalla
      } else if (f.kind === 'river') {
        const v = this.terrain.rivers.find((q) => q.ref === f);
        if (v) for (const k of [-60, -25, 0, 25, 60]) offer(v.y, this.terrain.riverX(v, v.z + k), v.z + k, 120, 18);
      }
    }
    this.level = best;
    return best;
  }

  #prop(ids, name, x, y, z, turn, k, color) {
    _q.setFromAxisAngle(UP, turn);
    _m.compose(_p.set(x, y, z), _q, _s.set(k, k, k));
    const id = this.pools[name].add(_m, color);
    if (id >= 0) ids.push([this.pools[name], id]);
  }

  #rail(ids, a, b) {
    _z.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const l = _z.length();
    _z.normalize();
    _x.crossVectors(UP, _z).normalize();
    _y.crossVectors(_z, _x);
    _m.makeBasis(_x, _y, _z.multiplyScalar(l)).setPosition(a[0], a[1], a[2]);
    const id = this.pools.rail.add(_m, WHITE);
    if (id >= 0) ids.push([this.pools.rail, id]);
  }

  dropRoad(k) {
    const r = this.roads.get(k);
    this.roads.delete(k);
    for (const m of r.meshes) {
      m.visible = false;
      this.roadPool.push(m);
    }
    for (const [pool, id] of r.ids) pool.remove(id);
    for (const p of r.puddles ?? []) {
      this.root.remove(p.mesh);
      p.mesh.geometry.dispose();
      this.puddles.splice(this.puddles.indexOf(p), 1);
    }
  }

  // --- rasgos --------------------------------------------------------------

  makeFeature(f) {
    const rec = { meshes: [], ids: [], own: [] };
    this.live.set(f, rec);
    const make = this[`_${f.kind}`];
    if (make) make.call(this, f, rec);
    for (const m of rec.meshes) {
      this.root.add(m);
      m.updateMatrixWorld();
    }
  }

  dropFeature(f) {
    const rec = this.live.get(f);
    this.live.delete(f);
    for (const m of rec.meshes) this.root.remove(m);
    for (const g of rec.own) g.dispose();
    for (const [pool, id] of rec.ids) pool.remove(id);
  }

  // Coloca algo de frente a quien viene por el camino.
  #facing(mesh, s, lat, back = 14) {
    const p = this.route.point(s, lat, {});
    const e = this.route.point(Math.max(0, s - back), 0, {});
    mesh.position.set(p.px, this.terrain.sample(p.px, p.pz, {}).h, p.pz);
    mesh.rotation.y = Math.atan2(e.x - p.px, e.z - p.pz);
    return mesh;
  }

  signMat(kind, label) {
    const key = `${kind}|${label}`;
    if (!this.signs.has(key)) this.signs.set(key, reflective(props.signTexture(kind, label), { transparent: true, alphaTest: 0.4 }));
    return this.signs.get(key);
  }

  _sign(f, rec) {
    const label = f.pct ? `${f.pct}%` : '';
    const m = new Mesh(this.panelGeo, this.signMat(f.sign, label));
    m.castShadow = true;
    this.#facing(m, f.s, -(ROAD.edge + 1.25), 22);
    rec.meshes.push(m);
    this.#prop(rec.ids, 'pole', m.position.x, m.position.y, m.position.z, m.rotation.y, 1, WHITE);
  }

  _hairpin(f, rec) {
    for (let i = 0; i < 6; i++) this.#chevron(rec, f.s + 7 + i * 6.4, f.dir);
  }

  _chevrons(f, rec) {
    const k = this.route.at(f.s + 18).k;
    if (Math.abs(k) < 0.02) return;
    for (let i = 0; i < 4; i++) this.#chevron(rec, f.s + 8 + i * 8, k > 0 ? 1 : -1);
  }

  // `out`: lado exterior de la curva (+1 izquierda). La flecha apunta hacia donde se gira.
  #chevron(rec, s, out) {
    const m = new Mesh(this.chevronGeo, this.chevronMat);
    this.#facing(m, s, out * (ROAD.edge + 1.5), 13);
    m.scale.x = out > 0 ? 1 : -1;
    m.castShadow = true;
    rec.meshes.push(m);
    this.#prop(rec.ids, 'post', m.position.x, m.position.y - 0.4, m.position.z, 0, 1, WHITE);
  }

  _summit(f, rec) {
    const p = this.route.at(f.s);
    this.gateMat ??= pbr({ parts: true, side: DoubleSide });
    const g = new Mesh(this.gateGeo, this.gateMat);
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = -p.h - Math.PI / 2;
    g.castShadow = true;
    this.bannerMat ??= new Map();
    const text = this.text('summit');
    if (!this.bannerMat.has(text)) this.bannerMat.set(text, reflective(props.bannerTexture(text)));
    this.bannerGeo ??= props.panelGeo(9.1, 1.42, 4.62);
    const b = new Mesh(this.bannerGeo, this.bannerMat.get(text));
    b.position.copy(g.position);
    b.rotation.y = g.rotation.y;
    b.castShadow = true;
    rec.meshes.push(g, b);
  }

  _paint(f, rec) {
    this.paintMat ??= new Map();
    const text = this.text(f.text ? 'paint2' : 'paint1');
    if (!this.paintMat.has(text)) {
      this.paintMat.set(text, lit({ map: props.paintTexture(text), transparent: true, depthWrite: false, vertexColors: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }));
    }
    const geo = props.decalGeo(this.route, f.s, 11, 2.5);
    const m = new Mesh(geo, this.paintMat.get(text));
    m.renderOrder = 3;
    m.receiveShadow = true;
    rec.meshes.push(m);
    rec.own.push(geo);
  }

  _fans(f, rec) {
    const rng = makeRng(Math.round(f.s) * 31);
    const o = {};
    for (let s = f.s; s < f.s + f.len; s += rng.range(1.5, 3.4)) {
      const side = rng.sign();
      const lat = side * rng.range(ROAD.edge + 0.75, ROAD.edge + 2.6);
      const p = this.route.point(s, lat, o);
      const y = this.terrain.sample(p.px, p.pz, {}).h;
      const turn = Math.atan2(-side * p.sx - p.tx * 0.7, -side * p.sz - p.tz * 0.7);
      this.#prop(rec.ids, 'fan', p.px, y, p.pz, turn, rng.range(0.85, 1.25), FANS[rng.int(0, FANS.length - 1)]);
      if (rng.chance(0.3)) this.#prop(rec.ids, 'flag', p.px + 0.35, y, p.pz + 0.2, turn + 1, 1, FANS[rng.int(0, FANS.length - 1)]);
    }
  }

  _rockarch(f, rec) {
    const p = this.route.at(f.s);
    const m = new Mesh(this.archGeos[Math.round(f.s) % 2], this.#archMat(p.bi));
    m.position.set(p.x, p.y, p.z);
    m.rotation.y = -p.h - Math.PI / 2;
    m.castShadow = m.receiveShadow = true;
    rec.meshes.push(m);
  }

  #archMat(bi) {
    const [A, B, t] = biomeAt(bi);
    const b = t > 0.5 ? B : A;
    if (!this.archMats.has(b.key)) {
      const c = b.pal.rockA;
      this.archMats.set(b.key, pbr({ surf: 'rock', tile: 0.17, bump: 1.3, color: new Color(c[0] * 1.3, c[1] * 1.3, c[2] * 1.3) }));
    }
    return this.archMats.get(b.key);
  }

  #balloonMat(hue) {
    if (!this.airMat.has(hue)) this.airMat.set(hue, pbr({ parts: true, color: hue }));
    return this.airMat.get(hue);
  }

  _lake(f, rec) {
    const l = this.terrain.lakes.find((q) => q.ref === f);
    if (!l) return;
    this.lakeGeo ??= new CircleGeometry(1.5, 40).rotateX(-Math.PI / 2);
    const m = new Mesh(this.lakeGeo, this.lakeMat);
    m.position.set(l.x, l.y, l.z);
    m.rotation.y = -f.h;
    m.scale.set(l.rx, 1, l.rz);
    m.layers.set(SKIP);
    rec.meshes.push(m);
    // Globos sobre el agua.
    const rng = makeRng(Math.round(f.s) * 7);
    for (let i = 0; i < 2; i++) {
      const b = new Mesh(this.balloonGeo, this.#balloonMat(HUES[rng.int(0, 3)]));
      b.position.set(l.x + rng.range(-50, 90), f.y + rng.range(26, 52), l.z + rng.range(-34, 34));
      b.userData.y = b.position.y;
      rec.meshes.push(b);
      rec.float = (rec.float ?? []).concat(b);
    }
  }

  _river(f, rec) {
    const v = this.terrain.rivers.find((q) => q.ref === f);
    if (!v) return;
    const pos = [], uv = [], idx = [];
    const rows = 74;
    for (let i = 0; i <= rows; i++) {
      const z = v.z - 222 + i * 6;
      const cx = this.terrain.riverX(v, z);
      const y = v.y - sink(this.terrain.sample(cx, z, this.spot).d);
      pos.push(cx - v.half - 4, y, z, cx + v.half + 4, y, z);
      uv.push(0, i, 1, i);
      if (i < rows) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(idx);
    const m = new Mesh(g, this.riverMat);
    m.frustumCulled = false;
    m.layers.set(SKIP);
    const o = this.route.point(f.s, 0, {});
    const parts = props.bridgeGeo(f.s, f).map((geo, i) => {
      const b = new Mesh(geo, i ? this.beamMat : this.deckMat);
      b.position.set(o.x, o.y, o.z);
      b.rotation.y = -o.h;
      b.castShadow = b.receiveShadow = true;
      return b;
    });
    rec.meshes.push(m, ...parts);
    rec.own.push(g, ...parts.map((b) => b.geometry));
    // Farolitos en los postes del barandal
    const turn = new Vector3();
    for (let i = -10; i <= 10; i += 2) for (const z of [-1, 1]) {
      turn.set(i * 2.5, 1.2, z * (ROAD.half + 0.87)).applyAxisAngle(UP, -o.h);
      this.#prop(rec.ids, 'lantern', o.x + turn.x, o.y + turn.y, o.z + turn.z, 0, 0.9, GLOW[(i / 2 + 20) % GLOW.length]);
    }
  }

  // Muestra una vez cada material mientras se ve la pantalla de carga, para que
  // la tarjeta gráfica los compile ahí y no a media partida.
  warmup(course) {
    const g = new Group();
    const add = (geo, mat) => g.add(new Mesh(geo, mat));
    add(this.panelGeo, this.signMat('climb', '9%'));
    add(this.chevronGeo, this.chevronMat);
    const f = { meshes: [], ids: [], own: [] };
    this._paint({ s: 60, text: 0 }, f);
    this._paint({ s: 60, text: 1 }, f);
    this._summit({ s: 60 }, f);
    for (const m of f.meshes) g.add(m);
    this.lakeGeo ??= new CircleGeometry(1.5, 40).rotateX(-Math.PI / 2);
    add(this.lakeGeo, this.lakeMat);
    const bare = this.lakeGeo.clone().deleteAttribute('normal'); // así vienen ríos y charcos
    f.own.push(bare);
    add(bare, this.riverMat);
    add(bare, this.puddleMat);
    add(this.archGeos[0], this.#archMat(0));
    add(this.balloonGeo, this.#balloonMat(HUES[0]));
    add(this.archGeos[0], this.beamMat);
    add(this.archGeos[0], this.deckMat);
    const road = this.newRoadMesh();
    road.material = this.cobbleMat.mid;
    for (const [type, list] of Object.entries(course.kit)) add(list[0], course.mats[type] ?? course.mats.default);
    for (const m of g.children) {
      m.frustumCulled = false;
      m.castShadow = !m.material.isShaderMaterial; // también se compilan sus sombras
      if (m.material.isShaderMaterial) m.layers.set(SKIP); // el agua no se refleja a sí misma
    }
    this.scene.add(g);
    return () => {
      this.scene.remove(g);
      this.root.remove(road);
      for (const o of f.own) o.dispose();
    };
  }

  // Detalles que se mueven solos.
  animate(time, sky, dt) {
    for (const rec of this.live.values()) {
      if (rec.float) rec.float.forEach((b, i) => { b.position.y = b.userData.y + Math.sin(time * 0.5 + i * 2) * 1.6; b.rotation.y = time * 0.05 + i; b.updateMatrixWorld(); });
    }
    tintWater({ lake: this.lakeMat, river: this.riverMat, puddle: this.puddleMat }, sky, dt);
  }
}

const NEAR8 = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
const WHITE = new Color(1, 1, 1);
const MUSH = [0xe8453c, 0xff7a3d, 0xc65bff, 0xffb52e].map((h) => new Color(h));
const MAGUEY = [0x74ab97, 0x86bca4, 0x669b86].map((h) => new Color(h));
const NOPAL = [0x74a84e, 0x86b85a, 0x649746].map((h) => new Color(h));
const HUES = [0xff6b4a, 0xffc72b, 0x4aa8ff, 0xd96bff];
const GLOW = [0xffb24a, 0xff7a52, 0xffd166, 0xff8fb0].map((h) => new Color(h));
const FANS = [0xff8a3d, 0x4aa8ff, 0xc77dff, 0xffd23f, 0xff6b8b, 0x4fd0a8, 0xf4f1e8].map((h) => new Color(h));
