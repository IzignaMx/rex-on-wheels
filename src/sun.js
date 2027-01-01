// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Luz direccional con sombras en dos cascadas.
//
// La cascada cercana da sombras nítidas alrededor de Rex. La lejana cubre unos 120 m
// y también la usa la luz volumétrica, para que los rayos pasen entre los árboles.
// Three.js ya sabe dibujar este tipo de luz (isSunLight): aquí se decide dónde cae
// cada cascada. Las dos comparten un solo mapa, lado a lado.

import { Frustum, Light, LightShadow, Matrix4, OrthographicCamera, Vector3, Vector4 } from '../vendor/three/three.js';

const _dir = new Vector3();
const _eye = new Vector3();
const _look = new Matrix4();
const _inv = new Matrix4();
const _q = new Vector3();
const UP = new Vector3(0, 1, 0);

const SPAN = [15, 62]; // medio ancho de cada cascada, en metros
const DEPTH = 190;

class Cascades extends LightShadow {
  constructor() {
    super(new OrthographicCamera(-1, 1, 1, -1, 1, DEPTH));
    this._frameExtents.set(2, 1);
    this._viewportCount = 2;
    this._viewports = [new Vector4(0, 0, 1, 1), new Vector4(1, 0, 1, 1)];
    this._cascadeData = SPAN.map((s) => new Vector4(0, s, s * 0.9, 0));
    this.cams = SPAN.map((s) => new OrthographicCamera(-s, s, s, -s, 1, DEPTH));
    this.mats = [new Matrix4(), new Matrix4()];
    this.frustums = [new Frustum(), new Frustum()];
    this.focus = [new Vector3(), new Vector3()];
  }

  getCamera(i) { return this.cams[i]; }

  getFrustum(i) { return this.frustums[i ?? 0]; }

  getMatrix(i) { return this.mats[i]; }

  updateMatrices(light) {
    _dir.copy(light.position).normalize();
    this.cams.forEach((cam, i) => {
      // Se ajusta al tamaño del texel para que las sombras no tiemblen al avanzar.
      _look.lookAt(_dir, _q.set(0, 0, 0), UP);
      _inv.copy(_look).invert();
      const texel = (SPAN[i] * 2) / this.mapSize.x;
      _eye.copy(this.focus[i]).applyMatrix4(_inv);
      _eye.x = Math.round(_eye.x / texel) * texel;
      _eye.y = Math.round(_eye.y / texel) * texel;
      _eye.applyMatrix4(_look);
      cam.quaternion.setFromRotationMatrix(_look);
      cam.position.copy(_eye).addScaledVector(_dir, DEPTH * 0.5);
      cam.updateMatrixWorld();
      this._updateMatrix(cam, this.mats[i], this.frustums[i], this._viewports[i]);
    });
  }
}

export class Sun extends Light {
  constructor(size) {
    super(0xffffff, 1);
    this.isSunLight = true;
    this.type = 'SunLight';
    this.castShadow = true;
    this.shadow = new Cascades();
    this.shadow.mapSize.set(size, size);
    this.shadow.bias = -0.0005;
    this.shadow.normalBias = 0.035;
    this.shadow.radius = 1.6;
    this.shade(true);
  }

  // `dir`: hacia el sol. Las cascadas siguen a Rex y a lo que tiene enfrente la cámara.
  aim(dir, hero, camera) {
    this.position.copy(dir).multiplyScalar(100);
    this.updateMatrixWorld();
    camera.getWorldDirection(_q);
    _q.y = 0;
    _q.normalize();
    this.shadow.focus[0].copy(hero).addScaledVector(_q, 4);
    this.shadow.focus[1].copy(camera.position).addScaledVector(_q, SPAN[1] * 0.78);
    this.shadow.focus[1].y = hero.y;
  }

  // Apagar las sombras sin recompilar nada: el mapa deja de dibujarse y no oscurece.
  shade(on) {
    this.shadow.autoUpdate = on;
    this.shadow.intensity = on ? 0.9 : 0;
  }

  // Comparte el mapa con los shaders propios. Va después de mover la cámara.
  share(camera) {
    LITE.uSunMap.value = this.shadow.map?.depthTexture ?? null;
    LITE.uSunShade.value = this.shadow.map ? this.shadow.intensity : 0;
    const p = camera.position;
    LITE.uSunM.value.copy(this.shadow.mats[1]).multiply(_look.makeTranslation(p.x, p.y, p.z));
  }

  dispose() {
    this.shadow.dispose();
  }
}

// Sombra simple para los shaders propios (agua): una muestra de la cascada lejana.
// `ray` es la posición relativa a la cámara.
const LITE = { uSunMap: { value: null }, uSunM: { value: new Matrix4() }, uSunShade: { value: 0 } };
export const shadowUniforms = () => LITE;
export const SHADOW_LITE = /* glsl */ `
uniform sampler2DShadow uSunMap;
uniform mat4 uSunM;
uniform float uSunShade;
float sunLite(vec3 ray) {
  vec3 c = (uSunM * vec4(ray, 1.0)).xyz;
  vec2 e = abs(vec2(c.x * 4.0 - 3.0, c.y * 2.0 - 1.0));
  if (max(e.x, e.y) > 0.98 || c.z > 1.0) return 1.0;
  return mix(1.0, texture(uSunMap, vec3(c.xy, c.z - 0.001)), uSunShade);
}`;

// Sustituye la versión de Three.js: elige cascada por posición y no por distancia,
// así no hay huecos sin sombra a los lados en pantallas anchas.
export const SHADOW_GLSL = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
  #define SUN_LIGHT_CASCADES 2
  uniform sampler2DShadow sunShadowMap[ NUM_SUN_LIGHT_SHADOWS ];
  uniform mat4 sunShadowMatrix[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];
  varying vec4 vSunShadowWorldPosition;
  varying vec3 vSunShadowWorldNormal;
  struct SunLightShadow { float shadowIntensity; float shadowBias; float shadowNormalBias; float shadowRadius; vec2 shadowMapSize; };
  uniform SunLightShadow sunLightShadows[ NUM_SUN_LIGHT_SHADOWS ];

  float sunTaps(sampler2DShadow map, vec3 c, vec2 r, vec4 box) {
    float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    vec2 u = vec2(cos(a), sin(a)) * r;
    vec2 v = vec2(-u.y, u.x) * vec2(r.x / r.y, r.y / r.x);
    #ifdef SOFT_SHADOWS
      float s = texture(map, vec3(clamp(c.xy + u * 0.95, box.xy, box.zw), c.z)) + texture(map, vec3(clamp(c.xy - u * 0.75, box.xy, box.zw), c.z))
              + texture(map, vec3(clamp(c.xy + v * 0.6, box.xy, box.zw), c.z)) + texture(map, vec3(clamp(c.xy - v * 0.4, box.xy, box.zw), c.z)) + texture(map, c);
      return s * 0.2;
    #else
      return (texture(map, vec3(clamp(c.xy + u * 0.6, box.xy, box.zw), c.z)) + texture(map, vec3(clamp(c.xy - u * 0.6, box.xy, box.zw), c.z))) * 0.5;
    #endif
  }

  float getSunShadow(sampler2DShadow map, SunLightShadow s, int unused) {
    vec2 r = s.shadowRadius / s.shadowMapSize;
    vec3 a = (sunShadowMatrix[0] * vec4(vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * s.shadowNormalBias, 1.0)).xyz;
    vec2 e = min(a.xy * vec2(2.0, 1.0), 1.0 - a.xy * vec2(2.0, 1.0));
    float near = smoothstep(0.0, 0.1, min(e.x, e.y)) * step(a.z, 1.0);
    float lit = 1.0;
    if (near < 1.0) {
      vec3 b = (sunShadowMatrix[1] * vec4(vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * s.shadowNormalBias * 3.5, 1.0)).xyz;
      vec2 q = vec2(b.x * 2.0 - 1.0, b.y);
      e = min(q, 1.0 - q);
      float far = smoothstep(0.0, 0.14, min(e.x, e.y)) * step(b.z, 1.0);
      if (far > 0.0) lit = mix(1.0, sunTaps(map, vec3(b.xy, b.z + s.shadowBias * 2.0), r, vec4(0.502, 0.002, 0.998, 0.998)), far);
    }
    if (near > 0.0) lit = mix(lit, sunTaps(map, vec3(a.xy, a.z + s.shadowBias), r, vec4(0.002, 0.002, 0.498, 0.998)), near);
    return mix(1.0, lit, s.shadowIntensity);
  }
#endif`;
