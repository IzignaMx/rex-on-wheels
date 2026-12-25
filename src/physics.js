// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Física de la bici. Función pura: recibe el estado, la entrada y el camino.

import { RIDE, ROAD } from './config.js';
import { clamp, damp } from './rng.js';

export function makeRider(s) {
  return {
    s, // distancia recorrida sobre la ruta
    lat: 0, // posición lateral (+ izquierda)
    vlat: 0,
    v: 9,
    jy: 0, // altura del salto
    jv: 0,
    air: false,
    energy: 1,
    tired: false,
    sprinting: false,
    slow: 0, // segundos de lodo o golpe
    lean: 0,
    grass: false,
  };
}

// Velocidad que Rex buscaría en este punto del camino.
export function targetSpeed(base, { g, kAhead }, { sprint = false, slow = false, grass = false } = {}) {
  let v = base * (g > 0 ? Math.max(0.5, 1 - RIDE.climb * g) : 1 + RIDE.descend * Math.min(0.14, -g));
  if (sprint) v *= g > 0.04 ? 1.5 : 1.27;
  if (slow) v *= 0.55;
  if (grass) v *= 0.76;
  // En curva manda el agarre: v² / r no puede pasar de RIDE.grip.
  const k = Math.abs(kAhead);
  if (k > 0.004) v = Math.min(v, Math.sqrt(RIDE.grip / k));
  return v;
}

export function jump(r, power = RIDE.jump) {
  if (r.air) return false;
  r.jv = power;
  r.air = true;
  return true;
}

// input: { steer: -1 izquierda … 1 derecha, aim: lateral buscado o null, sprint }
// env: { k, kAhead, g, base }
export function stepRider(r, input, env, dt) {
  const ev = { landed: 0 };

  // Energía para pedalear fuerte
  if (r.energy <= 0) r.tired = true;
  if (r.energy > 0.22) r.tired = false;
  r.sprinting = Boolean(input.sprint) && !r.tired && !r.air;
  r.energy = clamp(r.energy + (r.sprinting ? -0.27 : env.g < -0.03 ? 0.15 : 0.055) * dt, 0, 1);

  r.slow = Math.max(0, r.slow - dt);
  r.grass = !r.air && Math.abs(r.lat) > RIDE.lat;
  const vt = targetSpeed(env.base, env, { sprint: r.sprinting, slow: r.slow > 0, grass: r.grass });
  const rate = r.air ? 0.2 : vt > r.v ? (r.sprinting ? 1.9 : 1.05) : vt < r.v - 4 ? 3.4 : 1.9;
  r.v += (vt - r.v) * damp(rate, dt);

  // Dirección. En el aire se controla menos.
  const grip = r.air ? 0.45 : r.slow > 0 ? 0.8 : 1;
  let want = -clamp(input.steer ?? 0, -1, 1) * RIDE.steer;
  if (input.aim != null) want = clamp((input.aim - r.lat) * 8, -RIDE.steer * 1.15, RIDE.steer * 1.15);
  r.vlat += (want * grip - r.vlat) * damp(r.air ? 5 : 13, dt);
  // La curva empuja hacia afuera: hay que contravolantear un poco.
  const drift = r.air ? 0 : clamp(r.v * r.v * env.k * RIDE.drift, -1.45, 1.45);
  r.lat += (r.vlat + drift) * dt;
  const wall = ROAD.edge - 0.75;
  if (Math.abs(r.lat) > wall) {
    r.lat = Math.sign(r.lat) * wall;
    r.vlat *= 0.3;
  }

  if (r.air) {
    r.jv -= RIDE.gravity * dt;
    r.jy += r.jv * dt;
    if (r.jy <= 0) {
      ev.landed = -r.jv;
      r.jy = 0;
      r.jv = 0;
      r.air = false;
    }
  }

  r.s += r.v * dt;
  const lean = Math.atan((r.v * r.v * env.k) / 9.8) * 0.6 - r.vlat * 0.055;
  r.lean += (clamp(lean, -0.62, 0.62) - r.lean) * damp(7, dt);
  return ev;
}
