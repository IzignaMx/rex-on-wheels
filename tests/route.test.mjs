// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
import test from 'node:test';
import assert from 'node:assert/strict';
import { Route, SURFACE } from '../src/route.js';
import { Terrain } from '../src/terrain.js';
import { ROAD } from '../src/config.js';

const SEEDS = Array.from({ length: 30 }, (_, i) => i * 7919 + 1);
const LENGTH = 6000;

test('la misma semilla genera la misma ruta', () => {
  const a = new Route(42);
  const b = new Route(42);
  a.ensure(3000);
  b.ensure(3000);
  for (let s = 0; s < 3000; s += 97) assert.deepEqual(a.at(s), b.at(s));
});

test('el camino es continuo, sin saltos de posición, rumbo ni pendiente', () => {
  for (const seed of SEEDS) {
    const r = new Route(seed);
    let p = r.at(0);
    for (let s = 1; s < LENGTH; s++) {
      const q = r.at(s);
      const step = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
      assert.ok(Math.abs(step - 1) < 0.02, `salto de ${step} m en ${s} (semilla ${seed})`);
      assert.ok(Math.abs(q.h - p.h) < 0.09, `quiebre de rumbo en ${s}`);
      assert.ok(Math.abs(q.g - p.g) < 0.02, `quiebre de pendiente en ${s}: ${q.g - p.g}`);
      p = q;
    }
  }
});

test('hay curvas abiertas y cerradas, dentro de radios rodables', () => {
  for (const seed of SEEDS) {
    const r = new Route(seed);
    r.ensure(LENGTH);
    let tight = 0;
    let open = 0;
    for (let s = 0; s < LENGTH; s++) {
      const k = Math.abs(r.at(s).k);
      if (k > 1e-4) {
        const radius = 1 / k;
        assert.ok(radius > 11.5, `radio de ${radius.toFixed(1)} m en ${s} (semilla ${seed})`);
        if (radius < 20) tight++;
        if (radius > 45 && radius < 140) open++;
      }
    }
    assert.ok(tight > 200, `pocas curvas cerradas: ${tight} m`);
    assert.ok(open > 700, `pocas curvas abiertas: ${open} m`);
  }
});

test('hay subidas largas, muros de más de 17 % y bajadas largas', () => {
  for (const seed of SEEDS) {
    const r = new Route(seed);
    r.ensure(LENGTH);
    let climb = 0;
    let longest = 0;
    let fall = 0;
    let longestFall = 0;
    let steep = 0;
    for (let s = 0; s < LENGTH; s++) {
      const { g } = r.at(s);
      assert.ok(Math.abs(g) < 0.26, `pendiente de ${g} en ${s}`);
      climb = g > 0.02 ? climb + 1 : 0;
      fall = g < -0.02 ? fall + 1 : 0;
      longest = Math.max(longest, climb);
      longestFall = Math.max(longestFall, fall);
      if (g > 0.17) steep++;
    }
    assert.ok(longest > 650, `subida más larga: ${longest} m (semilla ${seed})`);
    assert.ok(longestFall > 400, `bajada más larga: ${longestFall} m`);
    assert.ok(steep > 120, `muros: ${steep} m`);
  }
});

test('subida larga, herraduras y muro aparecen en el primer kilómetro', () => {
  for (const seed of SEEDS) {
    const r = new Route(seed);
    r.ensure(1000);
    const seen = new Set(r.sections.filter((q) => q.s0 < 1000).map((q) => q.type));
    for (const type of ['climb', 'hairpins', 'wall']) assert.ok(seen.has(type), `falta ${type} (semilla ${seed})`);
  }
});

test('la ruta nunca se cruza ni se encima consigo misma', () => {
  for (const seed of SEEDS) {
    const r = new Route(seed);
    r.ensure(LENGTH);
    const pts = [];
    for (let s = 0; s < LENGTH; s += 3) pts.push(r.at(s));
    for (let i = 1; i < pts.length; i++) assert.ok(pts[i].x > pts[i - 1].x, 'la ruta retrocede en X');
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 20; j < pts.length && pts[j].x - pts[i].x < 25; j++) {
        const d = Math.hypot(pts[j].x - pts[i].x, pts[j].z - pts[i].z);
        assert.ok(d > ROAD.flat * 2 + 5, `dos tramos a ${d.toFixed(1)} m en ${pts[i].s} (semilla ${seed})`);
      }
    }
  }
});

test('el terreno queda justo debajo del camino y nunca lo tapa', () => {
  for (const seed of SEEDS.slice(0, 8)) {
    const r = new Route(seed);
    r.ensure(4200);
    const t = new Terrain(r);
    t.sync();
    for (let s = 60; s < 3600; s += 5) {
      for (const lat of [-ROAD.edge, -2, 0, 2, ROAD.edge]) {
        const p = r.point(s, lat);
        const { h } = t.sample(p.px, p.pz);
        assert.ok(h < p.py + 0.001, `terreno ${(h - p.py).toFixed(2)} m arriba del camino en ${s}/${lat} (semilla ${seed})`);
        if (p.su !== SURFACE.wood && r.sectionAt(s).type !== 'bridge') {
          assert.ok(h > p.py - 0.6, `camino flotando ${(p.py - h).toFixed(2)} m en ${s}/${lat} (semilla ${seed})`);
        }
      }
    }
  }
});

test('el terreno no tiene escalones raros entre puntos vecinos', () => {
  const r = new Route(5);
  r.ensure(4200);
  const t = new Terrain(r);
  t.sync();
  for (let s = 100; s < 3000; s += 37) {
    const p = r.at(s);
    for (let lat = -150; lat < 150; lat += 3) {
      const a = t.sample(p.x + p.sx * lat, p.z + p.sz * lat).h;
      const b = t.sample(p.x + p.sx * (lat + 0.5), p.z + p.sz * (lat + 0.5)).h;
      assert.ok(Math.abs(a - b) < 1.9, `escalón de ${Math.abs(a - b).toFixed(2)} m a ${lat} m del camino, en ${s}`);
    }
  }
});

test('las herraduras avisan hacia dónde giran', () => {
  for (const seed of SEEDS.slice(0, 10)) {
    const r = new Route(seed);
    r.ensure(LENGTH);
    const bends = r.features.filter((f) => f.kind === 'hairpin' && f.s < LENGTH - 60);
    assert.ok(bends.length >= 3);
    for (const f of bends) assert.equal(Math.sign(r.at(f.s + 20).k), f.dir, `letrero al revés en ${f.s}`);
  }
});
