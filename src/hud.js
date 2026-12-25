// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Tablero, letreros y menús.

import { clamp, lerp } from './rng.js';

const $ = (id) => document.getElementById(id);
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.2C5.4 16 2 12.6 2 8.4 2 5.3 4.4 3 7.3 3c1.9 0 3.6 1 4.7 2.6C13.1 4 14.8 3 16.7 3 19.6 3 22 5.3 22 8.4c0 4.2-3.4 7.6-10 12.8z"/></svg>';

// Color de cada pendiente, como en los perfiles de ciclismo.
const grade = (g) => (g > 0.15 ? '#ff4d3d' : g > 0.085 ? '#ff8a2b' : g > 0.035 ? '#ffc72b' : g < -0.035 ? '#7fd4ff' : '#c9f0d8');

export class Hud {
  constructor(text) {
    this.text = text;
    this.el = Object.fromEntries(['score', 'coins', 'speed', 'hearts', 'pct', 'secName', 'secLeft', 'profile', 'toast', 'roar', 'sprint', 'ahead', 'aheadList', 'best', 'stats', 'newBest'].map((k) => [k, $(k)]));
    this.el.hearts.innerHTML = HEART.repeat(3);
    this.hearts = [...this.el.hearts.children];
    this.ctx = this.el.profile.getContext('2d');
    this.last = {};
    this.queue = [];
    this.floor = null;
    this.range = 40;
  }

  set(key, value) {
    if (this.last[key] === value) return;
    this.last[key] = value;
    this.el[key].textContent = value;
  }

  lives(n) {
    this.hearts.forEach((h, i) => h.classList.toggle('off', i >= n));
    this.el.hearts.setAttribute('aria-label', `${n}/3`);
  }

  meters(roar, energy, tired) {
    this.el.roar.style.setProperty('--m', roar.toFixed(3));
    this.el.roar.classList.toggle('ready', roar >= 1);
    this.el.sprint.style.setProperty('--m', energy.toFixed(3));
    this.el.sprint.classList.toggle('tired', tired);
  }

  // kind: aviso (amarillo), guia (verde), alto (rojo)
  toast(msg, kind = 'aviso', extra = '') {
    const t = this.el.toast;
    clearTimeout(this.timer);
    t.className = '';
    void t.offsetWidth;
    t.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = msg;
    t.append(b);
    if (extra) {
      const i = document.createElement('span');
      i.textContent = extra;
      t.append(i);
    }
    t.className = `${kind} show`;
    this.timer = setTimeout(() => { t.className = kind; }, 1250);
  }

  ride({ score, coins, speed, route, s }) {
    this.set('score', score.toLocaleString(this.text.lang === 'es' ? 'es-MX' : 'en-US'));
    this.set('coins', String(coins));
    this.set('speed', String(speed));
    const g = route.at(s + 2).g;
    this.set('pct', `${Math.abs(g * 100).toFixed(0)}%`);
    this.el.pct.dataset.dir = g > 0.02 ? 'up' : g < -0.02 ? 'down' : 'flat';
    const q = route.sectionAt(s);
    const n = q.type.startsWith('hairpins') && q.count ? `${this.text.t.sections[q.type]} ×${q.count}` : this.text.t.sections[q.type];
    this.set('secName', n);
    this.set('secLeft', `${Math.max(0, Math.round((q.s1 - s) / 10) * 10)} m`);
    this.#profile(route, s);
  }

  // Altimetría de los próximos 380 m.
  #profile(route, s) {
    const c = this.el.profile;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const x = this.ctx;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, w, h);
    const back = 46;
    const ahead = 380;
    const N = 64;
    const pts = [];
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i <= N; i++) {
      const p = route.at(Math.max(0, s - back + ((back + ahead) * i) / N));
      pts.push([(i / N) * w, p.y, p.g]);
      lo = Math.min(lo, p.y);
      hi = Math.max(hi, p.y);
    }
    const range = Math.max(26, hi - lo);
    this.range = lerp(this.range, range, 0.15);
    this.floor = this.floor === null ? lo : lerp(this.floor, lo, 0.15);
    const y = (v) => h - 5 - clamp((v - this.floor) / this.range, -0.1, 1.05) * (h - 13);
    for (let i = 0; i < N; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      x.fillStyle = grade((a[2] + b[2]) / 2);
      x.globalAlpha = a[0] < (back / (back + ahead)) * w ? 0.35 : 1;
      x.beginPath();
      x.moveTo(a[0], h);
      x.lineTo(a[0], y(a[1]));
      x.lineTo(b[0] + 0.6, y(b[1]));
      x.lineTo(b[0] + 0.6, h);
      x.fill();
    }
    x.globalAlpha = 1;
    const mx = (back / (back + ahead)) * w;
    const my = y(route.at(s).y);
    x.fillStyle = '#fffdf5';
    x.strokeStyle = '#0b4d35';
    x.lineWidth = 2;
    x.beginPath();
    x.arc(mx, my - 3, 5, 0, 7);
    x.fill();
    x.stroke();
  }

  // Letrero del inicio: lo que viene en esta ruta y a qué distancia.
  ahead(route, s) {
    route.ensure(s + 1700);
    const rows = [];
    const seen = new Set();
    for (const q of route.sections) {
      if (q.s0 < s + 25 || rows.length >= 3 || seen.has(q.type) || q.type === 'warm') continue;
      seen.add(q.type);
      const steep = ['climb', 'wall', 'descent'].includes(q.type) ? `${Math.round(Math.abs(q.g) * 100)}%` : q.count ? `×${q.count}` : '';
      rows.push([this.text.t.sections[q.type], steep, `${Math.round((q.s0 - s) / 10) * 10} m`]);
    }
    const key = JSON.stringify(rows);
    if (key === this.last.ahead) return;
    this.last.ahead = key;
    this.el.aheadList.replaceChildren(...rows.map(([name, note, dist]) => {
      const li = document.createElement('li');
      const a = document.createElement('span');
      a.textContent = name;
      if (note) {
        const i = document.createElement('i');
        i.textContent = note;
        a.append(' ', i);
      }
      const b = document.createElement('b');
      b.textContent = dist;
      li.append(a, b);
      return li;
    }));
  }

  results(rows, isBest) {
    this.el.newBest.hidden = !isBest;
    this.el.stats.replaceChildren(...rows.map(([name, value]) => {
      const d = document.createElement('div');
      const a = document.createElement('dt');
      const b = document.createElement('dd');
      a.textContent = name;
      b.textContent = value;
      d.append(a, b);
      return d;
    }));
  }
}
