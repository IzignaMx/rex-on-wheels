// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Texturas PBR generadas con código. La tarjeta gráfica las dibuja una vez, al
// cargar, en un arreglo de texturas: una capa por material.
//
// Cada capa guarda en sus cuatro canales lo que necesita un material físico:
//   R, G  normal (relieve fino que reacciona a la luz)
//   B     tono del material, con las cavidades oscurecidas
//   A     rugosidad (0 espejo, 1 mate)
// El color lo pone la geometría, así una misma roca sirve para todos los paisajes.
// Todas las capas embonan consigo mismas en los cuatro lados.

import { LinearFilter, LinearMipmapLinearFilter, NoBlending, NoColorSpace, RGBAFormat, RepeatWrapping, ShaderMaterial, UnsignedByteType, WebGLArrayRenderTarget } from '../vendor/three/three.js';
import { Quad } from './quad.js';

export const SURF = { soil: 0, rock: 1, dirt: 2, cobble: 3, scales: 4, wood: 5, bark: 6, ripple: 7, leaf: 8 };

const COMMON = /* glsl */ `
precision highp int;
varying vec2 vUv;
uniform float uTexel;

uvec2 pcg(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  return v ^ (v >> 16u);
}
// Azar repetible en una cuadrícula de n por m: por eso las orillas embonan.
vec2 rnd(ivec2 p, ivec2 n, int seed) {
  p = ((p % n) + n) % n;
  return vec2(pcg(uvec2(p + ivec2(seed * 137, seed * 311)))) / 4294967295.0;
}
float gn(vec2 p, ivec2 n, int seed) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define CORNER(x, y) dot(rnd(i + ivec2(x, y), n, seed) * 2.0 - 1.0, f - vec2(x, y))
  return mix(mix(CORNER(0, 0), CORNER(1, 0), u.x), mix(CORNER(0, 1), CORNER(1, 1), u.x), u.y) * 1.4;
}
float fbm(vec2 uv, int n, int seed) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * gn(uv * float(n), ivec2(n), seed + i); n *= 2; a *= 0.5; }
  return s;
}
// Distancia al centro más cercano, a la orilla de la celda, y un número por celda.
vec4 cells(vec2 uv, ivec2 n, int seed, float loose) {
  vec2 p = uv * vec2(n);
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  float a = 9.0, b = 9.0;
  vec2 id = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 h = rnd(i + ivec2(x, y), n, seed);
    vec2 d = vec2(x, y) + 0.5 + (h - 0.5) * loose - f;
    float q = length(d);
    if (q < a) { b = a; a = q; id = rnd(i + ivec2(x, y), n, seed + 9); } else if (q < b) b = q;
  }
  return vec4(a, b - a, id);
}
// Piedritas sueltas: domos de tamaños distintos sobre parte de las celdas.
vec2 pebbles(vec2 uv, int n, int seed, float amount) {
  vec4 c = cells(uv, ivec2(n), seed, 0.7);
  float r = 0.16 + 0.26 * c.w;
  float on = step(1.0 - amount, c.z);
  return vec2(on * sqrt(max(0.0, 1.0 - (c.x * c.x) / (r * r))) * r, on * step(c.x, r) * (0.35 + c.w));
}
`;

// Cada material define `vec3 mat(vec2 uv)`: altura, tono y rugosidad.
const LAYERS = {
  soil: [0.55, /* glsl */ `vec3 mat(vec2 uv) {
    vec2 w = uv + 0.02 * vec2(fbm(uv, 4, 1), fbm(uv, 4, 2));
    float lumps = fbm(w, 5, 3);
    vec4 t = cells(w, ivec2(19), 5, 0.95);
    float tuft = smoothstep(0.75, 0.0, t.x) * (0.5 + 0.5 * t.z);
    float blades = gn(vec2(uv.x * 72.0 + 3.0 * gn(uv * 9.0, ivec2(9), 6), uv.y * 26.0), ivec2(72, 26), 7);
    float fine = gn(uv * 128.0, ivec2(128), 8);
    float h = lumps * 0.5 + tuft * 0.38 + blades * 0.08 + fine * 0.06;
    vec2 p = pebbles(uv, 15, 11, 0.14);
    h += p.x * 0.7;
    return vec3(h, 0.9 + lumps * 0.42 + tuft * 0.24 - 0.1 + blades * 0.1 + p.y * 0.1, 0.96 - p.y * 0.2);
  }`],
  rock: [1.15, /* glsl */ `vec3 mat(vec2 uv) {
    vec2 w = uv + 0.055 * vec2(fbm(uv, 3, 21), fbm(uv, 3, 22));
    float big = 1.0 - abs(fbm(w, 3, 23)) * 2.2;
    float strata = gn(vec2(w.x * 3.0, w.y * 15.0), ivec2(3, 15), 24) + 0.5 * gn(vec2(w.x * 6.0, w.y * 38.0), ivec2(6, 38), 25);
    vec4 c = cells(w, ivec2(5, 7), 26, 1.0);
    float crack = smoothstep(0.0, 0.055, c.y);
    vec4 c2 = cells(w + 0.013 * fbm(uv, 16, 30), ivec2(13, 17), 27, 1.0);
    float chip = smoothstep(0.0, 0.1, c2.y);
    float grain = fbm(uv, 32, 28);
    float h = big * 0.34 + strata * 0.2 + crack * 0.24 + chip * 0.08 + c.z * 0.22 + grain * 0.07;
    return vec3(h, 0.56 + 0.3 * crack + 0.09 * chip + 0.16 * (c.z - 0.5) + strata * 0.13 + grain * 0.24, 0.84 - 0.16 * c.w + grain * 0.15);
  }`],
  dirt: [0.95, /* glsl */ `vec3 mat(vec2 uv) {
    float soft = fbm(uv, 4, 41);
    float packed = smoothstep(-0.15, 0.3, fbm(uv, 3, 42));
    float grain = gn(uv * 110.0, ivec2(110), 43) * 0.6 + gn(uv * 200.0, ivec2(200), 44) * 0.4;
    // Deformar las coordenadas quita lo redondo: son piedras, no monedas.
    vec2 w = uv + 0.011 * vec2(gn(uv * 26.0, ivec2(26), 48), gn(uv * 26.0, ivec2(26), 49));
    vec2 a = pebbles(w, 15, 45, 0.1), b = pebbles(w + 0.37, 29, 46, 0.24), c = pebbles(w + 0.11, 60, 47, 0.46);
    float h = soft * 0.16 + a.x * 0.3 + b.x * 0.16 + c.x * 0.08 + grain * mix(0.028, 0.012, packed);
    float stone = max(step(0.01, a.y) * a.y, max(step(0.01, b.y) * b.y, c.y * 0.6));
    float tone = 0.86 + soft * 0.34 + grain * 0.1 + (stone > 0.0 ? (stone - 0.62) * 0.5 : 0.0);
    // Sombra de contacto al pie de las piedras grandes.
    vec4 q = cells(w, ivec2(15), 45, 0.7);
    tone -= step(0.9, q.z) * smoothstep(0.62, 0.3, q.x) * (1.0 - step(0.01, a.y)) * 0.18;
    return vec3(h, tone, 0.97 - packed * 0.1 - step(0.01, stone) * 0.22);
  }`],
  cobble: [1.5, /* glsl */ `vec3 mat(vec2 uv) {
    const ivec2 n = ivec2(9, 8);
    vec2 p = uv * vec2(n);
    float row = floor(p.y);
    p.x += mod(row, 2.0) * 0.5;
    vec2 id = floor(p);
    vec2 r1 = rnd(ivec2(id), n, 61), r2 = rnd(ivec2(id), n, 62);
    vec2 f = fract(p) - 0.5 - (r1 - 0.5) * 0.1;
    float a = (r2.x - 0.5) * 0.35;
    f = mat2(cos(a), sin(a), -sin(a), cos(a)) * f;
    f += 0.03 * vec2(gn(uv * 27.0, ivec2(27), 63), gn(uv * 27.0, ivec2(27), 64));
    vec2 k = abs(f) / vec2(0.44 + 0.03 * r1.x, 0.43 + 0.03 * r1.y);
    float d = pow(pow(k.x, 3.2) + pow(k.y, 3.2), 1.0 / 3.2);
    float dome = sqrt(max(0.0, 1.0 - d * d));
    float on = smoothstep(1.0, 0.94, d);
    float pits = fbm(uv, 24, 65);
    float sand = 0.5 + 0.5 * gn(uv * 90.0, ivec2(90), 66);
    float h = on * (0.16 + dome * 0.32 + pits * 0.05 + 0.05 * r2.y) + (1.0 - on) * sand * 0.05;
    float tone = mix(0.44 + sand * 0.12, 0.72 + 0.36 * (r2.y - 0.5) + 0.2 * dome + pits * 0.3, on);
    return vec3(h, tone, mix(0.97, 0.66 - 0.2 * dome + pits * 0.25, on));
  }`],
  scales: [0.62, /* glsl */ `vec3 mat(vec2 uv) {
    vec2 w = uv + 0.012 * vec2(fbm(uv, 6, 81), fbm(uv, 6, 82));
    vec4 a = cells(w, ivec2(17, 20), 83, 0.62);
    vec4 b = cells(w, ivec2(46, 50), 84, 0.7);
    float big = smoothstep(0.0, 0.3, a.y), small = smoothstep(0.0, 0.34, b.y);
    float mixd = smoothstep(0.36, 0.5, a.z); // en unas zonas dominan las escamas chicas
    float dome = big * (1.0 - 0.45 * a.x);
    float h = mix(small * 0.16, dome * 0.4 + small * 0.03, mixd);
    float fold = 1.0 - smoothstep(0.0, 0.06, abs(fbm(uv, 4, 85)));
    h -= fold * 0.06;
    float tone = 0.8 + 0.2 * mix(small, big, mixd) + 0.1 * (a.w - 0.5) - fold * 0.07;
    return vec3(h, tone, 0.62 - 0.16 * mix(small, dome, mixd) + 0.1 * b.z);
  }`],
  wood: [0.8, /* glsl */ `vec3 mat(vec2 uv) {
    float plank = floor(uv.y * 4.0);
    vec2 r = rnd(ivec2(int(plank), 0), ivec2(4), 101);
    vec2 q = vec2(uv.x + r.x, uv.y);
    float warp = gn(vec2(q.x * 4.0, q.y * 8.0), ivec2(4, 8), 102);
    float grain = gn(vec2(q.x * 5.0, q.y * 56.0 + warp * 2.6), ivec2(5, 56), 103);
    float fibre = gn(vec2(q.x * 9.0, q.y * 150.0 + warp * 3.0), ivec2(9, 150), 104);
    vec4 knot = cells(q, ivec2(3, 4), 105, 0.5);
    float eye = step(0.72, knot.z) * smoothstep(0.24, 0.0, knot.x);
    float rings = sin(knot.x * 70.0) * eye;
    float e = abs(fract(uv.y * 4.0) - 0.5) * 2.0;
    float gap = smoothstep(1.0, 0.95, e);
    float h = gap * (0.3 + grain * 0.07 + fibre * 0.035 + rings * 0.05 + r.y * 0.05);
    return vec3(h, (0.72 + grain * 0.28 + fibre * 0.14 + (r.y - 0.5) * 0.24 - eye * 0.24 + rings * 0.08) * (0.4 + 0.6 * gap), 0.8 - grain * 0.14);
  }`],
  bark: [1.3, /* glsl */ `vec3 mat(vec2 uv) {
    vec2 w = vec2(uv.x + 0.03 * gn(uv * vec2(6.0, 5.0), ivec2(6, 5), 121), uv.y);
    vec4 c = cells(w, ivec2(11, 4), 122, 0.95);
    float ridge = smoothstep(0.0, 0.4, c.y);
    float fibre = gn(vec2(w.x * 64.0, w.y * 9.0), ivec2(64, 9), 123);
    float h = ridge * 0.34 + fibre * 0.08 + c.z * 0.06;
    return vec3(h, 0.46 + 0.46 * ridge + fibre * 0.2 + 0.12 * (c.w - 0.5), 0.94 - ridge * 0.08);
  }`],
  // Follaje: cuatro capas de hojas encimadas, cada una con su giro.
  leaf: [1.1, /* glsl */ `vec3 mat(vec2 uv) {
    float h = 0.0, tone = 0.3;
    for (int i = 0; i < 4; i++) {
      int n = 9 + i * 2;
      vec2 p = uv * float(n) + float(i) * 0.37;
      ivec2 c = ivec2(floor(p));
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        ivec2 q = c + ivec2(x, y);
        vec2 r = rnd(q, ivec2(n), 161 + i), s = rnd(q, ivec2(n), 171 + i);
        vec2 d = p - (vec2(q) + 0.5 + (r - 0.5) * 0.8);
        float a = s.x * 6.2832;
        d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d;
        float w = 0.27 * (1.0 - d.x * d.x * 2.6);
        float in_ = smoothstep(0.03, -0.03, abs(d.y) - w) * step(abs(d.x), 0.62);
        if (in_ <= 0.0) continue;
        float top = 0.16 + float(i) * 0.15 - abs(d.y) * 0.34 + d.x * 0.12;
        float vein = smoothstep(0.035, 0.0, abs(d.y));
        h = mix(h, top - vein * 0.02, in_);
        tone = mix(tone, 0.52 + float(i) * 0.13 + (s.y - 0.5) * 0.24 - abs(d.y) * 0.25 + vein * 0.08, in_);
      }
    }
    return vec3(h, tone, 0.68 - tone * 0.1);
  }`],
  // Ondas de agua: aquí solo importa la normal.
  ripple: [0.9, /* glsl */ `vec3 mat(vec2 uv) {
    float a = gn(uv * vec2(5.0, 4.0), ivec2(5, 4), 141), b = gn(uv * vec2(11.0, 9.0) + a * 0.7, ivec2(11, 9), 142);
    float c = gn(uv * vec2(23.0, 27.0) + b * 0.6, ivec2(23, 27), 143);
    float h = a * 0.5 + (1.0 - abs(b)) * 0.24 + c * 0.1;
    return vec3(h, 0.5 + h * 0.5, 0.5);
  }`],
};

// Prepara las texturas: los shaders empiezan a compilarse de inmediato, y `bake()` las
// dibuja cuando `ready` se cumple.
export function makeSurfaces(renderer, size = 512, aniso = 4) {
  const names = Object.keys(SURF);
  const target = new WebGLArrayRenderTarget(size, size, names.length, {
    format: RGBAFormat, type: UnsignedByteType, colorSpace: NoColorSpace, depthBuffer: false,
    generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping,
    anisotropy: Math.min(aniso, renderer.capabilities.getMaxAnisotropy()),
  });
  const quad = new Quad(renderer);
  const mats = names.map((name) => {
    const [depth, code] = LAYERS[name];
    return new ShaderMaterial({
      uniforms: { uTexel: { value: 1 / size } }, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false,
      vertexShader: Quad.VERTEX,
      fragmentShader: /* glsl */ `${COMMON}
        ${code}
        void main() {
          vec3 m = mat(vUv);
          float e = uTexel * 1.25;
          vec2 g = vec2(mat(vUv + vec2(e, 0.0)).x - mat(vUv - vec2(e, 0.0)).x, mat(vUv + vec2(0.0, e)).x - mat(vUv - vec2(0.0, e)).x) / (2.0 * e);
          vec3 n = normalize(vec3(-g * ${(depth * 0.055).toFixed(4)}, 1.0));
          gl_FragColor = vec4(n.xy * 0.5 + 0.5, clamp(m.y * 0.62, 0.0, 1.0), clamp(m.z, 0.04, 1.0));
        }`,
    });
  });
  return {
    texture: target.texture,
    ready: quad.warm(mats, target),
    bake() {
      target.texture.generateMipmaps = false;
      mats.forEach((mat, i) => {
        if (i === mats.length - 1) target.texture.generateMipmaps = true; // una vez, cuando ya están todas
        quad.draw(mat, target, SURF[names[i]]);
        mat.dispose();
      });
      renderer.setRenderTarget(null);
    },
  };
}
