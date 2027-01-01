// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Instrumentos y ruidos. Cada uno se calcula una sola vez como muestra corta y
// luego se reproduce a otra altura: en el celular cuesta mucho menos que sintetizar
// cada nota en vivo.
//
// Las bocinas de celular casi no reproducen nada por debajo de 500 Hz. Por eso todo
// golpe grave lleva también un ataque o armónicos arriba de 1 kHz.

const TAU = Math.PI * 2;
const sin = (f, t) => Math.sin(TAU * f * t);
const fall = (t, k) => Math.exp(-t * k);

// Ruido repetible, para que las muestras salgan iguales en todos los equipos.
function hiss(seed = 7) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  };
}

// Filtro de banda de dos polos (RBJ) para dar color al ruido dentro de la muestra.
function band(rate, freq, q) {
  const w = (TAU * freq) / rate;
  const al = Math.sin(w) / (2 * q);
  const a0 = 1 + al;
  const [b0, a1, a2] = [al / a0, (-2 * Math.cos(w)) / a0, (1 - al) / a0];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = b0 * (x - x2) - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

function bake(ctx, secs, peak, fn) {
  const rate = ctx.sampleRate;
  const n = Math.ceil(secs * rate);
  const buffer = ctx.createBuffer(1, n, rate);
  const d = buffer.getChannelData(0);
  let top = 1e-6;
  for (let i = 0; i < n; i++) {
    d[i] = fn(i / rate, i);
    top = Math.max(top, Math.abs(d[i]));
  }
  const end = Math.min(n, Math.round(rate * 0.004)); // sin chasquido al cortar
  for (let i = 0; i < n; i++) d[i] *= (peak / top) * Math.min(1, (n - i) / end);
  return buffer;
}

// Güiro: una fila de raspones cortos. `n` raspones repartidos en `secs`.
function scrape(ctx, secs, n, peak) {
  const r = hiss(31);
  const f = band(ctx.sampleRate, 3900, 1.6);
  const g = band(ctx.sampleRate, 2500, 2.2);
  return bake(ctx, secs + 0.03, peak, (t) => {
    const k = Math.min(1, t / secs) ** 0.86 * n;
    const env = t < secs ? fall(k % 1, 4.6) * (0.55 + 0.45 * Math.sin((Math.PI * t) / secs)) : 0;
    const x = r() * env;
    return f(x) + g(x) * 0.8;
  });
}

const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);

export function bakeKit(ctx) {
  const rate = ctx.sampleRate;
  const noise = (seed) => hiss(seed);
  const kit = {};

  kit.kick = (() => {
    const r = noise(3);
    const f = band(rate, 2600, 0.8);
    let ph = 0;
    return bake(ctx, 0.3, 0.9, (t) => {
      ph += (TAU * (50 + 150 * fall(t, 34))) / rate;
      return Math.tanh(Math.sin(ph) * fall(t, 11) * 1.7) + f(r()) * fall(t, 230) * 1.6;
    });
  })();
  kit.rim = (() => {
    const r = noise(5);
    const f = band(rate, 2300, 1.1);
    return bake(ctx, 0.14, 0.8, (t) => f(r()) * fall(t, 42) * 2.2 + sin(430, t) * fall(t, 60) * 0.5 + sin(1710, t) * fall(t, 95) * 0.3);
  })();
  kit.hat = (() => {
    const r = noise(9);
    const f = band(rate, 9000, 0.7);
    return bake(ctx, 0.07, 0.6, (t) => f(r()) * fall(t, 75));
  })();
  const conga = (f0, secs, slap) => {
    const r = noise(13 + f0);
    const f = band(rate, slap ? 2100 : 1400, 0.9);
    let ph = 0;
    return bake(ctx, secs, 0.8, (t) => {
      ph += (TAU * f0 * (1 + 0.35 * fall(t, 70))) / rate;
      return Math.sin(ph) * fall(t, slap ? 30 : 15) + Math.sin(ph * 1.59) * fall(t, 34) * 0.42 + f(r()) * fall(t, slap ? 70 : 170) * (slap ? 3 : 1.2);
    });
  };
  kit.congaLow = conga(205, 0.34, false);
  kit.congaHigh = conga(292, 0.28, false);
  kit.congaSlap = conga(330, 0.13, true);
  kit.guiroLong = scrape(ctx, 0.19, 15, 0.7);
  kit.guiroShort = scrape(ctx, 0.07, 6, 0.6);
  kit.cowbell = (() => {
    const f = band(rate, 2000, 0.6);
    const sq = (x, t) => Math.sign(sin(x, t));
    return bake(ctx, 0.26, 0.6, (t) => f((sq(587, t) + sq(845, t) * 0.8) * (fall(t, 14) * 0.6 + fall(t, 70))));
  })();

  // Marimba en La4: los modos de una barra de madera no son armónicos exactos.
  kit.marimba = (() => {
    const r = noise(17);
    const f = band(rate, 2900, 1);
    return bake(ctx, 0.9, 0.85, (t) => sin(440, t) * fall(t, 6.5) + sin(440 * 3.93, t) * fall(t, 17) * 0.34 + sin(440 * 9.3, t) * fall(t, 60) * 0.12 + f(r()) * fall(t, 190) * 0.9);
  })();
  // Bajo en La1, saturado para que se adivine aunque la bocina no llegue tan abajo.
  kit.bass = bake(ctx, 0.75, 0.85, (t) => {
    let x = 0;
    for (let h = 1; h <= 14; h++) x += (sin(55 * h, t) / h) * fall(t, 1.6 + h * 0.75);
    return Math.tanh(x * 2.4) * Math.min(1, t * 260) * fall(t, 2.1);
  });
  // Timbre de bici: dos campanadas muy juntas.
  kit.bell = (() => {
    const ding = (t) => (t < 0 ? 0 : (sin(2093, t) + sin(2093 * 1.504, t) * 0.55 + sin(2093 * 2.41, t) * 0.38 + sin(2093 * 3.73, t) * 0.2) * fall(t, 7) * Math.min(1, t * 1800));
    return bake(ctx, 0.9, 0.7, (t) => ding(t) * 0.7 + ding(t - 0.085));
  })();
  // Acordes cortos de teclado, a contratiempo.
  const stab = (notes) => bake(ctx, 0.17, 0.6, (t) => {
    let x = 0;
    for (const n of notes) for (let h = 1; h <= 9; h++) x += sin(freq(n) * h * (1 + h * 0.0004), t) / h ** 1.15;
    return x * Math.min(1, t * 500) * fall(t, 17);
  });
  kit.stab = { Am: stab([60, 64, 69]), Dm: stab([62, 65, 69]), E7: stab([62, 68, 71]), F: stab([60, 65, 69]), C: stab([60, 64, 67]), G: stab([62, 67, 71]) };

  // ---------------------------------------------------------------- ruidos del juego

  // Grava que truena bajo las llantas: granitos sueltos, en un ciclo sin costura.
  kit.gravel = (() => {
    const r = noise(23);
    const secs = 1.6;
    const n = Math.ceil(secs * rate);
    const d = new Float32Array(n);
    for (let k = 0; k < 420; k++) {
      const at = Math.floor(((r() + 1) / 2) * n);
      const f = band(rate, 1100 + (r() + 1) * 1500, 2.4);
      const a = 0.25 + ((r() + 1) / 2) ** 3;
      for (let i = 0; i < rate * 0.016; i++) d[(at + i) % n] += f(r()) * fall(i / rate, 260) * a * 3;
    }
    return bake(ctx, secs, 0.8, (t, i) => d[i]);
  })();
  kit.crunch = (() => {
    const r = noise(29);
    const lo = band(rate, 700, 0.7);
    const hi = band(rate, 2400, 0.9);
    return bake(ctx, 0.5, 0.95, (t) => {
      const x = r();
      return Math.tanh((lo(x) * fall(t, 9) * 2.4 + hi(x) * fall(t, 20) * 2) * 1.5) + (sin(1180, t) + sin(1873, t) * 0.7 + sin(2770, t) * 0.5) * fall(t, 16) * 0.22 + sin(96 * (1 + fall(t, 30)), t) * fall(t, 12) * 0.9;
    });
  })();
  kit.rocks = (() => {
    const r = noise(37);
    const hits = [0, 0.05, 0.09, 0.16, 0.21, 0.31, 0.42].map((at, i) => ({ at, f: band(rate, 620 + ((i * 733) % 1900), 1.1), a: 1 - i * 0.1 }));
    return bake(ctx, 0.75, 0.9, (t) => hits.reduce((x, h) => x + (t >= h.at ? h.f(r()) * fall(t - h.at, 24) * h.a * 3 : 0), 0));
  })();
  kit.splat = (() => {
    const r = noise(41);
    const f = band(rate, 950, 0.9);
    const g = band(rate, 1900, 1.4);
    let ph = 0;
    return bake(ctx, 0.42, 0.9, (t) => {
      ph += (TAU * (240 + 420 * Math.abs(Math.sin(t * 38)) * fall(t, 6))) / rate;
      const x = r();
      return f(x) * fall(t, 9) * 2.2 + g(x) * fall(t, 26) * 1.6 + Math.sin(ph) * fall(t, 11) * 0.6;
    });
  })();
  kit.whoosh = (() => {
    const r = noise(43);
    const parts = [700, 1200, 2000, 3200].map((f) => band(rate, f, 1.3));
    return bake(ctx, 0.5, 0.8, (t) => {
      const k = t / 0.5;
      const x = r();
      return parts.reduce((s, f, i) => s + f(x) * Math.exp(-(((k - 0.2 - i * 0.17) / 0.2) ** 2)), 0);
    });
  })();
  kit.click = (() => {
    const r = noise(47);
    const f = band(rate, 4200, 2);
    return bake(ctx, 0.03, 0.7, (t) => f(r()) * fall(t, 240) + sin(3100, t) * fall(t, 380) * 0.3);
  })();
  kit.roar = bakeRoar(ctx);
  // Aves de día y grillos de noche, lejos del camino.
  kit.bird = bake(ctx, 0.62, 0.6, (t) => {
    const k = Math.floor(t / 0.155);
    const u = (t % 0.155) / 0.155;
    if (k > 3 || u > 0.72) return 0;
    const f = 2900 + k * 210 + 900 * Math.sin(u * 4.4);
    return Math.sin(TAU * f * (t % 0.155)) * Math.sin((Math.PI * u) / 0.72) ** 2;
  });
  kit.cricket = bake(ctx, 0.5, 0.5, (t) => {
    const u = (t % 0.055) / 0.055;
    return t < 0.22 ? sin(4350, t) * Math.sin(Math.PI * Math.min(1, u * 1.5)) ** 2 : 0;
  });
  return kit;
}

// El rugido: garganta (sierra con temblor) por tres formantes, aire y saturación.
function bakeRoar(ctx) {
  const rate = ctx.sampleRate;
  const r = hiss(53);
  const secs = 1.75;
  const tract = [[520, 2.2, 1], [1050, 3, 0.85], [2150, 3.2, 0.5]].map(([f, q, a]) => ({ f: band(rate, f, q), a }));
  const air = band(rate, 1700, 0.7);
  let ph = 0;
  let sub = 0;
  return bake(ctx, secs, 0.98, (t) => {
    const k = t / secs;
    const pitch = 84 + 92 * Math.sin(Math.min(1, k * 1.25) * Math.PI * 0.82) + 9 * sin(26, t) + 5 * sin(41, t);
    ph = (ph + pitch / rate) % 1;
    sub = (sub + pitch / 2 / rate) % 1;
    const growl = 0.66 + 0.34 * Math.sin(TAU * 31 * t + 1.4 * sin(7, t));
    const x = ((ph * 2 - 1) * 0.8 + (sub * 2 - 1) * 0.45) * growl + r() * 0.42;
    const y = tract.reduce((s, q) => s + q.f(x) * q.a, 0) + air(r()) * 0.16;
    const env = Math.min(1, t / 0.09) * (k < 0.62 ? 1 : ((1 - k) / 0.38) ** 1.5);
    return Math.tanh(y * 3.4) * env;
  });
}

// Eco corto de montaña para el reverberador.
export function bakeSpace(ctx, secs = 1.3) {
  const rate = ctx.sampleRate;
  const n = Math.ceil(secs * rate);
  const b = ctx.createBuffer(2, n, rate);
  for (let c = 0; c < 2; c++) {
    const r = hiss(61 + c * 17);
    const d = b.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      lp += (r() - lp) * (0.62 - 0.42 * (t / secs));
      d[i] = lp * Math.exp(-t * 4.6) * Math.min(1, t * 140);
    }
  }
  return b;
}
