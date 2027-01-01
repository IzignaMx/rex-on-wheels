// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Agua: lagos, ríos y charcos con reflejo plano.
//
// La escena se dibuja otra vez desde una cámara puesta de cabeza, del otro lado de la
// superficie. El resultado se proyecta sobre el agua y las ondas lo deforman. Solo hay
// un reflejo a la vez: el del agua más cercana a la vista. Las demás usan el cielo.

import { HalfFloatType, LinearFilter, Matrix4, PerspectiveCamera, Plane, ShaderMaterial, UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderTarget } from '../vendor/three/three.js';
import { ENV_GLSL, FOG_GLSL, OUT, U, WRAP, withEnv } from './gfx.js';
import { clamp } from './rng.js';
import { SHADOW_LITE, shadowUniforms } from './sun.js';
import { SURF } from './surfaces.js';

// Capa de lo que no se refleja: pasto, polvo, motas y la propia agua.
export const SKIP = 1;

const M = {
  uMirror: { value: null },
  uMirrorM: { value: new Matrix4() },
  uMirrorY: { value: -1e6 },
  uMirrorOn: { value: 0 },
  uRing: { value: new Vector4(0, 0, 0, 9) }, // salpicadura: lugar y segundos desde que ocurrió
  uSunGlow: { value: new Vector3() },
};

const _d = new Vector3();
const _u = new Vector3();
const _p = new Vector3();
const _q = new Vector4();
const _c = new Vector4();
const _plane = new Plane();
const BIAS = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export class Mirror {
  constructor(renderer, scale) {
    this.renderer = renderer;
    this.scale = scale;
    this.cam = new PerspectiveCamera();
    this.cam.matrixAutoUpdate = false;
    this.size = new Vector2();
    this.on = scale > 0;
    this.skip = 0; // dibuja uno de cada skip + 1 cuadros
    this.wait = 0;
    this.height = null;
    this.proj = new Matrix4();
  }

  // `height`: nivel del agua que se quiere reflejar, o null si no hay agua a la vista.
  render(scene, camera, sun, height, dt) {
    const on = M.uMirrorOn;
    if (!this.scale) return;
    if (!this.on) height = null; // el reflejo se desvanece y queda el cielo
    if (height === null || camera.position.y < height + 0.05) {
      on.value = Math.max(0, on.value - dt * 4);
      if (on.value <= 0) this.height = null;
      if (this.height === null) return;
      height = this.height;
    } else if (this.height !== null && Math.abs(height - this.height) > 0.02) {
      // Cambio de superficie: el reflejo anterior se desvanece antes de pasar al nuevo.
      on.value -= dt * 5;
      if (on.value > 0) height = this.height;
      else {
        on.value = 0;
        this.height = height;
      }
    } else {
      this.height = height;
      on.value = Math.min(1, on.value + dt * 4);
    }
    const { renderer, cam } = this;
    if (this.wait-- > 0 && this.target) {
      this.#project(camera);
      return;
    }
    this.wait = this.skip;

    renderer.getDrawingBufferSize(this.size).multiplyScalar(this.scale).round();
    if (!this.target || this.target.width !== this.size.x || this.target.height !== this.size.y) {
      this.target?.dispose();
      const e = renderer.extensions;
      const hdr = e.has('EXT_color_buffer_float') || e.has('EXT_color_buffer_half_float');
      this.target = new WebGLRenderTarget(this.size.x, this.size.y, { type: hdr ? HalfFloatType : UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
      M.uMirror.value = this.target.texture;
    }

    // La cámara, reflejada en el plano del agua.
    camera.getWorldDirection(_d);
    _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _d.y *= -1;
    _u.y *= -1;
    cam.position.set(camera.position.x, 2 * height - camera.position.y, camera.position.z);
    cam.up.copy(_u);
    cam.lookAt(_p.copy(cam.position).add(_d));
    cam.updateMatrix();
    cam.updateMatrixWorld(true);
    cam.projectionMatrix.copy(camera.projectionMatrix);
    const P = cam.projectionMatrix.elements;
    P[8] *= -1; // el encuadre descentrado queda del otro lado
    this.proj.copy(cam.projectionMatrix);
    // El plano cercano se inclina para que coincida con el agua: nada de lo que está
    // debajo se cuela en el reflejo (técnica de Eric Lengyel).
    _plane.set(_p.set(0, 1, 0), -height - 0.01).applyMatrix4(cam.matrixWorldInverse);
    _c.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    _q.set((Math.sign(_c.x) + P[8]) / P[0], (Math.sign(_c.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    _c.multiplyScalar(2 / _c.dot(_q));
    P[2] = _c.x;
    P[6] = _c.y;
    P[10] = _c.z + 1;
    P[14] = _c.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; // las sombras del cuadro anterior bastan
    renderer.setRenderTarget(this.target);
    renderer.render(scene, cam);
    renderer.shadowMap.autoUpdate = auto;
    this.calls = renderer.info.render.calls;
    this.view = (this.view ??= new Matrix4()).copy(cam.matrixWorldInverse);
    M.uMirrorY.value = height;
    this.#project(camera);
  }

  // De posición relativa a la cámara a coordenada dentro del reflejo.
  #project(camera) {
    const p = camera.position;
    M.uMirrorM.value.copy(BIAS).multiply(this.proj).multiply(this.view).multiply((this._t ??= new Matrix4()).makeTranslation(p.x, p.y, p.z));
  }
}

// ---------------------------------------------------------------------------

const VERTEX = /* glsl */ `
  varying vec3 vRay; varying vec2 vUv2; varying vec4 vMir; varying float vY;
  uniform mat4 uMirrorM;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vUv2 = uv;
    vY = w.y;
    vRay = w.xyz - cameraPosition;
    vMir = uMirrorM * vec4(vRay, 1.0);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const BODY = /* glsl */ `
  precision highp sampler2DArray;
  varying vec2 vUv2; varying vec4 vMir; varying float vY;
  uniform highp sampler2DArray uSurf;
  uniform sampler2D uMirror;
  uniform vec3 uWrap, uDeep, uShallow, uSunGlow;
  uniform vec4 uRing;
  uniform float uMirrorY, uMirrorOn, uTime;
  ${FOG_GLSL}
  ${ENV_GLSL}
  ${SHADOW_LITE}
  vec3 ripple(vec2 uv) { return texture(uSurf, vec3(uv, ${SURF.ripple}.0)).xyz * 2.0 - 1.0; }
  // Ondas en anillo donde Rex acaba de pasar.
  vec2 rings(vec3 w) {
    vec2 d = w.xz - uRing.xy;
    float l = length(d), t = uRing.w;
    float a = sin((l - t * 2.6) * 15.0) * exp(-abs(l - t * 2.6) * 1.7) * exp(-t * 1.9) * step(0.02, t);
    return d / max(l, 0.05) * a;
  }
  // Lo que refleja el agua hacia el ojo; si esta superficie no tiene espejo, el cielo.
  vec3 mirrored(vec3 dir, vec3 n, float bend, float reach) {
    vec3 r = reflect(dir, n);
    r.y = abs(r.y);
    vec3 sky = skyEnv(r, 0.03);
    float on = uMirrorOn * step(abs(vY - uMirrorY), reach);
    if (on > 0.0) {
      vec2 uv = vMir.xy / vMir.w + n.xz * bend;
      sky = mix(sky, texture2D(uMirror, clamp(uv, 0.003, 0.997)).rgb, on);
    }
    return sky;
  }
  vec3 glitter(vec3 dir, vec3 n, float power) {
    return uSunGlow * pow(max(dot(reflect(dir, n), uSunDir), 0.0), power);
  }`;

const uniforms = (extra) => withEnv({ ...M, uSurf: U.uSurf, uWrap: U.uWrap, ...shadowUniforms(), ...extra });

// Lago (`kind` = 'lake') o río ('river').
export function waterMaterial(kind) {
  const river = kind === 'river';
  return new ShaderMaterial({
    uniforms: uniforms({ uDeep: { value: new Vector3() }, uShallow: { value: new Vector3() } }),
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `${BODY}
      void main() {
        float d = length(vRay);
        vec3 dir = vRay / d;
        vec2 w = (vRay + uWrap).xz / ${WRAP}.0;
        ${river ? /* glsl */ `
        vec3 a = ripple(vec2(vUv2.x * 1.6, w.y * 7.0 - uTime * 0.13)), b = ripple(vec2(vUv2.x * 3.7 + 0.3, w.y * 17.0 - uTime * 0.27));
        float e = abs(vUv2.x - 0.5) * 2.0;
        float calm = 0.11;` : /* glsl */ `
        vec3 a = ripple(w * 7.0 + vec2(uTime * 0.008, uTime * 0.005)), b = ripple(w.yx * 19.0 - vec2(uTime * 0.014, uTime * 0.021));
        float e = length(vUv2 - 0.5) * 3.0;
        float calm = 0.045;`}
        vec2 s = (a.xy + b.xy * 0.7) * calm / (1.0 + d * 0.012);
        vec3 n = normalize(vec3(s.x, 1.0, s.y));
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, -dir), 0.0), 4.2);
        float lit = sunLite(vRay);
        // Cerca de la orilla se ve el fondo; al centro, agua profunda.
        vec3 body = mix(uDeep, uShallow, smoothstep(0.42, 1.0, e + a.z * 0.06)) * (0.45 + 0.55 * lit);
        vec3 c = mix(body, mirrored(dir, n, ${river ? '0.55' : '0.9'}, 0.6), clamp(fres * 1.12 + ${river ? '0.05' : '0.1'}, 0.0, 1.0));
        vec3 g = normalize(vec3(s.x * 2.2, 1.0, s.y * 2.2));
        c += glitter(dir, g, 420.0) * lit * 2.4;
        float foam = ${river
    ? 'smoothstep(0.6, 0.98, e * 0.86 + (a.z * 0.5 + b.z * 0.5) * 0.36 + 0.06)'
    : 'smoothstep(0.05, 0.0, abs(e - 0.985 - 0.018 * sin(uTime * 0.9) - a.z * 0.03)) * (0.5 + 0.5 * b.z)'};
        c = mix(c, uEnvHor * (0.5 + 0.6 * lit), clamp(foam, 0.0, 1.0) * 0.72);
        gl_FragColor = vec4(rexFog(c, vRay), 1.0);
        ${OUT}
      }`,
  });
}

// Charco: contorno irregular, orilla de lodo oscuro y agua casi quieta.
export function puddleMaterial() {
  return new ShaderMaterial({
    uniforms: uniforms({ uDeep: { value: new Vector3() }, uShallow: { value: new Vector3() } }),
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `${BODY}
      void main() {
        float d = length(vRay);
        vec3 dir = vRay / d;
        vec2 w = (vRay + uWrap).xz / ${WRAP}.0;
        vec2 q = vUv2;
        float shape = length(q);
        float wob = texture(uSurf, vec3(w * 11.0, ${SURF.soil}.0)).b * 1.6 - 1.0 + (texture(uSurf, vec3(w * 29.0, ${SURF.dirt}.0)).b * 1.6 - 1.0) * 0.34;
        float depth = 0.74 - shape + wob * 0.34;
        float wet = smoothstep(-0.15, 0.02, depth) * smoothstep(1.0, 0.86, shape);
        float water = smoothstep(0.0, 0.035, depth) * smoothstep(1.0, 0.9, shape);
        if (wet < 0.004) discard;
        vec3 a = ripple(w * 23.0 + vec2(uTime * 0.018, uTime * 0.011));
        vec2 s = a.xy * 0.016 + rings(vRay + cameraPosition) * 0.2;
        vec3 n = normalize(vec3(s.x, 1.0, s.y));
        float fres = 0.26 + 0.74 * pow(1.0 - max(dot(n, -dir), 0.0), 2.6);
        float lit = sunLite(vRay);
        vec3 mud = uDeep * (0.35 + 0.65 * lit);
        vec3 c = mix(mud, mirrored(dir, n, 1.0, 0.5), fres);
        c += glitter(dir, normalize(vec3(s.x * 1.6, 1.0, s.y * 1.6)), 900.0) * lit * 5.0;
        c = mix(mud, c, water);
        gl_FragColor = vec4(rexFog(c, vRay), max(water * 0.97, wet * 0.5));
        ${OUT}
      }`,
  });
}

// Actualiza colores comunes una vez por cuadro.
export function tintWater(mats, sky, dt) {
  const night = sky.night;
  const sun = sky.sun;
  M.uSunGlow.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.intensity * 1.5);
  M.uRing.value.w += dt;
  const light = clamp((sun.intensity + sky.hemi.intensity) / 5, 0.12, 1);
  for (const [name, m] of Object.entries(mats)) {
    const { uDeep, uShallow } = m.uniforms;
    if (name === 'puddle') uDeep.value.set(0.1, 0.062, 0.036).multiplyScalar(light * (1 - night * 0.6) * 1.5);
    else {
      uDeep.value.set(0.012, 0.11, 0.15).multiplyScalar(light * (1 - night * 0.72));
      uShallow.value.set(0.1, 0.42, 0.37).multiplyScalar(light * (1 - night * 0.72));
    }
  }
}

export const splashAt = (x, z) => M.uRing.value.set(x, z, 0, 0.03);
