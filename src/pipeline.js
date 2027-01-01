// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// De la escena a la pantalla.
//
//   1. La escena se dibuja en HDR: una moneda al sol puede brillar más que el blanco.
//   2. Luz volumétrica: se recorre el aire frente a la cámara preguntando al mapa de
//      sombras qué puntos reciben sol. Así aparecen los rayos entre los árboles.
//   3. Bloom: lo que brilla de más se derrama alrededor.
//   4. Gradación de color según la hora y el paisaje, y salida a pantalla.

import {
  DepthTexture, HalfFloatType, LinearFilter, Matrix4, NearestFilter, NoBlending, ShaderMaterial, UnsignedByteType, UnsignedIntType,
  Vector2, Vector3, Vector4, WebGLRenderTarget,
} from '../vendor/three/three.js';
import { U } from './gfx.js';
import { Quad } from './quad.js';

const IGN = 'float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }';

const pass = (uniforms, fragmentShader, defines = {}) => new ShaderMaterial({
  uniforms, defines, fragmentShader: `varying vec2 vUv;\n${fragmentShader}`, vertexShader: Quad.VERTEX, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false,
});
const val = (value = null) => ({ value });

export class Pipeline {
  // `tier`: ver quality.js
  constructor(renderer, tier) {
    this.renderer = renderer;
    this.tier = tier;
    this.quad = new Quad(renderer);
    const e = renderer.extensions;
    this.hdr = e.has('EXT_color_buffer_float') || e.has('EXT_color_buffer_half_float');
    this.size = new Vector2();
    this.levels = [];
    this.on = { volume: tier.volume > 0, bloom: tier.bloom > 0 };
    this.look = null;
    this.#materials();
  }

  #target(w, h, o = {}) {
    return new WebGLRenderTarget(w, h, { type: this.hdr ? HalfFloatType : UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false, ...o });
  }

  resize() {
    const s = this.renderer.getDrawingBufferSize(this.size);
    const w = Math.max(8, s.x);
    const h = Math.max(8, s.y);
    if (this.main?.width === w && this.main?.height === h) return;
    for (const t of [this.main, this.vol, this.volB, ...this.levels.flat()]) t?.dispose();
    this.main?.depthTexture?.dispose();
    this.main = this.#target(w, h, { depthBuffer: true, samples: this.tier.samples });
    if (this.tier.volume) {
      const d = new DepthTexture(w, h, UnsignedIntType);
      d.minFilter = d.magFilter = NearestFilter;
      this.main.depthTexture = d;
      const k = this.tier.volumeScale;
      this.vol = this.#target(Math.ceil(w / k), Math.ceil(h / k), { minFilter: NearestFilter, magFilter: NearestFilter });
      this.volB = this.#target(this.vol.width, this.vol.height);
    }
    this.levels = [];
    let [lw, lh] = [w / this.tier.bloomStart, h / this.tier.bloomStart];
    for (let i = 0; i < this.tier.bloom && Math.min(lw, lh) > 4; i++) {
      const a = [Math.round(lw), Math.round(lh)];
      this.levels.push([this.#target(...a), this.#target(...a)]);
      lw /= 2;
      lh /= 2;
    }
  }

  // Compila los pasos antes del primer cuadro, para que no se sienta un tirón.
  warm() {
    this.resize();
    const steps = [this.bright, this.down, this.up];
    if (this.vol) steps.push(this.volMat, this.volBlur);
    return Promise.all([this.quad.warm(steps, this.levels[0]?.[0] ?? this.main), this.quad.warm([this.final], null)]);
  }

  #materials() {
    this.volMat = pass({
      tDepth: val(), tShadow: val(), uInv: val(new Matrix4()), uShadow: val(new Matrix4()), uSun: U.uSunDir, uCol: val(new Vector3()), uAir: val(new Vector4()),
      uLamp: val(new Vector4()), uLampDir: U.uLampDir, uHaze: val(new Vector3()),
    }, /* glsl */ `
      uniform sampler2D tDepth;
      uniform sampler2DShadow tShadow;
      uniform mat4 uInv, uShadow;
      uniform vec3 uSun, uCol, uHaze;
      uniform vec4 uAir, uLamp, uLampDir;
      ${IGN}
      void main() {
        // Todo se calcula relativo a la cámara: conserva la precisión a kilómetros del origen.
        vec4 p = uInv * vec4(vUv * 2.0 - 1.0, texture2D(tDepth, vUv).x * 2.0 - 1.0, 1.0);
        vec3 ray = p.xyz / p.w;
        float len = length(ray);
        ray /= len;
        float far = min(len, uAir.y);
        float j = ign(gl_FragCoord.xy);
        float sun = 0.0, lamp = 0.0;
        for (int i = 0; i < STEPS; i++) {
          // Más muestras cerca, donde los rayos se ven mejor.
          float a = (float(i) + j) / float(STEPS);
          float t = far * a * (0.35 + 0.65 * a);
          float w = far * (0.35 + 1.3 * a) / float(STEPS);
          vec3 q = ray * t;
          vec3 c = (uShadow * vec4(q, 1.0)).xyz;
          vec2 e = abs(vec2(c.x * 4.0 - 3.0, c.y * 2.0 - 1.0));
          float lit = max(e.x, e.y) > 0.98 || c.z > 1.0 ? 1.0 : texture(tShadow, vec3(c.xy, c.z - 0.0012));
          float air = exp(-max(q.y + uAir.w, 0.0) * 0.055) * exp(-t * 0.011);
          sun += lit * air * w;
          if (uLamp.w > 0.01) {
            vec3 l = q - uLamp.xyz;
            float d = length(l);
            lamp += smoothstep(uLampDir.w, mix(uLampDir.w, 1.0, 0.8), dot(l / d, uLampDir.xyz)) / (1.0 + d * d * 0.07) * w;
          }
        }
        float mu = dot(ray, uSun);
        float g = uAir.z;
        float phase = 0.25 + (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) * 0.5;
        gl_FragColor = vec4(uCol * sun * phase * uAir.x + vec3(1.0, 0.82, 0.55) * lamp * uLamp.w * 0.07, min(len, 400.0));
      }`, { STEPS: Math.max(4, this.tier.volume) });

    // Promedia un cuadro de 4 por 4 (el tamaño del patrón de ruido) sin cruzar orillas.
    this.volBlur = pass({ tVol: val(), uPx: val(new Vector2()) }, /* glsl */ `
      uniform sampler2D tVol; uniform vec2 uPx;
      void main() {
        vec4 c = texture2D(tVol, vUv);
        vec3 s = vec3(0.0); float w = 0.0;
        for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
          vec4 q = texture2D(tVol, vUv + vec2(x, y) * uPx);
          float k = exp(-abs(q.a - c.a) * 3.0 / (1.0 + c.a * 0.12)) * (1.0 - 0.12 * length(vec2(x, y)));
          s += q.rgb * k; w += k;
        }
        gl_FragColor = vec4(s / w, c.a);
      }`);

    const taps = /* glsl */ `
      vec3 box13(sampler2D t, vec2 uv, vec2 p) {
        vec3 a = texture2D(t, uv + p * vec2(-1, -1)).rgb + texture2D(t, uv + p * vec2(1, -1)).rgb + texture2D(t, uv + p * vec2(-1, 1)).rgb + texture2D(t, uv + p * vec2(1, 1)).rgb;
        vec3 b = texture2D(t, uv + p * vec2(-2, 0)).rgb + texture2D(t, uv + p * vec2(2, 0)).rgb + texture2D(t, uv + p * vec2(0, -2)).rgb + texture2D(t, uv + p * vec2(0, 2)).rgb;
        vec3 c = texture2D(t, uv + p * vec2(-2, -2)).rgb + texture2D(t, uv + p * vec2(2, -2)).rgb + texture2D(t, uv + p * vec2(-2, 2)).rgb + texture2D(t, uv + p * vec2(2, 2)).rgb;
        return a * 0.125 + b * 0.0625 + c * 0.03125 + texture2D(t, uv).rgb * 0.125;
      }`;
    this.bright = pass({ tSrc: val(), uPx: val(new Vector2()), uCut: val(1) }, /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uPx; uniform float uCut;
      vec3 over(vec2 uv) {
        vec3 c = min(texture2D(tSrc, uv).rgb, vec3(40.0));
        float b = max(c.r, max(c.g, c.b));
        float s = clamp(b - uCut * 0.6, 0.0, uCut * 0.8);
        s = s * s / (uCut * 1.6);
        return c * max(s, b - uCut) / max(b, 1e-4) / (1.0 + b * 0.08); // un destello suelto no debe parpadear
      }
      void main() {
        gl_FragColor = vec4((over(vUv + uPx * vec2(-1, -1)) + over(vUv + uPx * vec2(1, -1)) + over(vUv + uPx * vec2(-1, 1)) + over(vUv + uPx * vec2(1, 1))) * 0.25, 1.0);
      }`);
    this.down = pass({ tSrc: val(), uPx: val(new Vector2()) }, `uniform sampler2D tSrc; uniform vec2 uPx;\n${taps}\nvoid main() { gl_FragColor = vec4(box13(tSrc, vUv, uPx), 1.0); }`);
    this.up = pass({ tSrc: val(), tBase: val(), uPx: val(new Vector2()) }, /* glsl */ `
      uniform sampler2D tSrc, tBase; uniform vec2 uPx;
      void main() {
        vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
        s += (texture2D(tSrc, vUv + uPx * vec2(-1, 0)).rgb + texture2D(tSrc, vUv + uPx * vec2(1, 0)).rgb + texture2D(tSrc, vUv + uPx * vec2(0, -1)).rgb + texture2D(tSrc, vUv + uPx * vec2(0, 1)).rgb) * 2.0;
        s += texture2D(tSrc, vUv + uPx * vec2(-1, -1)).rgb + texture2D(tSrc, vUv + uPx * vec2(1, -1)).rgb + texture2D(tSrc, vUv + uPx * vec2(-1, 1)).rgb + texture2D(tSrc, vUv + uPx * vec2(1, 1)).rgb;
        gl_FragColor = vec4(mix(texture2D(tBase, vUv).rgb, s / 16.0, 0.62), 1.0);
      }`);

    this.final = pass({
      tSrc: val(), tVol: val(), tBloom: val(), tDepth: val(), uVolPx: val(new Vector2()), uInv: val(new Matrix4()), uBloom: val(0), uAir: val(0), uExp: val(1), uSat: val(1), uCon: val(0), uLift: val(new Vector3()),
      uLow: val(new Vector3(1, 1, 1)), uHigh: val(new Vector3(1, 1, 1)), uVig: val(0.2), uAspect: val(1), uShow: val(0), uPx: val(new Vector2()),
    }, /* glsl */ `
      uniform sampler2D tSrc, tVol, tBloom, tDepth;
      uniform mat4 uInv;
      uniform vec2 uVolPx;
      uniform vec3 uLift, uLow, uHigh;
      uniform float uBloom, uAir, uExp, uSat, uCon, uVig, uAspect, uShow;
      uniform vec2 uPx;
      ${IGN}
      #ifdef FXAA
        // Suavizado de orillas sobre la imagen ya dibujada (FXAA, Timothy Lottes). Se
        // comprime el brillo antes de promediar para que un punto muy claro no gane.
        vec3 tap(vec2 uv) { vec3 c = texture2D(tSrc, uv).rgb; return c / (1.0 + max(c.r, max(c.g, c.b))); }
        vec3 source() {
          const vec3 L = vec3(0.299, 0.587, 0.114);
          vec3 m = tap(vUv);
          float a = dot(tap(vUv + uPx * vec2(-1, -1)), L), b = dot(tap(vUv + uPx * vec2(1, -1)), L), c = dot(tap(vUv + uPx * vec2(-1, 1)), L), d = dot(tap(vUv + uPx * vec2(1, 1)), L), e = dot(m, L);
          float lo = min(e, min(min(a, b), min(c, d))), hi = max(e, max(max(a, b), max(c, d)));
          vec2 dir = vec2(c + d - a - b, a + c - b - d);
          dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + max((a + b + c + d) * 0.03125, 0.0078)), -8.0, 8.0) * uPx;
          vec3 p = 0.5 * (tap(vUv - dir / 6.0) + tap(vUv + dir / 6.0));
          vec3 q = p * 0.5 + 0.25 * (tap(vUv - dir * 0.5) + tap(vUv + dir * 0.5));
          float l = dot(q, L);
          p = l < lo || l > hi ? p : q;
          return p / max(1.0 - max(p.r, max(p.g, p.b)), 0.01);
        }
      #else
        vec3 source() { return texture2D(tSrc, vUv).rgb; }
      #endif
      // Curva "Neutral" de Khronos: respeta los colores y solo comprime los brillos.
      vec3 neutral(vec3 c) {
        float x = min(c.r, min(c.g, c.b));
        c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
        float p = max(c.r, max(c.g, c.b));
        if (p < 0.76) return c;
        float n = 1.0 - 0.0576 / (p + 0.24 - 0.76);
        return mix(c * n / p, vec3(n), 1.0 - 1.0 / (0.15 * (p - n) + 1.0));
      }
      void main() {
        vec3 c = source();
        #ifdef VOLUME
          // La luz volumétrica está a menor tamaño: se elige el vecino que está a la misma distancia.
          vec4 w = uInv * vec4(vUv * 2.0 - 1.0, texture2D(tDepth, vUv).x * 2.0 - 1.0, 1.0);
          float d = min(length(w.xyz / w.w), 400.0);
          vec3 v = vec3(0.0); float k = 0.0;
          for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
            vec2 o = (vec2(x, y) - 0.5) * uVolPx;
            vec4 q = texture2D(tVol, vUv + o);
            float m = 1.0 / (0.02 + abs(q.a - d) / (1.0 + d * 0.1));
            v += q.rgb * m; k += m;
          }
          v /= k;
          c += v * uAir;
        #endif
        #ifdef BLOOM
          c += texture2D(tBloom, vUv).rgb * uBloom;
        #endif
        c = neutral(c * uExp);
        c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        // Gradación: saturación, tonos de sombra y de luz, contraste y negros.
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uSat);
        c *= mix(uLow, uHigh, smoothstep(0.08, 0.82, l));
        c = clamp(c, 0.0, 1.0);
        c = mix(c, c * c * (3.0 - 2.0 * c), uCon);
        c = uLift + c * (1.0 - uLift);
        vec2 q = (vUv - 0.5) * vec2(min(uAspect, 1.0) * 0.35 + 0.65, 1.0);
        c *= 1.0 - uVig * smoothstep(0.18, 0.85, dot(q, q) * 2.0);
        #ifdef VOLUME
          if (uShow == 1.0) c = pow(v * uAir, vec3(0.4545));
        #endif
        #ifdef BLOOM
          if (uShow == 2.0) c = pow(texture2D(tBloom, vUv).rgb * uBloom, vec3(0.4545));
        #endif
        gl_FragColor = vec4(c + (ign(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
      }`, { ...(this.tier.volume ? { VOLUME: 1 } : {}), ...(this.tier.bloom ? { BLOOM: 1 } : {}), ...(this.tier.samples ? {} : { FXAA: 1 }) });
  }

  // `look`: lo que sky.js decide para esta hora (ver DAY).
  render(scene, camera, sun, look) {
    const { renderer, quad } = this;
    this.resize();
    renderer.setRenderTarget(this.main);
    renderer.render(scene, camera);
    this.calls = renderer.info.render.calls;
    this.triangles = renderer.info.render.triangles;

    const u = this.final.uniforms;
    const inv = (this._inv ??= new Matrix4()).copy(camera.matrixWorld).setPosition(0, 0, 0).multiply(camera.projectionMatrixInverse);
    u.uInv.value.copy(inv);

    const volume = this.vol && this.on.volume && look.air > 0.001 && sun.shadow.map;
    if (volume) {
      const v = this.volMat.uniforms;
      v.tDepth.value = this.main.depthTexture;
      v.tShadow.value = sun.shadow.map.depthTexture;
      v.uInv.value.copy(inv);
      v.uShadow.value.copy(sun.shadow.getMatrix(1)).multiply((this._t ??= new Matrix4()).makeTranslation(camera.position.x, camera.position.y, camera.position.z));
      v.uCol.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.intensity);
      v.uAir.value.set(0.0016, 105, 0.5, camera.position.y - look.floor);
      v.uLamp.value.set(U.uLamp.value.x - camera.position.x, U.uLamp.value.y - camera.position.y, U.uLamp.value.z - camera.position.z, U.uLamp.value.w);
      quad.draw(this.volMat, this.vol);
      this.volBlur.uniforms.tVol.value = this.vol.texture;
      this.volBlur.uniforms.uPx.value.set(1 / this.vol.width, 1 / this.vol.height);
      quad.draw(this.volBlur, this.volB);
      u.tVol.value = this.volB.texture;
      u.tDepth.value = this.main.depthTexture;
      u.uVolPx.value.copy(this.volBlur.uniforms.uPx.value);
    }
    u.uAir.value = volume ? look.air : 0;

    const L = this.levels;
    if (L.length && this.on.bloom) {
      const px = (m, t) => m.uniforms.uPx.value.set(1 / t.width, 1 / t.height);
      this.bright.uniforms.tSrc.value = this.main.texture;
      px(this.bright, this.main).multiplyScalar(this.tier.bloomStart / 2);
      quad.draw(this.bright, L[0][0]);
      for (let i = 1; i < L.length; i++) {
        this.down.uniforms.tSrc.value = L[i - 1][0].texture;
        px(this.down, L[i - 1][0]);
        quad.draw(this.down, L[i][0]);
      }
      let last = L[L.length - 1][0];
      for (let i = L.length - 2; i >= 0; i--) {
        this.up.uniforms.tSrc.value = last.texture;
        this.up.uniforms.tBase.value = L[i][0].texture;
        px(this.up, last);
        quad.draw(this.up, L[i][1]);
        last = L[i][1];
      }
      u.tBloom.value = last.texture;
      u.uBloom.value = look.bloom;
    } else u.uBloom.value = 0;

    u.tSrc.value = this.main.texture;
    u.uExp.value = look.exposure;
    u.uSat.value = look.sat;
    u.uCon.value = look.con;
    u.uLift.value.copy(look.lift);
    u.uLow.value.copy(look.low);
    u.uHigh.value.copy(look.high);
    u.uVig.value = look.vignette;
    u.uAspect.value = this.size.x / this.size.y;
    u.uPx.value.set(1 / this.size.x, 1 / this.size.y);
    quad.draw(this.final, null);
  }
}
