// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// El nivel gráfico y el regulador, con equipos simulados.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Governor, STEPS, TIERS, chooseTier } from '../src/quality.js';

test('cada equipo empieza en un nivel razonable', () => {
  assert.equal(chooseTier({ gpu: 'Apple GPU', touch: true }), 'media');
  assert.equal(chooseTier({ gpu: 'Adreno (TM) 740', touch: true, memory: 8 }), 'media');
  assert.equal(chooseTier({ gpu: 'Adreno (TM) 506', touch: true, memory: 4 }), 'ligera');
  assert.equal(chooseTier({ gpu: 'Mali-G52 MC2', touch: true, memory: 4 }), 'ligera');
  assert.equal(chooseTier({ gpu: 'ANGLE (NVIDIA GeForce RTX 3080 Direct3D11)' }), 'alta');
  assert.equal(chooseTier({ gpu: 'ANGLE (Intel, Intel(R) UHD Graphics 600 Direct3D11)' }), 'media');
  assert.equal(chooseTier({ gpu: 'ANGLE (Google, Vulkan SwiftShader Device)' }), 'ligera');
});

test('lo que pide la persona manda, y luego lo aprendido', () => {
  assert.equal(chooseTier({ asked: 'alta', past: { tier: 'ligera' }, gpu: 'Mali-G52', touch: true }), 'alta');
  assert.equal(chooseTier({ asked: 'auto', past: { tier: 'alta' }, gpu: 'Apple GPU', touch: true }), 'alta');
  assert.equal(chooseTier({ asked: 'otra cosa', past: { tier: 'no existe' }, gpu: 'Apple GPU', touch: true }), 'media');
});

// Un equipo con pantalla de 60 cuadros: si el trabajo no cabe en uno, espera al siguiente.
function play(power, { tier = TIERS.media, seconds = 60, limit = 0, begin = true } = {}) {
  let now = null;
  const changes = [];
  const g = new Governor({ tier, screen: 3, apply: (q) => { now = q; changes.push(q); } });
  const work = () => power * STEPS[g.step].cost;
  if (begin) g.begin(work());
  let t = 0;
  let shown = 0;
  while (t < seconds * 1000) {
    const ms = Math.max(limit, Math.ceil(work() / 16.67) * 16.67);
    if (g.wantsProbe) g.probe(work());
    g.frame(ms);
    t += ms;
    shown++;
  }
  return { g, now, changes, fps: (shown * 1000) / t };
}

test('un equipo sobrado no pierde nada', () => {
  const { g, now, changes } = play(7);
  assert.equal(g.step, 0);
  assert.equal(now.volume, true);
  assert.equal(now.ratio, TIERS.media.ratio);
  assert.equal(changes.length, 1);
});

test('un equipo justo acaba a 60 cuadros por segundo y se queda quieto', () => {
  for (const power of [18, 24, 33, 45]) {
    const { g, changes, fps } = play(power);
    assert.ok(fps > 52, `con ${power} ms de trabajo va a ${fps.toFixed(0)} cuadros`);
    assert.ok(power * STEPS[g.step].cost <= 16.67);
    assert.ok(changes.length < 8, `cambió ${changes.length} veces`);
  }
});

test('sin medición inicial también encuentra su lugar', () => {
  const { g, fps } = play(30, { begin: false, seconds: 90 });
  assert.ok(30 * STEPS[g.step].cost <= 16.67);
  assert.ok(fps > 52);
});

test('si el sistema limita los cuadros, no se sacrifica la imagen', () => {
  const { g } = play(8, { limit: 33.34 });
  assert.equal(g.step, 0);
  assert.equal(g.capped, true);
});

test('una pantalla de 120 cuadros va pareja: o todos, o la mitad', () => {
  const ride = (work) => {
    const g = new Governor({ tier: TIERS.media, screen: 3, apply() {} });
    g.begin(6);
    const shown = [];
    let since = 0;
    for (let i = 0; i < 6000; i++) { // un refresco cada 8.33 ms
      since += 8.33;
      if (g.tooSoon(since)) continue;
      const ms = Math.max(since, Math.ceil(work(i) / 8.33) * 8.33);
      since = since - ms; // si el trabajo se pasa, se pierden refrescos
      shown.push(ms);
      g.frame(ms);
      since = Math.max(0, since);
      if (ms > 8.4 && !g.halved) i += Math.round(ms / 8.33) - 1;
    }
    return { g, tail: shown.slice(-200) };
  };
  const quick = ride(() => 5);
  assert.equal(quick.g.halved, false);
  const uneven = ride((i) => (i % 3 ? 7.5 : 9.5));
  assert.equal(uneven.g.halved, true);
  assert.ok(uneven.tail.every((ms) => Math.abs(ms - 16.66) < 0.1));
});

test('recuerda bajar o subir de nivel para la próxima vez', () => {
  const slow = play(60).g.lesson(null);
  assert.deepEqual(slow, { tier: 'ligera', top: 'ligera' });
  const quick = play(4).g.lesson(null);
  assert.deepEqual(quick, { tier: 'alta', top: 'alta' });
  // Si "alta" ya le quedó grande una vez, no lo vuelve a intentar.
  assert.deepEqual(play(4).g.lesson({ tier: 'media', top: 'media' }), { tier: 'media', top: 'media' });
  assert.deepEqual(play(13).g.lesson(null), { tier: 'media', top: 'alta' });
});

test('cada escalón quita algo y ninguno devuelve lo que otro quitó', () => {
  for (let i = 1; i < STEPS.length; i++) {
    const [a, b] = [STEPS[i - 1], STEPS[i]];
    assert.ok(b.cost < a.cost);
    assert.ok(b.ratio <= a.ratio && b.grass <= a.grass);
    assert.ok(!(b.volume && !a.volume));
  }
});
