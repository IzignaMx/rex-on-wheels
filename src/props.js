// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Mobiliario del camino: cercas, señales, porra, puente, arcos y texturas
// dibujadas en canvas (no se descarga ninguna imagen).

import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, Matrix4, PlaneGeometry, RepeatWrapping, SRGBColorSpace } from '../vendor/three/three.js';
import { ROAD } from './config.js';
import { Geo, lin } from './gfx.js';
import { clamp, makeRng } from './rng.js';

const WOOD = [lin(0x9a6b43), lin(0x8a5d39), lin(0xa97a50)];
const IRON = lin(0x8d949c);

export function canvasTexture(w, h, draw, { repeat = false, anisotropy = 4 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = anisotropy;
  if (repeat) t.wrapT = RepeatWrapping;
  return t;
}

// Terracería: huellas claras de llanta, piedritas y manchas.
export function dirtTexture(anisotropy) {
  return canvasTexture(512, 512, (x, W, H) => {
    const r = makeRng(77);
    x.fillStyle = '#e4dcd2';
    x.fillRect(0, 0, W, H);
    // Repite hacia arriba y abajo para que la unión no se note.
    const wrap = (fn, y, pad) => { fn(y); if (y < pad) fn(y + H); if (y > H - pad) fn(y - H); };
    for (let i = 0; i < 90; i++) {
      const cx = r() * W, s = 26 + r() * 70;
      wrap((y) => {
        const g = x.createRadialGradient(cx, y, 0, cx, y, s);
        const dark = r() < 0.5;
        g.addColorStop(0, dark ? 'rgba(150,124,100,.17)' : 'rgba(255,250,240,.2)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g;
        x.fillRect(cx - s, y - s, s * 2, s * 2);
      }, r() * H, 100);
    }
    // Huellas de llanta: dos franjas claras de borde difuso, con zigzag suave.
    for (const c of [0.35, 0.65]) for (let y = 0; y < H; y += 2) {
      const cx = (c + 0.007 * Math.sin((y / H) * Math.PI * 4 + c * 9)) * W, w = 0.085 * W;
      const g = x.createLinearGradient(cx - w, 0, cx + w, 0);
      g.addColorStop(0, 'rgba(255,248,236,0)');
      g.addColorStop(0.5, 'rgba(255,248,236,.42)');
      g.addColorStop(1, 'rgba(255,248,236,0)');
      x.fillStyle = g;
      x.fillRect(cx - w, y, w * 2, 2);
    }
    // Arena y grava fina; pocas piedras grandes y casi todas hacia las orillas.
    for (let i = 0; i < 5200; i++) {
      x.fillStyle = r() < 0.5 ? 'rgba(110,84,62,.2)' : 'rgba(255,250,240,.26)';
      x.fillRect(r() * W, r() * H, 1 + r() * 1.6, 1 + r() * 1.6);
    }
    for (let i = 0; i < 300; i++) {
      const u = r() < 0.7 ? (r() < 0.5 ? r() * 0.24 : 1 - r() * 0.24) : r();
      const px = u * W, s = 1.1 + r() ** 4 * 4.2, a = r() * 3.14, tone = 168 + r() * 66;
      wrap((y) => {
        x.fillStyle = 'rgba(92,66,46,.34)';
        x.beginPath(); x.ellipse(px + s * 0.3, y + s * 0.4, s, s * 0.8, a, 0, 7); x.fill();
        x.fillStyle = `rgb(${tone + 14},${tone + 4},${tone - 8})`;
        x.beginPath(); x.ellipse(px, y, s, s * 0.8, a, 0, 7); x.fill();
      }, r() * H, 12);
    }
  }, { repeat: true, anisotropy });
}

// Empedrado para los muros.
export function cobbleTexture(anisotropy) {
  return canvasTexture(512, 512, (x, W, H) => {
    const r = makeRng(31);
    x.fillStyle = '#8f7d6c';
    x.fillRect(0, 0, W, H);
    const rows = 20, cols = 24;
    for (let j = 0; j < rows; j++) for (let i = -1; i <= cols; i++) {
      const cw = W / cols, ch = H / rows;
      const cx = (i + (j % 2) * 0.5 + 0.5 + (r() - 0.5) * 0.18) * cw;
      const cy = (j + 0.5) * ch;
      const rx = cw * (0.43 + r() * 0.06), ry = ch * (0.41 + r() * 0.05);
      const t = 176 + r() * 44, w = 6 + (r() - 0.5) * 18;
      x.fillStyle = 'rgba(62,48,38,.42)';
      x.beginPath(); x.ellipse(cx + 1.5, cy + 2.5, rx, ry, 0, 0, 7); x.fill();
      const g = x.createRadialGradient(cx - rx * 0.3, cy - ry * 0.4, 1, cx, cy, rx * 1.15);
      g.addColorStop(0, `rgb(${t + 26 + w},${t + 20},${t + 12 - w})`);
      g.addColorStop(1, `rgb(${t - 18 + w},${t - 25},${t - 34 - w})`);
      x.fillStyle = g;
      x.beginPath(); x.ellipse(cx, cy, rx, ry, (r() - 0.5) * 0.3, 0, 7); x.fill();
    }
  }, { repeat: true, anisotropy });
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
  g.tube([0, -0.7, 0], [0, 0.98, 0], 0.085, 0.075, 6, WOOD[1], false);
  g.tube([0, 0.98, 0], [0, 1.06, 0], 0.075, 0.03, 6, WOOD[2]);
  return g.build();
}

export function railGeo() { // un metro de largo sobre Z; se estira por instancia
  const g = new Geo(makeRng(4));
  for (const y of [0.42, 0.8]) g.box(0, y, 0.5, 0.06, 0.12, 1, WOOD[0]);
  return g.build();
}

// "Fantasma": el postecito blanco con reflejante de las carreteras.
export function bollardGeo() {
  const g = new Geo(makeRng(5));
  const white = lin(0xf3efe6);
  g.tube([0, -0.4, 0], [0, 0.62, 0], 0.075, 0.075, 6, white, false);
  g.tube([0, 0.62, 0], [0, 0.78, 0], 0.079, 0.079, 6, lin(0xff5a2c), false);
  g.tube([0, 0.78, 0], [0, 0.92, 0], 0.075, 0.066, 6, white);
  return g.build();
}

export function signGeo() {
  const g = new Geo(makeRng(6));
  g.tube([0, -0.6, 0], [0, 2.7, 0], 0.045, 0.045, 6, IRON);
  return g.build();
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
  g.jitter = 0.04;
  const red = lin(0xe8372c), cream = lin(0xfff3df);
  for (const s of [1, -1]) {
    for (let i = 0; i < 9; i++) g.tube([s * 4.75, -0.6 + i * 0.64, 0], [s * 4.75, 0.04 + i * 0.64, 0], 0.27, 0.27, 9, i % 2 ? cream : red, i === 8);
    g.blob(s * 4.75, 5.4, 0, 0.36, 0.36, 0.36, lin(0xffc72b), { detail: 1 });
  }
  const flags = [0xffc72b, 0x39a0ed, 0xe8372c, 0x3dac5c, 0xff8a3d];
  for (let i = 0; i < 17; i++) {
    const t = i / 16, x = -4.6 + t * 9.2, y = 3.86 - Math.sin(t * Math.PI) * 0.5;
    g.tri([x - 0.2, y, 0.02], [x + 0.2, y, 0.02], [x, y - 0.44, 0.02], lin(flags[i % 5]));
  }
  return g.build();
}

// Arco de roca natural sobre el camino.
export function archGeo(seed) {
  const rng = makeRng(seed);
  const g = new Geo(rng);
  g.jitter = 0.07;
  const N = 13, S = 8;
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, f = Math.PI * t;
    const R = 7.6, cx = -Math.cos(f) * R, cy = Math.sin(f) * 7.4 - 0.8;
    const thick = 2.9 - Math.sin(f) * 1.5 + (rng() - 0.5) * 0.7;
    const ring = [];
    for (let j = 0; j < S; j++) {
      const a = (j / S) * Math.PI * 2, k = thick * (0.84 + rng() * 0.34);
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
  return g.build();
}

// Puente: tablones, barandal y caballetes. Se construye sobre el tramo real.
export function bridgeGeo(route, s, river) {
  const rng = makeRng(Math.round(s));
  const g = new Geo(rng);
  g.jitter = 0.13;
  const half = 25;
  const o = route.point(s, 0);
  const yaw = new Matrix4().makeRotationY(-o.h).setPosition(o.x, o.y, o.z);
  g.at(yaw, () => {
    const w = ROAD.half + 0.95;
    for (let i = -half; i < half; i += 0.5) g.box(i + 0.25, -0.07 + (rng() - 0.5) * 0.02, (rng() - 0.5) * 0.1, 0.45, 0.13, w * 2, WOOD[rng.int(0, 2)]);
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
      for (const z of [-1, 1]) g.tube([x, -0.5, z * 3], [x, -d, z * 4.6], 0.21, 0.27, 6, WOOD[1], false);
      for (let y = 2.4; y < d - 1; y += 4) {
        const a = 3 + (y / d) * 1.6, b = 3 + (Math.min(d, y + 4) / d) * 1.6;
        g.box(x, -y, 0, 0.2, 0.24, a * 2, WOOD[0]);
        g.tube([x, -y, -a], [x, -Math.min(d - 0.4, y + 4), b], 0.09, 0.09, 4, WOOD[2], false);
      }
    }
  });
  return g.build();
}

export function balloonGeo() {
  const g = new Geo(makeRng(12));
  g.jitter = 0.03;
  const N = 14;
  const prof = [[0, 9.2], [1.9, 8.8], [3.4, 7.6], [4.1, 5.8], [3.9, 4.1], [2.9, 2.2], [1.5, 0.6], [0.9, 0]];
  const a = [1, 1, 1], b = lin(0xfff1d6);
  for (let i = 0; i + 1 < prof.length; i++) for (let j = 0; j < N; j++) {
    const p = (k, m) => { const f = (m / N) * 6.2832; return [Math.cos(f) * prof[k][0], prof[k][1], Math.sin(f) * prof[k][0]]; };
    const col = i === 3 ? b : j % 2 ? a : b;
    g.quad(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), col, [0, 4.6, 0]);
  }
  g.box(0, -2.1, 0, 1.2, 0.9, 1.2, lin(0x9a6b43));
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.tube([x * 0.55, -1.7, z * 0.55], [x * 0.75, 0.1, z * 0.75], 0.03, 0.03, 3, WOOD[1], false);
  return g.build();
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

export { DoubleSide, clamp };
