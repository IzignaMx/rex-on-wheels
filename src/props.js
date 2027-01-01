// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Mobiliario del camino: cercas, señales, porra, puente, arcos y texturas
// dibujadas en canvas (no se descarga ninguna imagen).

import { BufferAttribute, BufferGeometry, CanvasTexture, PlaneGeometry, SRGBColorSpace } from '../vendor/three/three.js';
import { ROAD } from './config.js';
import { Geo, lin } from './gfx.js';
import { makeRng } from './rng.js';

const WOOD = [lin(0x9a6b43), lin(0x8a5d39), lin(0xa97a50)];
const IRON = lin(0x8d949c);

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const FONT = 'Overpass, "Arial Narrow", sans-serif';

export function paintTexture(text) {
  return canvasTexture(512, 512, (x, W, H) => {
    x.clearRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,255,255,.93)';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    const lines = text.split(' ');
    const h = H / lines.length;
    lines.forEach((line, i) => {
      x.save();
      x.translate(W / 2, h * (i + 0.52));
      x.font = `900 200px ${FONT}`;
      const w = x.measureText(line).width;
      x.scale((W * 0.92) / w, (h * 1.12) / 200);
      x.fillText(line, 0, 0);
      x.restore();
    });
    // Desgaste
    const r = makeRng(text.length * 13);
    x.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 420; i++) {
      x.fillStyle = `rgba(0,0,0,${0.25 + r() * 0.6})`;
      x.beginPath(); x.arc(r() * W, r() * H, 1 + r() * 4.5, 0, 7); x.fill();
    }
  });
}

// Señales preventivas amarillas, como las de carretera en México.
export function signTexture(kind, label = '') {
  return canvasTexture(256, 256, (x) => {
    x.translate(128, 128);
    x.rotate(Math.PI / 4);
    const box = (s, r, c) => { x.fillStyle = c; x.beginPath(); x.roundRect(-s, -s, s * 2, s * 2, r); x.fill(); };
    box(86, 16, '#1c1712');
    box(81, 13, '#ffc72b');
    x.strokeStyle = '#1c1712';
    x.lineWidth = 4;
    x.beginPath(); x.roundRect(-72, -72, 144, 144, 9); x.stroke();
    x.rotate(-Math.PI / 4);
    x.fillStyle = x.strokeStyle = '#1c1712';
    x.lineCap = 'round';
    x.lineJoin = 'round';
    x.textAlign = 'center';
    if (kind === 'hairpins') {
      x.lineWidth = 15;
      x.beginPath();
      x.moveTo(-34, 58);
      x.lineTo(-34, 26);
      x.bezierCurveTo(-34, 2, 34, 12, 34, -14);
      x.bezierCurveTo(34, -36, -20, -26, -20, -48);
      x.stroke();
      x.beginPath(); x.moveTo(-44, -44); x.lineTo(-20, -76); x.lineTo(4, -44); x.closePath(); x.fill();
    } else {
      const up = kind !== 'descent';
      x.beginPath();
      if (up) { x.moveTo(-62, 24); x.lineTo(58, 24); x.lineTo(58, -34); } else { x.moveTo(62, 24); x.lineTo(-58, 24); x.lineTo(-58, -34); }
      x.closePath();
      x.fill();
      // Bici sobre la rampa
      x.save();
      x.translate(up ? -8 : 8, -34);
      x.rotate(up ? -0.44 : 0.44);
      x.lineWidth = 5.5;
      for (const cx of [-20, 20]) { x.beginPath(); x.arc(cx, 9, 13, 0, 7); x.stroke(); }
      x.beginPath(); x.moveTo(-20, 9); x.lineTo(-6, -12); x.lineTo(14, -12); x.lineTo(20, 9); x.moveTo(-6, -12); x.lineTo(2, 9); x.lineTo(14, -12); x.stroke();
      x.restore();
      x.font = `900 44px ${FONT}`;
      x.fillText(label, 0, 72);
    }
  });
}

export function chevronTexture() {
  return canvasTexture(128, 160, (x, W, H) => {
    x.fillStyle = '#1c1712'; x.beginPath(); x.roundRect(0, 0, W, H, 12); x.fill();
    x.fillStyle = '#ffc72b'; x.beginPath(); x.roundRect(6, 6, W - 12, H - 12, 8); x.fill();
    x.fillStyle = '#1c1712';
    x.beginPath(); x.moveTo(24, 20); x.lineTo(62, 20); x.lineTo(106, 80); x.lineTo(62, 140); x.lineTo(24, 140); x.lineTo(68, 80); x.closePath(); x.fill();
  });
}

export function bannerTexture(text) {
  return canvasTexture(1024, 160, (x, W, H) => {
    x.fillStyle = '#e8372c'; x.fillRect(0, 0, W, H);
    const s = 20;
    for (let i = 0; i < W / s; i++) for (let j = 0; j < 2; j++) {
      x.fillStyle = (i + j) % 2 ? '#fff' : '#1c1712';
      x.fillRect(i * s, j * s, s, s);
      x.fillRect(i * s, H - s * 2 + j * s, s, s);
    }
    x.fillStyle = '#fff';
    x.font = `900 104px ${FONT}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, W / 2, H / 2 + 11);
  });
}

// --- geometrías ------------------------------------------------------------

export function postGeo() {
  const g = new Geo(makeRng(3));
  g.jitter = 0.03;
  g.tube([0, -0.7, 0], [0, 0.98, 0], 0.09, 0.078, 8, WOOD[2], false);
  g.tube([0, 0.98, 0], [0, 1.04, 0], 0.078, 0.05, 8, WOOD[2]);
  return g.build({ crease: 48 });
}

export function railGeo() { // un metro de largo sobre Z; se estira por instancia
  const g = new Geo(makeRng(4));
  for (const y of [0.42, 0.8]) g.box(0, y, 0.5, 0.06, 0.12, 1, WOOD[2]);
  return g.build();
}

// "Fantasma": el postecito blanco con reflejante de las carreteras.
export function bollardGeo() {
  const g = new Geo(makeRng(5));
  g.jitter = 0.01;
  const white = lin(0xf3efe6);
  g.finish = [0.5, 0, 0, 0];
  g.tube([0, -0.4, 0], [0, 0.62, 0], 0.075, 0.075, 12, white, false);
  g.tube([0, 0.78, 0], [0, 0.9, 0], 0.075, 0.075, 12, white, false);
  g.tube([0, 0.9, 0], [0, 0.94, 0], 0.075, 0.045, 12, white);
  g.finish = [0.3, 0, 0.16, 0];
  g.tube([0, 0.62, 0], [0, 0.78, 0], 0.079, 0.079, 12, lin(0xff5a2c), false);
  return g.build({ crease: 48, parts: true });
}

export function signGeo() {
  const g = new Geo(makeRng(6));
  g.jitter = 0.01;
  g.finish = [0.4, 0.85, 0, 0];
  g.tube([0, -0.6, 0], [0, 2.7, 0], 0.045, 0.045, 12, IRON);
  return g.build({ crease: 48, parts: true });
}

// Farolito de papel. Se prende al oscurecer.
export function lanternGeo() {
  const g = new Geo(makeRng(7));
  g.jitter = 0.02;
  const N = 14;
  const prof = [[0.045, 0.02], [0.1, 0.05], [0.13, 0.11], [0.136, 0.17], [0.125, 0.23], [0.09, 0.285], [0.045, 0.31]];
  for (let i = 0; i + 1 < prof.length; i++) for (let j = 0; j < N; j++) {
    const p = (k, m) => { const f = (m / N) * Math.PI * 2, r = prof[k][0] * (m % 2 ? 0.93 : 1); return [Math.cos(f) * r, prof[k][1], Math.sin(f) * r]; };
    const k = 0.72 + 0.28 * Math.sin(((i + 0.5) / 6) * Math.PI);
    g.finish = [0.8, 0, 0.3 * k, 0];
    g.quad(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), [1, 1, 1], [0, 0.16, 0]);
  }
  g.finish = [0.5, 0.6, 0, 0];
  for (const y of [0.0, 0.305]) g.tube([0, y, 0], [0, y + 0.025, 0], 0.05, 0.05, 10, lin(0x3a2c26));
  g.tube([0, -0.06, 0], [0, 0.0, 0], 0.012, 0.012, 6, lin(0x3a2c26));
  return g.build({ crease: 20, parts: true });
}

export function panelGeo(w, h, y) {
  const g = new PlaneGeometry(w, h);
  g.translate(0, y, 0.06);
  return g;
}

// Dinosaurito de la porra.
export function fanGeo() {
  const g = new Geo(makeRng(8));
  g.jitter = 0.04;
  const w = [1, 1, 1], belly = lin(0xfff0c8), dark = lin(0x221d2b);
  g.blob(0, 0.52, 0, 0.27, 0.36, 0.25, w, { detail: 1 });
  g.blob(0, 0.48, 0.08, 0.2, 0.27, 0.2, belly, { detail: 1 });
  g.loft([{ y: 1.0, z: -0.17, w: 0.15, h: 0.14 }, { y: 1.02, z: 0, w: 0.2, h: 0.18 }, { y: 0.98, z: 0.2, w: 0.16, h: 0.12 }, { y: 0.96, z: 0.31, w: 0.1, h: 0.08 }], 7, w);
  g.tube([0, 0.7, 0], [0, 0.98, -0.02], 0.14, 0.11, 6, w, false);
  for (const s of [1, -1]) {
    g.blob(s * 0.125, 1.11, 0.1, 0.042, 0.052, 0.042, dark);
    g.tube([s * 0.13, 0.3, 0.02], [s * 0.15, 0, 0.05], 0.09, 0.075, 5, w);
    g.box(s * 0.15, 0.03, 0.11, 0.13, 0.07, 0.22, w);
    g.aux = 0.8;
    g.tube([s * 0.21, 0.68, 0.06], [s * 0.4, 0.98, 0.12], 0.05, 0.035, 5, w);
    g.aux = 0;
  }
  g.tube([0, 0.4, -0.18], [0, 0.2, -0.62], 0.13, 0.015, 6, w, false);
  for (let i = 0; i < 4; i++) g.tube([0, 1.12 - i * 0.2, -0.1 - (i % 3) * 0.06], [0, 1.27 - i * 0.2, -0.24 - (i % 3) * 0.05], 0.045, 0, 4, lin(0xffb52e));
  return g.build({ aux: true });
}

export function flagGeo() {
  const g = new Geo(makeRng(9));
  g.tube([0, 0, 0], [0, 1.9, 0], 0.018, 0.018, 4, WOOD[2], false);
  const w = [1, 1, 1];
  for (let i = 0; i < 3; i++) {
    const a = i * 0.24, b = (i + 1) * 0.24, za = Math.sin(i * 1.4) * 0.06, zb = Math.sin((i + 1) * 1.4) * 0.06;
    g.quad([a, 1.38, za], [b, 1.38, zb], [b, 1.86, zb], [a, 1.86, za], w);
  }
  return g.build();
}

export function gateGeo() {
  const g = new Geo(makeRng(10));
  g.jitter = 0.02;
  const red = lin(0xe8372c), cream = lin(0xfff3df);
  g.finish = [0.42, 0, 0, 0];
  for (const s of [1, -1]) {
    for (let i = 0; i < 9; i++) g.tube([s * 4.75, -0.6 + i * 0.64, 0], [s * 4.75, 0.04 + i * 0.64, 0], 0.27, 0.27, 16, i % 2 ? cream : red, i === 8);
    g.finish = [0.24, 0.9, 0.04, 0];
    g.blob(s * 4.75, 5.4, 0, 0.36, 0.36, 0.36, lin(0xffc72b), { detail: 2 });
    g.finish = [0.42, 0, 0, 0];
  }
  const sag = (t) => [-4.6 + t * 9.2, 3.86 - Math.sin(t * Math.PI) * 0.5];
  const flags = [0xffc72b, 0x39a0ed, 0xe8372c, 0x3dac5c, 0xff8a3d];
  g.finish = [0.9, 0, 0, 0];
  for (let i = 0; i < 17; i++) {
    const [x, y] = sag(i / 16);
    g.tri([x - 0.2, y, 0.02], [x + 0.2, y, 0.02], [x, y - 0.44, 0.02], lin(flags[i % 5]));
  }
  // Serie de focos
  g.finish = [0.4, 0, 0.9, 0];
  for (let i = 0; i < 24; i++) {
    const [x, y] = sag((i + 0.5) / 24);
    g.blob(x, y + 0.02, 0.05, 0.05, 0.062, 0.05, lin(0xffd58a));
  }
  return g.build({ crease: 40, parts: true });
}

// Arco de roca natural sobre el camino.
export function archGeo(seed) {
  const rng = makeRng(seed);
  const g = new Geo(rng);
  g.jitter = 0.07;
  const N = 20, S = 14;
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, f = Math.PI * t;
    const R = 7.6, cx = -Math.cos(f) * R, cy = Math.sin(f) * 7.4 - 0.8;
    const thick = 2.9 - Math.sin(f) * 1.5 + (rng() - 0.5) * 0.7;
    const ring = [];
    for (let j = 0; j < S; j++) {
      const a = (j / S) * Math.PI * 2, k = thick * (0.9 + rng() * 0.2);
      const r = Math.cos(a) * k * (Math.cos(a) < 0 ? 0.42 : 0.9);
      ring.push([cx - Math.cos(f) * r, cy + Math.sin(f) * r, Math.sin(a) * k * 0.95]);
    }
    rings.push({ ring, c: [cx, cy, 0] });
  }
  const a = [1, 1, 1], b = [0.8, 0.8, 0.8];
  for (let i = 0; i < N; i++) for (let j = 0; j < S; j++) {
    const k = (j + 1) % S, A = rings[i], B = rings[i + 1];
    const ref = [(A.c[0] + B.c[0]) / 2, (A.c[1] + B.c[1]) / 2, 0];
    const tone = (q) => (Math.sin(q[1] * 2.1) > 0.2 ? a : b);
    g.tri(A.ring[j], A.ring[k], B.ring[k], tone, ref);
    g.tri(A.ring[j], B.ring[k], B.ring[j], tone, ref);
  }
  return g.build({ crease: 36 });
}

// Puente: tablones por un lado, vigas y barandal por otro (cada uno con su veta).
// Queda en coordenadas propias, con X a lo largo del camino.
export function bridgeGeo(s, river) {
  const rng = makeRng(Math.round(s));
  const deck = new Geo(rng);
  const g = new Geo(rng);
  deck.jitter = g.jitter = 0.1;
  const half = 25;
  const w = ROAD.half + 0.95;
  for (let i = -half; i < half; i += 0.5) deck.box(i + 0.25, -0.07 + (rng() - 0.5) * 0.02, (rng() - 0.5) * 0.1, 0.47, 0.13, w * 2, WOOD[rng.int(0, 2)]);
  for (const z of [-w + 0.4, w - 0.4]) g.box(0, -0.36, z, half * 2, 0.46, 0.3, WOOD[1]);
  for (const z of [-w + 0.08, w - 0.08]) {
    for (let i = -half; i <= half; i += 2.5) {
      g.box(i, 0.45, z, 0.17, 1.24, 0.17, WOOD[1]);
      g.box(i, 1.12, z, 0.24, 0.1, 0.24, WOOD[2]);
    }
    g.box(0, 0.98, z, half * 2, 0.12, 0.1, WOOD[0]);
    g.box(0, 0.55, z, half * 2, 0.09, 0.07, WOOD[0]);
  }
  const deep = river.depth;
  for (const x of [-12.5, 0, 12.5]) {
    const d = x === 0 ? deep + 1 : deep * 0.72;
    for (const z of [-1, 1]) g.tube([x, -0.5, z * 3], [x, -d, z * 4.6], 0.21, 0.27, 8, WOOD[1], false);
    for (let y = 2.4; y < d - 1; y += 4) {
      const a = 3 + (y / d) * 1.6, b = 3 + (Math.min(d, y + 4) / d) * 1.6;
      g.box(x, -y, 0, 0.2, 0.24, a * 2, WOOD[0]);
      g.tube([x, -y, -a], [x, -Math.min(d - 0.4, y + 4), b], 0.09, 0.09, 5, WOOD[2], false);
    }
  }
  return [deck.build(), g.build({ crease: 30 })];
}

export function balloonGeo() {
  const g = new Geo(makeRng(12));
  g.jitter = 0.03;
  const N = 20;
  g.finish = [0.6, 0, 0.035, 0]; // de noche, el quemador ilumina la tela
  const prof = [[0, 9.2], [1.9, 8.8], [3.4, 7.6], [4.1, 5.8], [3.9, 4.1], [2.9, 2.2], [1.5, 0.6], [0.9, 0]];
  const a = [1, 1, 1], b = lin(0xfff1d6);
  for (let i = 0; i + 1 < prof.length; i++) for (let j = 0; j < N; j++) {
    const p = (k, m) => { const f = (m / N) * 6.2832; return [Math.cos(f) * prof[k][0], prof[k][1], Math.sin(f) * prof[k][0]]; };
    const col = i === 3 ? b : j % 2 ? a : b;
    g.quad(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), col, [0, 4.6, 0]);
  }
  g.finish = [0.9, 0, 0, 0];
  g.box(0, -2.1, 0, 1.2, 0.9, 1.2, lin(0x9a6b43));
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.tube([x * 0.55, -1.7, z * 0.55], [x * 0.75, 0.1, z * 0.75], 0.03, 0.03, 3, WOOD[1], false);
  return g.build({ crease: 30, parts: true });
}

// Tira pegada al camino (pintas en el empedrado).
export function decalGeo(route, s, len, half) {
  const rows = Math.ceil(len);
  const pos = [], uv = [], nor = [], idx = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    for (const e of [1, -1]) {
      const p = route.point(s + t * len, e * half);
      pos.push(p.px, p.py + 0.035, p.pz);
      nor.push(0, 1, 0);
      uv.push(e > 0 ? 0 : 1, t);
    }
    if (i < rows) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  return g;
}

