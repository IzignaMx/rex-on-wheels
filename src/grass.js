// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Pasto, hojarasca y tules por instanciado procedural.
//
// En memoria hay una sola mata de cuatro hojas. De cada copia solo se guardan 20
// bytes: lugar, tamaño, una semilla y el color del suelo donde nace. La tarjeta
// gráfica deduce de la semilla el giro, la altura y la curva de cada hoja, la mece con
// el viento y la aparta cuando pasa Rex. Las copias van revueltas: dibujar menos es
// solo cortar la lista, así la densidad baja con la distancia sin volver a sembrar.

import { DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Sphere, Vector3 } from '../vendor/three/three.js';
import { biomeAt } from './biomes.js';
import { ROAD } from './config.js';
import { FOG_GLSL, OUT, U, withFog } from './gfx.js';
import { makeRng, smoothstep } from './rng.js';
import { SHADOW_LITE, shadowUniforms } from './sun.js';
import { SKIP } from './water.js';

const BLADES = 4;
const REACH = 96; // metros a los que deja de dibujarse
const KIND = { grass: 0, leaf: 1, reed: 2 };

function tuft() {
  const p = [], idx = [];
  for (let b = 0; b < BLADES; b++) {
    const k = b * 5;
    p.push(-1, 0, b, 1, 0, b, -0.8, 0.55, b, 0.8, 0.55, b, 0, 1, b);
    idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4);
  }
  return [new Float32BufferAttribute(p, 3), idx];
}

const material = () => new ShaderMaterial({
  side: DoubleSide,
  uniforms: withFog({ ...shadowUniforms(), uWind: U.uWind, uHero: U.uHero, uSunCol: U.uSunCol, uSkyCol: U.uSkyCol, uGndCol: U.uGndCol, uLamp: U.uLamp, uLampDir: U.uLampDir }),
  vertexShader: /* glsl */ `
    attribute vec4 spot;
    attribute vec4 tint;
    varying vec3 vCol;
    uniform float uTime, uWind;
    uniform vec3 uHero, uSunCol, uSkyCol, uGndCol;
    uniform vec4 uLamp, uLampDir;
    ${FOG_GLSL}
    ${SHADOW_LITE}
    vec3 rnd(float n) { return fract(sin(n * vec3(12.9898, 78.233, 39.425)) * 43758.5453); }
    void main() {
      float code = spot.w;
      float kind = floor(code / 65536.0);
      code -= kind * 65536.0;
      float size = floor(code / 256.0) / 255.0;
      float seed = mod(code, 256.0);
      vec3 h = rnd(seed + position.z * 17.0 + 1.0), g = rnd(seed * 1.7 + position.z * 5.0 + 9.0);
      float t = position.y;
      float a = h.x * 6.2831853;
      vec2 dir = vec2(cos(a), sin(a));
      vec3 w = spot.xyz + modelMatrix[3].xyz;
      float dist = length(w - cameraPosition);
      float fat = 1.0 + dist * 0.03; // a lo lejos, menos matas pero más anchas
      vec3 p;
      vec3 n;
      float tall = 0.0;
      if (kind == 1.0) { // hoja seca, tirada en el suelo
        float s = (0.05 + 0.07 * size) * fat;
        vec2 c = (g.xz - 0.5) * 0.9;
        p = vec3(c.x, 0.025 + 0.02 * g.y, c.y) + vec3(dir.x, 0.25 * h.y, dir.y) * (t - 0.5) * s * 2.4 + vec3(-dir.y, 0.3 * (h.z - 0.5), dir.x) * position.x * s * (1.0 - abs(t - 0.5) * 0.8);
        n = normalize(vec3(h.y - 0.5, 1.6, h.z - 0.5));
      } else {
        float reed = step(1.5, kind);
        tall = mix(0.2 + 0.42 * size, 1.1 + 0.9 * size, reed) * (0.62 + 0.62 * h.y);
        float lean = mix(0.34 + 0.5 * h.z, 0.1 + 0.18 * h.z, reed);
        float wide = mix(0.02 + 0.014 * g.x, 0.026, reed) * fat;
        p = vec3((g.x - 0.5) * 0.24, -0.03, (g.z - 0.5) * 0.24);
        p.xz += dir * lean * tall * t * t;
        p.y += tall * t * (1.0 - 0.22 * lean * t);
        p += vec3(-dir.y, 0.0, dir.x) * position.x * wide * (1.0 - t * 0.35);
        // Ráfagas que recorren el pasto, más un temblor propio de cada mata.
        float gust = sin(w.x * 0.14 + w.z * 0.09 - uTime * 1.9) * 0.5 + 0.5;
        gust = gust * gust * 0.75 + 0.22 * sin(uTime * 5.1 + seed + w.x * 0.8);
        p.xz += vec2(0.9, 0.42) * gust * uWind * t * t * tall * 0.42;
        // Rex abre paso
        vec2 away = w.xz + p.xz - uHero.xz;
        float l = length(away);
        float push = smoothstep(1.25, 0.25, l) * smoothstep(1.6, 0.4, abs(w.y - uHero.y));
        p.xz += away / max(l, 0.05) * push * t * 0.4;
        p.y *= 1.0 - push * 0.6;
        n = normalize(vec3(dir.x * 0.35, 1.0, dir.y * 0.35));
      }
      w += p;
      vRay = w - cameraPosition;
      vec3 ground = tint.rgb * tint.rgb;
      vec3 v = normalize(vRay);
      float lit = sunLite(vRay + n * 0.12);
      float sun = max(dot(n, uSunDir), 0.0) * 0.72 + 0.2;
      // A contraluz las hojas se encienden.
      float through = pow(max(dot(v, uSunDir), 0.0), 5.0) * t * 0.9;
      float shade = kind == 1.0 ? 0.9 : mix(0.46, 1.32, t);
      vec3 albedo = ground * shade * (0.84 + 0.34 * g.y);
      albedo = mix(albedo, vec3(0.8, 0.87, 0.97), tint.a * smoothstep(0.2, 0.9, t) * 0.8);
      vec3 c = albedo * (uSunCol * (sun + through) * lit + mix(uGndCol, uSkyCol, 0.5 + 0.5 * n.y) * (0.5 + 0.5 * t)) * 0.3183;
      if (uLamp.w > 0.002) {
        vec3 q = w - uLamp.xyz;
        float d = length(q);
        c += albedo * vec3(1.0, 0.82, 0.55) * uLamp.w * smoothstep(uLampDir.w, mix(uLampDir.w, 1.0, 0.75), dot(q / d, uLampDir.xyz)) * 6.0 / (6.0 + d * d * 0.16);
      }
      vCol = rexFog(c, vRay);
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
    }`,
  fragmentShader: `varying vec3 vCol;\nvoid main() {\n gl_FragColor = vec4(vCol, 1.0);\n ${OUT}\n }`,
});

export class Grass {
  constructor(root, amount) {
    this.root = root;
    this.amount = amount; // matas por loseta, de 0 a 1
    this.keep = 1; // se reduce si el equipo no da
    this.mat = material();
    [this.base, this.index] = tuft();
    this.patches = new Set();
  }

  // Siembra una loseta. `f(x, z)` interpola el terreno ya construido y devuelve
  // { h, d, bare, snow, shore, bi, r, g, b } en ese punto.
  sow(tile, size, seed, f) {
    const rng = makeRng(seed);
    const max = Math.round(3400 * this.amount);
    const spot = new Float32Array(max * 4);
    const tint = new Uint8Array(max * 4);
    let n = 0;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < max * 2.2 && n < max; i++) {
      const x = rng() * size, z = rng() * size;
      const s = f(x, z);
      if (!s) continue;
      const a = rng(), b = rng(), c = rng();
      if (s.d < ROAD.edge - 0.35) continue;
      const [A, B, t] = biomeAt(s.bi);
      const bio = b < t ? B : A;
      // Más tupido junto al camino, que es donde se ve de cerca.
      const reach = smoothstep(24, 7, s.d);
      let kind = KIND.grass;
      let grow = (0.2 + 0.8 * reach) * (1 - s.bare) * (1 - s.snow * 0.94) * bio.lawn;
      if (s.shore > 0.25 && s.shore < 0.95 && s.d > 9) { kind = KIND.reed; grow = 0.22; } else if (bio.litter && a < bio.litter) { kind = KIND.leaf; grow = 0.9 * (1 - s.bare * 0.5) * (1 - s.snow); }
      if (c > grow) continue;
      const k = n * 4;
      spot[k] = x; spot[k + 1] = s.h; spot[k + 2] = z;
      const big = Math.min(1, (kind === KIND.leaf ? rng() : (0.25 + 0.75 * rng() * rng()) * bio.tall * (s.d < ROAD.edge + 0.7 ? 0.6 : 1)));
      spot[k + 3] = kind * 65536 + Math.round(big * 255) * 256 + Math.floor(rng() * 256);
      if (kind === KIND.leaf) {
        const q = bio.leaves[Math.floor(rng() * bio.leaves.length)];
        tint[k] = Math.sqrt(q.r) * 255; tint[k + 1] = Math.sqrt(q.g) * 255; tint[k + 2] = Math.sqrt(q.b) * 255;
      } else {
        const q = bio.grass[Math.floor(rng() * bio.grass.length)];
        const m = kind === KIND.reed ? 0.7 : 0.45;
        tint[k] = Math.sqrt(s.r + (q.r - s.r) * m) * 255; tint[k + 1] = Math.sqrt(s.g + (q.g - s.g) * m) * 255; tint[k + 2] = Math.sqrt(s.b + (q.b - s.b) * m) * 255;
      }
      tint[k + 3] = s.snow * 255;
      lo = Math.min(lo, s.h);
      hi = Math.max(hi, s.h);
      n++;
    }
    if (!n) return null;
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', this.base);
    g.setIndex(this.index);
    g.setAttribute('spot', new InstancedBufferAttribute(spot.slice(0, n * 4), 4));
    g.setAttribute('tint', new InstancedBufferAttribute(tint.slice(0, n * 4), 4, true));
    g.instanceCount = n;
    g.boundingSphere = new Sphere(new Vector3(size / 2, (lo + hi) / 2, size / 2), Math.hypot(size * 0.71, (hi - lo) / 2 + 1));
    const mesh = new Mesh(g, this.mat);
    mesh.position.set(tile.x, 0, tile.z);
    mesh.layers.set(SKIP); // ni se refleja ni proyecta sombra: no se nota y cuesta mucho
    mesh.updateMatrixWorld();
    this.root.add(mesh);
    const patch = { mesh, n, x: tile.x + size / 2, z: tile.z + size / 2, size };
    this.patches.add(patch);
    return patch;
  }

  drop(patch) {
    this.patches.delete(patch);
    this.root.remove(patch.mesh);
    // La mata base la comparten todas las losetas: se suelta antes de liberar lo demás.
    const g = patch.mesh.geometry;
    g.deleteAttribute('position');
    g.setIndex(null);
    g.dispose();
  }

  update(camera) {
    const c = camera.position;
    for (const p of this.patches) {
      const r = p.size / 2;
      const d = Math.hypot(Math.max(0, Math.abs(c.x - p.x) - r), Math.max(0, Math.abs(c.z - p.z) - r));
      const k = d > REACH - 14 ? 0 : Math.exp(-d / 30) * this.keep;
      p.mesh.visible = k > 0;
      p.mesh.geometry.instanceCount = Math.ceil(p.n * k);
    }
  }
}
