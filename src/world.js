// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// El mundo visible: losetas de terreno, camino, vegetación y rasgos de la ruta.
// Se construye por pedazos adelante de Rex y se recicla lo que queda atrás.

import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, DynamicDrawUsage, Group, Matrix4, Mesh,
  Quaternion, ShaderMaterial, Sphere, Vector3,
} from '../vendor/three/three.js';
import { ROAD, VIEW } from './config.js';
import { biomeAt } from './biomes.js';
import { Flora } from './flora.js';
import { FOG_GLSL, Pool, lin, lit, raw, withFog } from './gfx.js';
import * as plants from './plants.js';
import * as props from './props.js';
import { clamp, hash2, lerp, makeNoise, makeRng, smoothstep } from './rng.js';
import { SURFACE } from './route.js';
import { REACH, sink } from './terrain.js';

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

const SNOW = lin(0xf4f8ff);
const SNOW_SHADE = lin(0xc9d9f2);
const SAND = lin(0xd8c39a);
const MUD = lin(0x7a6148);

// Lámina reflejante: las señales se leen también a contraluz y de noche.
const reflective = (map, extra = {}) => lit({ map, emissiveMap: map, emissive: 0x6a6a6a, side: DoubleSide, vertexColors: false, ...extra });

export class World {
  constructor(scene, renderer, { trees = 1, grass = 1, text }) {
    this.scene = scene;
    this.quality = { trees, grass };
    this.text = text;
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    this.root = new Group();
    scene.add(this.root);
    this.groundMat = lit({});
    this.tiles = new Map();
    this.tilePool = [];
    this.roadMat = lit({ map: props.dirtTexture(aniso), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.cobbleMat = lit({ map: props.cobbleTexture(aniso), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.roads = new Map();
    this.roadPool = [];
    this.live = new Map(); // rasgos ya construidos
    this.balloons = [];

    const cap = (n) => Math.round(n * trees);
    const leafy = lit({ sway: 0.16, snow: true });
    const thin = lit({ sway: 0.16, snow: true, soft: true, side: DoubleSide });
    const still = lit({ snow: true });
    const flat = lit({ snow: true, soft: true, side: DoubleSide });
    const f = (this.flora = new Flora(this.root));
    f.define('pine', { near: plants.pine(1), far: plants.pineFar(), mat: leafy, cap: cap(420), farCap: cap(620) });
    f.define('fir', { near: plants.pine(21, { h: 9.4, r: 1.45, layers: 5, seg: 5 }), far: plants.pineFar(9.4, 1.45), mat: leafy, cap: cap(260), farCap: cap(420) });
    f.define('broadleaf', { near: plants.broadleaf(), far: plants.broadleafFar(), mat: leafy, cap: cap(260), farCap: cap(420) });
    f.define('birch', { near: plants.birch(), far: plants.broadleafFar(true), mat: leafy, cap: cap(180), farCap: cap(300) });
    f.define('treefern', { near: plants.treefern(), far: plants.treefernFar(), mat: thin, cap: cap(260), farCap: cap(420) });
    f.define('fern', { near: plants.fern(), mat: thin, cap: cap(420), shadow: false });
    f.define('bush', { near: plants.bush(), far: plants.blobFar(0.8, 0.6, 0.3), mat: leafy, cap: cap(320), farCap: cap(320), shadow: false });
    f.define('maguey', { near: plants.maguey(), far: plants.magueyFar(), mat: flat, cap: cap(320), farCap: cap(420) });
    f.define('nopal', { near: plants.nopal(), far: plants.nopalFar(), mat: flat, cap: cap(240), farCap: cap(320) });
    f.define('rock', { near: plants.rock(), far: plants.blobFar(0.85, 0.6, 0.25), mat: still, cap: cap(420), farCap: cap(620) });
    f.define('mushroom', { near: plants.mushroom(), mat: still, cap: cap(220) });
    f.define('stump', { near: plants.stump(), mat: still, cap: cap(140), shadow: false });
    f.define('grass', { near: plants.grass(), mat: lit({ sway: 0.3, snow: true, soft: true, side: DoubleSide }), cap: Math.round(5200 * grass), shadow: false });
    f.define('flower', { near: plants.flower(), mat: thin, cap: Math.round(520 * grass), shadow: false });

    const plain = lit({});
    const small = (geo, n, mat = plain, o = {}) => new Pool(this.root, geo, mat, n, o);
    this.pools = {
      post: small(props.postGeo(), 520),
      rail: small(props.railGeo(), 520),
      bollard: small(props.bollardGeo(), 160),
      pole: small(props.signGeo(), 60),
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
    this.plainMat = plain;
    this.makeWater();
  }

  makeWater() {
    const water = (kind) => new ShaderMaterial({
      uniforms: withFog({ uDeep: { value: raw(0x1d6f86) }, uShallow: { value: raw(0x5fd0c0) }, uSky: { value: raw(0xa8d3e6) } }),
      vertexShader: /* glsl */ `
        varying vec3 vRay; varying vec2 vP; varying vec2 vUv;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vP = w.xz; vUv = uv;
          vRay = w.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP; varying vec2 vUv;
        uniform vec3 uDeep, uShallow, uSky; uniform float uTime;
        ${FOG_GLSL}
        float h(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
        float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float d = length(vRay);
          vec3 dir = vRay / d;
          ${kind === 'river'
    ? 'vec2 q = vec2(vUv.x * 7.0, vP.y * 0.32 - uTime * 1.9); float e = abs(vUv.x - 0.5) * 2.0;'
    : 'vec2 q = vP * 0.42 + vec2(uTime * 0.32, uTime * 0.2); float e = length(vUv - 0.5) * 3.0;'}
          vec2 g = vec2(n2(q + vec2(0.35, 0.0)) - n2(q - vec2(0.35, 0.0)), n2(q + vec2(0.0, 0.35)) - n2(q - vec2(0.0, 0.35)));
          g += 0.6 * vec2(n2(q * 2.7 + 4.0) - n2(q * 2.7 + 4.4), n2(q * 2.7 - 3.0) - n2(q * 2.7 - 3.4));
          vec3 nor = normalize(vec3(-g.x * 0.42, 1.0, -g.y * 0.42));
          float fres = pow(1.0 - max(dot(nor, -dir), 0.0), 3.0);
          vec3 r = reflect(dir, nor);
          vec3 sky = mix(uFogA, uSky, smoothstep(0.02, 0.45, r.y));
          sky = mix(sky, uFogB, pow(max(dot(r, uSunDir), 0.0), 8.0));
          vec3 c = mix(mix(uDeep, uShallow, smoothstep(0.35, 0.98, e + g.x * 0.3)), sky, 0.16 + 0.74 * fres);
          c += uFogB * smoothstep(0.985, 0.998, dot(r, uSunDir)) * 0.9;
          float foam = ${kind === 'river'
    ? 'smoothstep(0.62, 0.95, e + (n2(vec2(vUv.x * 12.0, vP.y * 0.9 - uTime * 3.0)) - 0.5) * 0.9)'
    : 'smoothstep(0.045, 0.0, abs(e - 0.99 - 0.02 * sin(uTime * 0.9) - (n2(vP * 0.2) - 0.5) * 0.12)) * 0.75'};
          c = mix(c, vec3(0.97, 0.99, 1.0), foam * 0.8);
          gl_FragColor = vec4(rexFog(c, vRay), 1.0);
        }`,
    });
    this.lakeMat = water('lake');
    this.riverMat = water('river');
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
    const G = this.grid ?? (this.grid = Array.from({ length: V * V }, () => ({})));
    let nearRoad = Infinity;
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
      const gx = c * N + i;
      const gz = r * N + j;
      // Malla irregular: se nota menos la cuadrícula.
      const x = (gx + (hash2(gx, gz, 11) - 0.5) * 0.62) * CELL;
      const z = (gz + (hash2(gx, gz, 23) - 0.5) * 0.62) * CELL;
      const p = terrain.sample(x, z, G[j * V + i]);
      p.x = x;
      p.z = z;
      nearRoad = Math.min(nearRoad, p.d);
    }

    const mesh = this.tilePool.pop() ?? this.newTileMesh();
    const P = mesh.geometry.attributes.position;
    const C = mesh.geometry.attributes.color;
    const Nn = mesh.geometry.attributes.normal;
    let k = 0;
    let lo = Infinity;
    let hi = -Infinity;
    const out = this.rgb ?? (this.rgb = [0, 0, 0]);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = G[j * V + i], b = G[j * V + i + 1], d = G[(j + 1) * V + i], e = G[(j + 1) * V + i + 1];
      const flip = hash2(c * N + i, r * N + j, 5) < 0.5;
      const tris = flip ? [a, d, b, b, d, e] : [a, d, e, a, e, b];
      for (let t = 0; t < 6; t += 3) {
        const p = tris[t], q = tris[t + 1], w = tris[t + 2];
        const ux = q.x - p.x, uy = q.h - p.h, uz = q.z - p.z;
        const vx = w.x - p.x, vy = w.h - p.h, vz = w.z - p.z;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        this.groundColor(out, p, q, w, ny);
        for (const o of [p, q, w]) {
          P.array[k] = o.x - ox; P.array[k + 1] = o.h; P.array[k + 2] = o.z - oz;
          Nn.array[k] = nx; Nn.array[k + 1] = ny; Nn.array[k + 2] = nz;
          C.array[k] = out[0]; C.array[k + 1] = out[1]; C.array[k + 2] = out[2];
          k += 3;
          if (o.h < lo) lo = o.h;
          if (o.h > hi) hi = o.h;
        }
      }
    }
    P.needsUpdate = C.needsUpdate = Nn.needsUpdate = true;
    mesh.geometry.boundingSphere.center.set(SIZE / 2, (lo + hi) / 2, SIZE / 2);
    mesh.geometry.boundingSphere.radius = Math.hypot(SIZE * 0.72, (hi - lo) / 2 + 1);
    mesh.position.set(ox, 0, oz);
    mesh.updateMatrixWorld();
    mesh.visible = true;
    const tile = { mesh, plants: null, lawnPlants: null, x: ox, z: oz, nearRoad: nearRoad < 24, lawn: false, c, r };
    this.tiles.set(key, tile);
    this.plant(tile, nearRoad);
    this.fresh = true;
  }

  newTileMesh() {
    const g = new BufferGeometry();
    for (const n of ['position', 'normal', 'color']) {
      const a = new BufferAttribute(new Float32Array(N * N * 6 * 3), 3);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(n, a);
    }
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
    this.tilePool.push(t.mesh);
    this.fresh = true;
  }

  groundColor(o, p, q, w, ny) {
    const x = (p.x + q.x + w.x) / 3;
    const z = (p.z + q.z + w.z) / 3;
    const h = (p.h + q.h + w.h) / 3;
    const d = (p.d + q.d + w.d) / 3;
    const n = this.noise;
    const [A, B, f] = biomeAt(p.bi);
    const pal = (k, i) => A.pal[k][i] + (B.pal[k][i] - A.pal[k][i]) * f;
    const far = smoothstep(60, 150, d);
    const j = 0.93 + 0.035 * far + hash2(x * 7, z * 7, 3) * (0.14 - 0.07 * far);
    const patch = smoothstep(-0.35, 0.4, n(x * 0.034, z * 0.034));
    const dry = smoothstep(0.12, 0.62, n(x * 0.013 + 30, z * 0.013)) * 0.75;
    const floor = smoothstep(12, 34, d) * 0.42 * smoothstep(-0.2, 0.5, n(x * 0.05 + 70, z * 0.05));
    const edge = smoothstep(ROAD.edge + 1.5, ROAD.edge - 0.8, d + n(x * 0.42, z * 0.42) * 0.9);
    const steep = smoothstep(0.83, 0.68, ny + n(x * 0.12, z * 0.12) * 0.05);
    const band = Math.sin(h * 0.82 + n(x * 0.03, z * 0.03) * 2.4) > 0 ? 1 : 0;
    const wet = p.water > -1e8 ? smoothstep(p.water + 1.3, p.water + 0.1, h) : 0;
    const deep = p.water > -1e8 ? smoothstep(p.water - 0.1, p.water - 1.4, h) : 0;
    const line = p.snow + n(x * 0.045, z * 0.045) * 7;
    const snow = smoothstep(line - 3, line + 5, h) * smoothstep(0.5, 0.74, ny) * (1 - edge * 0.62);
    for (let i = 0; i < 3; i++) {
      let c = lerp(pal('grassA', i), pal('grassB', i), patch);
      c = lerp(c, pal('dry', i), dry);
      c = lerp(c, pal('floor', i), floor);
      c = lerp(c, pal('dirt', i), edge * 0.86);
      c = lerp(c, lerp(pal('rockB', i), pal('rockA', i), band ? 1 : far * 0.5), steep);
      c = lerp(c, SAND[i], wet * 0.8);
      c = lerp(c, MUD[i] * 0.6, deep);
      c = lerp(c, ny > 0.9 ? SNOW[i] : SNOW_SHADE[i], snow);
      o[i] = c * j;
    }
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
      const dens = bio.trees * (0.24 + 0.76 * clump) * drop * open * alpine;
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

  // Pasto y flores a lo largo de las dos orillas.
  makeLawn(tile) {
    tile.lawn = true;
    const { terrain, noise, route } = this;
    const rng = makeRng(Math.imul(tile.c, 83492791) ^ Math.imul(tile.r, 29868211) ^ route.seed);
    const raw = {};
    const s = this.spot;
    const mask = route.X.length - 1;
    const per = 4.6 * this.quality.grass; // matas por metro y por lado
    const reach = 17;
    const from = route.indexAtX(tile.x - reach);
    const to = route.indexAtX(tile.x + SIZE + reach);
    for (let i = from; i < to; i++) {
      const z = route.Z[i & mask];
      if (z < tile.z - reach || z > tile.z + SIZE + reach) continue;
      for (let q = 0; q < per * 2; q++) {
        if (per * 2 - q < 1 && rng() > per * 2 - q) break;
        const side = q % 2 ? 1 : -1;
        const a = rng(), b = rng(), c = rng(), e = rng();
        const lat = side * (ROAD.edge - 0.45 + c ** 2.1 * (reach - 5));
        const k = i & mask;
        const x = route.X[k] + route.SX[k] * lat + Math.cos(route.H[k]) * e;
        const zz = z + route.SZ[k] * lat + Math.sin(route.H[k]) * e;
        if (x < tile.x || x >= tile.x + SIZE || zz < tile.z || zz >= tile.z + SIZE) continue;
        terrain.sample(x, zz, s);
        if (s.d < ROAD.edge - 0.5) continue;
        if (s.water > -1e8 && s.h < s.water + 0.3) continue;
        if (s.h < s.ry - 0.6 - (s.d - 4) * 1.1 || route.SU[k] === SURFACE.wood) continue; // barrancas y puentes
        const above = s.h - s.snow;
        if (above > 2 && b < 0.82) continue;
        const [A, B, f] = biomeAt(s.bi);
        const bio = rng() < f ? B : A;
        const snow = clamp((above + 7) / 14, 0, 0.85);
        const bloom = bio.bloom * smoothstep(-0.25, 0.5, noise(x * 0.06, zz * 0.06));
        if (a < 0.2 * bloom && above < -4 && s.d > ROAD.edge + 0.5) {
          const size = 0.85 + c * 0.6;
          this.#put(raw, 'flower', x, s.h - 0.02, zz, b * 6.28, size, size, bio.flowers[Math.floor(b * bio.flowers.length)], snow);
        } else {
          const size = (s.d < ROAD.edge + 0.5 ? 0.6 : 0.85) + a * 0.7;
          this.#put(raw, 'grass', x, s.h - 0.02, zz, b * 6.28, size, size * (0.8 + e * 0.5), bio.grass[Math.floor(b * bio.grass.length)], snow);
        }
      }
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
    const idx = [];
    const M = COLS.length;
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < M - 1; j++) {
      const a = i * M + j;
      idx.push(a, a + M, a + 1, a + 1, a + M, a + M + 1);
    }
    g.setIndex(idx);
    g.boundingSphere = new Sphere(new Vector3(), CHUNK);
    const m = new Mesh(g, this.roadMat);
    m.receiveShadow = true;
    this.root.add(m);
    return m;
  }

  paveRoad(k, surface) {
    const { route, noise } = this;
    const mesh = this.roadPool.pop() ?? this.newRoadMesh();
    mesh.material = surface === SURFACE.cobble ? this.cobbleMat : this.roadMat;
    mesh.renderOrder = surface === SURFACE.cobble ? 2 : 1;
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
        A.uv.setXY(n, 1 - (COLS[j] + 1) / 2, s / 7.5);
        const [B1, B2, f] = biomeAt(o.bi);
        const snow = smoothstep(-3, 7, o.y - route.SN[Math.floor(s) & (route.SN.length - 1)]) * (0.62 + 0.3 * Math.abs(COLS[j]));
        const tone = 0.93 + 0.1 * noise(s * 0.05, j * 0.7);
        const col = [0, 1, 2].map((c) => {
          const base = surface === SURFACE.cobble ? 0.86 : lerp(B1.pal.road[c], B2.pal.road[c], f);
          return lerp(base * tone, SNOW[c] * 1.02, snow * (surface === SURFACE.cobble ? 0.5 : 0.85));
        });
        let alpha = j === 0 || j === M - 1 ? 0 : 1;
        const wood = this.#blend(s, SURFACE.wood);
        if (surface === SURFACE.cobble) alpha *= this.#blend(s, SURFACE.cobble);
        else alpha *= 1 - wood;
        A.color.setXYZW(n, col[0], col[1], col[2], alpha);
      }
    }
    for (const a of Object.values(A)) a.needsUpdate = true;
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
    const meshes = [this.paveRoad(k, SURFACE.dirt)];
    let cobble = false;
    for (let s = s0 - 4; s <= s0 + CHUNK + 4; s++) if (s >= 0 && route.SU[s & (route.SU.length - 1)] === SURFACE.cobble) cobble = true;
    if (cobble) meshes.push(this.paveRoad(k, SURFACE.cobble));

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
          if (prev) this.#rail(ids, prev, here);
          prev = here;
        } else {
          prev = null;
          if (i < steps && falls[i + pad] > 6 && (k * steps + i) % 5 === 0 && this.#blend(s, SURFACE.wood) === 0) this.#prop(ids, 'bollard', p.px, y, p.pz, -p.h, 1, WHITE);
        }
      }
    }
    this.roads.set(k, rec);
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
    this.gateMat ??= lit({ side: DoubleSide });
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
    const [A, B, t] = biomeAt(p.bi);
    const col = (t > 0.5 ? B : A).pal.rockA;
    const mat = lit({ color: new Color(col[0], col[1], col[2]) });
    const m = new Mesh(this.archGeos[Math.round(f.s) % 2], mat);
    m.position.set(p.x, p.y, p.z);
    m.rotation.y = -p.h - Math.PI / 2;
    m.castShadow = m.receiveShadow = true;
    rec.meshes.push(m);
    rec.own.push(mat);
  }

  _lake(f, rec) {
    const l = this.terrain.lakes.find((q) => q.ref === f);
    if (!l) return;
    this.lakeGeo ??= new CircleGeometry(1.5, 40).rotateX(-Math.PI / 2);
    const m = new Mesh(this.lakeGeo, this.lakeMat);
    m.position.set(l.x, l.y, l.z);
    m.rotation.y = -f.h;
    m.scale.set(l.rx, 1, l.rz);
    rec.meshes.push(m);
    // Globos sobre el agua.
    const rng = makeRng(Math.round(f.s) * 7);
    for (let i = 0; i < 2; i++) {
      const b = new Mesh(this.balloonGeo, lit({ color: [0xff6b4a, 0xffc72b, 0x4aa8ff, 0xd96bff][rng.int(0, 3)] }));
      b.position.set(l.x + rng.range(-50, 90), f.y + rng.range(26, 52), l.z + rng.range(-34, 34));
      b.userData.y = b.position.y;
      rec.meshes.push(b);
      rec.own.push(b.material);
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
    const bridge = props.bridgeGeo(this.route, f.s, f);
    const b = new Mesh(bridge, this.plainMat);
    b.castShadow = b.receiveShadow = true;
    rec.meshes.push(m, b);
    rec.own.push(g, bridge);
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
    add(this.lakeGeo, this.riverMat);
    const road = this.newRoadMesh();
    road.material = this.cobbleMat;
    for (const [type, list] of Object.entries(course.kit)) add(list[0], course.mats[type] ?? course.mats.default);
    this.scene.add(g);
    return () => {
      this.scene.remove(g);
      this.root.remove(road);
      for (const o of f.own) o.dispose();
    };
  }

  // Detalles que se mueven solos.
  animate(time, sky) {
    for (const rec of this.live.values()) {
      if (rec.float) rec.float.forEach((b, i) => { b.position.y = b.userData.y + Math.sin(time * 0.5 + i * 2) * 1.6; b.rotation.y = time * 0.05 + i; b.updateMatrixWorld(); });
    }
    for (const m of [this.lakeMat, this.riverMat]) {
      m.uniforms.uSky.value.copy(sky.u.uMid.value);
      m.uniforms.uDeep.value.setRGB(0.11, 0.43, 0.52).lerp(sky.u.uTop.value, 0.35 + sky.night * 0.4);
      m.uniforms.uShallow.value.setRGB(0.37, 0.8, 0.74).lerp(sky.u.uTop.value, sky.night * 0.7);
    }
  }
}

const WHITE = new Color(1, 1, 1);
const MUSH = [0xe8453c, 0xff7a3d, 0xc65bff, 0xffb52e].map((h) => new Color(h));
const MAGUEY = [0x74ab97, 0x86bca4, 0x669b86].map((h) => new Color(h));
const NOPAL = [0x74a84e, 0x86b85a, 0x649746].map((h) => new Color(h));
const FANS = [0xff8a3d, 0x4aa8ff, 0xc77dff, 0xffd23f, 0xff6b8b, 0x4fd0a8, 0xf4f1e8].map((h) => new Color(h));
