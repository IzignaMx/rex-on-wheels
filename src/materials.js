// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Materiales del juego. Parten de los de Three.js y se les agrega lo común: niebla,
// mundo curvo, sombras en cascada, faro de la bici y texturas de superficie.
//
//   lit()     mate y barato: follaje, tela, porra
//   pbr()     físico: roca, madera, metal, piel, piedra
//   ground()  terreno: pasto, roca, tierra y nieve mezclados por pixel
//   road()    camino: terracería o empedrado con huellas y zonas húmedas

import { MeshLambertMaterial, MeshStandardMaterial } from '../vendor/three/three.js';
import { ENV_GLSL, FOG_GLSL, U, WRAP, withEnv } from './gfx.js';
import { SHADOW_GLSL } from './sun.js';
import { SURF } from './surfaces.js';

// Con qué se compilan los shaders. Lo fija main.js al arrancar, según el nivel.
export const DETAIL = { soft: true }; // orilla suave en las sombras

const SURF_GLSL = /* glsl */ `
uniform highp sampler2DArray uSurf;
uniform vec3 uWrap;
// Marco tangente a partir de derivadas: no hace falta guardar tangentes en la malla.
vec3 relief(vec3 n, vec3 p, vec2 uv, vec2 s) {
  vec3 q0 = dFdx(p), q1 = dFdy(p);
  vec2 a = dFdx(uv), b = dFdy(uv);
  vec3 x = cross(q1, n), y = cross(n, q0);
  vec3 t = x * a.x + y * b.x, u = x * a.y + y * b.y;
  float k = inversesqrt(max(max(dot(t, t), dot(u, u)), 1e-20));
  return (t * s.x + u * s.y) * k;
}
`;

const LAMP_PARS = /* glsl */ `
uniform vec4 uLamp;
uniform vec4 uLampDir;
uniform float uNight;
vec3 lampLight(vec3 n) {
  vec3 l = vRay + cameraPosition - uLamp.xyz;
  float d = length(l);
  l /= d;
  float cone = smoothstep(uLampDir.w, mix(uLampDir.w, 1.0, 0.75), dot(l, uLampDir.xyz));
  float wrap = saturate(dot(n, -(viewMatrix * vec4(l, 0.0)).xyz) * 0.8 + 0.2);
  return vec3(1.0, 0.82, 0.55) * uLamp.w * cone * wrap * 26.0 / (6.0 + d * d * 0.16);
}
`;

// Modelo físico para celular (Karis, "Optimizing PBR for Mobile", SIGGRAPH 2015):
// GGX con aproximaciones en lugar de consultar tablas. Se ve igual y cuesta la mitad.
const LEAN = /* glsl */ `#include <lights_physical_pars_fragment>
#undef RE_Direct
#undef RE_IndirectDiffuse
#undef RE_IndirectSpecular
#define RE_Direct leanDirect
#define RE_IndirectDiffuse leanDiffuse
#define RE_IndirectSpecular leanSpecular
void leanDirect(const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 c, const in PhysicalMaterial m, inout ReflectedLight o) {
  vec3 e = saturate(dot(n, l.direction)) * l.color * RECIPROCAL_PI;
  vec3 h = normalize(l.direction + v);
  float nh = saturate(dot(n, h)), lh = saturate(dot(l.direction, h)), a = m.roughness * m.roughness;
  float d = nh * nh * (a * a - 1.0) + 1.00001;
  o.directSpecular += e * m.specularColorBlended * min(a * a / (d * d * max(0.1, lh * lh) * (a * 4.0 + 2.0)), 400.0);
  o.directDiffuse += e * m.diffuseContribution;
}
void leanDiffuse(const in vec3 e, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 c, const in PhysicalMaterial m, inout ReflectedLight o) {
  o.indirectDiffuse += e * RECIPROCAL_PI * m.diffuseContribution;
}
void leanSpecular(const in vec3 env, const in vec3 e, const in vec3 cc, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 c, const in PhysicalMaterial m, inout ReflectedLight o) {
  vec4 q = m.roughness * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float k = min(q.x * q.x, exp2(-9.28 * saturate(dot(n, v)))) * q.x + q.y;
  o.indirectSpecular += env * (m.specularColorBlended * (q.z - 1.04 * k) + q.w + 1.04 * k);
}`;

const LAMP = 'if (uLamp.w > 0.002) reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * lampLight(normal);';

const need = (text, mark) => {
  if (!text.includes(mark)) throw new Error(`Cambió un shader de Three.js: falta ${mark}`);
};
const swap = (text, mark, code) => {
  need(text, mark);
  return text.replace(mark, code);
};

// Lo que comparten todos los materiales.
function weave(sh, { sway = 0, bounce = 0, snow = false, rim = 0, soft = false, glow = false, day = 0.16, night = 0, leaf = 0 }) {
  Object.assign(sh.uniforms, withEnv(), { uRim: U.uRim, uWind: U.uWind, uNight: U.uNight, uLamp: U.uLamp, uLampDir: U.uLampDir, uSurf: U.uSurf, uWrap: U.uWrap });
  let vs = swap(sh.vertexShader, '#include <fog_pars_vertex>', 'varying vec3 vRay;\nuniform float uTime;\nuniform float uWind;');
  vs = swap(vs, '#include <fog_vertex>', 'vRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;');
  if (sway || bounce) vs = `attribute float aux;\n${vs}`;
  // Más allá de 215 m todo se curva hacia abajo, como si el mundo fuera redondo:
  // el límite de lo construido queda detrás del horizonte.
  vs = swap(vs, '#include <project_vertex>', /* glsl */ `#include <project_vertex>
    {
      float far = smoothstep(215.0, 325.0, length(mvPosition.xyz));
      mvPosition.xyz -= viewMatrix[1].xyz * far * far * 110.0;
      gl_Position = projectionMatrix * mvPosition;
    }`);
  // En las copias, el color de instancia solo tiñe lo que es gris neutro
  // (follaje, pétalos). Troncos y detalles conservan su color.
  let color = /* glsl */ `
    #if defined( USE_INSTANCING_COLOR ) && defined( USE_COLOR )
      float neutral = step(abs(color.r - color.g) + abs(color.g - color.b), 0.004);
      vColor = vec4(color.rgb * mix(vec3(1.0), instanceColor.rgb, neutral), 1.0);
    #else
      #include <color_vertex>
    #endif`;
  if (snow) {
    vs = `attribute float iSnow;\n${vs}`;
    color += '\nvColor.rgb = mix(vColor.rgb, vec3(0.68, 0.75, 0.86), iSnow * smoothstep(0.02, 0.5, normal.y));';
  }
  vs = swap(vs, '#include <color_vertex>', color);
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
        transformed.y += aux * abs(sin(p + 0.7)) * 0.3;
      }`);
  }
  let fs = swap(sh.fragmentShader, '#include <fog_pars_fragment>', `${FOG_GLSL}\nuniform vec3 uRim;${LAMP_PARS}`);
  fs = swap(fs, '#include <shadowmap_pars_fragment>', `${DETAIL.soft ? '#define SOFT_SHADOWS\n' : ''}${SHADOW_GLSL}`);
  fs = fs.replace('#include <lights_physical_pars_fragment>', LEAN);
  fs = swap(fs, '#include <lights_fragment_end>', `#include <lights_fragment_end>\n${LAMP}`);
  // Hojas dibujadas sobre las copas: una sola muestra, en el plano que mejor le queda.
  if (leaf) {
    vs = `varying vec3 vO;\nvarying vec3 vN3;\n${vs}`.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
      vO = position * length(instanceMatrix[1].xyz) + fract(instanceMatrix[3].xyz * 0.37) * 3.0;
      vN3 = normal;`);
    fs = `precision highp sampler2DArray;\n${swap(fs, '#include <color_fragment>', /* glsl */ `#include <color_fragment>
      vec3 an = abs(vN3), gx = dFdx(vO), gy = dFdy(vO);
      bool flatUp = an.y > max(an.x, an.z), sideX = an.x > an.z;
      vec2 lu = flatUp ? vO.xz : sideX ? vO.zy : vO.xy;
      vec2 la = flatUp ? gx.xz : sideX ? gx.zy : gx.xy, lb = flatUp ? gy.xz : sideX ? gy.zy : gy.xy;
      vec4 lf = textureGrad(uSurf, vec3(lu * ${leaf.toFixed(3)}, ${SURF.leaf}.0), la * ${leaf.toFixed(3)}, lb * ${leaf.toFixed(3)});
      float lt = lf.b * 1.613;
      diffuseColor.rgb *= 0.38 + 0.34 * lt + 0.48 * lt * lt;`)}`;
    fs = swap(fs, '#include <normal_fragment_maps>', /* glsl */ `{
      vec3 p = -vViewPosition;
      vec3 q0 = dFdx(p), q1 = dFdy(p), x = cross(q1, normal), y = cross(normal, q0);
      vec3 t = x * la.x + y * lb.x, u = x * la.y + y * lb.y;
      vec2 s = lf.xy * 2.0 - 1.0;
      normal = normalize(normal + (t * s.x + u * s.y) * inversesqrt(max(max(dot(t, t), dot(u, u)), 1e-20)) * 0.6);
    }`);
    fs = fs.replace(FOG_GLSL, `${FOG_GLSL}\nuniform highp sampler2DArray uSurf;\nvarying vec3 vO;\nvarying vec3 vN3;`);
  }
  // El follaje delgado deja pasar algo de sol: se enciende a contraluz.
  if (soft) fs = swap(fs, '#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  const edge = rim ? `outgoingLight += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6) * ${rim.toFixed(2)};` : '';
  const shine = glow ? `outgoingLight += vColor.rgb * vGlow * mix(${day.toFixed(2)}, 1.0, uNight);` : night ? `outgoingLight += vColor.rgb * uNight * ${night.toFixed(2)};` : '';
  fs = swap(fs, '#include <opaque_fragment>', `${edge}\n${shine}\n#include <opaque_fragment>\ngl_FragColor.rgb = rexFog(gl_FragColor.rgb, vRay);`);
  sh.fragmentShader = swap(fs, '#include <fog_fragment>', '');
  sh.vertexShader = vs;
}

// Mate con color por vértice.
//   sway   se mece con el viento (usa el atributo aux como peso)
//   bounce brinca (porra)
//   snow   nieve por instancia en las caras que miran arriba (atributo iSnow)
//   rim    contraluz para que resalte
//   soft   ilumina las dos caras igual (hojas delgadas)
//   night  brilla solo al oscurecer (hongos)
//   leaf   dibuja hojas encima; el valor son repeticiones por metro
export function lit({ sway = 0, bounce = 0, snow = false, rim = 0, soft = false, night = 0, leaf = 0, ...params } = {}) {
  const mat = new MeshLambertMaterial({ vertexColors: true, ...params });
  const o = { sway, bounce, snow, rim, soft, night, leaf };
  mat.customProgramCacheKey = () => `lit|${Object.values(o)}|${DETAIL.soft}`;
  mat.onBeforeCompile = (sh) => weave(sh, o);
  return mat;
}

// Reflejo del cielo en materiales físicos. Sigue la hora del día sin texturas extra.
const MIRROR = /* glsl */ `#include <lights_fragment_maps>
  {
    vec3 r = reflect(-geometryViewDir, geometryNormal);
    r = normalize(mix(r, geometryNormal, material.roughness * material.roughness));
    radiance += skyEnv((vec4(r, 0.0) * viewMatrix).xyz, material.roughness) * REFLECT;
  }`;

// Físico con color por vértice.
//   surf    capa de textura: 'rock', 'wood', 'bark', 'scales'...
//   map     'tri' proyecta en los tres ejes del objeto, 'uv' usa las coordenadas de la malla
//   tile    repeticiones por metro ('tri') o por unidad de uv
//   axis    eje a lo largo del cual corre la veta ('x', 'y' o 'z')
//   bump    fuerza del relieve     tint  cuánto cambia el tono
//   parts   la malla trae rugosidad, metal, brillo propio y piel por vértice (atributo mat)
//   day     qué tanto de ese brillo propio se conserva de día
export function pbr({ surf = null, map = 'tri', tile = 1, axis = 'x', bump = 1, tint = 1, parts = false, sway = 0, snow = false, rim = 0, reflect = 1, day = 0.16, ...params } = {}) {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, ...params });
  const o = { sway, snow, rim, glow: parts, day };
  const key = `pbr|${surf}|${map}|${tile}|${axis}|${bump}|${tint}|${parts}|${Object.values(o)}|${reflect}|${DETAIL.soft}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (sh) => {
    weave(sh, o);
    let vs = sh.vertexShader;
    let fs = swap(sh.fragmentShader, '#include <lights_fragment_maps>', MIRROR.replace('REFLECT', reflect.toFixed(2)));
    let pars = ENV_GLSL;
    if (parts) {
      vs = `attribute vec4 mat;\nvarying vec3 vMat;\nvarying float vGlow;\n${vs}`;
      vs = vs.replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = vec3(mat.xy, mat.w);\nvGlow = mat.z * 8.0;');
      pars += '\nvarying vec3 vMat;\nvarying float vGlow;';
      fs = swap(fs, '#include <roughnessmap_fragment>', 'float roughnessFactor = vMat.x;');
      fs = swap(fs, '#include <metalnessmap_fragment>', 'float metalnessFactor = vMat.y;');
    }
    if (surf) {
      pars += `\n${SURF_GLSL}`;
      const layer = `${SURF[surf]}.0`;
      const amount = parts ? ' * vMat.z' : '';
      if (map === 'uv') {
        vs = `varying vec2 vTx;\n${vs}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTx = uv;');
        pars += '\nvarying vec2 vTx;';
        fs = swap(fs, '#include <color_fragment>', `#include <color_fragment>\nvec4 sf = texture(uSurf, vec3(vTx * ${tile.toFixed(3)}, ${layer}));`);
        fs = swap(fs, '#include <normal_fragment_maps>', `normal = normalize(normal + relief(normal, -vViewPosition, vTx, (sf.xy * 2.0 - 1.0) * ${bump.toFixed(2)}));`);
      } else {
        // La veta corre sobre la primera coordenada de cada proyección.
        const turn = { x: 'p', y: 'p.yzx', z: 'p.zxy' }[axis];
        vs = `varying vec3 vO;\nvarying vec3 vN3;\n${vs}`.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
          {
            vec3 p = position, q = normal;
            #ifdef USE_INSTANCING
              vec3 k = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
              p = p * k + fract(instanceMatrix[3].xyz * 0.37) * 3.0;
            #endif
            vO = ${turn} * ${tile.toFixed(3)};
            p = q;
            vN3 = ${turn};
          }`);
        pars += '\nvarying vec3 vO;\nvarying vec3 vN3;';
        fs = swap(fs, '#include <color_fragment>', /* glsl */ `#include <color_fragment>
          vec3 tw = pow(abs(normalize(vN3)), vec3(5.0));
          tw /= tw.x + tw.y + tw.z;
          vec4 sx = texture(uSurf, vec3(vO.yz, ${layer})), sy = texture(uSurf, vec3(vO.xz, ${layer})), sz = texture(uSurf, vec3(vO.xy, ${layer}));
          vec4 sf = sx * tw.x + sy * tw.y + sz * tw.z;`);
        fs = swap(fs, '#include <normal_fragment_maps>', /* glsl */ `{
          vec3 b = relief(normal, -vViewPosition, vO.yz, (sx.xy * 2.0 - 1.0) * tw.x) + relief(normal, -vViewPosition, vO.xz, (sy.xy * 2.0 - 1.0) * tw.y)
                 + relief(normal, -vViewPosition, vO.xy, (sz.xy * 2.0 - 1.0) * tw.z);
          normal = normalize(normal + b * ${bump.toFixed(2)}${amount});
        }`);
      }
      const tone = `diffuseColor.rgb *= mix(1.0, sf.b * 1.613, ${tint.toFixed(2)}${amount});`;
      fs = parts
        ? fs.replace('float roughnessFactor = vMat.x;', `${tone}\nfloat roughnessFactor = clamp(vMat.x * mix(1.0, sf.a * 1.45, vMat.z), 0.05, 1.0);`)
        : swap(fs, '#include <roughnessmap_fragment>', `${tone}\nfloat roughnessFactor = clamp(roughness * sf.a * 1.12, 0.05, 1.0);`);
    }
    sh.vertexShader = vs;
    sh.fragmentShader = `${pars.includes('highp sampler2DArray') ? 'precision highp sampler2DArray;\n' : ''}${fs.replace(FOG_GLSL, `${FOG_GLSL}\n${pars}`)}`;
  };
  return mat;
}

// ---------------------------------------------------------------------------

// Terreno. Cada vértice trae dos colores y cuánto pesa el segundo:
//   color   pasto, hojarasca          colB  roca, tierra o arena (w = peso)
//   kind    x: tierra (0 es roca)   y: nieve   z: humedad
// El paso de uno a otro lo decide la altura de cada textura, no una mancha difusa.
export function ground() {
  const mat = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  mat.customProgramCacheKey = () => `ground|${DETAIL.soft}`;
  mat.onBeforeCompile = (sh) => {
    weave(sh, {});
    sh.vertexShader = `attribute vec3 colA;\nattribute vec4 colB;\nattribute vec3 kind;\nvarying vec3 vA;\nvarying vec4 vB;\nvarying vec3 vK;\nvarying vec3 vW;\n${sh.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvA = colA;\nvB = colB;\nvK = kind;\nvW = normal;');
    let fs = swap(sh.fragmentShader, '#include <lights_fragment_maps>', MIRROR.replace('REFLECT', '0.8'));
    fs = swap(fs, '#include <color_fragment>', /* glsl */ `
      vec3 wn = normalize(vW);
      vec3 gp = vRay + uWrap;
      vec3 gx = dFdx(vRay), gy = dFdy(vRay);
      const float K = 1.0 / ${WRAP}.0;
      vec4 sa = texture(uSurf, vec3(gp.xz * (14.0 * K), ${SURF.soil}.0));
      float wide = textureLod(uSurf, vec3(gp.zx * (3.0 * K) + 0.3, ${SURF.soil}.0), 4.0).b * 1.613; // muy borrosa: solo manchas grandes
      vec3 dn = vec3(sa.x * 2.0 - 1.0, 0.0, sa.y * 2.0 - 1.0) * 0.8;
      vec3 base = vA * vA;
      float ta = sa.b * 1.613;
      float rough = sa.a;
      diffuseColor.rgb = base * (0.34 + 0.66 * ta) * (0.62 + 0.42 * wide);
      if (vB.w > 0.004) {
        vec4 sb;
        vec3 bn;
        if (vK.x > 0.5) {
          sb = textureGrad(uSurf, vec3(gp.xz * (16.0 * K), ${SURF.dirt}.0), gx.xz * (16.0 * K), gy.xz * (16.0 * K));
          bn = vec3(sb.x * 2.0 - 1.0, 0.0, sb.y * 2.0 - 1.0);
        } else {
          // Roca: dos proyecciones de lado, para que las vetas no se estiren.
          float q = smoothstep(-0.22, 0.22, abs(wn.x) - abs(wn.z));
          vec4 rx = textureGrad(uSurf, vec3(gp.zy * (9.0 * K), ${SURF.rock}.0), gx.zy * (9.0 * K), gy.zy * (9.0 * K));
          vec4 rz = textureGrad(uSurf, vec3(gp.xy * (9.0 * K) + 0.4, ${SURF.rock}.0), gx.xy * (9.0 * K), gy.xy * (9.0 * K));
          sb = mix(rz, rx, q);
          bn = mix(vec3(rz.x * 2.0 - 1.0, rz.y * 2.0 - 1.0, 0.0), vec3(0.0, rx.y * 2.0 - 1.0, rx.x * 2.0 - 1.0), q) * 1.5;
        }
        float w = smoothstep(0.34, 0.66, vB.w + (sb.b * 1.613 - ta) * 0.34 * (1.0 - abs(vB.w * 2.0 - 1.0)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vB.rgb * vB.rgb * (0.14 + 0.9 * sb.b * 1.613), w);
        dn = mix(dn, bn, w);
        rough = mix(rough, sb.a, w);
      }
      // La nieve rellena primero los huecos.
      float sn = smoothstep(0.36, 0.64, vK.y + (0.62 - ta * 0.62) * 0.55 * step(0.01, vK.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.73, 0.84) * (0.78 + 0.14 * wide + 0.1 * ta), sn);
      dn *= 1.0 - sn * 0.5;
      rough = mix(rough, 0.62, sn);
      diffuseColor.rgb *= 1.0 - vK.z * 0.42;
      rough = mix(rough, 0.3, vK.z);`);
    fs = swap(fs, '#include <roughnessmap_fragment>', 'float roughnessFactor = rough;');
    fs = swap(fs, '#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(normalize(wn + dn), 0.0)).xyz);');
    sh.fragmentShader = `precision highp sampler2DArray;\n${fs.replace(FOG_GLSL, `${FOG_GLSL}\n${ENV_GLSL}\n${SURF_GLSL}\nvarying vec3 vA;\nvarying vec4 vB;\nvarying vec3 vK;\nvarying vec3 vW;`)}`;
  };
  return mat;
}

// Camino. uv en metros: x a lo ancho (desde el centro), y a lo largo.
//   wet  humedad por vértice: oscurece y pule la tierra
// `solid`: la parte de en medio, sin transparencia. Se dibuja antes que el terreno y
// así no se paga dos veces lo que el camino tapa, que es media pantalla.
export function road(kind, solid = false) {
  const cobble = kind === 'cobble';
  const mat = new MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 0, transparent: !solid, depthWrite: solid,
    polygonOffset: true, polygonOffsetFactor: cobble ? -4 : -2, polygonOffsetUnits: cobble ? -4 : -2,
  });
  mat.customProgramCacheKey = () => `road|${kind}|${DETAIL.soft}`;
  mat.onBeforeCompile = (sh) => {
    weave(sh, {});
    sh.vertexShader = `attribute float wet;\nvarying vec3 vTx;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTx = vec3(uv, wet);');
    let fs = swap(sh.fragmentShader, '#include <lights_fragment_maps>', MIRROR.replace('REFLECT', '1.0'));
    fs = swap(fs, '#include <color_fragment>', /* glsl */ `#include <color_fragment>
      vec4 sf = texture(uSurf, vec3(vTx.xy / ${cobble ? '3.0' : '4.0'}, ${cobble ? SURF.cobble : SURF.dirt}.0));
      float wide = clamp((textureLod(uSurf, vec3(vTx.yx / 12.0 + 0.2, ${SURF.dirt}.0), 4.5).b * 1.613 - 0.86) * 2.4 + 0.86, 0.5, 1.25);
      vec2 dn = sf.xy * 2.0 - 1.0;
      float tone = sf.b * 1.613;
      float rough = sf.a;
      ${cobble ? 'dn *= 1.35;\ndiffuseColor.rgb *= (0.16 + 0.92 * tone) * (0.72 + 0.3 * wide);' : /* glsl */ `
      // Dos huellas compactadas, con dibujo de llanta.
      float lane = abs(abs(vTx.x + 0.22 * sin(vTx.y * 0.2617994)) - 1.28);
      float rut = smoothstep(0.62, 0.16, lane + (tone - 1.0) * 0.35);
      float tread = sin(vTx.y * 52.35988 + abs(fract(vTx.x * 3.6) - 0.5) * 9.0) * smoothstep(0.05, 0.02, max(fwidth(vTx.y), fwidth(vTx.x)));
      dn = dn * mix(1.0, 0.45, rut) + vec2(0.0, tread * 0.16 * rut * smoothstep(0.34, 0.1, lane));
      tone = mix(tone, 0.95 + tone * 0.12, rut * 0.7);
      rough = mix(rough, 0.8, rut);
      diffuseColor.rgb *= (0.3 + 0.72 * tone) * (0.66 + 0.38 * wide);`}
      float damp = smoothstep(0.5, 0.82, vTx.z + (1.0 - wide) * 0.4 + (1.0 - tone) * 0.16);
      diffuseColor.rgb *= 1.0 - 0.45 * damp;
      rough = mix(rough, ${cobble ? '0.22' : '0.46'}, damp);
      dn *= 1.0 - 0.45 * damp;`);
    fs = swap(fs, '#include <roughnessmap_fragment>', 'float roughnessFactor = rough;');
    fs = swap(fs, '#include <normal_fragment_maps>', 'normal = normalize(normal + relief(normal, -vViewPosition, vTx.xy, dn));');
    sh.fragmentShader = `precision highp sampler2DArray;\n${fs.replace(FOG_GLSL, `${FOG_GLSL}\n${ENV_GLSL}\n${SURF_GLSL}\nvarying vec3 vTx;`)}`;
  };
  return mat;
}
