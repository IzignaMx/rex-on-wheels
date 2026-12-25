// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Entrada: controles touch en pantalla, gestos sobre la escena y teclado.
//
// Cada dedo se sigue por separado (pointerId), así se puede dirigir con un
// pulgar mientras el otro salta, ruge o pedalea.

import { clamp } from './rng.js';

const REACH = 50; // píxeles del centro del letrero al tope
const DEAD = 5;

// Respuesta de la palanca: fina cerca del centro, completa en la orilla.
export function curve(px) {
  const a = Math.abs(px);
  if (a <= DEAD) return 0;
  return Math.sign(px) * Math.min(1, (a - DEAD) / (REACH - DEAD)) ** 0.82;
}

export class Input {
  constructor({ stage, zone, sign, knob, jump, roar, sprint, actions }) {
    this.actions = actions;
    this.keys = { l: false, r: false, sprint: false };
    this.pad = 0;
    this.aim = null;
    this.hold = false;
    this.enabled = false;
    this.knob = knob;
    this.sign = sign;
    this.#steerPad(zone, sign);
    this.#gestures(stage);
    this.#button(jump, () => actions.jump());
    this.#button(roar, () => actions.roar());
    this.#button(sprint, () => { this.hold = true; }, () => { this.hold = false; });
    this.#keyboard();
    // En pantallas táctiles, mantener presionado no debe abrir menús ni lupa.
    for (const el of [zone, stage, jump, roar, sprint]) {
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    }
  }

  // Lo que consume la física.
  read() {
    const keys = (this.keys.r ? 1 : 0) - (this.keys.l ? 1 : 0);
    const steer = clamp(keys + this.pad, -1, 1);
    return { steer, aim: steer ? null : this.aim, sprint: this.keys.sprint || this.hold };
  }

  release() {
    this.keys.l = this.keys.r = this.keys.sprint = false;
    this.pad = 0;
    this.aim = null;
    this.hold = false;
    this.#show(0);
  }

  #show(px) {
    this.knob.style.transform = `translate(calc(-50% + ${px.toFixed(1)}px), -50%)`;
    this.sign.dataset.dir = px > DEAD ? 'r' : px < -DEAD ? 'l' : '';
  }

  #steerPad(zone, sign) {
    let id = null;
    let origin = 0;
    const move = (x) => {
      const px = clamp(x - origin, -REACH, REACH);
      this.pad = curve(px);
      this.#show(px);
    };
    zone.addEventListener('pointerdown', (e) => {
      if (id !== null || !this.enabled) return;
      id = e.pointerId;
      const r = sign.getBoundingClientRect();
      const inside = e.clientX > r.left - 22 && e.clientX < r.right + 22 && e.clientY > r.top - 26 && e.clientY < r.bottom + 30;
      // Sobre el letrero manda su centro: tocar una flecha gira de inmediato.
      // Fuera de él, el centro es donde cayó el dedo.
      origin = inside ? (r.left + r.right) / 2 : e.clientX;
      capture(zone, id);
      move(e.clientX);
      this.actions.touched(e.pointerType);
    });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e.clientX); });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      this.pad = 0;
      this.#show(0);
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', end);
  }

  // Sobre la escena: arrastrar dirige, tocar o deslizar hacia arriba salta.
  #gestures(stage) {
    let g = null;
    stage.addEventListener('pointerdown', (e) => {
      if (g || !this.enabled) return;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, low: e.clientY, lat: this.actions.lat(), t: performance.now(), far: 0 };
      capture(stage, e.pointerId);
      this.actions.touched(e.pointerType);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x;
      g.far = Math.max(g.far, Math.abs(dx), Math.abs(e.clientY - g.y));
      if (Math.abs(dx) > 8) this.aim = clamp(g.lat - (dx * 6.6) / (Math.min(innerWidth, 820) * 0.6), -3.6, 3.6);
      g.low = Math.max(g.low, e.clientY);
      if (g.low - e.clientY > 44) {
        this.actions.jump();
        g.low = e.clientY;
      }
    });
    const end = (e) => {
      if (!g || e.pointerId !== g.id) return;
      if (e.type === 'pointerup' && g.far < 12 && performance.now() - g.t < 260) this.actions.jump();
      g = null;
      this.aim = null;
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
  }

  #button(el, down, up) {
    let id = null;
    el.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId;
      capture(el, id);
      el.classList.add('on');
      down();
      this.actions.touched(e.pointerType);
    });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      el.classList.remove('on');
      up?.();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    // Teclado y lectores de pantalla activan con click sin puntero.
    el.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      down();
      if (up) setTimeout(up, 600);
    });
  }

  #keyboard() {
    const set = (e, on) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') this.keys.l = on;
      else if (k === 'arrowright' || k === 'd') this.keys.r = on;
      else if (k === 'shift') this.keys.sprint = on;
      else return false;
      return true;
    };
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (this.actions.key(e.key.toLowerCase(), e)) { e.preventDefault(); return; }
      if (this.enabled && set(e, true)) {
        e.preventDefault();
        this.actions.typed();
      }
    });
    addEventListener('keyup', (e) => set(e, false));
  }
}

function capture(el, id) {
  try {
    el.setPointerCapture(id);
  } catch {
    /* el puntero ya se soltó */
  }
}
