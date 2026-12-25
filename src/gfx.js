// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Piezas gráficas comunes: uniformes compartidos, materiales con niebla propia
// y un constructor de geometría low-poly que junta todo en una sola malla.

import { BufferAttribute, BufferGeometry, Color, InstancedMesh, LinearSRGBColorSpace, Matrix4, MeshLambertMaterial, Vector2, Vector3 } from '../vendor/three/three.js';

// Color sin convertir a espacio lineal (para cielo y niebla, que se pintan directo).
export const raw = (hex) => new Color().setHex(hex, LinearSRGBColorSpace);

export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new Vector3(0.7, 0.35, -0.5).normalize() },
  uFogA: { value: raw(0xffe2b0) }, // bruma
  uFogB: { value: raw(0xfff0c0) }, // bruma hacia el sol
  uFogR: { value: new Vector2(150, 0) }, // alcance de la niebla, neblina extra
  uRim: { value: new Color(0xffd9a0) },
  uWind: { value: 1 },
};

export const FOG_GLSL = /* glsl */ `
uniform vec3 uFogA;
uniform vec3 uFogB;
uniform vec3 uSunDir;
uniform vec2 uFogR;
varying vec3 vRay;
vec3 rexFog(vec3 col, vec3 ray) {
  float d = length(ray);
  vec3 dir = ray / max(d, 1e-3);
  float f = 1.0 - exp(-pow(d / uFogR.x, 1.65));
  f = max(f, smoothstep(215.0, 318.0, d));
  f = max(f, uFogR.y * (1.0 - exp(-d / 26.0)));
  float s = pow(max(dot(dir, uSunDir), 0.0), 6.0);
  return mix(col, mix(uFogA, uFogB, s), f);
}`;

const RAY_VERTEX = 'vRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;';

export function withFog(uniforms = {}) {
  return { ...uniforms, uTime: U.uTime, uSunDir: U.uSunDir, uFogA: U.uFogA, uFogB: U.uFogB, uFogR: U.uFogR };
}

// Material mate con color por vértice. Extras opcionales:
//   sway   se mece con el viento (usa el atributo aux como peso)
//   bounce brinca (porra)
//   snow   nieve por instancia en las caras que miran arriba (atributo iSnow)
//   rim    contraluz para que Rex resalte
//   soft   ilumina las dos caras igual (pasto y hojas delgadas)
export function lit({ sway = 0, bounce = 0, snow = false, rim = 0, soft = false, ...params } = {}) {
  const mat = new MeshLambertMaterial({ vertexColors: true, ...params });
  mat.customProgramCacheKey = () => `rex|${sway}|${bounce}|${snow}|${rim}|${soft}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, withFog(), { uRim: U.uRim, uWind: U.uWind });
    let vs = sh.vertexShader.replace('#include <fog_pars_vertex>', 'varying vec3 vRay;\nuniform float uTime;\nuniform float uWind;')
      .replace('#include <fog_vertex>', RAY_VERTEX);
    if (sway || bounce) vs = `attribute float aux;\n${vs}`;
    // Más allá de 215 m todo se curva hacia abajo, como si el mundo fuera redondo:
    // el límite de lo construido queda detrás del horizonte.
    vs = vs.replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
      {
        float far = smoothstep(215.0, 325.0, length(mvPosition.xyz));
        mvPosition.xyz -= viewMatrix[1].xyz * far * far * 110.0;
        gl_Position = projectionMatrix * mvPosition;
      }`);
    // En las copias, el color de instancia solo tiñe lo que es gris neutro
    // (follaje, pétalos). Troncos y detalles conservan su color.
    let color = /* glsl */ `
      #ifdef USE_INSTANCING_COLOR
        float neutral = step(abs(color.r - color.g) + abs(color.g - color.b), 0.004);
        vColor = vec4(color.rgb * mix(vec3(1.0), instanceColor.rgb, neutral), 1.0);
      #else
        #include <color_vertex>
      #endif`;
    if (snow) {
      vs = `attribute float iSnow;\n${vs}`;
      color += '\nvColor.rgb = mix(vColor.rgb, vec3(0.80, 0.87, 0.98), iSnow * smoothstep(0.02, 0.5, normal.y));';
    }
    vs = vs.replace('#include <color_vertex>', color);
    if (sway) {
      vs = vs.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        {
          vec3 o = instanceMatrix[3].xyz;
          float g = sin(uTime * 1.7 + o.x * 0.11 + o.z * 0.07) * 0.6 + sin(uTime * 4.3 + o.x * 0.9 + o.z * 1.3) * 0.4;
          transformed.x += g * aux * ${sway.toFixed(3)} * uWind;
          transformed.z += g * aux * ${(sway * 0.6).toFixed(3)} * uWind;
        }`);
    }
    if (bounce) {
      vs = vs.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        {
          vec3 o = instanceMatrix[3].xyz;
          float p = uTime * 9.0 + o.x * 3.1 + o.z * 1.7;
          transformed.y += abs(sin(p)) * ${bounce.toFixed(3)};
          transformed.y += aux * abs(sin(p * 1.0 + 0.7)) * 0.3;
        }`);
    }
    sh.vertexShader = vs;
    let fs = sh.fragmentShader.replace('#include <fog_pars_fragment>', FOG_GLSL + '\nuniform vec3 uRim;')
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = rexFog(gl_FragColor.rgb, vRay);');
    if (soft) fs = fs.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    if (rim) {
      fs = fs.replace('#include <opaque_fragment>',
        `outgoingLight += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6) * ${rim.toFixed(2)};\n#include <opaque_fragment>`);
    }
    sh.fragmentShader = fs;
  };
  return mat;
}

// ---------------------------------------------------------------------------

const _c = new Color();
export const lin = (hex) => {
  _c.set(hex);
  return [_c.r, _c.g, _c.b];
};
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

const _m = new Matrix4();
const _v = new Vector3();

// Junta triángulos sueltos con su color. Al final sale una geometría sin índices
// y con normales por cara: el acabado facetado viene de aquí.
export class Geo {
  constructor(rng = Math.random) {
    this.p = [];
    this.c = [];
    this.a = [];
    this.rng = rng;
    this.jitter = 0.05;
    this.aux = 0;
    this.m = null;
  }

  at(matrix, fn) {
    const prev = this.m;
    this.m = prev ? prev.clone().multiply(matrix) : matrix;
    fn(this);
    this.m = prev;
    return this;
  }

  // `ref`: un punto interior. Sirve para orientar la cara hacia afuera.
  tri(a, b, c, col, ref) {
    if (ref) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const out = nx * ((a[0] + b[0] + c[0]) / 3 - ref[0]) + ny * ((a[1] + b[1] + c[1]) / 3 - ref[1]) + nz * ((a[2] + b[2] + c[2]) / 3 - ref[2]);
      if (out < 0) [b, c] = [c, b];
    }
    const base = typeof col === 'function' ? col([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]) : col;
    const k = 1 + (this.rng() - 0.5) * 2 * this.jitter;
    for (const q of [a, b, c]) {
      if (this.m) {
        _v.set(q[0], q[1], q[2]).applyMatrix4(this.m);
        this.p.push(_v.x, _v.y, _v.z);
      } else this.p.push(q[0], q[1], q[2]);
      this.c.push(base[0] * k, base[1] * k, base[2] * k);
      this.a.push(typeof this.aux === 'function' ? this.aux(q) : this.aux);
    }
  }

  quad(a, b, c, d, col, ref) {
    this.tri(a, b, c, col, ref);
    this.tri(a, c, d, col, ref);
  }

  box(x, y, z, w, h, d, col) {
    const [X, Y, Z] = [w / 2, h / 2, d / 2];
    const v = [];
    for (const k of [-1, 1]) for (const j of [-1, 1]) for (const i of [-1, 1]) v.push([x + i * X, y + j * Y, z + k * Z]);
    const r = [x, y, z];
    for (const [a, b, c, e] of [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]) this.quad(v[a], v[b], v[c], v[e], col, r);
  }

  // Tubo o cono de a hacia b.
  tube(a, b, r0, r1, seg, col, caps = true) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d) || 1e-6;
    const t = d.map((q) => q / l);
    const up = Math.abs(t[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
    let u = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]];
    const ul = Math.hypot(...u);
    u = u.map((q) => q / ul);
    const w = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    const ring = (o, r) => Array.from({ length: seg }, (_, i) => {
      const f = (i / seg) * Math.PI * 2;
      const cs = Math.cos(f) * r, sn = Math.sin(f) * r;
      return [o[0] + u[0] * cs + w[0] * sn, o[1] + u[1] * cs + w[1] * sn, o[2] + u[2] * cs + w[2] * sn];
    });
    const A = ring(a, r0), B = ring(b, r1);
    const ref = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      if (r1 > 1e-5) {
        this.tri(A[i], A[j], B[j], col, ref);
        this.tri(A[i], B[j], B[i], col, ref);
      } else this.tri(A[i], A[j], b, col, ref);
      if (caps) {
        if (r0 > 1e-5) this.tri(A[i], A[j], a, col, ref);
        if (r1 > 1e-5) this.tri(B[i], B[j], b, col, ref);
      }
    }
  }

  // Esferoide facetado con irregularidad opcional.
  blob(x, y, z, rx, ry, rz, col, { detail = 0, rough = 0 } = {}) {
    const f = (1 + Math.sqrt(5)) / 2;
    let v = [[-1, f, 0], [1, f, 0], [-1, -f, 0], [1, -f, 0], [0, -1, f], [0, 1, f], [0, -1, -f], [0, 1, -f], [f, 0, -1], [f, 0, 1], [-f, 0, -1], [-f, 0, 1]];
    let t = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let k = 0; k < detail; k++) {
      const cache = new Map();
      const mid = (i, j) => {
        const key = i < j ? `${i}_${j}` : `${j}_${i}`;
        if (!cache.has(key)) {
          v.push([(v[i][0] + v[j][0]) / 2, (v[i][1] + v[j][1]) / 2, (v[i][2] + v[j][2]) / 2]);
          const q = v[v.length - 1];
          const l = Math.hypot(...q) / Math.hypot(1, f);
          v[v.length - 1] = q.map((n) => n / l);
          cache.set(key, v.length - 1);
        }
        return cache.get(key);
      };
      t = t.flatMap(([a, b, c]) => {
        const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
      });
    }
    const n = Math.hypot(1, f);
    v = v.map((q) => {
      const k = (1 + (this.rng() - 0.5) * 2 * rough) / n;
      return [x + q[0] * k * rx, y + q[1] * k * ry, z + q[2] * k * rz];
    });
    for (const [a, b, c] of t) this.tri(v[a], v[b], v[c], col, [x, y, z]);
  }

  // Cuerpo a partir de secciones: cada anillo es {x, y, z, w, h, flat, n}.
  // `flat` aplana la parte de abajo y `n` hace la sección más cuadrada.
  loft(rings, seg, col, { capA = true, capB = true } = {}) {
    const pts = rings.map((r) => ringPoints(r, seg));
    for (let i = 0; i + 1 < rings.length; i++) {
      const a = rings[i], b = rings[i + 1];
      const ref = [((a.x ?? 0) + (b.x ?? 0)) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2];
      for (let j = 0; j < seg; j++) {
        const k = (j + 1) % seg;
        this.tri(pts[i][j], pts[i][k], pts[i + 1][k], col, ref);
        this.tri(pts[i][j], pts[i + 1][k], pts[i + 1][j], col, ref);
      }
    }
    const cap = (i, inner) => {
      const r = rings[i], q = rings[inner];
      const c = [r.x ?? 0, r.y, r.z], ref = [q.x ?? 0, q.y, q.z];
      for (let j = 0; j < seg; j++) this.tri(pts[i][j], pts[i][(j + 1) % seg], c, col, ref);
    };
    if (capA) cap(0, 1);
    if (capB) cap(rings.length - 1, rings.length - 2);
  }

  build({ aux = false } = {}) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.c), 3));
    if (aux) g.setAttribute('aux', new BufferAttribute(new Float32Array(this.a), 1));
    g.computeVertexNormals();
    return g;
  }
}

export function ringPoints(r, seg) {
  const out = [];
  const p = 2 / (r.n ?? 2);
  for (let j = 0; j < seg; j++) {
    const f = ((j + 0.5) / seg) * Math.PI * 2;
    const cs = Math.cos(f), sn = Math.sin(f);
    const px = Math.sign(cs) * Math.abs(cs) ** p * r.w;
    let py = Math.sign(sn) * Math.abs(sn) ** p * r.h;
    if (r.flat && py < 0) py *= 1 - r.flat;
    out.push([(r.x ?? 0) + px, r.y + py, r.z + (r.tilt ?? 0) * py]);
  }
  return out;
}

export { shade };

// ---------------------------------------------------------------------------

const ZERO = new Matrix4().makeScale(0, 0, 0);

// Reserva de instancias: todas las copias de una planta o poste se dibujan juntas.
export class Pool {
  constructor(scene, geometry, material, capacity, { shadow = true } = {}) {
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.setColorAt(0, _c.setRGB(1, 1, 1));
    this.cap = capacity;
    this.freeList = [];
    this.top = 0;
    this.dirty = false;
    scene.add(this.mesh);
  }

  add(matrix, color) {
    const i = this.freeList.length ? this.freeList.pop() : this.top < this.cap ? this.top++ : -1;
    if (i < 0) return -1;
    this.mesh.setMatrixAt(i, matrix);
    if (color) this.mesh.setColorAt(i, color);
    this.dirty = true;
    return i;
  }

  remove(i) {
    this.mesh.setMatrixAt(i, ZERO);
    this.freeList.push(i);
    this.dirty = true;
  }

  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    this.mesh.count = this.top;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}
