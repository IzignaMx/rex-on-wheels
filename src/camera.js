// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Cámara: persigue a Rex por el camino (no en línea recta detrás de él), para que
// en las herraduras se vea hacia dónde sigue la vuelta.

import { PerspectiveCamera, Vector3 } from '../vendor/three/three.js';
import { clamp, damp, lerp } from './rng.js';

const TURN = 1.8; // segundos que tarda en rodear a Rex al empezar o al caer
const TAU = Math.PI * 2;

const a = {};
const b = {};
const p = {};

export class Chase {
  constructor(calm) {
    this.cam = new PerspectiveCamera(60, 1, 0.3, 1400);
    this.calm = calm; // menos movimiento
    this.look = new Vector3();
    this.at = new Vector3();
    this.shake = 0;
    this.blend = 1; // 1 = inicio, 0 = persecución
    this.fov = 60;
    this.wide = 60;
    this.roll = 0;
    this.high = 0;
    this.down = 0; // 1 cuando Rex está en el suelo
    this.stage = null; // hueco libre para Rex en la pantalla de inicio
  }

  // Encuadra a Rex dentro del hueco { x, y, w, h } (de 0 a 1) que dejan los letreros.
  fit(box) {
    this.stage = box;
  }

  resize(w, h) {
    this.cam.clearViewOffset();
    this.cam.aspect = w / h;
    this.tall = clamp((1.05 - this.cam.aspect) / 0.55, 0, 1); // 1 en celular vertical
    this.wide = lerp(58, 74, this.tall);
    this.cam.updateProjectionMatrix();
  }

  update(dt, { route, terrain, rider, state, time, side }) {
    const { cam, tall } = this;
    const fallen = state === 'crash' || state === 'over';
    const title = state === 'title' || fallen;
    this.blend = clamp(this.blend + (title ? dt : -dt) / TURN, 0, 1);
    this.down += ((fallen ? 1 : 0) - this.down) * damp(fallen ? 3 : 8, dt);
    route.at(rider.s, p);
    // En el suelo, el cuerpo queda a un lado de las llantas.
    const across = rider.lat + side * 1.2 * this.down;
    const px = p.x + p.sx * across;
    const py = p.y + rider.lat * p.bank;
    const pz = p.z + p.sz * across;

    // Persecución
    const back = lerp(7.4, 9.0, tall);
    route.point(rider.s - back, rider.lat * 0.66, a);
    route.point(rider.s + 11, rider.lat * 0.5, b);
    this.high += (clamp(-p.g * 10, -0.35, 1.7) - this.high) * damp(2.4, dt);
    const up = rider.jy + (rider.lift ?? 0); // salto o rampa
    const camY = a.py + lerp(3.45, 4.75, tall) + this.high + up * 0.4;
    const lookY = py + lerp(1.0, 0.3, tall) + (b.py - py) * 0.52 + up * 0.45;

    // Inicio y caída: tres cuartos de frente, girando despacio.
    const ang = -0.62 + Math.sin(time * 0.16) * 0.22;
    const box = this.stage ?? { x: 0.5, y: 0.5, w: 1, h: 1 };
    // Rex mide unos 2.6 m de alto y de largo: la cámara se acerca lo que quepa en el
    // hueco. Si es muy chico, en vez de alejarse hasta los árboles abre el lente.
    const need = Math.max(lerp(2.95, 1.9, this.down) / box.h, lerp(2.7, 3.3, this.down) / (cam.aspect * box.w));
    const span = clamp(need / 10.5, 2 * Math.tan((lerp(36, 46, tall) * Math.PI) / 360), 1.5);
    const heroFov = (Math.atan(span / 2) * 360) / Math.PI;
    const r = clamp(need / span, 4.4, 10.5);
    const k = this.blend ** 3 * (this.blend * (this.blend * 6 - 15) + 10);

    // El cambio entre las dos vistas es un giro alrededor de Rex, nunca una línea
    // recta: en línea recta la cámara pasaría encima de él y daría un latigazo.
    const cx = a.px - px;
    const cz = a.pz - pz;
    let from = Math.atan2(cz, cx) - p.h;
    while (from > 0) from -= TAU;
    while (from < -TAU) from += TAU;
    const turn = p.h + lerp(from, ang, k);
    const away = lerp(Math.hypot(cx, cz), r, k);
    this.at.set(px + Math.cos(turn) * away, lerp(camY, py + 1.75 + this.down * 0.5, k), pz + Math.sin(turn) * away);
    // La mirada se queda en Rex casi todo el giro y al final busca el camino.
    const eye = 1 - (1 - k) ** 7;
    this.look.set(lerp(b.px, px, eye), lerp(lookY, py + 1.2 - this.down * 0.62, eye), lerp(b.pz, pz, eye));

    // Nunca por debajo del terreno.
    const floor = terrain.sample(this.at.x, this.at.z, this._t ?? (this._t = {})).h + 0.9;
    if (this.at.y < floor) this.at.y = floor;
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const s = this.calm ? 0 : this.shake * 0.3;
      this.at.x += (Math.random() - 0.5) * s;
      this.at.y += (Math.random() - 0.5) * s;
    }
    cam.position.copy(this.at);
    this.roll += ((this.calm || title ? 0 : rider.lean * 0.13) - this.roll) * damp(5, dt);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look);
    cam.rotateZ(-this.roll);

    const rush = this.calm ? 0 : clamp((rider.v - 12) * 0.85, 0, 11) * (1 - k);
    const want = lerp(this.wide, heroFov, k) + rush;
    this.fov += (want - this.fov) * damp(4, dt);
    // Desplaza el encuadre para que Rex quede en el hueco y no debajo del letrero.
    const ox = (0.5 - box.x) * k;
    const oy = (0.5 - box.y) * k;
    const W = Math.round(cam.aspect * 1000);
    if (Math.abs(ox) + Math.abs(oy) > 1e-3) cam.setViewOffset(W, 1000, ox * W, oy * 1000, W, 1000);
    else if (cam.view?.enabled) cam.clearViewOffset();
    cam.fov = this.fov;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
