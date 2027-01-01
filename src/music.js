// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Música: una cumbia original que se toca en vivo con las muestras de synth.js.
//
// Se programa compás por compás y cambia con la ruta: en subidas entra más
// percusión, de noche la melodía pasa a la marimba y en un muro suena el cencerro.

// Compás de 16 pasos. Cada melodía es una lista de [paso, nota MIDI, duración].
const VERSE = [
  ['Am', [[0, 69, 2], [2, 72, 2], [4, 76, 3], [8, 76, 2], [10, 74, 2], [12, 72, 2], [14, 74, 2]]],
  ['Am', [[0, 76, 6], [8, 69, 2], [10, 72, 2], [12, 71, 2], [14, 69, 2]]],
  ['Dm', [[0, 74, 2], [2, 77, 2], [4, 81, 3], [8, 81, 2], [10, 79, 2], [12, 77, 2], [14, 76, 2]]],
  ['Am', [[0, 76, 6], [8, 72, 2], [10, 74, 2], [12, 76, 4]]],
  ['E7', [[0, 71, 2], [2, 74, 2], [4, 77, 3], [8, 76, 2], [10, 74, 2], [12, 72, 2], [14, 71, 2]]],
  ['E7', [[0, 68, 2], [2, 71, 2], [4, 76, 6], [12, 74, 2], [14, 71, 2]]],
  ['Am', [[0, 72, 2], [2, 71, 2], [4, 69, 3], [8, 72, 2], [10, 71, 2], [12, 69, 4]]],
  ['Am', [[0, 69, 4], [10, 64, 2], [12, 68, 2], [14, 71, 2]]],
];
const CHORUS = [
  ['F', [[0, 81, 3], [3, 81, 1], [4, 79, 2], [6, 77, 2], [8, 81, 4], [12, 84, 4]]],
  ['C', [[0, 79, 6], [8, 76, 2], [10, 79, 2], [12, 76, 4]]],
  ['G', [[0, 83, 3], [3, 83, 1], [4, 81, 2], [6, 79, 2], [8, 83, 4], [12, 86, 4]]],
  ['Am', [[0, 84, 6], [8, 81, 2], [10, 83, 2], [12, 84, 4]]],
  ['F', [[0, 81, 2], [2, 84, 2], [4, 81, 2], [6, 77, 2], [8, 81, 4], [12, 79, 2], [14, 77, 2]]],
  ['C', [[0, 76, 2], [2, 79, 2], [4, 76, 2], [6, 72, 2], [8, 76, 4], [12, 74, 2], [14, 72, 2]]],
  ['E7', [[0, 71, 2], [2, 74, 2], [4, 80, 4], [8, 77, 2], [10, 76, 2], [12, 74, 2], [14, 71, 2]]],
  ['Am', [[0, 69, 6]]],
];
const BREAK = VERSE.map(([chord]) => [chord, null]); // solo ritmo y marimba
const FORM = [BREAK.slice(0, 4), VERSE, VERSE, CHORUS, BREAK, VERSE, CHORUS, CHORUS, BREAK].flat();

// Raíz y quinta del bajo, y notas del acorde para el arpegio.
const CHORD = {
  Am: [33, 40, [69, 72, 76, 81]], Dm: [38, 33, [69, 74, 77, 81]], E7: [40, 35, [68, 71, 74, 80]],
  F: [41, 36, [69, 72, 77, 81]], C: [36, 43, [67, 72, 76, 79]], G: [43, 38, [67, 71, 74, 79]],
};
const RIFF = [[0, 0], [3, 1], [6, 2], [8, 3], [11, 2], [14, 1]];

export class Music {
  constructor(ctx, kit, out, echo) {
    this.ctx = ctx;
    this.kit = kit;
    this.out = out;
    this.echo = echo;
    this.step = 0;
    this.next = 0;
    this.bar = 0;
    this.bpm = 97;
    this.mood = { heat: 0.3, night: 0, crowd: 0, soft: false };
    // La melodía de acordeón pasa por un filtro común.
    this.reed = ctx.createBiquadFilter();
    this.reed.type = 'lowpass';
    this.reed.frequency.value = 3400;
    this.reed.Q.value = 0.5;
    this.reed.connect(out);
    this.reed.connect(echo);
  }

  // Empieza desde el primer compás.
  rewind() {
    this.step = this.bar = 0;
    this.next = this.ctx.currentTime + 0.12;
  }

  // Deja programado lo que toca hasta `until`. Con un cuarto de segundo de
  // adelanto, un cuadro lento no corta la música.
  plan(until) {
    const now = this.ctx.currentTime;
    if (this.next < now - 0.3) this.next = now + 0.05; // venía de una pausa
    while (this.next < until) {
      this.#beat(this.step, this.next);
      this.next += 15 / this.bpm;
      if (++this.step === 16) {
        this.step = 0;
        this.bar = (this.bar + 1) % FORM.length;
        this.bpm = 95 + this.mood.heat * 9;
      }
    }
  }

  #play(name, t, vol, { pitch = 0, pan = 0, echo = 0 } = {}) {
    const c = this.ctx;
    const n = c.createBufferSource();
    n.buffer = typeof name === 'string' ? this.kit[name] : name;
    n.playbackRate.value = 2 ** (pitch / 12);
    const g = c.createGain();
    g.gain.value = vol;
    n.connect(g);
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(this.out);
    } else g.connect(this.out);
    if (echo) {
      const e = c.createGain();
      e.gain.value = echo;
      g.connect(e).connect(this.echo);
    }
    n.start(Math.max(t, c.currentTime));
  }

  // Dos lengüetas apenas desafinadas, como un acordeón.
  #reed(t, midi, secs, vol) {
    const c = this.ctx;
    const g = c.createGain();
    const f = 440 * 2 ** ((midi - 69) / 12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.018);
    g.gain.setTargetAtTime(vol * 0.72, t + 0.05, 0.12);
    g.gain.setTargetAtTime(0.0001, t + secs, 0.03);
    g.connect(this.reed);
    for (const [type, cents, a] of [['sawtooth', -7, 0.62], ['square', 6, 0.38]]) {
      const o = c.createOscillator();
      const q = c.createGain();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = cents;
      q.gain.value = a;
      o.connect(q).connect(g);
      o.start(t);
      o.stop(t + secs + 0.2);
    }
  }

  #beat(i, at) {
    const { heat, night, crowd, soft } = this.mood;
    const [name, tune] = FORM[this.bar];
    const [root, fifth, notes] = CHORD[name];
    const t = at + Math.random() * 0.004;
    const vary = 0.9 + Math.random() * 0.2;
    const play = (...a) => this.#play(...a);
    const beat = i % 4 === 0;

    // Güiro: chh, chk chk
    if (i % 8 === 0) play('guiroLong', t, 0.72 * vary, { pan: 0.35 });
    if (i % 8 === 4 || i % 8 === 6) play('guiroShort', t, 0.62 * vary, { pan: 0.35 });
    // Bajo de cumbia: raíz, quinta, octava
    const b = [[0, root], [8, fifth], [12, root + 12]].find((q) => q[0] === i);
    if (b) play('bass', t, soft ? 0.24 : 0.29, { pitch: b[1] - 33 });
    if (!soft) {
      if (i % 8 === 0 || (heat > 0.6 && beat)) play('kick', t, 0.36);
      if (i === 4 || i === 12) play('rim', t, 0.42 + heat * 0.26, { pan: -0.1 });
      if (heat > 0.22) {
        if (i === 4) play('congaSlap', t, 0.5, { pan: -0.4 });
        if (i === 6) play('congaHigh', t, 0.4 * vary, { pan: -0.4 });
        if (i === 12) play('congaLow', t, 0.5, { pan: -0.4 });
        if (i === 14) play('congaLow', t, 0.42 * vary, { pan: -0.4 });
      }
      if (heat > 0.5 && i % 2 === 1) play('hat', t, 0.34 * vary, { pan: 0.2 });
      if (beat && crowd > 0.3) play('cowbell', t, 0.42 * crowd, { pan: 0.15 });
      // Redoble que anuncia la siguiente parte
      if (this.bar % 8 === 7 && i >= 12) play(i % 2 ? 'congaSlap' : 'congaHigh', t, 0.3, { pitch: (i - 12) * 1.5, pan: -0.3 });
    }
    // Teclado a contratiempo
    if (i % 4 === 2 && (soft || heat > 0.12)) play(this.kit.stab[name], t, (i % 8 === 2 ? 0.44 : 0.54) * (1 - night * 0.35), { pan: 0.25, echo: 0.16 });

    const wood = soft || night > 0.5;
    if (tune && !soft) {
      for (const [s, midi, len] of tune) {
        if (s !== i) continue;
        if (wood) {
          play('marimba', t, 0.56, { pitch: midi - 69, echo: 0.3 });
          if (len >= 4) play('marimba', t + 30 / this.bpm, 0.26, { pitch: midi - 69 + 12, echo: 0.3 });
        } else this.#reed(t, midi, (len * 15) / this.bpm * 0.86, 0.17);
      }
    } else {
      const r = RIFF.find((q) => q[0] === i);
      if (r) play('marimba', t, 0.56 * vary, { pitch: notes[r[1]] - 69, pan: -0.15, echo: 0.3 });
    }
  }
}

export const SONG = { FORM, CHORD };
