// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Dibuja miles de plantas con pocas llamadas.
//
// Cada loseta guarda sus plantas en arreglos compactos. Varias veces por segundo
// se arma la lista de lo que sí está a la vista, de lo más cercano a lo más
// lejano: cerca se usa el modelo con detalle, lejos uno simple, y solo lo que
// está junto a Rex proyecta sombra.

import { DynamicDrawUsage, Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4, Sphere, Vector3 } from '../vendor/three/three.js';

const NEAR = 105;
const SHADOW = 40;

class Batch {
  constructor(root, geometry, material, capacity, shadow) {
    const m = (this.mesh = new InstancedMesh(geometry, material, capacity));
    m.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.snow = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    geometry.setAttribute('iSnow', this.snow);
    for (const a of [m.instanceMatrix, m.instanceColor, this.snow]) a.setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    m.renderOrder = -3; // antes que el terreno: lo que tapan ya no se calcula
    m.castShadow = shadow;
    m.count = 0;
    m.visible = false;
    this.cap = capacity;
    this.n = 0;
    this.shadowN = 0;
    if (shadow) {
      m.onBeforeShadow = () => { m.count = this.shadowN; };
      m.onAfterShadow = () => { m.count = this.n; };
    }
    root.add(m);
  }

  push(list) {
    const n = Math.min(list.n, this.cap - this.n);
    if (n <= 0) return;
    const { instanceMatrix, instanceColor } = this.mesh;
    instanceMatrix.array.set(n === list.n ? list.m : list.m.subarray(0, n * 16), this.n * 16);
    instanceColor.array.set(n === list.n ? list.c : list.c.subarray(0, n * 3), this.n * 3);
    this.snow.array.set(n === list.n ? list.s : list.s.subarray(0, n), this.n);
    this.n += n;
  }

  commit() {
    const m = this.mesh;
    m.count = this.n;
    m.visible = this.n > 0;
    if (!this.n) return;
    for (const [a, k] of [[m.instanceMatrix, 16], [m.instanceColor, 3], [this.snow, 1]]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * k);
      a.needsUpdate = true;
    }
  }
}

export class Flora {
  constructor(root) {
    this.root = root;
    this.kinds = {};
    this.frustum = new Frustum();
    this.pv = new Matrix4();
    this.sphere = new Sphere(new Vector3(), 1);
    this.order = [];
    this.tick = 0;
  }

  // far === null: a lo lejos no se dibuja.
  define(name, { near, far = null, mat, farMat = mat, cap, farCap = cap, shadow = true }) {
    this.kinds[name] = {
      near: new Batch(this.root, near, mat, cap, shadow),
      far: far && new Batch(this.root, far, farMat, farCap, false),
    };
  }

  // Empaqueta lo que se fue juntando para una loseta: { pino: [matriz, color, nieve][] }
  static pack(raw) {
    const out = {};
    for (const [name, list] of Object.entries(raw)) {
      const n = list.length;
      const p = { n, m: new Float32Array(n * 16), c: new Float32Array(n * 3), s: new Float32Array(n) };
      list.forEach((q, i) => {
        p.m.set(q.m, i * 16);
        p.c[i * 3] = q.r; p.c[i * 3 + 1] = q.g; p.c[i * 3 + 2] = q.b;
        p.s[i] = q.s;
      });
      out[name] = p;
    }
    return out;
  }

  update(tiles, camera, focus, force = false) {
    if (!force && this.tick++ % 5) return;
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    const list = this.order;
    list.length = 0;
    for (const t of tiles.values()) {
      const c = t.mesh.geometry.boundingSphere;
      this.sphere.center.copy(c.center).add(t.mesh.position);
      this.sphere.radius = c.radius + 9;
      t.dist = Math.hypot(this.sphere.center.x - focus.x, this.sphere.center.z - focus.z);
      if (t.dist < 62 || this.frustum.intersectsSphere(this.sphere)) list.push(t);
    }
    list.sort((a, b) => a.dist - b.dist);
    const all = Object.values(this.kinds);
    for (const k of all) {
      k.near.n = k.near.shadowN = 0;
      if (k.far) k.far.n = 0;
    }
    for (const t of list) {
      const near = t.dist < NEAR;
      const shade = t.dist < SHADOW + 24;
      for (const set of [t.plants, t.lawnPlants]) {
        if (!set) continue;
        for (const name in set) {
          const k = this.kinds[name];
          const b = near ? k.near : k.far;
          if (!b) continue;
          b.push(set[name]);
          if (near && shade) b.shadowN = b.n;
        }
      }
    }
    for (const k of all) {
      k.near.commit();
      k.far?.commit();
    }
  }
}
