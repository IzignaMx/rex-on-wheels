// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Efectos: polvo, confeti, motas del ambiente, líneas de velocidad, faro y rugido.

import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, InstancedMesh, LineSegments, Matrix4, Mesh, PlaneGeometry,
  Points, Quaternion, RingGeometry, ShaderMaterial, Vector3, MeshBasicMaterial,
} from '../vendor/three/three.js';
import { Geo, OUT, U, raw } from './gfx.js';
import { lit, pbr } from './materials.js';
import { SKIP } from './water.js';
import { clamp, damp, lerp, makeRng, smoothstep } from './rng.js';

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _a = new Vector3();
const _c = new Color();
const rnd = Math.random;
const WHITE = new Color(1, 1, 1);

class Bits {
  constructor(scene, geometry, material, n) {
    this.mesh = new InstancedMesh(geometry, material, n);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, _c.set(0xffffff));
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.list = Array.from({ length: n }, () => ({ life: 0, p: new Vector3(), v: new Vector3(), spin: new Vector3(), size: 1, span: 1, drag: 1, fall: 0, grow: 0 }));
    this.head = 0;
    this.live = false;
    scene.add(this.mesh);
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, _m);
  }

  emit(o) {
    const i = this.head;
    this.head = (this.head + 1) % this.list.length;
    const b = this.list[i];
    Object.assign(b, { life: 1, size: o.size, span: o.span, drag: o.drag ?? 2, fall: o.fall ?? 0, grow: o.grow ?? 0 });
    b.p.set(o.x, o.y, o.z);
    b.v.set(o.vx, o.vy, o.vz);
    b.spin.set(rnd() * 6, rnd() * 6, rnd() * 6);
    this.mesh.setColorAt(i, o.color);
    this.mesh.instanceColor.needsUpdate = true;
    this.live = true;
  }

  update(dt) {
    if (!this.live) return;
    let any = false;
    this.list.forEach((b, i) => {
      if (b.life <= 0) return;
      any = true;
      b.life -= dt / b.span;
      b.v.multiplyScalar(Math.max(0, 1 - b.drag * dt));
      b.v.y -= b.fall * dt;
      b.p.addScaledVector(b.v, dt);
      const l = Math.max(0, b.life);
      const k = b.grow ? b.size * (1 + (1 - l) * b.grow) * smoothstep(0, 0.35, l) : b.size * smoothstep(0, 0.2, l);
      _q.setFromAxisAngle(_a.copy(b.spin).normalize(), (1 - l) * b.spin.length());
      this.mesh.setMatrixAt(i, _m.compose(_p.copy(b.p), _q, _s.setScalar(k)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.live = any;
    this.mesh.visible = any;
  }
}

const MOTES = {
  pollen: { color: 0xfff0b8, size: 0.055, fall: 0.12, sway: 0.7, glow: 0 },
  leaf: { color: 0xf2922f, size: 0.12, fall: 0.75, sway: 1.7, glow: 0 },
  snow: { color: 0xffffff, size: 0.075, fall: 1.7, sway: 0.8, glow: 0 },
  firefly: { color: 0xd9ff7a, size: 0.09, fall: -0.05, sway: 1.1, glow: 1 },
};

export class Fx {
  constructor(scene, { motes = 260 } = {}) {
    const puff = new Geo(makeRng(3));
    puff.blob(0, 0, 0, 0.13, 0.12, 0.13, [1, 1, 1], { rough: 0.1 });
    this.puffs = new Bits(scene, puff.build(), lit({ transparent: true, opacity: 0.5, depthWrite: false, emissive: 0x2a2018 }), 90);
    this.puffs.mesh.renderOrder = 6;
    const chip = new PlaneGeometry(0.16, 0.1);
    chip.setAttribute('color', new BufferAttribute(new Float32Array(12).fill(1), 3));
    this.chips = new Bits(scene, chip, lit({ side: DoubleSide }), 130);
    this.dustClock = 0;
    const drop = new Geo(makeRng(5));
    drop.jitter = 0;
    drop.blob(0, 0, 0, 0.05, 0.05, 0.05, [1, 1, 1]);
    this.drops = new Bits(scene, drop.build({ crease: 80 }), pbr({ roughness: 0.08, rim: 0.5 }), 110);

    // Motas: viven en una caja que sigue a la cámara; todo se calcula en la GPU.
    const g = new BufferGeometry();
    const r = new Float32Array(motes * 4).map(() => rnd());
    g.setAttribute('position', new BufferAttribute(new Float32Array(motes * 3), 3));
    g.setAttribute('r', new BufferAttribute(r, 4));
    this.moteU = { uCenter: { value: new Vector3() }, uTime: U.uTime, uColor: { value: raw(0xffffff) }, uSize: { value: 0.05 }, uFall: { value: 0.1 }, uSway: { value: 1 }, uA: { value: 0 }, uGlow: { value: 0 }, uH: { value: 800 } };
    this.motes = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.moteU,
      vertexShader: /* glsl */ `
        attribute vec4 r; uniform vec3 uCenter; uniform float uTime, uSize, uFall, uSway, uH, uGlow; varying float vA;
        void main() {
          vec3 box = vec3(46.0, 17.0, 46.0);
          vec3 p = r.xyz * box;
          p.y -= uTime * uFall * (0.6 + r.w * 0.8);
          p.x += sin(uTime * (0.5 + r.w) + r.z * 40.0) * uSway + uTime * 0.35;
          p.z += cos(uTime * (0.4 + r.x * 0.6) + r.y * 40.0) * uSway;
          p = mod(p - uCenter, box) - box * 0.5 + uCenter;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float d = -mv.z;
          vA = smoothstep(2.5, 6.0, d) * smoothstep(23.0, 14.0, d) * mix(1.0, 0.5 + 0.5 * sin(uTime * (1.5 + r.w * 3.0) + r.x * 60.0), uGlow);
          gl_PointSize = clamp(uSize * (0.6 + r.w * 0.8) * uH / d, 1.0, uH * 0.013);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uA, uGlow; varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = mix(smoothstep(1.0, 0.72, d), pow(max(0.0, 1.0 - d), 1.6) * 1.4, uGlow);
          gl_FragColor = vec4(uColor * mix(1.0, 7.0, uGlow), a * vA * uA);
          ${OUT}
        }`,
    }));
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 9;
    this.motes.layers.set(SKIP);
    scene.add(this.motes);
    this.moteKind = 'pollen';

    // Líneas de velocidad, en espacio de cámara.
    const N = 64;
    const ends = new Float32Array(N * 2);
    const lr = new Float32Array(N * 2 * 3);
    for (let i = 0; i < N; i++) {
      const f = rnd() * 6.283, q = [Math.cos(f), Math.sin(f), rnd()];
      const rad = 2.6 + rnd() * 3.6;
      for (const e of [0, 1]) {
        ends[i * 2 + e] = e;
        lr.set([q[0] * rad, q[1] * rad, q[2]], (i * 2 + e) * 3);
      }
    }
    const lg = new BufferGeometry();
    lg.setAttribute('position', new BufferAttribute(lr, 3));
    lg.setAttribute('e', new BufferAttribute(ends, 1));
    this.lineU = { uT: { value: 0 }, uA: { value: 0 } };
    this.lines = new LineSegments(lg, new ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, uniforms: this.lineU,
      vertexShader: `attribute float e; uniform float uT; varying float vA;
        void main() { float z = fract(position.z + uT); vA = smoothstep(0.0, 0.25, z) * smoothstep(1.0, 0.7, z) * (1.0 - e * 0.9);
          gl_Position = projectionMatrix * vec4(position.xy, -26.0 + z * 24.0 - e * 2.4, 1.0); }`,
      fragmentShader: `uniform float uA; varying float vA; void main() { gl_FragColor = vec4(1.0, 1.0, 1.0, vA * uA);
${OUT}
 }`,
    }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 10;
    this.lines.layers.set(SKIP);
    this.lines.visible = false;
    scene.add(this.lines);

    this.wave = new Mesh(new RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0xff6a3d, transparent: true, depthWrite: false, side: DoubleSide }));
    this.wave.visible = false;
    this.wave.renderOrder = 9;
    this.waveT = 1;
    scene.add(this.wave);
  }

  puff(x, y, z, color, n, { spread = 1.6, up = 1.4, size = 1, back = null, span = 0.7 } = {}) {
    for (let i = 0; i < n; i++) {
      this.puffs.emit({
        x: x + (rnd() - 0.5) * 0.4, y: y + rnd() * 0.12, z: z + (rnd() - 0.5) * 0.4,
        vx: (rnd() - 0.5) * spread + (back ? back[0] : 0), vy: up * (0.4 + rnd() * 0.8), vz: (rnd() - 0.5) * spread + (back ? back[1] : 0),
        size: size * (0.7 + rnd() * 0.8), span: span * (0.7 + rnd() * 0.6), drag: 2.6, grow: 1.5, color,
      });
    }
  }

  confetti(x, y, z) {
    const palette = [0xffc72b, 0xf03a34, 0x3fb7ff, 0x46b868, 0xffffff, 0xff8a3d];
    for (let i = 0; i < 120; i++) {
      const f = rnd() * 6.283, v = 2 + rnd() * 5;
      this.chips.emit({
        x: x + (rnd() - 0.5) * 7, y: y + 3.4 + rnd() * 1.4, z: z + (rnd() - 0.5) * 7, vx: Math.cos(f) * v, vy: 2 + rnd() * 4, vz: Math.sin(f) * v,
        size: 0.8 + rnd() * 0.9, span: 2 + rnd() * 1.6, drag: 1.7, fall: 4.2, color: _c.set(palette[i % palette.length]),
      });
    }
  }

  sparkle(x, y, z, color) {
    for (let i = 0; i < 5; i++) {
      const f = rnd() * 6.283;
      this.chips.emit({ x, y, z, vx: Math.cos(f) * 2.4, vy: 1.5 + rnd() * 2, vz: Math.sin(f) * 2.4, size: 0.55, span: 0.45, drag: 2, fall: 6, color });
    }
  }

  // Agua que levantan las llantas al cruzar un charco.
  splash(p, frame, v) {
    _c.copy(U.uEnvMid.value).lerp(WHITE, 0.45);
    for (let i = 0; i < 46; i++) {
      const side = i % 2 ? 1 : -1, out = 1.2 + rnd() * 2.6, along = (rnd() * 0.75 - 0.05) * v;
      this.drops.emit({
        x: p.x + frame.tx * (rnd() - 0.4) * 1.2, y: p.y + 0.05, z: p.z + frame.tz * (rnd() - 0.4) * 1.2,
        vx: frame.sx * side * out + frame.tx * along, vy: 1.4 + rnd() * 3.2, vz: frame.sz * side * out + frame.tz * along,
        size: 0.5 + rnd() * 1.1, span: 0.5 + rnd() * 0.4, drag: 0.6, fall: 11, color: _c,
      });
    }
  }

  roar(x, y, z) {
    this.wave.position.set(x, y + 0.5, z);
    this.wave.visible = true;
    this.waveT = 0;
  }

  update(dt, { camera, rider, frame, wheel, sky, biome, above, riding, height }) {
    // Polvo de la llanta trasera
    this.dustClock += dt * (rider.v / 12) * (rider.sprinting ? 1.7 : 1);
    if (!rider.air && rider.v > 3 && this.dustClock > 0.085 && wheel) {
      this.dustClock = 0;
      const snowy = above > -2;
      const col = snowy ? _c.setRGB(0.88, 0.93, 1) : rider.grass ? _c.setRGB(...biome.pal.grassA) : _c.setRGB(...biome.pal.road.map((q) => q * 0.95));
      this.puff(wheel.x, wheel.y, wheel.z, col, 1, { spread: 0.9, up: 0.55, size: (riding ? 0.36 : 0.2) + rider.v * 0.012, back: [frame.tx * rider.v * 0.35, frame.tz * rider.v * 0.35], span: 0.42 });
    }
    this.puffs.update(dt);
    this.chips.update(dt);
    this.drops.update(dt);

    // Qué flota en el aire según el lugar y la hora
    const want = above > -14 ? 'snow' : sky.night > 0.6 ? 'firefly' : biome.key === 'otono' ? 'leaf' : 'pollen';
    const u = this.moteU;
    if (want !== this.moteKind) {
      u.uA.value -= dt * 1.6;
      if (u.uA.value <= 0) this.moteKind = want;
    } else u.uA.value = Math.min(0.85, u.uA.value + dt * 0.8);
    const k = MOTES[this.moteKind];
    u.uColor.value.copy(raw(k.color));
    if (!k.glow) u.uColor.value.lerp(sky.u.uTop.value, sky.night * 0.45);
    u.uSize.value = k.size;
    u.uFall.value = k.fall;
    u.uSway.value = k.sway;
    u.uGlow.value = k.glow;
    u.uH.value = height;
    u.uCenter.value.copy(camera.position);

    // Velocidad
    const rush = riding ? clamp((rider.v - 16.5) / 8, 0, 1) : 0;
    this.lineU.uA.value += (rush * 0.42 - this.lineU.uA.value) * damp(4, dt);
    this.lineU.uT.value = (this.lineU.uT.value + dt * rider.v * 0.05) % 1;
    this.lines.visible = this.lineU.uA.value > 0.01;
    if (this.lines.visible) {
      this.lines.matrixAutoUpdate = false;
    }

    // Rugido
    if (this.waveT < 1) {
      this.waveT += dt * 1.5;
      this.wave.scale.setScalar(1 + this.waveT * 34);
      this.wave.material.opacity = 0.85 * (1 - this.waveT) ** 1.4;
      this.wave.visible = this.waveT < 1;
    }
  }

  // El faro alumbra de verdad: los materiales suman su luz (ver materials.js) y el
  // aire la dispersa (ver pipeline.js).
  headlight(rex, route, rider, night) {
    const lamp = U.uLamp.value;
    const on = smoothstep(0.08, 0.5, night);
    _p.set(0, 0.9, 0.56).applyMatrix4(rex.bike.matrixWorld);
    lamp.set(_p.x, _p.y, _p.z, on);
    // Apunta unos metros adelante sobre el camino, así sigue la curva.
    const t = route.point(rider.s + 15, rider.lat * 0.8, this._t ?? (this._t = {}));
    _a.set(t.px - _p.x, t.py + 0.35 - _p.y, t.pz - _p.z).normalize();
    U.uLampDir.value.set(_a.x, _a.y, _a.z, 0.86);
  }
}
