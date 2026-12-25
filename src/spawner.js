// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Decide qué obstáculos y premios van en cada punto de la ruta.
// Regla de oro: siempre queda un hueco por donde pasar, o se puede saltar.

import { RIDE } from './config.js';
import { clamp } from './rng.js';

export const LANES = [-2.15, 0, 2.15];

// w: medio ancho del golpe, d: medio largo, h: altura que hay que librar.
export const SPEC = {
  rock: { w: 0.85, d: 0.8, h: 9, hurts: true },
  boulder: { w: 0.8, d: 0.8, h: 9, hurts: true, vs: -5.5 },
  log: { w: 4.6, d: 0.35, h: 0.55, hurts: true },
  mud: { w: 1.05, d: 1.6, h: 0.12 },
  ramp: { w: 1.25, d: 1.3, h: 0.5 },
  coin: { w: 0.62, d: 0.55 },
  banana: { w: 0.7, d: 0.6 },
  heart: { w: 0.7, d: 0.6 },
};

export const RAMP_POWER = 10.2;

// Lado interior de la curva: por ahí va la "línea buena" de monedas.
export function racingLine(k) {
  return -clamp(k * 42, -1, 1) * 2.1;
}

// Devuelve { items, gap } para el punto s. `level` de 0 a 3.
export function planRow(route, s, rng, { level, lives, speed }) {
  const items = [];
  const add = (type, ds, lat, y = 1) => items.push({ type, s: s + ds, lat, y });
  const lane = () => rng.pick(LANES);
  const other = (x) => rng.pick(LANES.filter((q) => q !== x));
  const coins = (x, from, n, step = 2.3) => { for (let i = 0; i < n; i++) add('coin', from + i * step, x); };

  const curve = route.maxCurve(Math.max(0, s - 12), 26);
  const p = route.at(s);
  const before = route.at(Math.max(0, s - 24)).g;
  const crest = before - p.g > 0.1; // cambio de rasante: no se ve lo que sigue
  const breath = 8 + speed * 0.72 + rng() * 6 - level * 1.6;

  // Herraduras y curvas cerradas: solo monedas por dentro.
  if (curve > 1 / 30) {
    const n = 7;
    for (let i = 0; i < n; i++) add('coin', i * 2.5, racingLine(route.at(s + i * 2.5).k));
    if (rng.chance(0.18)) add('banana', n * 2.5 + 2, 0, 1);
    return { items, gap: 18 + breath * 0.7 };
  }
  if (crest) {
    coins(0, 0, 4);
    return { items, gap: 12 + breath * 0.5 };
  }

  const steep = p.g > 0.13;
  const climbing = p.g > 0.055;
  const falling = p.g < -0.05;
  const roll = rng();

  // En el muro: monedas y plátanos para llegar vivo; bolas rodando si ya hay nivel.
  if (steep) {
    if (roll < 0.34) add('banana', 0, lane());
    else if (roll < 0.68 && level >= 1) {
      const x = lane();
      add('boulder', 26, x);
      coins(other(x), 0, 4);
    } else coins(lane(), 0, 5);
    return { items, gap: 13 + breath * 0.6 };
  }

  if (lives < 3 && rng.chance(0.09)) {
    add('heart', 0, lane());
    return { items, gap: 6 + breath };
  }
  if (rng.chance(climbing ? 0.17 : 0.07)) {
    const x = lane();
    add('banana', 0, x);
    if (level >= 1) add('rock', 0, other(x));
    return { items, gap: 5 + breath };
  }

  if (climbing && level >= 1 && roll < 0.26) {
    const x = lane();
    add('boulder', 24, x);
    if (level >= 2 && rng.chance(0.5)) add('boulder', 44, other(x));
    coins(other(x), 0, 4);
    return { items, gap: 16 + breath };
  }
  if (roll < 0.17) {
    coins(lane(), 0, 6);
    return { items, gap: 13 + breath * 0.5 };
  }
  if (roll < 0.38) {
    const x = lane();
    add('rock', 0, x);
    coins(other(x), -3, 4);
    return { items, gap: 6 + breath };
  }
  if (roll < 0.54) {
    // Tronco: monedas en arco para enseñar el salto.
    add('log', 0, 0);
    const x = lane();
    for (let i = -3; i <= 3; i++) add('coin', i * 1.7, x, 1 + 1.15 * Math.max(0, 1 - (i / 3.4) ** 2));
    return { items, gap: 7 + breath };
  }
  const t = (2 * RAMP_POWER) / RIDE.gravity;
  if (roll < 0.66 && (falling || Math.abs(p.g) < 0.05) && route.maxCurve(s, t * speed + 14) < 1 / 46) {
    // Rampa: vuelo largo con monedas en el aire. Se aterriza en recta o curva abierta.
    const x = lane();
    add('ramp', 0, x);
    for (let i = 1; i <= 6; i++) {
      const u = (i / 7) * t;
      add('coin', 1.2 + u * speed, x, 1.35 + RAMP_POWER * u - 0.5 * RIDE.gravity * u * u);
    }
    if (level >= 1) add('log', 1.2 + t * speed * 0.5, 0);
    return { items, gap: 6 + t * speed + breath };
  }
  if (roll < 0.8 && level >= 1) {
    const free = lane();
    for (const x of LANES) if (x !== free) add('rock', 0, x);
    coins(free, -3, 4);
    return { items, gap: 7 + breath };
  }
  if (roll < 0.9 || level < 2) {
    const x = lane();
    add('mud', 0, x);
    if (level >= 2) add('mud', 6, other(x));
    coins(other(x), 0, 3);
    return { items, gap: 9 + breath };
  }
  // Eslalon, si el tramo que sigue no se cierra.
  const stride = 8 + speed * 0.42;
  if (route.maxCurve(s, stride * 2 + 8) > 1 / 34) {
    coins(lane(), 0, 5);
    return { items, gap: 12 + breath * 0.5 };
  }
  const dir = rng.sign();
  for (let i = 0; i < 3; i++) {
    const x = (i % 2 ? -1 : 1) * dir * 1.75;
    const ds = i * stride;
    add('rock', ds, x);
    add('coin', ds, -x * 0.9);
  }
  return { items, gap: 2 * stride + 8 + breath };
}
