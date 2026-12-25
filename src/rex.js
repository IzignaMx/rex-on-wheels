// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Rex y su bici: modelo, postura y animación.
//
// Todo está en "espacio de la bici": X a la izquierda, Y arriba, Z adelante.
// Piernas y brazos se resuelven con cinemática inversa, así las manos siempre
// van en el manubrio y los tenis en los pedales aunque cambie la postura.

import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, Matrix4, Mesh, ShaderMaterial, TorusGeometry, Vector3 } from '../vendor/three/three.js';
import { FOG_GLSL, Geo, U, lin, lit, withFog } from './gfx.js';
import { clamp, damp, makeRng, smoothstep } from './rng.js';

const SKIN = lin(0x46b868);
const SKIN2 = lin(0x3aa65b);
const STRIPE = lin(0x2a8450);
const BELLY = lin(0xdff094);
const SPIKE = lin(0xff8a3d);
const RED = lin(0xf03a34);
const WHITE = lin(0xfffaf0);
const GOLD = lin(0xffc93c);
const DARK = lin(0x24222c);
const FRAME = lin(0xffcf33);
const CHROME = lin(0xdfe5ec);
const TIRE = lin(0x1d1c22);
const MOUTH = lin(0x8f2340);

export const WHEEL = 0.36;
const BB = [0, 0.33, 0]; // eje de los pedales
const CRANK = 0.17;
const HEADSET = [0, 0.82, 0.445];

// Cuerpo a lo largo de una espina: cada anillo lleva centro, ángulo y grosor.
// El ángulo 0 apunta hacia arriba y crece hacia adelante.
function spine(g, rings, seg, paint) {
  const pts = rings.map((r) => {
    const a = (r.a * Math.PI) / 180;
    return Array.from({ length: seg }, (_, j) => {
      const f = ((j + 0.5) / seg) * Math.PI * 2;
      const u = Math.cos(f) * r.w, v = Math.sin(f) * r.h;
      return [u, r.y - Math.sin(a) * v, r.z + Math.cos(a) * v];
    });
  });
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < seg; j++) {
    const k = (j + 1) % seg;
    const ref = [0, (rings[i].y + rings[i + 1].y) / 2, (rings[i].z + rings[i + 1].z) / 2];
    const front = Math.sin(((j + 1) / seg) * Math.PI * 2);
    const col = paint(i, front, j);
    g.tri(pts[i][j], pts[i][k], pts[i + 1][k], col, ref);
    g.tri(pts[i][j], pts[i + 1][k], pts[i + 1][j], col, ref);
  }
  const c = rings[0];
  for (let j = 0; j < seg; j++) g.tri(pts[0][j], pts[0][(j + 1) % seg], [0, c.y, c.z], SKIN2, [0, rings[1].y, rings[1].z]);
}

function plate(g, x, y, z, s, a, col = SPIKE) {
  const c = Math.cos(a), n = Math.sin(a);
  const at = (u, v) => [x, y + c * v - n * u, z - n * v - c * u];
  const w = s * 0.17;
  const A = at(-s * 0.55, 0), B = at(s * 0.55, 0), T = at(s * 0.42, s);
  const L = [x + w, ...at(0, s * 0.12).slice(1)], R = [x - w, ...at(0, s * 0.12).slice(1)];
  g.tri(A, L, T, col, [x - 1, y, z]);
  g.tri(L, B, T, col, [x - 1, y, z]);
  g.tri(A, R, T, col, [x + 1, y, z]);
  g.tri(R, B, T, col, [x + 1, y, z]);
}

function bodyGeo() {
  const g = new Geo(makeRng(101));
  g.jitter = 0.035;
  const rings = [
    { y: 0.97, z: -0.2, a: -26, w: 0.17, h: 0.13 },
    { y: 1.06, z: -0.21, a: -12, w: 0.335, h: 0.3 },
    { y: 1.21, z: -0.18, a: 4, w: 0.41, h: 0.385 },
    { y: 1.39, z: -0.11, a: 15, w: 0.4, h: 0.39 },
    { y: 1.56, z: -0.04, a: 21, w: 0.345, h: 0.33 },
    { y: 1.7, z: 0.025, a: 21, w: 0.265, h: 0.25 },
    { y: 1.83, z: 0.07, a: 16, w: 0.2, h: 0.2 },
    { y: 1.96, z: 0.1, a: 12, w: 0.18, h: 0.185 },
    { y: 2.09, z: 0.125, a: 14, w: 0.18, h: 0.18 },
  ];
  spine(g, rings, 12, (i, front) => {
    if (front > 0.42) return i % 2 ? BELLY : BELLY.map((c) => c * 0.93);
    if (front < -0.3 && i % 2 === 1) return STRIPE;
    return i % 2 ? SKIN : SKIN2;
  });
  // Placas del lomo
  for (const [y, z, s, a] of [[1.24, -0.55, 0.17, 1.5], [1.43, -0.475, 0.2, 1.3], [1.6, -0.345, 0.19, 1.18], [1.75, -0.21, 0.16, 1.12], [1.88, -0.115, 0.13, 1.2], [2.0, -0.075, 0.1, 1.25]]) plate(g, 0, y, z, s, a);
  // Cadena de oro con medallón
  const N = 18;
  let prev = null;
  for (let i = 0; i <= N; i++) {
    const f = (i / N) * Math.PI * 2;
    const front = (1 + Math.cos(f)) / 2;
    const p = [Math.sin(f) * (0.235 + 0.035 * front), 1.79 - front * 0.17, 0.045 + Math.cos(f) * (0.225 + 0.05 * front)];
    if (prev) g.tube(prev, p, 0.019, 0.019, 5, GOLD, false);
    prev = p;
  }
  g.tube([0, 1.54, 0.325], [0, 1.555, 0.362], 0.075, 0.075, 10, GOLD);
  g.tri([-0.03, 1.575, 0.368], [0.03, 1.575, 0.368], [0, 1.515, 0.352], DARK);
  // Paliacate
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, b = ((i + 1) / 12) * Math.PI * 2;
    const p = (f, r, y) => [Math.sin(f) * r, y - Math.cos(f) * 0.035, 0.1 + Math.cos(f) * r];
    const ref = [0, 1.92, 0.1];
    g.quad(p(a, 0.226, 1.87), p(b, 0.226, 1.87), p(b, 0.213, 1.975), p(a, 0.213, 1.975), i % 3 === 1 ? RED.map((c) => c * 0.86) : RED, ref);
    g.quad(p(a, 0.213, 1.975), p(b, 0.213, 1.975), p(b, 0.17, 1.985), p(a, 0.17, 1.985), RED, [0, 1.9, 0.1]);
  }
  g.tri([-0.17, 1.86, 0.27], [0.17, 1.86, 0.27], [0, 1.67, 0.36], RED, [0, 1.8, 0]);
  g.blob(0, 1.93, -0.13, 0.055, 0.05, 0.045, RED);
  return g.build();
}

const SKULL = [
  { z: -0.27, y: 0.05, w: 0.14, h: 0.13, n: 2.2 },
  { z: -0.17, y: 0.085, w: 0.225, h: 0.215, n: 2.4 },
  { z: -0.03, y: 0.115, w: 0.262, h: 0.24, n: 2.7, flat: 0.2 },
  { z: 0.1, y: 0.115, w: 0.25, h: 0.218, n: 2.8, flat: 0.3 },
  { z: 0.19, y: 0.07, w: 0.212, h: 0.15, n: 2.8, flat: 0.35 },
  { z: 0.36, y: 0.045, w: 0.192, h: 0.128, n: 2.9, flat: 0.4 },
  { z: 0.52, y: 0.045, w: 0.184, h: 0.13, n: 2.9, flat: 0.4 },
  { z: 0.62, y: 0.03, w: 0.15, h: 0.1, n: 2.6, flat: 0.4 },
  { z: 0.665, y: 0.012, w: 0.09, h: 0.055, n: 2.2, flat: 0.3 },
];

function headGeo() {
  const g = new Geo(makeRng(102));
  g.jitter = 0.03;
  g.loft(SKULL, 14, (q) => {
    if (q[1] < 0.0 && q[2] > 0.05) return BELLY;
    if (q[1] > 0.2 && q[2] < 0.02 && Math.sin(q[2] * 38) > 0.1) return STRIPE;
    return q[2] > 0.17 ? SKIN : SKIN2;
  });
  // Paladar
  g.quad([-0.15, -0.032, 0.02], [0.15, -0.032, 0.02], [0.13, -0.03, 0.6], [-0.13, -0.03, 0.6], MOUTH);
  for (const s of [1, -1]) {
    for (let k = 0; k < 8; k++) {
      const z = 0.17 + k * 0.058, x = s * (0.172 - Math.max(0, k - 5) * 0.018);
      g.tube([x, -0.012, z], [x - s * 0.006, -0.082 - (k % 3 === 1 ? 0.022 : 0), z + 0.006], 0.022, 0, 4, WHITE, false);
    }
    g.tube([s * 0.055, -0.02, 0.655], [s * 0.05, -0.075, 0.65], 0.018, 0, 4, WHITE, false);
    // Narinas y ceja
    g.blob(s * 0.085, 0.13, 0.6, 0.024, 0.017, 0.026, DARK);
    g.at(new Matrix4().makeRotationZ(-s * 0.2).setPosition(s * 0.14, 0.345, 0.1), () => g.blob(0, 0, 0, 0.115, 0.04, 0.12, SKIN2));
    // Cachete
    g.blob(s * 0.228, 0.03, 0.02, 0.05, 0.07, 0.085, SKIN);
    // Patitas de los lentes
    g.tube([s * 0.262, 0.215, 0.13], [s * 0.274, 0.2, -0.16], 0.017, 0.013, 5, WHITE);
  }
  // Marco superior de los lentes
  let prev = null;
  for (let i = 0; i <= 12; i++) {
    const f = -1.35 + (i / 12) * 2.7;
    const p = [Math.sin(f) * 0.272, 0.298 - Math.abs(f) * 0.012, 0.012 + Math.cos(f) * 0.262];
    if (prev) g.tube(prev, p, 0.021, 0.021, 5, WHITE);
    prev = p;
  }
  // Cresta
  plate(g, 0, 0.335, 0.03, 0.12, 0.35);
  plate(g, 0, 0.31, -0.1, 0.15, 0.6);
  plate(g, 0, 0.215, -0.215, 0.14, 1.0);
  return g.build();
}

function jawGeo() {
  const g = new Geo(makeRng(103));
  g.jitter = 0.03;
  g.loft([
    { z: -0.03, y: -0.015, w: 0.175, h: 0.075, n: 2.4 },
    { z: 0.14, y: -0.035, w: 0.182, h: 0.064, n: 2.8 },
    { z: 0.38, y: -0.03, w: 0.168, h: 0.056, n: 2.8 },
    { z: 0.54, y: -0.02, w: 0.14, h: 0.05, n: 2.6 },
    { z: 0.6, y: -0.012, w: 0.085, h: 0.032, n: 2.2 },
  ], 12, (q) => (q[1] > 0.008 ? MOUTH : BELLY));
  for (const s of [1, -1]) for (let k = 0; k < 6; k++) g.tube([s * (0.15 - Math.max(0, k - 3) * 0.016), 0.012, 0.24 + k * 0.058], [s * (0.143 - Math.max(0, k - 3) * 0.016), 0.07, 0.243 + k * 0.058], 0.018, 0, 4, WHITE, false);
  g.loft([{ z: 0.05, y: 0.035, w: 0.075, h: 0.02 }, { z: 0.3, y: 0.045, w: 0.08, h: 0.022 }, { z: 0.44, y: 0.04, w: 0.05, h: 0.016 }], 8, lin(0xff6f8d));
  return g.build();
}

// Mica envolvente con reflejo espejado.
function lensGeo() {
  const pos = [], nor = [], idx = [];
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const f = -1.32 + (i / N) * 2.64;
    const nose = Math.exp(-((f / 0.3) ** 2));
    const top = 0.292 - Math.abs(f) * 0.012;
    const bot = 0.128 + nose * 0.07 + Math.max(0, Math.abs(f) - 0.85) * 0.12;
    for (const [y, r] of [[top, 1], [(top + bot) / 2, 1.035], [bot, 0.985]]) {
      pos.push(Math.sin(f) * 0.27 * r, y, 0.012 + Math.cos(f) * 0.26 * r);
      const t = (y - (top + bot) / 2) * 2.6;
      const l = Math.hypot(Math.sin(f), t, Math.cos(f));
      nor.push(Math.sin(f) / l, t / l, Math.cos(f) / l);
    }
    if (i < N) { const k = i * 3; for (const o of [0, 1]) idx.push(k + o, k + o + 1, k + o + 3, k + o + 3, k + o + 1, k + o + 4); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(idx);
  return g;
}

const lensMat = () => new ShaderMaterial({
  side: DoubleSide,
  uniforms: withFog(),
  vertexShader: /* glsl */ `
    varying vec3 vRay; varying vec3 vN;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vRay = w.xyz - cameraPosition;
      vN = mat3(modelMatrix) * normal;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vN; uniform float uTime;
    ${FOG_GLSL}
    void main() {
      vec3 d = normalize(vRay), n = normalize(vN);
      vec3 r = reflect(d, n);
      float h = r.y * 0.5 + 0.5;
      vec3 c = mix(vec3(0.10, 0.05, 0.28), vec3(0.93, 0.18, 0.52), smoothstep(0.22, 0.5, h));
      c = mix(c, vec3(1.0, 0.62, 0.2), smoothstep(0.48, 0.66, h));
      c = mix(c, vec3(0.36, 0.86, 1.0), smoothstep(0.68, 0.98, h));
      // Sierra reflejada
      float a = atan(r.z, r.x);
      float m = 0.5 + 0.028 * sin(a * 9.0) + 0.016 * sin(a * 23.0 + 1.0);
      c = mix(vec3(0.13, 0.06, 0.26), c, smoothstep(m - 0.012, m + 0.012, h));
      c += vec3(1.0, 0.95, 0.8) * smoothstep(0.955, 0.985, dot(r, uSunDir));
      c += 0.35 * pow(1.0 - max(dot(n, -d), 0.0), 3.0);
      gl_FragColor = vec4(rexFog(c, vRay), 1.0);
    }`,
});

// Extremidad de largo 1 sobre Y, con el perfil de radios indicado.
function limbGeo(profile, seg, paint, seed) {
  const g = new Geo(makeRng(seed));
  g.jitter = 0.035;
  for (let i = 0; i + 1 < profile.length; i++) g.tube([0, profile[i][0], 0], [0, profile[i + 1][0], 0], profile[i][1], profile[i + 1][1], seg, paint(i), false);
  const a = profile[0], b = profile[profile.length - 1];
  g.tube([0, a[0] - 0.001, 0], [0, a[0], 0], a[1] * 0.98, a[1], seg, paint(0));
  g.tube([0, b[0], 0], [0, b[0] + 0.001, 0], b[1], b[1] * 0.98, seg, paint(profile.length - 2));
  return g.build();
}

function shoeGeo(s) {
  const g = new Geo(makeRng(104));
  g.jitter = 0.03;
  // Calceta, tenis de bota y suela gruesa
  g.tube([0, 0.05, -0.03], [0, 0.17, -0.035], 0.076, 0.08, 8, WHITE);
  g.tube([0, 0.115, -0.034], [0, 0.14, -0.035], 0.082, 0.082, 8, RED, false);
  g.loft([
    { z: -0.125, y: -0.015, w: 0.062, h: 0.05, n: 2.6 }, { z: -0.07, y: 0.005, w: 0.08, h: 0.075, n: 2.6 },
    { z: 0.02, y: -0.002, w: 0.083, h: 0.068, n: 2.6 }, { z: 0.11, y: -0.022, w: 0.088, h: 0.046, n: 2.8 }, { z: 0.185, y: -0.03, w: 0.07, h: 0.034, n: 2.6 },
  ], 10, (q) => (q[2] > 0.115 ? WHITE : RED));
  g.loft([
    { z: -0.14, y: -0.075, w: 0.068, h: 0.026, n: 4 }, { z: -0.05, y: -0.075, w: 0.09, h: 0.028, n: 4 },
    { z: 0.1, y: -0.075, w: 0.098, h: 0.026, n: 4 }, { z: 0.2, y: -0.072, w: 0.078, h: 0.024, n: 4 },
  ], 10, WHITE);
  for (let k = 0; k < 3; k++) g.box(0, 0.052 - k * 0.018, 0.03 + k * 0.032, 0.1, 0.012, 0.014, WHITE);
  g.tri([s * 0.089, 0.0, -0.05], [s * 0.089, 0.03, 0.045], [s * 0.089, -0.035, 0.06], WHITE);
  // Garras que se asoman por la punta
  for (const x of [-0.045, 0, 0.045]) g.tube([x, -0.03, 0.18], [x * 1.15, -0.05, 0.245], 0.019, 0, 5, WHITE, false);
  // Pedal
  g.box(0, -0.115, 0.03, 0.15, 0.026, 0.1, DARK);
  return g.build();
}

function frameGeo() {
  const g = new Geo(makeRng(105));
  g.jitter = 0.02;
  const seat = [0, 0.9, -0.17], ht = [0, 0.93, 0.415], hb = [0, 0.7, 0.475], rear = [0, WHEEL, -0.58];
  const T = (a, b, r0, r1, c) => g.tube(a, b, r0, r1 ?? r0, 8, c, true);
  T(BB, seat, 0.033, 0.03, FRAME);
  T(BB, [0, 0.74, 0.455], 0.04, 0.038, FRAME);
  T([0, 0.84, -0.15], [0, 0.885, 0.42], 0.031, 0.033, FRAME);
  T(hb, ht, 0.046, 0.046, FRAME);
  T([0, 0.915, 0.42], [0, 0.945, 0.411], 0.052, 0.052, DARK);
  T([0, 0.68, 0.48], [0, 0.71, 0.472], 0.052, 0.052, DARK);
  for (const s of [1, -1]) {
    T([s * 0.05, BB[1], BB[2] - 0.03], [s * 0.066, rear[1], rear[2]], 0.02, 0.016, FRAME);
    T([s * 0.03, 0.86, -0.18], [s * 0.066, rear[1], rear[2]], 0.017, 0.014, FRAME);
    g.box(s * 0.041, 0.53, 0.24, 0.004, 0.05, 0.16, DARK);
  }
  T([s0(0), 0.9, -0.17], [0, 1.0, -0.2], 0.024, 0.024, CHROME);
  T(BB, [0, BB[1], 0.001], 0.055, 0.055, DARK);
  // Asiento
  g.loft([{ z: -0.36, y: 1.045, w: 0.1, h: 0.035, n: 2.6 }, { z: -0.28, y: 1.045, w: 0.125, h: 0.04, n: 2.6 }, { z: -0.16, y: 1.035, w: 0.07, h: 0.035, n: 2.4 }, { z: -0.03, y: 1.03, w: 0.032, h: 0.024 }], 10, lin(0x7a3f22));
  // Bidón y luz trasera
  g.tube([0, 0.5, 0.115], [0, 0.66, 0.2], 0.043, 0.043, 8, lin(0x39b6e8));
  g.tube([0, 0.66, 0.2], [0, 0.695, 0.218], 0.026, 0.022, 8, WHITE);
  g.box(0, 0.93, -0.245, 0.05, 0.075, 0.03, RED);
  return g.build();
}
const s0 = (v) => v;

// Horquilla y manubrio alto (tipo chopper: los bracitos no dan para más).
function barGeo() {
  const g = new Geo(makeRng(106));
  g.jitter = 0.02;
  const o = HEADSET;
  const T = (a, b, r, c) => g.tube([a[0], a[1] - o[1], a[2] - o[2]], [b[0], b[1] - o[1], b[2] - o[2]], r, r, 7, c);
  for (const s of [1, -1]) {
    T([s * 0.06, 0.66, 0.485], [s * 0.066, WHEEL, 0.6], 0.021, CHROME);
    T([s * 0.17, 1.03, 0.43], [s * 0.215, 1.49, 0.44], 0.019, CHROME);
    T([s * 0.215, 1.49, 0.44], [s * 0.225, 1.525, 0.405], 0.019, CHROME);
    T([s * 0.225, 1.525, 0.405], [s * 0.255, 1.53, 0.265], 0.03, DARK);
    for (let i = 0; i < 4; i++) { // flecos
      const a = [s * 0.258, 1.528, 0.262];
      T(a, [s * (0.27 + i * 0.012), 1.4 - (i % 2) * 0.03, 0.2 - i * 0.012], 0.006, [RED, WHITE, SPIKE, FRAME][i]);
    }
  }
  T([-0.17, 1.03, 0.43], [0.17, 1.03, 0.43], 0.021, CHROME);
  T([0, 0.94, 0.413], [0, 1.03, 0.43], 0.027, CHROME);
  T([-0.06, 0.67, 0.483], [0.06, 0.67, 0.483], 0.026, CHROME);
  // Faro y campana
  T([0, 0.9, 0.46], [0, 0.9, 0.55], 0.062, CHROME);
  T([0, 0.9, 0.55], [0, 0.9, 0.556], 0.052, lin(0xfff6c8));
  g.blob(0.1, 1.07 - o[1], 0.44 - o[2], 0.036, 0.028, 0.036, GOLD);
  return g.build();
}

function wheelGeo() {
  const g = new Geo(makeRng(107));
  g.jitter = 0.03;
  const N = 26;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
    const p = (f, r, x) => [x, Math.cos(f) * r, Math.sin(f) * r];
    const mid = (a + b) / 2;
    const ring = (r0, x0, r1, x1, c) => g.quad(p(a, r0, x0), p(b, r0, x0), p(b, r1, x1), p(a, r1, x1), c, p(mid, 0.315, 0));
    ring(0.36, 0.022, 0.36, -0.022, TIRE);
    for (const s of [1, -1]) {
      ring(0.36, s * 0.022, 0.325, s * 0.04, TIRE);
      ring(0.325, s * 0.04, 0.3, s * 0.03, WHITE); // costado blanco
    }
    ring(0.3, 0.03, 0.3, -0.03, CHROME);
    const q = (f, r, x) => [x, Math.cos(f) * r, Math.sin(f) * r];
    g.quad(q(a, 0.302, 0.02), q(b, 0.302, 0.02), q(b, 0.282, 0.014), q(a, 0.282, 0.014), CHROME, q(mid, 0.29, 0));
    g.quad(q(a, 0.302, -0.02), q(b, 0.302, -0.02), q(b, 0.282, -0.014), q(a, 0.282, -0.014), CHROME, q(mid, 0.29, 0));
  }
  for (let k = 0; k < 14; k++) {
    const f = (k / 14) * Math.PI * 2, x = k % 2 ? 0.035 : -0.035;
    g.tube([x, Math.cos(f + 0.25) * 0.04, Math.sin(f + 0.25) * 0.04], [0, Math.cos(f) * 0.29, Math.sin(f) * 0.29], 0.0055, 0.0055, 3, CHROME, false);
  }
  g.tube([-0.055, 0, 0], [0.055, 0, 0], 0.042, 0.042, 8, DARK);
  return g.build();
}

function crankGeo() {
  const g = new Geo(makeRng(108));
  for (const s of [1, -1]) g.tube([s * 0.075, 0, 0], [s * 0.095, 0, s * CRANK], 0.022, 0.017, 6, CHROME);
  const torus = new TorusGeometry(0.105, 0.013, 5, 22).toNonIndexed();
  const p = torus.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    const q = (k) => [p.getZ(i + k) + 0.068, p.getY(i + k), p.getX(i + k)];
    g.tri(q(0), q(2), q(1), DARK);
  }
  for (let k = 0; k < 5; k++) { const f = k * 1.2566; g.tube([0.068, 0, 0], [0.068, Math.cos(f) * 0.1, Math.sin(f) * 0.1], 0.013, 0.01, 4, DARK, false); }
  return g.build();
}

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const UP = new Vector3(0, 1, 0);

function setLimb(mesh, a, b) {
  _d.subVectors(b, a);
  const l = _d.length() || 1e-4;
  mesh.position.copy(a);
  mesh.scale.set(1, l, 1);
  mesh.quaternion.setFromUnitVectors(UP, _d.divideScalar(l));
}

// Articulación intermedia de dos huesos; `pole` dice hacia dónde se dobla.
function joint(out, a, b, l1, l2, pole) {
  _d.subVectors(b, a);
  const d = clamp(_d.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.004);
  _d.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const p = _c.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  return out.copy(a).addScaledVector(_d, x).addScaledVector(p, h);
}

const TAIL = 11;
const TSEG = 8;

export class Rex {
  constructor(scene) {
    this.root = new Group(); // sigue el camino
    this.lean = new Group(); // inclinación
    this.bike = new Group();
    scene.add(this.root);
    this.root.add(this.lean);
    this.lean.add(this.bike);

    const skin = lit({ rim: 0.5 });
    const metal = lit({ rim: 0.35 });
    const part = (parent, geo, mat = skin) => {
      const m = new Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    part(this.bike, frameGeo(), metal);
    this.bars = new Group();
    this.bars.position.set(...HEADSET);
    this.bike.add(this.bars);
    part(this.bars, barGeo(), metal);
    const wheel = wheelGeo();
    this.wheelR = part(this.bike, wheel, metal);
    this.wheelR.position.set(0, WHEEL, -0.58);
    this.wheelF = part(this.bars, wheel, metal);
    this.wheelF.position.set(0, WHEEL - HEADSET[1], 0.6 - HEADSET[2]);
    this.crank = part(this.bike, crankGeo(), metal);
    this.crank.position.set(...BB);

    this.body = new Group(); // gira sobre la cadera
    this.body.position.set(0, 1.08, -0.2);
    this.bike.add(this.body);
    const inner = new Group();
    inner.position.set(0, -1.08, 0.2);
    this.body.add(inner);
    this.inner = inner;
    part(inner, bodyGeo());
    this.head = new Group();
    this.head.position.set(0, 2.1, 0.15);
    inner.add(this.head);
    part(this.head, headGeo());
    this.jaw = new Group();
    this.jaw.position.set(0, -0.055, 0);
    this.head.add(this.jaw);
    part(this.jaw, jawGeo());
    const lens = part(this.head, lensGeo(), lensMat());
    lens.castShadow = false;

    const thigh = limbGeo([[0, 0.17], [0.16, 0.195], [0.45, 0.17], [0.8, 0.115], [1, 0.105]], 9, (i) => [SKIN, STRIPE, SKIN2, SKIN][i], 111);
    const shin = limbGeo([[0, 0.105], [0.18, 0.112], [0.55, 0.08], [1, 0.066]], 8, (i) => (i % 2 ? SKIN2 : SKIN), 112);
    const arm = limbGeo([[0, 0.07], [0.5, 0.062], [1, 0.05]], 7, (i) => (i ? SKIN2 : SKIN), 113);
    const fore = limbGeo([[0, 0.05], [0.6, 0.044], [0.61, 0.058], [0.84, 0.058], [0.85, 0.042], [1, 0.045]], 7, (i) => [SKIN, WHITE, i % 2 ? RED : WHITE, WHITE, SKIN][i], 114);
    this.legs = [1, -1].map((s) => ({
      s, thigh: part(this.bike, thigh), shin: part(this.bike, shin), shoe: part(this.bike, shoeGeo(s)),
      hip: new Vector3(), knee: new Vector3(), foot: new Vector3(), ankle: new Vector3(), pole: new Vector3(s * 0.34, 0.3, 1).normalize(),
    }));
    const hand = new Geo(makeRng(115));
    hand.blob(0, 0, 0, 0.055, 0.045, 0.06, SKIN);
    for (const x of [-0.022, 0.022]) hand.tube([x, 0.015, 0.045], [x, -0.05, 0.075], 0.014, 0, 5, WHITE, false);
    const handGeo = hand.build();
    this.arms = [1, -1].map((s) => ({
      s, upper: part(this.bike, arm), fore: part(this.bike, fore), hand: part(this.bike, handGeo),
      shoulder: new Vector3(), elbow: new Vector3(), grip: new Vector3(), pole: new Vector3(s * 0.9, -0.55, -0.15).normalize(),
    }));

    this.makeTail(part);
    this.makeScarf(part);
    this.stand = 0;
    this.tuck = 0;
    this.turn = 0;
    this.pedal = 0;
    this.roar = 0;
    this.sway = 0;
  }

  makeTail(part) {
    const n = (TAIL - 1) * TSEG * 6 + TSEG * 3;
    const g = new BufferGeometry();
    const pos = new BufferAttribute(new Float32Array(n * 3), 3);
    pos.setUsage(DynamicDrawUsage);
    g.setAttribute('position', pos);
    const col = new Float32Array(n * 3);
    let k = 0;
    const put = (c, v) => { for (let i = 0; i < v; i++) { col.set(c, k); k += 3; } };
    for (let i = 0; i < TAIL - 1; i++) for (let j = 0; j < TSEG; j++) {
      const down = Math.sin(((j + 1) / TSEG) * Math.PI * 2) > 0.5;
      put(down ? BELLY : i % 2 === 0 ? STRIPE : SKIN, 6);
    }
    for (let j = 0; j < TSEG; j++) put(SKIN2, 3);
    g.setAttribute('color', new BufferAttribute(col, 3));
    this.tail = part(this.inner, g, lit({ flatShading: true, rim: 0.2 }));
    this.tail.frustumCulled = false;
    this.tailRings = Array.from({ length: TAIL }, () => new Float32Array(TSEG * 3));
    // Placas de la cola
    this.tailPlates = [];
    for (let i = 1; i < TAIL - 2; i += 1) {
      const p = new Geo(makeRng(120 + i));
      p.jitter = 0.03;
      plate(p, 0, 0, 0, 0.15 * (1 - i / TAIL) + 0.04, 0.5);
      this.tailPlates.push([i, part(this.inner, p.build())]);
    }
  }

  makeScarf(part) {
    const g = new BufferGeometry();
    this.scarfN = 6;
    const pos = new BufferAttribute(new Float32Array(2 * this.scarfN * 6 * 3), 3);
    pos.setUsage(DynamicDrawUsage);
    g.setAttribute('position', pos);
    const col = new Float32Array(2 * this.scarfN * 6 * 3);
    for (let i = 0; i < col.length; i += 3) col.set(Math.floor(i / 18) % 2 ? RED : RED.map((c) => c * 0.84), i);
    g.setAttribute('color', new BufferAttribute(col, 3));
    this.scarf = part(this.inner, g, lit({ flatShading: true, side: DoubleSide }));
    this.scarf.frustumCulled = false;
  }

  // p: { dt, time, s, v, grade, lean, steer, vlat, jumpV, air, crash, roar, idle, night }
  update(p) {
    const { dt, time } = p;
    const climb = smoothstep(0.075, 0.15, p.grade);
    const fall = smoothstep(-0.045, -0.1, p.grade) * smoothstep(8, 13, p.v);
    const k = damp(4.5, dt);
    this.stand += (Math.max(climb, p.sprint ? 0.85 : 0) * (1 - fall) - this.stand) * k;
    this.tuck += ((p.air ? 0.35 : fall) - this.tuck) * k;
    this.turn += (clamp(p.steer * 0.16 + p.lean * 0.12, -0.28, 0.28) - this.turn) * damp(9, dt);
    this.sway += (p.vlat - this.sway) * damp(5, dt);

    // Llantas ruedan con la distancia real; la cadencia cambia de "velocidad" en subida.
    this.wheelR.rotation.x = this.wheelF.rotation.x = p.s / WHEEL;
    const gear = 2.1 - this.stand * 0.75;
    if (!p.air && !p.crash) this.pedal += (p.v / WHEEL / gear) * dt * (1 - this.tuck * 0.96);
    const th = -this.pedal;
    this.crank.rotation.x = -th; // rotación positiva en X lleva Y hacia Z
    this.bars.rotation.y = -this.turn;

    const beat = Math.sin(th);
    const work = this.stand;
    this.rock = -beat * 0.13 * work; // de pie, la bici se mece
    this.bike.rotation.z = this.rock;
    this.body.position.set(beat * 0.03 * work, 1.08 + work * 0.13 + Math.abs(Math.cos(th)) * (0.012 + work * 0.03) - this.tuck * 0.03, -0.2 + work * 0.17 - this.tuck * 0.05);
    this.body.rotation.set(work * 0.16 + this.tuck * 0.4 + (p.crash ? -0.12 : 0), 0, -this.rock * 0.85 - clamp(this.sway * 0.02, -0.12, 0.12));

    // Cabeza: mira hacia la curva y compensa la inclinación del cuerpo.
    const rp = p.roar;
    const look = p.idle ? Math.sin(time * 0.6) * 0.4 : clamp(-p.lean * 0.55 - this.sway * 0.05, -0.55, 0.55);
    this.head.rotation.y += (look * (1 - rp) - this.head.rotation.y) * damp(7, dt);
    this.head.rotation.x = -this.body.rotation.x * 0.8 + Math.sin(th * 2) * 0.03 - rp * 0.5 - this.tuck * 0.06 + work * 0.05;
    this.head.rotation.z = Math.sin(time * 1.3) * 0.04 + this.rock * 0.5;
    const pant = work * (0.16 + 0.1 * Math.sin(time * 11));
    this.jaw.rotation.x = 0.05 + rp * 0.62 + pant + Math.max(0, Math.sin(time * 0.9)) * 0.05 + (p.crash ? 0.34 : 0);

    this.body.updateMatrix();
    this.inner.updateMatrix();
    const toBike = this._m ?? (this._m = new Matrix4());
    toBike.multiplyMatrices(this.body.matrix, this.inner.matrix);

    for (const g of this.legs) {
      const a = th + (g.s > 0 ? Math.PI : 0);
      const cy = BB[1] - CRANK * Math.sin(a) * 1;
      const cz = -CRANK * Math.cos(a) * 1;
      g.foot.set(g.s * 0.175, cy, cz);
      g.hip.set(g.s * 0.2, 1.1, -0.14).applyMatrix4(toBike);
      const tip = -0.28 + 0.3 * Math.sin(a + 0.6) * (1 - this.tuck);
      g.shoe.position.set(g.foot.x, g.foot.y + 0.118, g.foot.z - 0.03);
      g.shoe.rotation.x = clamp(tip * -0.6, -0.4, 0.4);
      g.ankle.set(g.foot.x, g.foot.y + 0.235, g.foot.z - 0.065);
      joint(g.knee, g.hip, g.ankle, 0.5, 0.47, g.pole);
      setLimb(g.thigh, g.hip, g.knee);
      setLimb(g.shin, g.knee, g.ankle);
    }
    const c = Math.cos(this.bars.rotation.y), n = Math.sin(this.bars.rotation.y);
    for (const g of this.arms) {
      const x = g.s * 0.243, z = 0.325 - HEADSET[2];
      g.grip.set(x * c + z * n, 1.545, HEADSET[2] - x * n + z * c);
      g.shoulder.set(g.s * 0.235, 1.63, 0.185).applyMatrix4(toBike);
      const reach = g.shoulder.distanceTo(g.grip);
      const l = Math.max(0.135, reach * 0.56);
      joint(g.elbow, g.shoulder, g.grip, l, l, g.pole);
      setLimb(g.upper, g.shoulder, g.elbow);
      setLimb(g.fore, g.elbow, g.grip);
      g.hand.position.copy(g.grip);
    }
    this.#tail(p, time);
    this.#scarf(p, time);
  }

  #tail(p, time) {
    const R = this.tailRings;
    const lift = clamp((p.jumpV ?? 0) * 0.02, -0.16, 0.16);
    let x = 0, y = 1.13, z = -0.4;
    let yaw = 0, pitch = 0.16 + this.tuck * -0.36 + this.stand * -0.1;
    const speed = 2.4 + p.v * 0.14;
    for (let i = 0; i < TAIL; i++) {
      const t = i / (TAIL - 1);
      const r = 0.265 * (1 - t) ** 0.86 + 0.012;
      yaw += Math.sin(time * speed - i * 0.62) * 0.075 * (0.4 + t) + clamp(this.sway * 0.016 + p.lean * 0.05, -0.1, 0.1);
      pitch += (i < 4 ? -0.075 : 0.055) + lift * t - Math.sin(time * speed * 2 - i * 0.5) * 0.012;
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      for (let j = 0; j < TSEG; j++) {
        const f = ((j + 0.5) / TSEG) * Math.PI * 2;
        const u = Math.cos(f) * r, v = -Math.sin(f) * r * 0.94;
        R[i][j * 3] = x + u * cy - v * sp * sy;
        R[i][j * 3 + 1] = y + v * cp;
        R[i][j * 3 + 2] = z + u * sy + v * sp * cy;
      }
      const pl = this.tailPlates.find((q) => q[0] === i);
      if (pl) {
        pl[1].position.set(x, y + r * 0.86, z);
        pl[1].rotation.set(-pitch, -yaw, 0, 'YXZ');
      }
      const step = 0.158;
      x += -sy * cp * step * -1;
      y += sp * step;
      z += -cy * cp * step;
    }
    const a = this.tail.geometry.attributes.position;
    let k = 0;
    const put = (i, j) => { a.array[k++] = R[i][j * 3]; a.array[k++] = R[i][j * 3 + 1]; a.array[k++] = R[i][j * 3 + 2]; };
    for (let i = 0; i < TAIL - 1; i++) for (let j = 0; j < TSEG; j++) {
      const m = (j + 1) % TSEG;
      put(i, j); put(i, m); put(i + 1, m);
      put(i, j); put(i + 1, m); put(i + 1, j);
    }
    for (let j = 0; j < TSEG; j++) { put(TAIL - 1, j); put(TAIL - 1, (j + 1) % TSEG); a.array[k++] = x; a.array[k++] = y; a.array[k++] = z + 0.1; }
    a.needsUpdate = true;
  }

  #scarf(p, time) {
    const a = this.scarf.geometry.attributes.position;
    let k = 0;
    const wind = clamp(p.v / 13, 0.08, 1.25);
    const N = this.scarfN;
    for (const e of [1, -1]) {
      const pts = [];
      let x = e * 0.02, y = 1.925, z = -0.15;
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const w = 0.034 + 0.05 * Math.sin(t * 2.6);
        const flap = Math.sin(time * (9 + wind * 5) - i * 1.15 + e) * wind;
        pts.push([x - w * 0.5, y + w * 0.75 + flap * 0.008, z], [x + w * 0.5, y - w * 0.75, z]);
        const drop = (1.15 - wind) * 0.95;
        const l = 0.098;
        y += (-drop + flap * 0.42) * l;
        z -= Math.max(0.16, 1 - drop * 0.6) * l;
        x += (e * 0.16 + Math.cos(time * 7 - i * 0.9 + e) * 0.32 * wind - this.sway * 0.05) * l;
      }
      for (let i = 0; i < N; i++) for (const q of [0, 1, 2, 1, 3, 2]) { a.array.set(pts[i * 2 + q], k); k += 3; }
    }
    a.needsUpdate = true;
  }
}

export { U, Color };
