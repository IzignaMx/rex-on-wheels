// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Rex en movimiento: esqueleto, postura y animación.
//
// El tronco y la cola se animan de hueso en hueso. Piernas y brazos se resuelven con
// cinemática inversa, así las manos siempre van en el manubrio y los tenis en los
// pedales aunque cambie la postura. La malla (rexmodel.js) se deforma con los huesos.

import { Bone, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Euler, Group, Matrix4, Mesh, Quaternion, ShaderMaterial, Skeleton, SkinnedMesh, Vector3 } from '../vendor/three/three.js';
import { FOG_GLSL, OUT, TOLIN, lin, withEnv, ENV_GLSL } from './gfx.js';
import { lit, pbr } from './materials.js';
import { BB, BIKE_BONES, CRANK, HEADSET, JOINT, TAIL, WHEEL, bikeGeo, lensGeo, rexGeo } from './rexmodel.js';
import { clamp, damp, smoothstep } from './rng.js';

const SIDES = [['L', 1], ['R', -1]];
const BONES = [
  'hips', 'spine', 'chest', 'neck', 'head', 'jaw', ...Array.from({ length: TAIL }, (_, i) => `tail${i}`),
  ...SIDES.flatMap(([q]) => ['thigh', 'shin', 'foot', 'arm', 'fore', 'hand'].map((n) => n + q)),
];
const RED = lin(0xe52f2b);

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const _x = new Vector3();
const _z = new Vector3();
const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const ONE = new Vector3(1, 1, 1);

// Espejo de los lentes: el cielo de la hora con un tinte que va de morado a naranja.
const lensMat = () => new ShaderMaterial({
  side: DoubleSide,
  uniforms: withEnv(),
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
    ${ENV_GLSL}
    ${TOLIN}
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
      c = toLin(mix(vec3(0.13, 0.06, 0.26), c, smoothstep(m - 0.012, m + 0.012, h)));
      vec3 sky = skyEnv(r, 0.02);
      c = c * (0.42 + 0.9 * min(dot(sky, vec3(0.4)), 1.6)) + sky * (0.1 + 0.75 * pow(1.0 - max(dot(n, -d), 0.0), 4.0));
      c += vec3(1.0, 0.9, 0.7) * smoothstep(0.955, 0.99, dot(r, uSunDir)) * 9.0;
      gl_FragColor = vec4(rexFog(c, vRay), 1.0);
      ${OUT}
    }`,
});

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

// Matriz de un hueso que va de a hacia b sobre su eje Y.
function aim(out, a, b, pole, rest = 0) {
  _d.subVectors(b, a);
  const l = _d.length() || 1e-4;
  _d.divideScalar(l);
  _z.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  _x.crossVectors(_d, _z);
  out.makeBasis(_x, _d, _z);
  if (rest) out.scale(_b.set(1, l / rest, 1));
  return out.setPosition(a);
}

class Skinned {
  constructor(parent, names) {
    this.bones = names.map((name) => {
      const b = new Bone();
      b.name = name;
      b.matrixAutoUpdate = false;
      parent.add(b);
      return b;
    });
    this.at = Object.fromEntries(names.map((n, i) => [n, this.bones[i].matrix]));
    this.parent = parent;
  }

  dress(geometry, material) {
    const m = new SkinnedMesh(geometry, material);
    m.castShadow = m.receiveShadow = true;
    m.renderOrder = -6; // primero Rex: nada de lo que tapa se calcula
    m.frustumCulled = false;
    this.parent.add(m);
    this.parent.updateWorldMatrix(true, true);
    m.bind(new Skeleton(this.bones));
    return m;
  }
}

export class Rex {
  constructor(scene, { cell = 0.026 } = {}) {
    this.root = new Group(); // sigue el camino
    this.lean = new Group(); // inclinación
    this.bike = new Group();
    scene.add(this.root);
    this.root.add(this.lean);
    this.lean.add(this.bike);

    this.legs = SIDES.map(([q, s]) => ({ q, s, hip: new Vector3(), knee: new Vector3(), foot: new Vector3(), ankle: new Vector3(), pole: new Vector3(s * 0.34, 0.3, 1).normalize() }));
    this.arms = SIDES.map(([q, s]) => ({ q, s, shoulder: new Vector3(), elbow: new Vector3(), grip: new Vector3(), pole: new Vector3(s * 0.9, -0.55, -0.15).normalize() }));
    this.tailAt = Array.from({ length: TAIL + 1 }, () => new Vector3());
    this.rest = {};
    Object.assign(this, { stand: 0, tuck: 0, turn: 0, pedal: 0, sway: 0, rock: 0, air: 0, look: 0 });

    // Bici
    this.rig = new Skinned(this.bike, BIKE_BONES);
    this.rig.at.wheelF.makeTranslation(0, WHEEL, 0.6);
    this.rig.at.wheelR.makeTranslation(0, WHEEL, -0.58);
    this.rig.at.crank.makeTranslation(...BB);
    this.rig.at.bars.makeTranslation(...HEADSET);
    this.metal = this.rig.dress(bikeGeo(), pbr({ parts: true, rim: 0.12 }));

    // Rex: la postura de reposo define dónde va cada hueso dentro de la malla.
    this.body = new Skinned(this.bike, BONES);
    this.#pose({ rest: true, time: 0, v: 0, lean: 0, roar: 0 });
    const P = {};
    for (const g of this.legs) Object.assign(P, { [`thigh${g.q}`]: g.hip.toArray(), [`shin${g.q}`]: g.knee.toArray(), [`ankle${g.q}`]: g.ankle.toArray(), [`foot${g.q}`]: [g.foot.x, g.foot.y + 0.118, g.foot.z - 0.03] });
    for (const g of this.arms) Object.assign(P, { [`arm${g.q}`]: g.shoulder.toArray(), [`fore${g.q}`]: g.elbow.toArray(), [`hand${g.q}`]: g.grip.toArray() });
    this.tailAt.forEach((v, i) => { P[`tail${i}`] = v.toArray(); });
    for (const g of this.legs) this.rest[g.q] = [g.hip.distanceTo(g.knee), g.knee.distanceTo(g.ankle)];
    for (const g of this.arms) this.rest[`a${g.q}`] = [g.shoulder.distanceTo(g.elbow), g.elbow.distanceTo(g.grip)];
    this.skin = this.body.dress(rexGeo(P, BONES, cell), pbr({ surf: 'scales', tile: 1.9, parts: true, rim: 0.15, bump: 0.85, tint: 0.75, reflect: 0.9 }));

    // La mica viaja con la cabeza, y las puntas del paliacate con el cuello.
    this.lens = new Mesh(lensGeo(), lensMat());
    this.headSpace = this.#space('head');
    this.neckSpace = this.#space('neck');
    this.lens.position.set(...JOINT.head);
    this.headSpace.add(this.lens);
    this.#makeScarf();
  }

  // Grupo que sigue a un hueso conservando las coordenadas de la postura de reposo.
  #space(name) {
    const g = new Group();
    g.matrixAutoUpdate = false;
    g.userData = { bone: this.body.at[name], inv: this.body.at[name].clone().invert() };
    this.bike.add(g);
    return g;
  }

  #makeScarf() {
    const g = new BufferGeometry();
    this.scarfN = 9;
    const n = (this.scarfN + 1) * 3 * 2;
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage));
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set(RED.map((c) => c * (i % 3 === 1 ? 1 : 0.84)), i * 3);
    g.setAttribute('color', new BufferAttribute(col, 3));
    const idx = [];
    for (let e = 0; e < 2; e++) for (let i = 0; i < this.scarfN; i++) for (let j = 0; j < 2; j++) {
      const a = e * (this.scarfN + 1) * 3 + i * 3 + j;
      idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
    }
    g.setIndex(idx);
    this.scarf = new Mesh(g, lit({ side: DoubleSide }));
    this.scarf.castShadow = true;
    this.scarf.frustumCulled = false;
    this.neckSpace.add(this.scarf);
  }

  // p: { dt, time, s, v, grade, lean, steer, vlat, jumpV, air, crash, roar, idle }
  update(p) {
    const { dt } = p;
    const climb = smoothstep(0.075, 0.15, p.grade);
    const fall = smoothstep(-0.045, -0.1, p.grade) * smoothstep(8, 13, p.v);
    const k = damp(4.5, dt);
    this.stand += (Math.max(climb, p.sprint ? 0.85 : 0) * (1 - fall) - this.stand) * k;
    this.tuck += ((p.air ? 0.35 : fall) - this.tuck) * k;
    this.turn += (clamp(p.steer * 0.16 + p.lean * 0.12, -0.28, 0.28) - this.turn) * damp(9, dt);
    this.sway += (p.vlat - this.sway) * damp(5, dt);
    this.air += ((p.air ? 1 : 0) - this.air) * damp(10, dt);
    const look = p.idle ? Math.sin(p.time * 0.6) * 0.42 : clamp(-p.lean * 0.55 - this.sway * 0.05, -0.55, 0.55);
    this.look += (look * (1 - p.roar) - this.look) * damp(7, dt);

    // Las llantas ruedan con la distancia real; la cadencia cambia de "velocidad" en subida.
    const gear = 2.1 - this.stand * 0.75;
    if (!p.air && !p.crash) this.pedal += (p.v / WHEEL / gear) * dt * (1 - this.tuck * 0.96);
    this.#pose(p);

    const roll = (p.s / WHEEL) % (Math.PI * 2);
    const { bars, wheelF, wheelR, crank } = this.rig.at;
    bars.makeRotationY(-this.turn).setPosition(...HEADSET);
    wheelF.copy(bars).multiply(_m.makeTranslation(0, WHEEL - HEADSET[1], 0.6 - HEADSET[2])).multiply(_m.makeRotationX(roll));
    wheelR.makeRotationX(roll).setPosition(0, WHEEL, -0.58);
    crank.makeRotationX(this.pedal).setPosition(...BB);
    this.bike.rotation.z = this.rock;
    for (const g of [this.headSpace, this.neckSpace]) g.matrix.multiplyMatrices(g.userData.bone, g.userData.inv);
    this.#scarf(p);
  }

  // Coloca todos los huesos en espacio de la bici.
  #pose(p) {
    const { time, rest } = p;
    const B = this.body.at;
    const th = -this.pedal;
    const beat = rest ? 0 : Math.sin(th);
    const work = this.stand;
    const rp = p.roar;
    this.rock = -beat * 0.13 * work; // de pie, la bici se mece

    // Tronco: la inclinación se reparte entre cadera, espalda y pecho.
    const bend = rest ? 0 : work * 0.16 + this.tuck * 0.42 + (p.crash ? -0.12 : 0) - rp * 0.16 - this.air * 0.1;
    const side = rest ? 0 : -this.rock * 0.85 - clamp(this.sway * 0.02, -0.12, 0.12);
    const bounce = rest ? 0 : Math.abs(Math.cos(th)) * (0.012 + work * 0.03);
    const breath = rest ? 0 : Math.sin(time * (2.1 + work * 3.4)) * (0.010 + work * 0.012) + rp * 0.06;
    const put = (name, parent, rx, ry, rz, sx = 1) => {
      const o = JOINT[name];
      const q = parent ? JOINT[parent] : [0, 0, 0];
      _m.compose(_a.set(o[0] - q[0], o[1] - q[1], o[2] - q[2]), _q.setFromEuler(_e.set(rx, ry, rz)), sx === 1 ? ONE : _b.set(sx, 1, sx));
      if (parent) B[name].multiplyMatrices(B[parent], _m);
      else B[name].copy(_m);
      return B[name];
    };
    const hips = put('hips', null, bend * 0.42, beat * 0.07, side * 0.5 + beat * 0.035);
    if (!rest) {
      const e = hips.elements;
      e[12] += beat * 0.03 * work;
      e[13] += work * 0.13 + bounce - this.tuck * 0.03;
      e[14] += work * 0.17 - this.tuck * 0.05;
    }
    put('spine', 'hips', bend * 0.3, -beat * 0.05, side * 0.25 - beat * 0.02);
    put('chest', 'spine', bend * 0.28, -beat * 0.05, side * 0.25 - beat * 0.02, 1 + breath);
    const nod = rest ? 0 : -bend * 0.8 + Math.sin(th * 2) * 0.03 - rp * 0.5 - this.tuck * 0.04 + work * 0.05;
    const yaw = rest ? 0 : this.look;
    put('neck', 'chest', nod * 0.4, yaw * 0.4, -side * 0.3, 1 / (1 + breath));
    put('head', 'neck', nod * 0.6, yaw * 0.6, rest ? 0 : Math.sin(time * 1.3) * 0.04 + this.rock * 0.5);
    const pant = work * (0.16 + 0.1 * Math.sin(time * 11));
    put('jaw', 'head', rest ? 0 : 0.045 + rp * 0.66 + pant + Math.max(0, Math.sin(time * 0.9)) * 0.05 + (p.crash ? 0.34 : 0), 0, 0);

    // Piernas. En reposo los dos pies quedan a media vuelta, para esculpir parejo.
    for (const g of this.legs) {
      const a = th + (g.s > 0 ? Math.PI : 0);
      const arm = rest ? 0 : CRANK;
      g.foot.set(g.s * 0.175, BB[1] - arm * Math.sin(a), -arm * Math.cos(a));
      g.hip.set(g.s * 0.2, 0.02, 0.06).applyMatrix4(hips);
      const tip = rest ? 0 : clamp((-0.28 + 0.3 * Math.sin(a + 0.6) * (1 - this.tuck)) * -0.6, -0.4, 0.4);
      B[`foot${g.q}`].makeRotationX(tip).setPosition(g.foot.x, g.foot.y + 0.118, g.foot.z - 0.03);
      g.ankle.set(g.foot.x, g.foot.y + 0.235, g.foot.z - 0.065);
      joint(g.knee, g.hip, g.ankle, 0.5, 0.47, g.pole);
      const r = this.rest[g.q] ?? [0, 0];
      aim(B[`thigh${g.q}`], g.hip, g.knee, g.pole, r[0]);
      aim(B[`shin${g.q}`], g.knee, g.ankle, g.pole, r[1]);
    }

    // Brazos
    const c = Math.cos(-this.turn), n = Math.sin(-this.turn);
    for (const g of this.arms) {
      const x = g.s * 0.243, z = 0.325 - HEADSET[2];
      g.grip.set(x * c + z * n, 1.545, HEADSET[2] - x * n + z * c);
      g.shoulder.set(g.s * 0.235, 0.05, 0.215).applyMatrix4(B.chest);
      const reach = g.shoulder.distanceTo(g.grip);
      const l = Math.max(0.135, reach * 0.56);
      joint(g.elbow, g.shoulder, g.grip, l, l, g.pole);
      const r = this.rest[`a${g.q}`] ?? [0, 0];
      aim(B[`arm${g.q}`], g.shoulder, g.elbow, g.pole, r[0]);
      aim(B[`fore${g.q}`], g.elbow, g.grip, g.pole, r[1]);
      B[`hand${g.q}`].makeRotationY(-this.turn).setPosition(g.grip);
    }

    // Cola: cada hueso copia al anterior con un poco de retraso.
    const lift = rest ? 0 : clamp((p.jumpV ?? 0) * 0.02, -0.16, 0.16);
    const speed = 2.4 + p.v * 0.14;
    let tw = 0, pitch = 0.13 + (rest ? 0 : this.tuck * -0.36 + this.stand * -0.1);
    _c.set(0, 0.05, -0.16);
    for (let i = 0; i <= TAIL; i++) {
      const t = i / TAIL;
      this.tailAt[i].copy(_c);
      if (!rest) tw += Math.sin(time * speed - i * 0.62) * 0.08 * (0.4 + t) + clamp(this.sway * 0.016 + p.lean * 0.05, -0.1, 0.1);
      pitch += (i < 4 ? -0.07 : 0.06) + lift * t - (rest ? 0 : Math.sin(time * speed * 2 - i * 0.5) * 0.012);
      const step = i === 0 ? 0.2 : 0.168;
      _c.x += Math.sin(tw) * Math.cos(pitch) * step;
      _c.y += Math.sin(pitch) * step;
      _c.z -= Math.cos(tw) * Math.cos(pitch) * step;
    }
    for (const v of this.tailAt) v.applyMatrix4(hips);
    for (let i = 0; i < TAIL; i++) aim(B[`tail${i}`], this.tailAt[i], this.tailAt[i + 1], UPISH);
  }

  #scarf(p) {
    const { time } = p;
    const g = this.scarf.geometry;
    const P = g.attributes.position;
    const Nn = g.attributes.normal;
    const wind = clamp(p.v / 13, 0.08, 1.25);
    const N = this.scarfN;
    let k = 0;
    for (const e of [1, -1]) {
      let x = e * 0.025, y = 1.925, z = -0.2;
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const w = 0.026 + 0.062 * Math.sin(t * 2.5);
        const flap = Math.sin(time * (9 + wind * 5) - i * 0.78 + e) * wind;
        const drop = (1.15 - wind) * 0.95;
        const l = 0.068;
        for (let j = 0; j < 3; j++) {
          const u = j - 1;
          P.setXYZ(k, x + u * w * 0.55, y - u * w * 0.8 + (u === 0 ? 0.012 : 0), z);
          Nn.setXYZ(k, 0.82, 0.55 + flap * 0.3, 0.15);
          k++;
        }
        y += (-drop + flap * 0.42) * l;
        z -= Math.max(0.16, 1 - drop * 0.6) * l;
        x += (e * 0.16 + Math.cos(time * 7 - i * 0.62 + e) * 0.32 * wind - this.sway * 0.05) * l;
      }
    }
    P.needsUpdate = Nn.needsUpdate = true;
  }
}

const UPISH = new Vector3(0, 1, 0.25);
