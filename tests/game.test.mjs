// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
import test from 'node:test';
import assert from 'node:assert/strict';
import { Route } from '../src/route.js';
import { RIDE, ROAD } from '../src/config.js';
import { jump, makeRider, stepRider, targetSpeed } from '../src/physics.js';
import { RAMP_POWER, SPEC, planRow, racingLine } from '../src/spawner.js';
import { makeRng } from '../src/rng.js';

const flat = { k: 0, kAhead: 0, g: 0, base: 14 };
const run = (r, input, env, seconds) => { for (let t = 0; t < seconds; t += 1 / 60) stepRider(r, input, env, 1 / 60); return r; };

test('sube más lento, baja más rápido y el muro es lo más pesado', () => {
  const plano = targetSpeed(14, flat);
  const larga = targetSpeed(14, { ...flat, g: 0.09 });
  const muro = targetSpeed(14, { ...flat, g: 0.2 });
  const bajada = targetSpeed(14, { ...flat, g: -0.11 });
  assert.ok(muro < larga && larga < plano && plano < bajada);
  assert.ok(muro > 6, 'el muro no debe detener a Rex');
});

test('en curva cerrada se frena y en curva abierta no', () => {
  const herradura = targetSpeed(18, { ...flat, kAhead: 1 / 14 });
  const abierta = targetSpeed(18, { ...flat, kAhead: 1 / 80 });
  assert.ok(herradura < 15);
  assert.equal(abierta, 18);
});

test('dirigir a la derecha mueve a la derecha, y al revés', () => {
  assert.ok(run(makeRider(0), { steer: 1 }, flat, 0.4).lat < -1);
  assert.ok(run(makeRider(0), { steer: -1 }, flat, 0.4).lat > 1);
});

test('Rex no se sale del camino aunque se mantenga el control a fondo', () => {
  for (const steer of [-1, 1]) for (const k of [-1 / 14, 0, 1 / 14]) {
    const r = run(makeRider(0), { steer }, { ...flat, k, kAhead: k }, 5);
    assert.ok(Math.abs(r.lat) <= ROAD.edge);
  }
});

test('la curva abre a Rex, pero se puede corregir', () => {
  const k = 1 / 14;
  const suelto = run(makeRider(0), { steer: 0 }, { ...flat, k, kAhead: k }, 1);
  assert.ok(suelto.lat > 0.5, 'en curva a la derecha se abre a la izquierda');
  const firme = run(makeRider(0), { steer: 0.5 }, { ...flat, k, kAhead: k }, 1);
  assert.ok(firme.lat < 0, 'media palanca basta para cerrarla');
});

test('un salto normal libra el tronco con margen', () => {
  const r = makeRider(0);
  jump(r);
  let over = 0;
  let top = 0;
  for (let t = 0; t < 2 && r.air; t += 1 / 120) {
    stepRider(r, {}, flat, 1 / 120);
    top = Math.max(top, r.jy);
    if (r.jy > SPEC.log.h) over += 1 / 120;
  }
  assert.ok(top > 1 && top < 1.5);
  assert.ok(over > 0.35, `solo ${over.toFixed(2)} s arriba del tronco`);
});

test('la energía se gasta al pedalear fuerte y se recupera más en bajada', () => {
  const r = run(makeRider(0), { sprint: true }, flat, 1.5);
  assert.ok(r.energy < 0.7);
  const a = run({ ...r }, {}, flat, 2).energy;
  const b = run({ ...r }, {}, { ...flat, g: -0.1 }, 2).energy;
  assert.ok(b > a && a > r.energy);
});

// Simula las filas de obstáculos y revisa que siempre haya salida.
test('siempre hay por dónde pasar, y nada estorba en curvas cerradas', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const route = new Route(seed * 101);
    const rng = makeRng(seed);
    let s = 60;
    let rows = 0;
    while (s < 5200) {
      route.ensure(s + 200);
      const level = Math.min(3, Math.floor(s / 700));
      const { items, gap } = planRow(route, s, rng, { level, lives: 1 + (seed % 3), speed: 11 + level * 3 });
      assert.ok(gap > 8, 'filas demasiado juntas');
      const hard = items.filter((i) => SPEC[i.type].hurts);
      for (const i of hard) {
        const near = hard.filter((q) => Math.abs(q.s - i.s) < 5 && q.type !== 'log');
        if (i.type === 'log') continue;
        // Hueco libre más ancho para el centro de la bici
        const blocks = near.map((q) => [q.lat - SPEC[q.type].w - 0.32, q.lat + SPEC[q.type].w + 0.32]).sort((a, b) => a[0] - b[0]);
        let from = -RIDE.lat;
        let best = 0;
        for (const [a, b] of blocks) { best = Math.max(best, a - from); from = Math.max(from, b); }
        best = Math.max(best, RIDE.lat - from);
        assert.ok(best >= 0.9, `hueco de ${best.toFixed(2)} m en ${s} (semilla ${seed})`);
        if (i.type === 'rock') assert.ok(Math.abs(route.at(i.s).k) < 1 / 24, `piedra en curva cerrada en ${i.s}`);
      }
      s += gap;
      rows++;
    }
    assert.ok(rows > 100);
  }
});

test('las monedas de curva van por dentro', () => {
  assert.ok(racingLine(1 / 14) < -1.5, 'curva a la derecha: por la derecha');
  assert.ok(racingLine(-1 / 14) > 1.5);
});

test('el vuelo de la rampa libra el tronco de en medio', () => {
  const r = makeRider(0);
  r.v = 14;
  jump(r, RAMP_POWER);
  let y = 0;
  const t = RAMP_POWER / RIDE.gravity;
  for (let q = 0; q < t; q += 1 / 120) { stepRider(r, {}, flat, 1 / 120); y = r.jy; }
  assert.ok(y > 1.9);
});
