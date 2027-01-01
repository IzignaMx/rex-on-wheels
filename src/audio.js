// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Mezcla y efectos. Todo el sonido se sintetiza: no se descarga ningún archivo.

import { clamp } from './rng.js';
import { Music } from './music.js';
import { bakeKit, bakeSpace } from './synth.js';

// Las monedas suben por la escala pentatónica de La menor, la misma de la música.
const PENTA = [0, 3, 5, 7, 10];

export class Audio {
  // `mode`: 'all' (todo), 'fx' (sin música) u 'off'.
  constructor(mode) {
    this.mode = mode;
    this.ctx = null;
    this.click = 0;
    this.call = 2;
    this.asleep = false;
  }

  get muted() { return this.mode === 'off'; }

  // Calcula las muestras durante la carga, para que el primer toque no se trabe.
  prepare() {
    try {
      this.kit = bakeKit({ sampleRate: 44100, createBuffer: (numberOfChannels, length, sampleRate) => new AudioBuffer({ numberOfChannels, length, sampleRate }) });
    } catch {
      /* se calcularán al primer toque */
    }
  }

  // Los navegadores solo permiten sonido después de un toque o tecla.
  unlock() {
    if (this.muted) return null;
    try {
      // En iPhone el audio web obedece al interruptor de silencio, como si fuera un
      // timbre. Con «playback» suena igual que un video.
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      if (!this.ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        this.ctx = new C({ latencyHint: 'interactive' });
        this.#mixer();
      }
      // También puede quedar en «interrupted» después de una llamada.
      if (this.ctx.state !== 'running' && !this.asleep) this.ctx.resume();
      return this.ctx;
    } catch {
      return null;
    }
  }

  setMode(mode) {
    this.mode = mode;
    if (this.muted) this.ctx?.suspend();
    else this.unlock();
    if (this.ctx) this.mus.gain.setTargetAtTime(mode === 'all' ? 1 : 0, this.ctx.currentTime, 0.05);
  }

  // En pausa o con la pestaña oculta, el audio se detiene por completo.
  hush(on) {
    this.asleep = on;
    if (!this.ctx || this.muted) return;
    if (on) this.ctx.suspend();
    else this.ctx.resume();
  }

  // Efectos, ambiente y música van por separado y se juntan en un compresor suave
  // con un limitador al final: suena parejo y fuerte sin distorsionar.
  #mixer() {
    const c = this.ctx;
    const gain = (v, to) => {
      const g = c.createGain();
      g.gain.value = v;
      g.connect(to);
      return g;
    };
    const press = (threshold, knee, ratio, attack, release, to) => {
      const d = c.createDynamicsCompressor();
      d.threshold.value = threshold;
      d.knee.value = knee;
      d.ratio.value = ratio;
      d.attack.value = attack;
      d.release.value = release;
      d.connect(to);
      return d;
    };
    const limiter = press(-3, 0, 20, 0.001, 0.09, c.destination);
    this.last = limiter;
    const glue = press(-20, 10, 2.6, 0.012, 0.2, limiter);
    this.main = gain(1.4, glue);
    this.fx = gain(1, this.main);
    this.amb = gain(1, this.main);
    this.mus = gain(this.mode === 'all' ? 1 : 0, this.main);
    this.duck = gain(0.9, this.mus); // baja cuando Rex ruge o choca
    const space = c.createConvolver();
    space.buffer = bakeSpace(c);
    space.connect(gain(0.5, this.main));
    this.space = space;
    this.kit ??= bakeKit(c);
    this.music = new Music(c, this.kit, this.duck, gain(1, space));
    this.#ambience();
  }

  #ambience() {
    const c = this.ctx;
    const rate = c.sampleRate;
    const noise = c.createBuffer(1, rate * 2, rate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (buffer, type, freq, q) => {
      const n = c.createBufferSource();
      n.buffer = buffer;
      n.loop = true;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      n.connect(f).connect(g).connect(this.amb);
      n.start();
      return { n, f, g };
    };
    this.wind = loop(noise, 'bandpass', 700, 0.8);
    this.tires = loop(this.kit.gravel, 'highpass', 300, 0.3);
    this.crowd = loop(noise, 'bandpass', 1150, 1.1);
    this.water = loop(noise, 'bandpass', 1500, 0.5);
  }

  // Viento, grava, porra, agua, aves, grillos y el tic tic de la rueda libre.
  // También decide el ánimo de la música.
  ambient(dt, { v, air, coasting, crowd, water = 0, night = 0, heat = 0.3, scene }) {
    if (!this.ctx || this.muted || this.asleep) return;
    const t = this.ctx.currentTime;
    const ride = scene === 'play';
    const on = ride || scene === 'title' ? 1 : 0;
    const k = clamp(v / 24, 0, 1);
    const gust = 0.8 + 0.2 * Math.sin(t * 1.9) + 0.12 * Math.sin(t * 5.3);
    const set = (p, x, tc) => p.setTargetAtTime(x, t, tc);
    set(this.wind.g.gain, on * k ** 1.7 * 0.34 * gust, 0.15);
    set(this.wind.f.frequency, 480 + k * 900, 0.2);
    set(this.tires.g.gain, on * (air ? 0 : 0.07 + k * 0.2), 0.04);
    set(this.tires.n.playbackRate, 0.7 + k * 0.9, 0.1);
    set(this.crowd.g.gain, on * crowd * (0.3 + 0.12 * Math.sin(t * 7)), 0.12);
    set(this.water.g.gain, on * water * 0.16, 0.4);
    if (crowd > 0.3 && ride && Math.random() < dt * 5) this.#hit('cowbell', 0.35 * crowd, { pitch: Math.random() * 7 - 2, pan: Math.random() * 1.6 - 0.8 });
    if (coasting && ride) {
      this.click += dt * v * 1.5;
      if (this.click > 1) {
        this.click = 0;
        this.#hit('click', 0.3, { pan: 0.05 });
      }
    }
    this.call -= dt;
    if (on && this.call < 0) {
      this.call = night > 0.5 ? 0.5 + Math.random() * 0.9 : 2.2 + Math.random() * 5;
      if (night > 0.5) this.#hit('cricket', 0.07 + Math.random() * 0.05, { pitch: Math.random() * 2, pan: Math.random() * 2 - 1, echo: 0.2 });
      else this.#hit('bird', 0.06 + Math.random() * 0.08, { pitch: Math.random() * 7 - 3, pan: Math.random() * 2 - 1, echo: 0.5 });
    }
    const m = this.music;
    Object.assign(m.mood, { heat, night, crowd, soft: !ride });
    if (this.mode === 'all' && scene !== 'crash') m.plan(t + 0.26);
  }

  // Reproduce una muestra con altura, lado y eco.
  #hit(name, vol, { pitch = 0, pan = 0, echo = 0, delay = 0 } = {}) {
    const c = this.unlock();
    if (!c) return;
    const t = c.currentTime + delay;
    const n = c.createBufferSource();
    n.buffer = this.kit[name];
    n.playbackRate.value = 2 ** (pitch / 12);
    const g = c.createGain();
    g.gain.value = vol;
    n.connect(g);
    let end = g;
    if (pan && c.createStereoPanner) {
      end = c.createStereoPanner();
      end.pan.value = clamp(pan, -1, 1);
      g.connect(end);
    }
    end.connect(this.fx);
    if (echo) {
      const e = c.createGain();
      e.gain.value = echo;
      end.connect(e).connect(this.space);
    }
    n.start(t);
  }

  // Tono que sube o baja, con dos armónicos para que se oiga en bocinas chicas.
  #slide(f0, f1, dur, vol, { type = 'triangle', delay = 0 } = {}) {
    const c = this.unlock();
    if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.fx);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  #dip(to, secs) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setTargetAtTime(to, t, 0.03);
    this.duck.gain.setTargetAtTime(0.9, t + secs, 0.35);
  }

  #notes(list, gap, vol, echo = 0.35) {
    list.forEach((n, i) => this.#hit('marimba', vol, { pitch: n, echo, delay: i * gap }));
  }

  // Arranca con un timbrazo: confirma de inmediato que hay sonido.
  go() {
    if (!this.unlock()) return;
    this.#hit('bell', 0.5, { echo: 0.25 });
    this.music.rewind();
  }

  coin(streak = 0) {
    const s = Math.min(streak, 9);
    const n = 12 + PENTA[s % 5] + 12 * Math.floor(s / 5);
    this.#hit('marimba', 0.5, { pitch: n, echo: 0.2 });
    this.#slide(440 * 2 ** ((n + 12) / 12), 440 * 2 ** ((n + 12) / 12), 0.16, 0.1, { type: 'square', delay: 0.045 });
  }
  banana() { this.#notes([3, 7, 12, 15], 0.065, 0.55); }
  heart() { this.#notes([7, 12, 15, 19], 0.09, 0.55); this.#hit('bell', 0.2, { delay: 0.3 }); }
  jump() { this.#hit('whoosh', 0.42, { pitch: 3 }); this.#slide(330, 880, 0.2, 0.26); }
  ramp() { this.#hit('whoosh', 0.7, { pitch: -3 }); this.#slide(260, 1250, 0.45, 0.3); }
  land(k = 1) { this.#hit('crunch', 0.16 + 0.4 * k, { pitch: 4 - 3 * k }); }
  hit() { this.#hit('crunch', 1); this.#hit('rocks', 0.45, { pitch: 2, delay: 0.05 }); this.#dip(0.3, 0.45); }
  mud() { this.#hit('splat', 0.75); }
  splash(k = 1) { this.#hit('splat', 0.5 * k, { pitch: 5 }); this.#hit('whoosh', 0.3 * k, { pitch: 7, delay: 0.03 }); }
  smash() { this.#hit('rocks', 0.85, { echo: 0.4, delay: 0.12 }); }
  close() { this.#hit('bell', 0.34, { pitch: 2 }); }
  fall() { this.#slide(760, 150, 0.85, 0.24, { type: 'sawtooth' }); this.#hit('crunch', 0.8, { pitch: -3, delay: 0.5, echo: 0.3 }); this.#dip(0.0001, 2.4); }
  ready() { this.#notes([12, 19, 24], 0.08, 0.5); }
  summit() { this.#notes([3, 7, 10, 15, 19, 22, 27], 0.09, 0.6, 0.6); this.#hit('bell', 0.35, { delay: 0.66, echo: 0.5 }); this.#dip(0.5, 0.9); }
  roar() { this.#hit('roar', 1.15, { echo: 0.75 }); this.#dip(0.22, 1.3); }
  // El mismo rugido regresa desde la montaña de enfrente.
  echoes() { this.#hit('roar', 0.16, { pitch: -1, delay: 0.62, echo: 0.9, pan: 0.5 }); }
}
