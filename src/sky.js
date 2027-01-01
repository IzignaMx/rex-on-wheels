// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Cielo, sol, luna, volcán en el horizonte, mar de nubes y luz del día.

import { BackSide, Color, HemisphereLight, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3 } from '../vendor/three/three.js';
import { FOG_GLSL, OUT, TOLIN, U, raw, withFog } from './gfx.js';
import { clamp, smoothstep } from './rng.js';
import { Sun } from './sun.js';

const NOISE = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return vn(p) * 0.5 + vn(p * 2.03 + 7.1) * 0.27 + vn(p * 4.1 + 3.7) * 0.15 + vn(p * 8.3) * 0.08; }
`;

// Momentos del día. Colores del cielo en sRGB directo; los de luz los convierte Three.
// `grade` es la gradación de color de esa hora:
//   exp exposición   sat saturación   con contraste   lift color de los negros
//   low, high tinte de sombras y de luces   air luz volumétrica   bloom resplandor
const DAY = [
  { // hora dorada
    top: 0x3f86cf, mid: 0xa8d3e6, hor: 0xffdfae, sunHor: 0xfff2c4, sun: 0xffe9b0, light: 0xffd49a, li: 3.5, sky: 0xc4dcff, gnd: 0x8a7a4e, hi: 1.55,
    az: -0.5, el: 0.4, stars: 0, mt: 0x7f92b8, cloud: 0xfff6e6, cloudD: 0xd9c6cf, rim: 0xffdca0, night: 0,
    grade: { exp: 1.06, sat: 1.1, con: 0.22, lift: [0.01, 0.01, 0.024], low: [0.93, 1.0, 1.07], high: [1.05, 1.0, 0.93], air: 0.75, bloom: 0.46 },
  },
  { // atardecer
    top: 0x3d4a9c, mid: 0xe88aa0, hor: 0xffa869, sunHor: 0xffd98c, sun: 0xffe09a, light: 0xffb27c, li: 3.1, sky: 0xd3a9d6, gnd: 0x6a5252, hi: 1.4,
    az: -0.34, el: 0.17, stars: 0.05, mt: 0x6d5a94, cloud: 0xffc7a3, cloudD: 0xb8638a, rim: 0xffb070, night: 0,
    grade: { exp: 1.08, sat: 1.0, con: 0.24, lift: [0.018, 0.01, 0.034], low: [0.95, 0.95, 1.12], high: [1.06, 1.0, 0.9], air: 1.1, bloom: 0.58 },
  },
  { // crepúsculo
    top: 0x1b2560, mid: 0x7a5aa6, hor: 0xe98a86, sunHor: 0xffa57a, sun: 0xffb07a, light: 0xd6a4c8, li: 1.25, sky: 0xa49dec, gnd: 0x564c74, hi: 2.05,
    az: -0.25, el: 0.03, stars: 0.5, mt: 0x3f3a78, cloud: 0xc98bb0, cloudD: 0x5d4a8c, rim: 0xd8a0ff, night: 0.45,
    grade: { exp: 1.3, sat: 1.0, con: 0.14, lift: [0.016, 0.012, 0.04], low: [0.9, 0.93, 1.16], high: [1.05, 0.96, 1.03], air: 0.9, bloom: 0.75 },
  },
  { // noche de luna
    top: 0x0a1236, mid: 0x1d3478, hor: 0x4a6cae, sunHor: 0x86a8e0, sun: 0xf4f7ff, light: 0xa9c8ff, li: 2.1, sky: 0x7f9cf0, gnd: 0x35406c, hi: 1.5,
    az: 0.34, el: 0.42, stars: 1, mt: 0x263c78, cloud: 0x7d95cf, cloudD: 0x2f447f, rim: 0xa8c8ff, night: 1,
    grade: { exp: 1.14, sat: 0.86, con: 0.26, lift: [0.006, 0.01, 0.03], low: [0.88, 0.96, 1.13], high: [1.03, 1.0, 0.97], air: 0.5, bloom: 0.9 },
  },
  { // alba
    top: 0x4c74c2, mid: 0xf3b7b4, hor: 0xffd9b4, sunHor: 0xffefc8, sun: 0xfff0c8, light: 0xffc79c, li: 2.8, sky: 0xcdb9ea, gnd: 0x76685c, hi: 1.5,
    az: 0.3, el: 0.2, stars: 0.05, mt: 0x8a83b4, cloud: 0xffe2d2, cloudD: 0xd79cae, rim: 0xffcfa8, night: 0,
    grade: { exp: 1.06, sat: 1.06, con: 0.2, lift: [0.018, 0.014, 0.028], low: [0.94, 0.98, 1.1], high: [1.05, 1.0, 0.95], air: 0.85, bloom: 0.52 },
  },
  { // mañana clara
    top: 0x2f7fd8, mid: 0x86c7f2, hor: 0xd9eff6, sunHor: 0xf6fbf4, sun: 0xfffbe6, light: 0xfff0d2, li: 3.9, sky: 0xcfe7ff, gnd: 0x8f9264, hi: 1.7,
    az: -0.75, el: 0.78, stars: 0, mt: 0x7fa3cc, cloud: 0xffffff, cloudD: 0xbfd4ea, rim: 0xfff0d0, night: 0,
    grade: { exp: 1.0, sat: 1.12, con: 0.22, lift: [0.006, 0.012, 0.02], low: [0.95, 1.0, 1.05], high: [1.02, 1.0, 0.97], air: 0.5, bloom: 0.42 },
  },
].map((k) => ({
  ...k,
  top: raw(k.top), mid: raw(k.mid), hor: raw(k.hor), sunHor: raw(k.sunHor), sun: raw(k.sun), mt: raw(k.mt), cloud: raw(k.cloud), cloudD: raw(k.cloudD),
  light: new Color(k.light), sky: new Color(k.sky), gnd: new Color(k.gnd), rim: new Color(k.rim),
  grade: { ...k.grade, lift: new Vector3(...k.grade.lift), low: new Vector3(...k.grade.low), high: new Vector3(...k.grade.high) },
}));

const lerpLook = (o, a, b, t) => {
  for (const k of ['exp', 'sat', 'con', 'air', 'bloom']) o[k] = a[k] + (b[k] - a[k]) * t;
  for (const k of ['lift', 'low', 'high']) o[k].lerpVectors(a[k], b[k], t);
  return o;
};

export const PHASE_SECONDS = 48;

export class Sky {
  constructor(scene, { shadowSize = 1024, detail = true } = {}) {
    this.phase = 0;
    this.u = withFog({
      uTop: { value: raw(0) }, uMid: { value: raw(0) }, uSun: { value: raw(0) }, uMt: { value: raw(0) },
      uCloud: { value: raw(0) }, uCloudD: { value: raw(0) }, uHor: { value: raw(0) }, uHorS: { value: raw(0) }, uHazeA: { value: raw(0) }, uHazeB: { value: raw(0) }, uStars: { value: 0 }, uNight: { value: 0 }, uAlt: { value: 0 },
    });
    this.dome = new Mesh(new SphereGeometry(1, 40, 24), new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: this.u,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uTop, uMid, uSun, uMt, uCloud, uCloudD, uHor, uHorS, uHazeA, uHazeB;
        uniform float uStars, uNight, uAlt, uTime;
        ${FOG_GLSL.replace('varying vec3 vRay;', '')}
        ${NOISE}
        ${TOLIN}
        // Perfil de una sierra: altura de la silueta según la dirección.
        float sierra(vec2 d, float f, float s) {
          vec2 p = d * f + s;
          float r = 1.0 - abs(vn(p) * 2.0 - 1.0);
          return r * 0.62 + (1.0 - abs(vn(p * 2.7 + 3.0) * 2.0 - 1.0)) * 0.26 + vn(p * 7.0) * 0.12;
        }
        void main() {
          vec3 dir = normalize(vDir);
          float el = dir.y / max(length(dir.xz), 1e-3);
          vec2 d = normalize(dir.xz);
          float sd = max(dot(dir, uSunDir), 0.0);
          float toSun = pow(sd, 6.0);
          vec3 hor = mix(uHor, uHorS, toSun);
          vec3 haze = mix(uHazeA, uHazeB, toSun);
          float e = max(dir.y, 0.0);
          vec3 col = mix(hor, uMid, smoothstep(0.0, 0.24, e));
          col = mix(col, uTop, smoothstep(0.14, 0.72, e));
          col += uSun * pow(sd, 28.0) * 0.22 * (1.0 - uNight * 0.55);

          // Estrellas
          if (uStars > 0.01 && dir.y > 0.02) {
            vec2 q = dir.xz / (0.35 + dir.y) * 74.0;
            vec2 id = floor(q);
            float r = h21(id);
            vec2 c = fract(q) - 0.5 - (vec2(h21(id + 3.1), h21(id + 7.7)) - 0.5) * 0.7;
            float tw = 0.65 + 0.35 * sin(uTime * 2.0 + r * 40.0);
            col += smoothstep(0.075, 0.0, length(c)) * step(0.86, r) * tw * uStars * smoothstep(0.02, 0.3, dir.y);
          }

          // Sol o luna
          float disc = mix(0.99915, 0.99875, uNight);
          float body = smoothstep(disc - 0.00018, disc + 0.00012, sd);
          vec3 moon = uSun * (0.86 + 0.14 * vn(dir.xy * 90.0));
          col = mix(col, mix(vec3(1.0, 0.99, 0.93), moon, uNight), body);
          float body0 = body;

          // Nubes altas, en dos tonos
          if (dir.y > 0.03) {
            vec2 q = dir.xz / (dir.y + 0.22) * 1.25 + vec2(uTime * 0.0045, 0.0);
            float n = fbm(q);
            float a = smoothstep(0.545, 0.6, n) * smoothstep(0.03, 0.2, dir.y);
            if (a > 0.0) {
              float lit = smoothstep(-0.05, 0.1, n - fbm(q + uSunDir.xz * 0.16));
              col = mix(col, mix(uCloudD, uCloud, lit), a * 0.9);
              body0 *= 1.0 - a * 0.85;
            }
          }

          float px = fwidth(el) * 1.2;
          float sink = el + uAlt;

          // Volcán nevado con fumarola
          vec2 vd = normalize(vec2(1.0, 0.22));
          float ax = atan(d.y * vd.x - d.x * vd.y, dot(d, vd));
          float lava = 0.0;
          if (abs(ax) < 0.75 && sink < 0.55) {
            float flank = 0.262 * exp(-abs(ax) * 4.4) + 0.012 * (vn(vec2(ax * 26.0, 2.0)) - 0.5);
            float crater = 0.187 + min(abs(ax) * 0.2, 0.011) + 0.005 * (vn(vec2(ax * 60.0, 9.0)) - 0.5) + ax * 0.03;
            float vh = min(flank, crater);
            float plumeX = ax - 0.03 - (sink - 0.19) * 0.55;
            float pw = 0.016 + (sink - 0.19) * 0.4;
            float pl = smoothstep(1.0, 0.1, abs(plumeX) / max(pw, 0.004)) * smoothstep(0.185, 0.21, sink) * smoothstep(0.5, 0.24, sink);
            pl *= smoothstep(0.28, 0.62, vn(vec2(ax * 30.0, sink * 26.0 - uTime * 0.32)) * 0.7 + 0.32);
            col = mix(col, mix(uCloudD, uCloud, 0.55 + 0.45 * smoothstep(-0.02, 0.03, plumeX * -sign(uSunDir.z))), pl * 0.72);
            float vm = smoothstep(px, -px, sink - vh);
            body0 *= 1.0 - vm;
            if (vm > 0.0) {
              float fan = ax / (0.05 + max(0.26 - sink, 0.0)); // se abre como abanico hacia la base
              float ribs = fbm(vec2(fan * 5.0, sink * 7.0 + 3.0));
              float side = smoothstep(-0.06, 0.06, ax * sign(uSunDir.z) + (ribs - 0.5) * 0.16);
              vec3 rock = mix(uMt * 0.82, uMt * 1.12, side);
              float snow = smoothstep(0.112, 0.121, sink + (ribs - 0.5) * 0.12 + 0.012 * (vn(vec2(ax * 90.0, sink * 60.0)) - 0.5));
              vec3 ice = mix(mix(uMt, uCloud, 0.52), uCloud, side);
              vec3 v = mix(rock, ice, snow);
              v += vec3(1.0, 0.28, 0.08) * uNight * smoothstep(0.176, 0.2, sink) * 0.7;
              lava = uNight * smoothstep(0.172, 0.192, sink) * vm;
              v = mix(v, hor, 0.34 + 0.56 * smoothstep(0.1, 0.0, sink));
              col = mix(col, v, vm);
            }
          }

          // Dos sierras más cercanas
          float m1 = 0.0, m2 = 0.0;
          if (sink < 0.13) {
            float h1 = 0.018 + 0.092 * sierra(d, 3.1, 11.0);
            m1 = smoothstep(px, -px, sink - h1);
            float f1 = smoothstep(-0.12, 0.12, vn(vec2(dot(d, vec2(17.0, 9.0)), sink * 40.0)) - 0.5);
            col = mix(col, mix(uMt * (0.94 + 0.14 * f1), mix(hor, haze, 0.4), 0.46 + 0.4 * smoothstep(0.075, 0.0, sink)), m1);
            float h2 = 0.004 + 0.058 * sierra(d, 5.7, 31.0);
            m2 = smoothstep(px, -px, sink - h2);
            col = mix(col, mix(uMt * 0.92, haze, 0.42 + 0.58 * smoothstep(0.05, -0.006, sink)), m2);
          }
          col = mix(col, haze, smoothstep(0.002, -0.04, el));
          body0 *= (1.0 - m1) * (1.0 - m2);
          // A partir de aquí, luz lineal: el sol y la lava brillan más que el blanco.
          vec3 c = toLin(col);
          c += toLin(uSun) * mix(vec3(1.0, 0.86, 0.62), vec3(1.0), uNight) * (body0 * mix(16.0, 3.2, uNight) + pow(sd, 300.0) * mix(1.6, 0.35, uNight) * (1.0 - m1) * (1.0 - m2));
          c += vec3(1.0, 0.2, 0.04) * lava * 5.0;
          gl_FragColor = vec4(c, 1.0);
          ${OUT}
        }`,
    }));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 5; // al final de lo opaco: solo pinta lo que quedó libre
    scene.add(this.dome);

    this.hemi = new HemisphereLight(0xffffff, 0xffffff, 1);
    this.sun = new Sun(shadowSize);
    scene.add(this.hemi, this.sun);
    this.look = { exp: 1, sat: 1, con: 0, air: 0, bloom: 0, lift: new Vector3(), low: new Vector3(1, 1, 1), high: new Vector3(1, 1, 1), exposure: 1, vignette: 0.24, floor: 0 };

    // Mar de nubes: aparece cuando ya vas por encima.
    this.deckU = withFog({ uLit: { value: raw(0) }, uDark: { value: raw(0) }, uA: { value: 0 } });
    this.deck = new Mesh(new PlaneGeometry(1500, 1500, 1, 1).rotateX(-Math.PI / 2), new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.deckU,
      vertexShader: /* glsl */ `
        varying vec3 vRay; varying vec2 vP;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vP = w.xz;
          vRay = w.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        uniform vec3 uLit, uDark; uniform float uA, uTime;
        ${FOG_GLSL}
        ${NOISE}
        ${TOLIN}
        void main() {
          vec2 q = vP * 0.0125 + vec2(uTime * 0.012, uTime * 0.004);
          float n = fbm(q);
          float l = smoothstep(-0.07, 0.09, n - fbm(q + uSunDir.xz * 0.22));
          vec3 c = toLin(mix(uDark, uLit, l));
          float d = length(vRay);
          float far = smoothstep(160.0, 520.0, d);
          c = mix(c, mix(uFogA, uFogB, pow(max(dot(vRay / d, uSunDir), 0.0), 6.0)), far * 0.82);
          float a = mix(smoothstep(0.34, 0.6, n), 1.0, smoothstep(90.0, 260.0, d));
          gl_FragColor = vec4(c, a * uA);
          ${OUT}
        }`,
    }));
    this.deck.frustumCulled = false;
    this.deck.renderOrder = 8;
    this.deck.visible = false;
    this.deck.layers.set(1); // no se refleja en el agua
    scene.add(this.deck);
    this.night = 0;
    this.detail = detail;
    this._d = new Vector3();
  }

  // Avanza la hora del día y mezcla los dos momentos vecinos.
  update(dt, camera, target, deckY, place = null) {
    this.phase = (this.phase + dt / PHASE_SECONDS) % DAY.length;
    const i = Math.floor(this.phase);
    const a = DAY[i];
    const b = DAY[(i + 1) % DAY.length];
    const t = smoothstep(0.35, 1, this.phase - i);
    const u = this.u;
    u.uTop.value.lerpColors(a.top, b.top, t);
    u.uMid.value.lerpColors(a.mid, b.mid, t);
    u.uSun.value.lerpColors(a.sun, b.sun, t);
    u.uMt.value.lerpColors(a.mt, b.mt, t);
    u.uCloud.value.lerpColors(a.cloud, b.cloud, t);
    u.uCloudD.value.lerpColors(a.cloudD, b.cloudD, t);
    u.uHor.value.lerpColors(a.hor, b.hor, t);
    u.uHorS.value.lerpColors(a.sunHor, b.sunHor, t);
    // La bruma del terreno lleva algo del tono de las montañas: así lo lejano
    // se ve en capas y no como una mancha del color del horizonte.
    u.uHazeA.value.copy(u.uHor.value).lerp(u.uMt.value, 0.36);
    u.uHazeB.value.copy(u.uHorS.value).lerp(u.uMt.value, 0.2);
    U.uFogA.value.copy(u.uHazeA.value).convertSRGBToLinear();
    U.uFogB.value.copy(u.uHazeB.value).convertSRGBToLinear();
    U.uRim.value.lerpColors(a.rim, b.rim, t);
    const mix = (k) => a[k] + (b[k] - a[k]) * t;
    u.uStars.value = mix('stars');
    this.night = u.uNight.value = mix('night');
    const az = mix('az');
    const el = mix('el');
    const dir = U.uSunDir.value.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    this.sun.color.lerpColors(a.light, b.light, t);
    this.sun.intensity = mix('li');
    this.hemi.color.lerpColors(a.sky, b.sky, t);
    this.hemi.groundColor.lerpColors(a.gnd, b.gnd, t);
    this.hemi.intensity = mix('hi');

    // La luz nunca baja tanto que las sombras se vuelvan infinitas.
    const ls = this._d.copy(dir);
    ls.y = Math.max(ls.y, 0.3);
    this.sun.aim(ls.normalize(), target, camera);

    // El cielo que se refleja en metales, charcos y tierra húmeda
    U.uEnvTop.value.copy(u.uTop.value).convertSRGBToLinear();
    U.uEnvMid.value.copy(u.uMid.value).convertSRGBToLinear();
    U.uEnvHor.value.copy(u.uHor.value).convertSRGBToLinear();
    U.uEnvGnd.value.copy(this.hemi.groundColor).multiplyScalar(0.42 * this.hemi.intensity / 1.5);
    U.uEnvGlow.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.3);

    U.uSunCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    U.uSkyCol.value.copy(this.hemi.color).multiplyScalar(this.hemi.intensity);
    U.uGndCol.value.copy(this.hemi.groundColor).multiplyScalar(this.hemi.intensity);
    U.uNight.value = this.night;

    // Gradación de la hora, ajustada por el paisaje
    const g = lerpLook(this.look, a.grade, b.grade, t);
    g.exposure = g.exp;
    g.floor = target.y - 1;
    if (place) {
      const [A, B, f] = place;
      const two = (k) => A.look[k] + (B.look[k] - A.look[k]) * f;
      g.sat *= two('sat');
      g.air *= two('air');
      g.con += two('con');
      g.low.x *= two('r');
      g.low.y *= two('g');
      g.low.z *= two('b');
    }

    const cy = camera.position.y;
    u.uAlt.value = clamp(cy * 0.00022, 0, 0.05);
    const over = smoothstep(deckY - 2, deckY + 14, cy);
    this.deck.visible = over > 0.01;
    this.deckU.uA.value = over;
    this.deckU.uLit.value.copy(u.uCloud.value);
    this.deckU.uDark.value.copy(u.uCloudD.value).lerp(u.uCloud.value, 0.35);
    this.deck.position.set(camera.position.x, deckY, camera.position.z);
    // Neblina al atravesar las nubes.
    const inside = 1 - smoothstep(3, 13, Math.abs(cy - 2 - deckY));
    U.uFogR.value.set(182 - 60 * inside, 0.34 * inside);
    this.mist = inside;
    this.look.air *= 1 + inside * 1.2;
  }
}
