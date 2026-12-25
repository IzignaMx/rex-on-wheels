// Todo el sonido se sintetiza: no se descarga ningún archivo.

import { clamp } from './rng.js';

export class Audio {
  constructor(muted) {
    this.muted = muted;
    this.ctx = null;
    this.click = 0;
  }

  // Los navegadores solo permiten sonido después de un toque o tecla.
  unlock() {
    if (this.muted) return null;
    try {
      if (!this.ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        this.ctx = new C();
        this.out = this.ctx.createGain();
        this.out.gain.value = 0.9;
        const lim = this.ctx.createDynamicsCompressor();
        this.out.connect(lim);
        lim.connect(this.ctx.destination);
        this.#ambience();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    } catch {
      return null;
    }
  }

  setMuted(m) {
    this.muted = m;
    if (m) this.ctx?.suspend();
    else this.unlock();
  }

  hush(on) {
    if (this.ctx && !this.muted) on ? this.ctx.suspend() : this.ctx.resume();
  }

  #noiseBuffer(seconds) {
    const c = this.ctx;
    const b = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  #ambience() {
    const c = this.ctx;
    this.noise = this.#noiseBuffer(2);
    const loop = (type, freq, q) => {
      const n = c.createBufferSource();
      n.buffer = this.noise;
      n.loop = true;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      n.connect(f).connect(g).connect(this.out);
      n.start();
      return { f, g };
    };
    this.wind = loop('bandpass', 420, 0.7);
    this.tires = loop('lowpass', 240, 0.4);
    this.crowd = loop('bandpass', 900, 0.8);
  }

  // Viento, llantas, porra y el tic tic de la rueda libre en bajada.
  ambient(dt, { v, air, coasting, crowd, active }) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const on = active ? 1 : 0;
    const k = clamp(v / 24, 0, 1);
    this.wind.g.gain.setTargetAtTime(on * k * k * 0.2, t, 0.15);
    this.wind.f.frequency.setTargetAtTime(320 + k * 620, t, 0.2);
    this.tires.g.gain.setTargetAtTime(on * (air ? 0 : 0.07 + k * 0.11), t, 0.05);
    this.crowd.g.gain.setTargetAtTime(on * crowd * (0.075 + 0.045 * Math.sin(t * 7)), t, 0.12);
    if (crowd > 0.3 && active && Math.random() < dt * 5) this.tone(1500 + Math.random() * 500, 1300, 0.12, 'square', 0.02 * crowd);
    if (coasting && active) {
      this.click += dt * v * 1.5;
      if (this.click > 1) {
        this.click = 0;
        this.burst(0.012, 5200, 0.05, 'highpass');
      }
    }
  }

  tone(f0, f1, dur, type = 'sine', vol = 0.1, delay = 0) {
    const c = this.unlock();
    if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  burst(dur, freq, vol, type = 'lowpass') {
    const c = this.unlock();
    if (!c) return;
    const t = c.currentTime;
    const n = c.createBufferSource();
    n.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    n.connect(f).connect(g).connect(this.out);
    n.start(t, Math.random());
    n.stop(t + dur);
  }

  coin(streak = 0) {
    const f = 988 * 2 ** (Math.min(streak, 12) / 12);
    this.tone(f, f, 0.07, 'square', 0.045);
    this.tone(f * 1.5, f * 1.5, 0.14, 'square', 0.045, 0.06);
  }
  banana() { [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.1, 'triangle', 0.12, i * 0.06)); }
  heart() { [660, 880, 1320].forEach((f, i) => this.tone(f, f, 0.14, 'triangle', 0.12, i * 0.08)); }
  jump() { this.tone(260, 720, 0.2, 'triangle', 0.15); }
  ramp() { this.tone(220, 980, 0.36, 'triangle', 0.17); this.burst(0.12, 900, 0.2); }
  land(k = 1) { this.burst(0.14, 420, 0.16 + 0.12 * k); }
  hit() { this.burst(0.35, 220, 0.6); this.tone(170, 55, 0.35, 'sawtooth', 0.13); }
  mud() { this.burst(0.34, 700, 0.3, 'bandpass'); }
  smash() { this.burst(0.3, 900, 0.32, 'bandpass'); }
  close() { this.tone(700, 1250, 0.09, 'sine', 0.09); }
  fall() { this.tone(420, 80, 1, 'sawtooth', 0.1); }
  ready() { [784, 1175].forEach((f, i) => this.tone(f, f, 0.12, 'triangle', 0.11, i * 0.09)); }
  summit() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, f, 0.22, 'triangle', 0.13, i * 0.09)); }

  roar() {
    const c = this.unlock();
    if (!c) return;
    const t = c.currentTime;
    const D = 1.5;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t);
    o.frequency.linearRampToValueAtTime(135, t + 0.25);
    o.frequency.exponentialRampToValueAtTime(45, t + D);
    const lfo = c.createOscillator();
    const lg = c.createGain();
    lfo.frequency.value = 27;
    lg.gain.value = 22;
    lfo.connect(lg).connect(o.frequency);
    const n = c.createBufferSource();
    n.buffer = this.noise;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 650;
    bp.Q.value = 0.8;
    const ng = c.createGain();
    ng.gain.value = 0.35;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1900, t);
    lp.frequency.exponentialRampToValueAtTime(280, t + D);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.6, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + D);
    o.connect(lp);
    n.connect(bp).connect(ng).connect(lp);
    lp.connect(g).connect(this.out);
    for (const q of [o, lfo, n]) {
      q.start(t);
      q.stop(t + D);
    }
  }
}
