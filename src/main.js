// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Arranque, ciclo principal y reglas de la partida.

import { Color, Matrix4, NeutralToneMapping, PCFShadowMap, Scene, Vector3, WebGLRenderer } from '../vendor/three/three.js';
import { Audio } from './audio.js';
import { biomeAt } from './biomes.js';
import { Chase } from './camera.js';
import { RIDE } from './config.js';
import { Fx } from './fx.js';
import { U, WRAP } from './gfx.js';
import { Hud } from './hud.js';
import { I18N, pickLang } from './i18n.js';
import { Input } from './input.js';
import { Course } from './objects.js';
import { DETAIL } from './materials.js';
import { jump, makeRider, stepRider } from './physics.js';
import { Pipeline } from './pipeline.js';
import { Governor, LEVELS, TIERS, chooseTier } from './quality.js';
import { Rex } from './rex.js';
import { clamp, damp, smoothstep } from './rng.js';
import { Route } from './route.js';
import { Sky } from './sky.js';
import { RAMP_POWER } from './spawner.js';
import { store } from './store.js';
import { makeSurfaces } from './surfaces.js';
import { Terrain } from './terrain.js';
import { Mirror, SKIP, splashAt } from './water.js';
import { World } from './world.js';

const $ = (id) => document.getElementById(id);
const body = document.body;
const query = new URLSearchParams(location.search);
const debug = query.has('debug') || location.hash === '#debug';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(any-pointer: coarse)').matches;
const manual = query.has('manual'); // las pruebas avanzan el juego a mano
const START = 78; // metros de camino ya construidos detrás de Rex
let asked = LEVELS.includes(store.get('graficos', 'auto')) ? store.get('graficos', 'auto') : 'auto';

const text = { lang: pickLang(store.get('lang', null), navigator.language || 'es'), t: null };
text.t = I18N[text.lang];

const SOUND = ['all', 'fx', 'off'];
const audio = new Audio(SOUND.find((m) => m === store.get('sound', null)) ?? (store.get('muted', false) ? 'off' : 'all'));
const hud = new Hud(text);
const scene = new Scene();
const chase = new Chase(calm);

let renderer;
let pipeline;
let mirror;
let tier;
let route;
let terrain;
let world;
let sky;
let rex;
let course;
let fx;
let input;

let state = 'load';
let time = 0;
let rider = makeRider(START);
let best = store.get('best', 0);
let left = store.get('left', false);
const run = { start: 0, coins: 0, bonus: 0, lives: 3, roar: 0, play: 0, gain: 0, invulnerable: 0, streak: 0, streakT: 0, crash: 0, side: 1, summit: null, closeAt: -9 };
const fxState = { roar: 0, pose: 0, lift: 0 };

// ---------------------------------------------------------------- textos

function applyText() {
  text.t = I18N[text.lang];
  document.documentElement.lang = text.lang;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = text.t[el.dataset.t];
  for (const el of document.querySelectorAll('[data-label]')) el.setAttribute('aria-label', text.t[el.dataset.label]);
  const [steer, hop, push, roar] = text.t.tipKeys;
  $('keys').innerHTML = [['←', '→', steer], [text.t.space, hop], ['Shift', push], ['R', roar]]
    .map((r) => `<span>${r.slice(0, -1).map((k) => `<kbd>${k}</kbd>`).join('')}${r[r.length - 1]}</span>`).join('');
  hud.last = {};
  options();
  if (route && state === 'title') {
    hud.ahead(route, rider.s);
    frameHero();
  }
}

function options() {
  for (const b of document.querySelectorAll('[data-opt=sound]')) {
    b.textContent = { all: text.t.soundOn, fx: text.t.soundFx, off: text.t.soundOff }[audio.mode];
  }
  for (const b of document.querySelectorAll('[data-opt=left]')) {
    b.textContent = left ? text.t.leftOn : text.t.leftOff;
    b.setAttribute('aria-pressed', String(left));
  }
  for (const b of document.querySelectorAll('[data-opt=graphics]')) b.textContent = text.t.graphics[asked];
  body.classList.toggle('left', left);
  $('bestRow').hidden = !best;
  hud.set('best', best.toLocaleString(text.lang === 'es' ? 'es-MX' : 'en-US'));
}

// ---------------------------------------------------------------- estados

function setState(next) {
  state = next;
  body.dataset.state = next;
  $('rest').hidden = next !== 'rest';
  $('end').hidden = next !== 'over';
  if (input) {
    input.enabled = next === 'play';
    if (next !== 'play') input.release();
  }
  audio.hush(next === 'rest');
  if (next === 'title') options();
  if (renderer && next !== 'play' && next !== 'rest') frameHero();
}

const score = () => Math.max(0, Math.floor(rider.s - run.start)) + run.coins * 10 + run.bonus;

function start() {
  audio.go();
  document.activeElement?.blur?.();
  course.clear();
  const at = rider.s;
  const lat = rider.lat;
  const v = rider.v;
  rider = Object.assign(makeRider(at), { lat, v: Math.max(7, v * 0.8) });
  Object.assign(run, { start: at, coins: 0, bonus: 0, lives: 3, roar: 0, play: 0, gain: 0, invulnerable: 0, streak: 0, crash: 0, summit: null });
  course.begin(at + 46);
  hud.lives(3);
  hud.meters(0, 1, false);
  setState('play');
  hud.ride({ score: 0, coins: 0, speed: Math.round(rider.v * 3.6), route, s: at });
  const n = store.get('runs', 0);
  store.set('runs', n + 1);
  body.classList.toggle('coach', n < 3);
  clearTimeout(start.timer);
  start.timer = setTimeout(() => body.classList.remove('coach'), 9000);
  body.classList.add('fresh');
  clearTimeout(start.fresh);
  start.fresh = setTimeout(() => body.classList.remove('fresh'), 850);
}

function pause() {
  if (state !== 'play') return;
  setState('rest');
  if (!body.classList.contains('touch')) $('resume').focus({ preventScroll: true });
}

function resume() {
  if (state !== 'rest') return;
  document.activeElement?.blur?.();
  setState('play');
}

function quit() {
  course.clear();
  rider.lean = 0;
  setState('title');
}

function wipeout() {
  run.crash = 0;
  run.side = rider.lat >= 0 ? -1 : 1;
  audio.fall();
  buzz([80, 60, 160]);
  setState('crash');
}

function finish() {
  const total = score();
  const isBest = total > best;
  if (isBest) {
    best = total;
    store.set('best', best);
  }
  const f = (n) => Math.round(n).toLocaleString(text.lang === 'es' ? 'es-MX' : 'en-US');
  hud.results([
    [text.t.points, f(total)], [text.t.distance, `${f(rider.s - run.start)} m`], [text.t.gain, `${f(run.gain)} m`], [text.t.coins, f(run.coins)], [text.t.best, f(best)],
  ], isBest);
  setState('over');
  learn();
  if (!body.classList.contains('touch')) $('again').focus({ preventScroll: true });
}

const buzz = (ms) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* sin vibración */
  }
};

// ---------------------------------------------------------------- acciones

function doJump() {
  if (state !== 'play' || !jump(rider)) return;
  audio.jump();
  done('jump');
}

function doRoar() {
  if (state !== 'play') return;
  if (run.roar < 1) {
    hud.toast(text.t.needCoins);
    return;
  }
  run.roar = 0;
  fxState.roar = 1.5;
  run.invulnerable = Math.max(run.invulnerable, 0.9);
  const n = course.blast(rider.s, 52);
  run.bonus += n * 25;
  const p = rex.root.position;
  fx.roar(p.x, p.y, p.z);
  chase.shake = 0.75;
  audio.roar();
  audio.echoes();
  if (n) audio.smash();
  buzz(70);
  hud.toast(n ? text.t.clear : text.t.roared, 'alto', n ? `+${n * 25}` : '');
}

// Quita el consejo del control que ya se usó.
function done(id) {
  document.querySelector(id === 'steer' ? '#zone .tip' : `#${id} .tip`)?.classList.add('done');
}

function onHit(type, o) {
  const p = o.mesh.position;
  if (type === 'coin') {
    run.coins++;
    run.streak = run.streakT > 0 ? run.streak + 1 : 0;
    run.streakT = 1.1;
    audio.coin(run.streak);
    fx.sparkle(p.x, p.y, p.z, GOLD);
    if (run.roar < 1) {
      run.roar = Math.min(1, run.roar + 1 / 15);
      if (run.roar > 0.999) {
        run.roar = 1;
        audio.ready();
        hud.toast(text.t.ready, 'alto');
      }
    }
  } else if (type === 'banana') {
    rider.energy = Math.min(1, rider.energy + 0.45);
    run.bonus += 15;
    audio.banana();
    fx.sparkle(p.x, p.y, p.z, GOLD);
  } else if (type === 'heart') {
    run.lives = Math.min(3, run.lives + 1);
    hud.lives(run.lives);
    audio.heart();
    fx.sparkle(p.x, p.y, p.z, PINK);
    hud.toast(text.t.heart, 'guia');
  } else if (type === 'ramp') {
    rider.jy = 0.74;
    fxState.lift = 0;
    jump(rider, RAMP_POWER);
    audio.ramp();
    hud.toast(text.t.fly, 'guia');
  } else if (type === 'mud') {
    rider.slow = 1.1;
    audio.mud();
    buzz(30);
    const q = rex.root.position;
    fx.puff(q.x, q.y, q.z, MUD, 9, { spread: 3.4, up: 2.6, size: 0.8 });
  } else if (type === 'close') {
    run.bonus += 15;
    audio.close();
    if (time - run.closeAt > 5) { // el aviso no debe estorbar
      run.closeAt = time;
      hud.toast(text.t.close, 'aviso', '+15');
    }
  } else if (type === 'crash') {
    run.lives--;
    hud.lives(run.lives);
    run.invulnerable = 1.9;
    rider.slow = 0.55;
    rider.v *= 0.6;
    chase.shake = 0.6;
    audio.hit();
    buzz(120);
    const f = $('flash');
    f.classList.remove('go');
    void f.offsetWidth;
    f.classList.add('go');
    fx.puff(p.x, p.y, p.z, DUST, 9, { spread: 4, up: 2.4, size: 1.1 });
    if (run.lives <= 0) wipeout();
  }
}

const GOLD = new Color(0xffd24a);
const PINK = new Color(0xff8aa0);
const MUD = new Color(0x5d4029);
const DUST = new Color(0xd9b48c);

// ---------------------------------------------------------------- ciclo

const here = {};
const basis = new Matrix4();
const vx = new Vector3();
const vy = new Vector3();
const vz = new Vector3();
const wheel = new Vector3();
let hudClock = 0;
let deckY = 0;
let lastY = null;
let level = null; // altura del agua a la vista
let mirrorDt = 0;
let crowd = 0;
let heat = 0.3; // qué tan movida va la música
let water = 0;
const HEAT = { wall: 0.5, descent: 0.35, hairpinsDown: 0.35, hairpins: 0.25, rollers: 0.3, climb: 0.2, ridge: 0.15 };

function tick(dt) {
  time += dt;
  U.uTime.value = time % 3600;
  const playing = state === 'play';

  // Camino bajo las llantas y curva que viene
  route.at(rider.s, here);
  let base = 8.5;
  let io = { steer: 0, aim: Math.sin(time * 0.35) * 0.9, sprint: false };
  if (playing) {
    run.play += dt;
    base = Math.min(RIDE.vMax, RIDE.v0 + run.play * RIDE.accel);
    io = input.read();
    if (io.steer) done('steer');
    if (io.sprint) done('sprint');
  } else if (state === 'crash' || state === 'over') {
    base = 0;
    io = { steer: 0, aim: rider.lat, sprint: false };
    rider.v *= 1 - damp(state === 'over' ? 6 : 2.4, dt);
  }
  const wasTired = rider.tired;
  const env = { k: here.k, g: here.g, kAhead: route.maxCurve(rider.s, 4 + rider.v * 0.75), base };
  const ev = stepRider(rider, io, env, dt);
  if (rider.tired && !wasTired && playing) hud.toast(text.t.tired);
  route.at(rider.s, here);
  if (playing) {
    if (lastY !== null && here.y > lastY) run.gain += here.y - lastY;
    run.invulnerable = Math.max(0, run.invulnerable - dt);
    run.streakT -= dt;
    // La cima
    const top = route.features.find((f) => f.kind === 'summit' && f.s > run.start && f.s <= rider.s && f.s > rider.s - 6);
    if (top && run.summit !== top.s) {
      run.summit = top.s;
      run.bonus += 250;
      audio.summit();
      hud.toast(text.t.summit, 'guia', '+250');
      fx.confetti(here.x + here.tx * 4, here.y, here.z + here.tz * 4);
    }
  }
  lastY = here.y;

  if (ev.landed > 2) {
    audio.land(clamp(ev.landed / 10, 0, 1));
    const q = rex.root.position;
    fx.puff(q.x, q.y, q.z, DUST, Math.round(3 + ev.landed), { spread: 2.8, up: 0.9, size: 0.8 });
    if (ev.landed > 8) chase.shake = Math.max(chase.shake, 0.22);
  }

  // Charcos: no frenan, pero salpican.
  if (!rider.air && rider.v > 2) {
    const q = world.wade(rider.s, rider.lat);
    if (q) {
      splashAt(wheel.x, wheel.z);
      fx.splash(rex.root.position, here, rider.v);
      if (state === 'play') audio.splash(clamp(rider.v / 18, 0.3, 1));
    }
  }

  // Obstáculos
  if (playing) {
    const p = run.play;
    course.extend(rider.s, { level: p < 13 ? 0 : p < 38 ? 1 : p < 75 ? 2 : 3, lives: run.lives, speed: base });
  }
  rider.solid = playing;
  rider.invulnerable = run.invulnerable > 0;
  rider.lift = 0;
  course.update(dt, time, rider, onHit);
  fxState.lift += (rider.lift - fxState.lift) * (rider.lift ? 1 : damp(16, dt));

  // Rex
  fxState.roar = Math.max(0, fxState.roar - dt);
  const roar = fxState.roar > 0 ? Math.sin(Math.min(1, (1.5 - fxState.roar) / 1.3) * Math.PI) : 0;
  let lean = rider.lean;
  let sink = 0;
  if (state === 'crash' || state === 'over') {
    run.crash += dt;
    const k = smoothstep(0, 0.55, run.crash);
    lean = rider.lean * (1 - k) - run.side * 1.36 * k;
    sink = 0.16 * k;
    if (state === 'crash' && run.crash > 1.5) finish();
  }
  vz.set(here.tx, here.ty, here.tz);
  vx.set(here.sx, 0, here.sz);
  vy.crossVectors(vz, vx);
  basis.makeBasis(vx, vy, vz);
  rex.root.quaternion.setFromRotationMatrix(basis);
  rex.root.position.set(here.x + here.sx * rider.lat, here.y + rider.lat * here.bank + rider.jy + fxState.lift + 0.02 + sink, here.z + here.sz * rider.lat);
  fxState.pose += (clamp(-rider.jv * 0.034, -0.26, 0.24) * (rider.air ? 1 : 0) - (fxState.lift > 0.02 ? 0.24 : 0) - fxState.pose) * damp(11, dt);
  rex.lean.rotation.set(fxState.pose, 0, lean);
  rex.root.visible = !(playing && run.invulnerable > 0 && fxState.roar <= 0 && Math.floor(time * 13) % 2 === 0);
  rex.update({
    dt, time, s: rider.s, v: rider.v, grade: here.g, lean, steer: -rider.vlat / RIDE.steer, vlat: rider.vlat, jumpV: rider.jv, air: rider.air,
    crash: state === 'crash' || state === 'over', roar, idle: state === 'title', sprint: rider.sprinting,
  });

  chase.update(dt, { route, terrain, rider, state, time, side: run.side });
  const cam = chase.cam;
  const wantDeck = route.deckAt(rider.s);
  deckY = deckY === 0 ? wantDeck : deckY + (wantDeck - deckY) * damp(0.5, dt);
  U.uWrap.value.set(cam.position.x % WRAP, cam.position.y % WRAP, cam.position.z % WRAP);
  U.uHero.value.copy(rex.root.position);
  sky.update(state === 'over' ? 0 : dt, cam, rex.root.position, deckY, biomeAt(here.bi));
  world.update(rider.s, cam, playing ? 3 : 5);
  world.animate(time, sky, dt);
  level = world.waterLevel(cam);
  mirrorDt += dt;

  const [A, B, f] = biomeAt(here.bi);
  const above = here.y - route.SN[Math.floor(rider.s) & (route.SN.length - 1)];
  wheel.set(here.x + here.sx * rider.lat - here.tx * 0.62, here.y + 0.08, here.z + here.sz * rider.lat - here.tz * 0.62);
  fx.update(dt, { camera: cam, rider, frame: here, wheel, sky, biome: f > 0.5 ? B : A, above, riding: playing, height: renderer.domElement.height });
  rex.root.updateWorldMatrix(false, true);
  fx.headlight(rex, route, rider, sky.night);

  const sec = route.sectionAt(rider.s);
  crowd += ((sec.type === 'wall' ? 1 : 0) - crowd) * damp(1.6, dt);
  heat += (clamp(0.12 + rider.v / 46 + (HEAT[sec.type] ?? 0), 0, 1) - heat) * damp(0.5, dt);
  water += ((sec.type === 'lake' || sec.type === 'bridge' ? 1 : 0) - water) * damp(1.2, dt);
  audio.ambient(dt, { v: rider.v, air: rider.air, coasting: here.g < -0.04 && !rider.sprinting && !rider.air, crowd, water, night: sky.night, heat, scene: state });

  hudClock -= dt;
  if (hudClock <= 0) {
    hudClock = 0.08;
    if (playing) {
      hud.ride({ score: score(), coins: run.coins, speed: Math.round(rider.v * 3.6), route, s: rider.s });
      hud.meters(run.roar, rider.energy, rider.tired);
    } else if (state === 'title') {
      hud.ahead(route, rider.s);
      frameHero();
    }
  }
}

// ---------------------------------------------------------------- calidad

let governor = null;
let ratio = 1;

// Pone en uso lo que decide el regulador (ver quality.js).
function applyQuality(q) {
  pipeline.on.volume = q.volume;
  mirror.on = q.mirror >= 0 && tier.mirror > 0;
  mirror.skip = Math.max(0, q.mirror);
  world.grass.keep = q.grass;
  sky.sun.shade(q.shadows);
  if (Math.abs(q.ratio - ratio) < 0.01) return;
  ratio = q.ratio;
  resize();
}

// Espera a que la tarjeta gráfica termine: así se sabe cuánto tardó de verdad.
const dot = new Uint8Array(4);
function settle() {
  const gl = renderer.getContext();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, dot);
}

// Dibuja unos cuadros de prueba y elige por dónde empezar.
function rehearse() {
  let best = Infinity;
  const t0 = performance.now();
  for (let i = 0; i < 6 && performance.now() - t0 < 500; i++) {
    const t = performance.now();
    tick(0.016);
    draw();
    settle();
    if (i > 1) best = Math.min(best, performance.now() - t);
  }
  governor.begin(best < Infinity ? best : 60);
}

// Se recuerda cómo le fue a este equipo, solo si el nivel es automático.
function learn() {
  if (!governor || manual || asked !== 'auto') return;
  store.set('nivel', governor.lesson(store.get('nivel', null)));
}

// Con ?fps se ve cómo va: sirve para probar en otros equipos.
const meter = { n: 0, t: 0, el: null };
function readout(now) {
  meter.n++;
  if (now - meter.t < 500) return;
  const fps = (meter.n * 1000) / (now - meter.t);
  meter.el.textContent = `${fps.toFixed(0)} fps, ${tier.name}, ${ratio.toFixed(2)}x, paso ${governor.step}${governor.cost ? `, ${governor.cost.toFixed(1)} ms` : ''}`;
  meter.n = 0;
  meter.t = now;
}

function resize() {
  const w = $('stage').clientWidth || innerWidth;
  const h = $('stage').clientHeight || innerHeight;
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  chase.resize(w, h);
  frameHero();
}

// Mide el espacio que dejan libre los letreros, para que Rex siempre se vea.
function frameHero() {
  const w = innerWidth;
  const h = innerHeight;
  if (state === 'crash') return chase.fit({ x: 0.5, y: 0.5, w: 0.9, h: 0.7 });
  if (state === 'over') {
    const p = document.querySelector('#end .panel').getBoundingClientRect();
    if (!p.width) return;
    if (p.left > w * 0.36) chase.fit({ x: p.left / 2 / w, y: 0.52, w: p.left / w, h: 0.8 });
    else chase.fit({ x: 0.5, y: Math.max(0.12, p.top / 2 / h + 0.02), w: 1, h: Math.max(0.2, p.top / h) });
    return;
  }
  const a = document.querySelector('.gantry').getBoundingClientRect();
  const b = document.querySelector('.go').getBoundingClientRect();
  if (!a.width) return;
  const beside = a.right < w * 0.62; // letreros a un lado (horizontal)
  const [x0, x1, y0, y1] = beside ? [Math.max(a.right, b.right), w, h * 0.06, h * 0.95] : [0, w, a.bottom, b.top];
  chase.fit({ x: (x0 + x1) / 2 / w, y: (y0 + y1) / 2 / h, w: (x1 - x0) / w, h: (y1 - y0) / h });
}

let last = 0;
let skip = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const ms = now - last;
  if (governor.tooSoon(ms)) return;
  last = now;
  if (document.hidden) return;
  if (state === 'rest') { // en pausa casi no se dibuja, para cuidar la batería
    if (++skip % 12) return;
  }
  const t = performance.now();
  const probing = governor.wantsProbe;
  if (state !== 'rest') {
    tick(Math.min(0.05, ms / 1000));
    governor.frame(ms);
  }
  draw();
  if (probing) {
    settle();
    governor.probe(performance.now() - t);
  }
  if (meter.el) readout(now);
}

// Primero el reflejo del agua, luego la escena.
function draw() {
  sky.sun.share(chase.cam);
  mirror.render(scene, chase.cam, sky.sun, level, mirrorDt);
  mirrorDt = 0;
  pipeline.render(scene, chase.cam, sky.sun, sky.look);
}

// ---------------------------------------------------------------- arranque

const nextFrame = () => new Promise((ok) => { requestAnimationFrame(ok); setTimeout(ok, 60); });
// Espera, pero no para siempre: si algo no avisa, se compila sobre la marcha.
const soon = (p) => Promise.race([p, new Promise((ok) => { setTimeout(ok, 6000); })]).catch(() => {});
const progress = (k) => { $('bar').style.width = `${Math.round(clamp(k, 0.04, 1) * 100)}%`; };

let reload = 0;
function wire() {
  input = new Input({
    stage: $('stage'), zone: $('zone'), sign: $('sign'), knob: $('knob'), jump: $('jump'), roar: $('roar'), sprint: $('sprint'),
    actions: {
      jump: doJump,
      roar: doRoar,
      lat: () => rider.lat,
      touched: (type) => { if (type === 'touch' || type === 'pen') body.classList.add('touch'); },
      typed: () => { if (!coarse) body.classList.remove('touch'); },
      key(k, e) {
        if (k === ' ' || k === 'arrowup' || k === 'w') {
          if (state === 'play') {
            if (!e.repeat) doJump();
            return true;
          }
          if (k === ' ' && (state === 'title' || state === 'over') && !document.activeElement?.matches('button, a')) {
            start();
            return true;
          }
          return false;
        }
        if (k === 'enter' && (state === 'title' || state === 'over') && !document.activeElement?.matches('button, a')) { start(); return true; }
        if ((k === 'r' || k === 'e') && state === 'play') { if (!e.repeat) doRoar(); return true; }
        if (k === 'p' || k === 'escape') { if (state === 'rest') resume(); else pause(); return state === 'rest' || state === 'play'; }
        return false;
      },
    },
  });
  const click = (id, fn) => $(id).addEventListener('click', fn);
  click('start', start);
  click('again', start);
  click('resume', resume);
  click('restart', start);
  click('quit', quit);
  click('quit2', quit);
  click('pause', pause);
  for (const b of document.querySelectorAll('[data-opt]')) {
    b.addEventListener('click', () => {
      if (b.dataset.opt === 'sound') {
        audio.setMode(SOUND[(SOUND.indexOf(audio.mode) + 1) % SOUND.length]);
        store.set('sound', audio.mode);
        if (state !== 'rest') audio.coin();
      } else if (b.dataset.opt === 'left') {
        left = !left;
        store.set('left', left);
      } else if (b.dataset.opt === 'graphics') {
        // El nivel se compila al cargar: al dejar de tocar el botón, la página se recarga.
        asked = LEVELS[(LEVELS.indexOf(asked) + 1) % LEVELS.length];
        store.set('graficos', asked);
        clearTimeout(reload);
        reload = setTimeout(() => { if (state === 'title') location.reload(); }, 1300);
      } else if (b.dataset.opt === 'full') {
        const go = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        go?.catch?.(() => { b.hidden = true; });
      } else {
        text.lang = text.lang === 'es' ? 'en' : 'es';
        store.set('lang', text.lang);
        applyText();
      }
      options();
    });
  }
  addEventListener('resize', resize);
  addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause();
      learn();
    }
    if (state !== 'rest') audio.hush(document.hidden);
  });
  // Si el sistema apagó el audio (una llamada, otra app), el siguiente toque lo regresa.
  for (const type of ['pointerup', 'touchend', 'keyup']) addEventListener(type, () => { if (audio.ctx) audio.unlock(); }, { passive: true });
  // iOS: sin zoom por pellizco ni doble toque a media partida.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());
}

async function boot() {
  body.classList.toggle('touch', coarse);
  if (!document.fullscreenEnabled) for (const b of document.querySelectorAll('[data-opt=full]')) b.hidden = true;
  applyText();
  $('loadText').textContent = text.t.loading;
  await Promise.race([document.fonts?.load?.('800 40px Overpass') ?? Promise.resolve(), new Promise((ok) => { setTimeout(ok, 1800); })]).catch(() => {});
  try {
    renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: debug });
  } catch {
    $('loadText').textContent = text.t.noGl;
    return;
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.toneMapping = NeutralToneMapping;
  renderer.info.autoReset = true;
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  tier = TIERS[chooseTier({
    asked: query.get('graficos') ?? asked, past: store.get('nivel', null), touch: coarse, memory: navigator.deviceMemory,
    gpu: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
  })];
  DETAIL.soft = tier.soft;
  pipeline = new Pipeline(renderer, tier);
  mirror = new Mirror(renderer, tier.mirror);
  chase.cam.layers.enable(SKIP);
  const surfaces = makeSurfaces(renderer, tier.surface, tier.aniso);
  U.uSurf.value = surfaces.texture;
  $('stage').append(renderer.domElement);
  progress(0.1);
  await nextFrame();

  const seed = Number(query.get('ruta')) || Math.floor(Math.random() * 1e9) + 1;
  route = new Route(seed);
  route.ensure(START + 900);
  terrain = new Terrain(route);
  terrain.sync();
  const small = coarse || (navigator.hardwareConcurrency ?? 4) <= 4;
  sky = new Sky(scene, { shadowSize: tier.shadow });
  world = new World(scene, renderer, { trees: 1, grass: tier.grass, text: (k) => text.t[k] });
  world.setRoute(route, terrain);
  rex = new Rex(scene, { cell: tier.rex });
  course = new Course(scene);
  course.reset(route, seed ^ 0x9e37);
  fx = new Fx(scene, { motes: small ? 180 : 260 });
  governor = new Governor({ tier, screen: devicePixelRatio || 1, apply: applyQuality });
  wire();
  resize();
  setState('title');
  body.dataset.state = 'load';
  tick(0.016);
  progress(0.2);
  await nextFrame();

  audio.prepare();
  await nextFrame();

  // El paisaje se arma por partes para que la barra avance.
  const total = world.pending(rider.s);
  for (let i = 0; i < 400; i++) {
    const left_ = world.update(rider.s, chase.cam, 26);
    progress(0.2 + 0.65 * (1 - left_ / Math.max(1, total)));
    if (!left_) break;
    await nextFrame();
  }
  // Todo lo que falta por compilar se manda junto: la tarjeta trabaja en paralelo.
  const remove = world.warmup(course);
  const post = pipeline.warm();
  renderer.setRenderTarget(pipeline.main); // la variante depende de a dónde se dibuja
  const looks = renderer.compileAsync(scene, chase.cam);
  renderer.setRenderTarget(null);
  await soon(surfaces.ready);
  surfaces.bake();
  progress(0.9);
  await soon(Promise.all([post, looks]));
  draw(); // un cuadro con todo puesto: lo que aparezca después ya está en la tarjeta
  remove();
  progress(0.97);
  await nextFrame();
  tick(0.016);
  draw();
  if (!manual) rehearse();
  progress(1);
  await nextFrame();
  setState('title');
  $('load').classList.add('gone');
  setTimeout(() => $('load').remove(), 700);
  if (!coarse) $('start').focus({ preventScroll: true });
  if (debug) expose();
  last = performance.now();
  if (query.has('fps')) {
    meter.el = Object.assign(document.createElement('output'), { id: 'fps' });
    body.append(meter.el);
  }
  if (!manual) requestAnimationFrame(loop);
}

// Ventana para pruebas automáticas: avanza el juego sin depender del reloj.
function expose() {
  window.rexDebug = {
    get state() { return state; },
    get rider() { return rider; },
    run, route, world, course, sky, chase, rex, renderer, pipeline, mirror, scene, input, governor, tier, audio, start, doJump, doRoar, onHit, tick,
    step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) tick(dt); },
    draw, settle,
    get ratio() { return ratio; },
    sharpness(r) { ratio = r; resize(); },
    // Lleva a Rex a otro punto de la ruta y construye lo que falte.
    jumpTo(s) {
      rider.s = s;
      route.ensure(s + 900);
      terrain.sync();
      lastY = null;
      world.fill(s, chase.cam);
    },
    section(type, n = 0) {
      route.ensure(6500);
      const q = route.sections.filter((x) => x.type === type)[n];
      return q ? [q.s0, q.s1] : null;
    },
  };
}

boot();
