// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from '../vendor/three/three.js';
import { Chase } from '../src/camera.js';
import { Route } from '../src/route.js';
import { Terrain } from '../src/terrain.js';
import { makeRider } from '../src/physics.js';

const DT = 1 / 60;
// Lo que pasa en una vuelta: inicio, rodar, caída, resultados y otra vuelta.
const RUN = [['title', 2, 8.5], ['play', 4, 12], ['crash', 1.5, 3], ['over', 2.5, 0], ['play', 3, 12]];

test('la cámara rodea a Rex sin latigazos al empezar, al caer y al volver a empezar', () => {
  for (const seed of [1, 4, 9]) {
    const route = new Route(seed);
    route.ensure(2600);
    const terrain = new Terrain(route);
    terrain.sync();
    for (const [w, h] of [[390, 844], [844, 390], [1440, 900]]) {
      const chase = new Chase(false);
      chase.resize(w, h);
      chase.fit({ x: 0.5, y: 0.4, w: 0.9, h: 0.6 });
      const dir = new Vector3();
      const last = new Vector3();
      const rex = new Vector3();
      let time = 0;
      // Al empezar, en el primer ascenso y dentro de las herraduras.
      for (const s of [80, 640, 1180]) {
        const rider = makeRider(s);
        let first = true;
        for (const [state, seconds, v] of RUN) {
          for (let t = 0; t < seconds; t += DT) {
            time += DT;
            rider.v = v;
            rider.s += v * DT;
            chase.update(DT, { route, terrain, rider, state, time, side: 1 });
            const p = route.at(rider.s);
            const where = `${state} en ${Math.round(rider.s)} m, ruta ${seed}, ${w}×${h}`;
            const far = chase.cam.position.distanceTo(rex.set(p.x, p.y + 1.2, p.z));
            assert.ok(far > 3.2, `la cámara pasa a ${far.toFixed(1)} m de Rex (${where})`);
            chase.cam.getWorldDirection(dir);
            if (!first) {
              const turn = (last.angleTo(dir) * 180) / Math.PI / DT;
              assert.ok(turn < 240, `la cámara gira a ${Math.round(turn)}°/s (${where})`);
            }
            first = false;
            last.copy(dir);
          }
        }
      }
    }
  }
});
