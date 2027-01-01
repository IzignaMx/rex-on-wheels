// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Prueba el juego en un navegador real, con toques de verdad y piloto automático.
//
//   npm install --no-save playwright && npx playwright install chromium
//   npm run test:navegador

import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serve } from '../tools/serve.mjs';

const server = await serve(fileURLToPath(new URL('..', import.meta.url)));
const url = (route, more = '') => `http://localhost:${server.address().port}/?debug&manual&ruta=${route}${more}`;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
let good = 0;
let bad = 0;
const check = (name, ok, note = '') => {
  if (ok) good++;
  else bad++;
  console.log(`${ok ? '  bien  ' : '  FALLA '} ${name}${note === '' ? '' : `  (${note})`}`);
};

async function open(route, { more = '', ...options }) {
  const context = await browser.newContext({ deviceScaleFactor: 1, locale: 'es-MX', ...options });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url(route, more));
  await page.waitForFunction('window.rexDebug', null, { timeout: 90000 });
  await page.waitForTimeout(900);
  return { context, page, get: (js) => page.evaluate(js) };
}

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

// ------------------------------------------------------------------ toques
{
  console.log('\nControles touch (dos dedos a la vez)');
  const { context, page, get } = await open(9, PHONE);
  const cdp = await context.newCDPSession(page);
  // En touchEnd se listan los dedos que se levantan; vacío = todos.
  const send = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
  const center = async (sel) => {
    const b = await page.locator(sel).boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const tap = async (sel) => {
    const [x, y] = await center(sel);
    await send('touchStart', [x, y, 9]);
    await send('touchEnd');
    await page.waitForTimeout(90);
  };
  const step = (n) => get(`rexDebug.step(${n})`);
  const lat = () => get('rexDebug.rider.lat');

  await tap('#start');
  check('tocar «¡A rodar!» arranca', (await get('rexDebug.state')) === 'play');
  await page.waitForTimeout(400);
  const [gx, gy] = await center('#sign');
  const [jx, jy] = await center('#jump');
  const [px, py] = await center('#sprint');

  await step(30);
  let a = await lat();
  await send('touchStart', [gx + 60, gy, 1]);
  await step(24);
  let b = await lat();
  check('la flecha derecha mueve a la derecha', b < a - 1, `${a.toFixed(1)} a ${b.toFixed(1)} m`);
  await send('touchMove', [gx - 60, gy, 1]);
  await step(40);
  check('deslizar al otro lado gira sin soltar', (await lat()) > b + 1.5);
  await send('touchStart', [gx - 60, gy, 1], [jx, jy, 2]);
  await step(6);
  check('un segundo dedo salta mientras se dirige', (await get('rexDebug.rider.air')) && (await get('rexDebug.input.pad')) < -0.9);
  await send('touchEnd', [jx, jy, 2]);
  await step(60);
  const v = await get('rexDebug.rider.v');
  await send('touchStart', [gx - 60, gy, 1], [px, py, 3]);
  await step(70);
  check('mantener «Dale» acelera', (await get('rexDebug.rider.sprinting')) && (await get('rexDebug.rider.v')) > v + 1);
  await send('touchEnd', [px, py, 3]);
  await step(5);
  check('soltar «Dale» lo apaga y la dirección sigue', !(await get('rexDebug.rider.sprinting')) && (await get('rexDebug.input.pad')) < -0.9);
  await send('touchEnd');
  await step(5);
  check('soltar el letrero centra la dirección', (await get('rexDebug.input.pad')) === 0);
  a = await lat();
  await send('touchStart', [110, 620, 1]);
  await send('touchMove', [160, 620, 1]);
  await step(24);
  b = await lat();
  await send('touchEnd');
  check('fuera del letrero, el centro es donde cae el dedo', b < a - 1);
  await get('rexDebug.run.roar = 1');
  await tap('#roar');
  check('rugir gasta la carga', (await get('rexDebug.run.roar')) === 0);
  await step(80);
  await send('touchStart', [200, 330, 1]);
  await send('touchEnd');
  check('tocar la escena salta', await get('rexDebug.rider.air'));
  await step(70);
  a = await lat();
  await send('touchStart', [150, 330, 1]);
  await send('touchMove', [230, 332, 1]);
  await step(30);
  b = await lat();
  await send('touchEnd');
  check('arrastrar en la escena dirige', b < a - 0.6);
  await tap('#pause');
  check('pausa', (await get('rexDebug.state')) === 'rest');
  await tap('#rest [data-opt=left]');
  await tap('#resume');
  await page.waitForTimeout(400);
  check('modo zurdo pasa los controles al otro lado', (await center('#sign'))[0] > 195 && (await get('rexDebug.state')) === 'play');
  check('la página no se desplaza ni se amplía', await get('scrollX === 0 && scrollY === 0 && visualViewport.scale === 1'));
  await context.close();
}

// ------------------------------------------------------------------ teclado
{
  console.log('\nTeclado');
  const { context, page, get } = await open(9, { viewport: { width: 1280, height: 720 } });
  await page.keyboard.press('Enter');
  check('Enter arranca', (await get('rexDebug.state')) === 'play');
  await page.keyboard.down('ArrowLeft');
  await get('rexDebug.step(24)');
  check('flecha izquierda mueve a la izquierda', (await get('rexDebug.rider.lat')) > 1);
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.press('Space');
  await get('rexDebug.step(4)');
  check('Espacio salta', await get('rexDebug.rider.air'));
  await page.keyboard.press('Escape');
  check('Esc pausa', (await get('rexDebug.state')) === 'rest');
  await context.close();
}

// ------------------------------------------------------------------ sonido
{
  console.log('\nSonido en una bocina de celular');
  const context = await browser.newContext({ deviceScaleFactor: 1, locale: 'es-MX', ...PHONE });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } }); });
  await page.goto(url(9));
  await page.waitForFunction('window.rexDebug', null, { timeout: 90000 });
  await page.waitForTimeout(900);
  await page.tap('#start');
  await page.waitForTimeout(150);
  check('el audio arranca con el primer toque', (await page.evaluate('rexDebug.audio.ctx?.state')) === 'running');
  check('en iPhone suena aunque esté en silencio', (await page.evaluate('navigator.audioSession.type')) === 'playback');
  // Una bocina chica casi no da graves: se mide solo lo que pasa de 520 Hz.
  const listen = (seconds) => page.evaluate(async (secs) => {
    const d = window.rexDebug;
    const c = d.audio.ctx;
    const [a, b] = [0, 0].map(() => Object.assign(c.createBiquadFilter(), { type: 'highpass' }));
    a.frequency.value = b.frequency.value = 520;
    const ear = c.createAnalyser();
    ear.fftSize = 16384;
    d.audio.last.connect(a).connect(b).connect(ear);
    const x = new Float32Array(ear.fftSize);
    const levels = [];
    const t0 = performance.now();
    for (let i = 0; i < secs * 60; i++) {
      d.run.lives = 3;
      d.run.invulnerable = 1;
      d.tick(1 / 60);
      await new Promise((r) => setTimeout(r, Math.max(0, t0 + (i * 1000) / 60 - performance.now())));
      if (i % 24 || i < 40) continue;
      ear.getFloatTimeDomainData(x);
      levels.push(10 * Math.log10(x.reduce((s, q) => s + q * q, 0) / x.length + 1e-12));
    }
    return { clear: levels.filter((l) => l > -38).length / levels.length, mean: levels.reduce((s, l) => s + l, 0) / levels.length };
  }, seconds);
  const full = await listen(9);
  check('se oye con claridad todo el recorrido', full.clear > 0.95 && full.mean > -26, `${Math.round(full.clear * 100)} % del tiempo, ${full.mean.toFixed(1)} dB`);
  const mode = () => page.evaluate('rexDebug.audio.mode + rexDebug.audio.ctx.state');
  await page.tap('#pause');
  await page.waitForTimeout(150);
  check('en pausa se calla', (await mode()) === 'allsuspended');
  await page.tap('#rest [data-opt=sound]');
  await page.tap('#resume');
  await page.waitForTimeout(150);
  check('se puede quitar solo la música', (await mode()) === 'fxrunning');
  await page.tap('#pause');
  await page.tap('#rest [data-opt=sound]');
  await page.tap('#resume');
  await page.waitForTimeout(150);
  check('y apagar todo', (await mode()) === 'offsuspended');
  await context.close();
}

// ------------------------------------------------------------------ gráficos
// Cada técnica se apaga por separado y se mide cuánto cambia la imagen (0 a 255).
for (const level of ['alta', 'media', 'ligera']) {
  console.log(`\nGráficos: nivel ${level}`);
  const { context, get } = await open(9, { viewport: { width: 300, height: 420 }, hasTouch: true, isMobile: true, more: `&graficos=${level}` });
  const r = await get(`(${techniques})()`);
  check('instanciado procedural: pasto y plantas', r.copies > 2500 && r.grass > 0.2, `${r.copies.toLocaleString('es-MX')} copias en ${r.batches} llamadas, cambia ${r.grass.toFixed(1)}`);
  check('luz direccional con sombras en dos cascadas', r.cascades === 2 && r.shadow > 0.8, `cambia ${r.shadow.toFixed(1)}`);
  check('malla con esqueleto', r.bones >= 28 && r.skinned && r.moved > 0.02, `${r.bones} huesos, ${r.vertices.toLocaleString('es-MX')} vértices`);
  check('texturas PBR', r.layers === 9 && r.pbr > 3, `${r.layers} materiales de ${r.texels} px, cambia ${r.pbr.toFixed(1)}`);
  check('reflejo plano en el agua', r.mirror > 0.35, `cambia ${r.mirror.toFixed(1)}`);
  check('bloom de lo que brilla', r.bloom > 0.8, `cambia ${r.bloom.toFixed(1)}`);
  check('luz volumétrica', r.volume > 0.5, `cambia ${r.volume.toFixed(1)}`);
  check('gradación de color por hora', r.grade > 2, `cambia ${r.grade.toFixed(1)}`);
  check('ningún pixel inválido en todo el día', r.broken === 0, `${r.looks} vistas`);
  await context.close();
}

// ------------------------------------------------------------------ pantallas
{
  console.log('\nTamaños de pantalla');
  for (const [w, h] of [[320, 568], [390, 844], [844, 390], [820, 1180], [1440, 900]]) {
    const { context, page, get } = await open(9, { ...PHONE, viewport: { width: w, height: h } });
    const outside = () => page.evaluate(() => [...document.querySelectorAll('button, .guide, #plate, #hearts')].filter((e) => {
      const r = e.getBoundingClientRect();
      return e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && r.width && (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1);
    }).map((e) => e.id || e.className));
    const first = await outside();
    await get('rexDebug.start()');
    await page.waitForTimeout(450);
    const second = await outside();
    check(`${w}×${h}: nada se sale de la pantalla`, !first.length && !second.length, [...first, ...second].join(', '));
    await context.close();
  }
}

// ------------------------------------------------------------------ recorrido largo
{
  console.log('\nPiloto automático');
  for (const route of [1, 4, 9, 12]) {
    const { context, get } = await open(route, PHONE);
    const r = await get(`(${autopilot})(160)`);
    check(`ruta ${route}: ${r.km} km sin errores ni obstáculos imposibles`, r.ok && r.hits === 0, `${r.hits} golpes, ${r.kinds} tipos de tramo, hasta ${r.top} km/h`);
    await context.close();
  }
}

check('sin errores en la consola', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${good} bien, ${bad} mal`);
await browser.close();
server.close();
process.exitCode = bad ? 1 : 0;

// Corre dentro de la página: apaga cada técnica y compara.
async function techniques() {
  const d = window.rexDebug;
  const { U } = await import('/src/gfx.js');
  const gl = d.renderer.getContext();
  const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
  const look = () => {
    d.draw();
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  };
  const without = (off, on) => {
    const a = look();
    off();
    const b = look();
    on();
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / (w * h * 3);
  };
  const go = (s, phase, n = 40) => {
    d.jumpTo(s);
    for (let i = 0; i < n; i++) {
      d.sky.phase = phase;
      d.run.lives = 3;
      d.run.invulnerable = 1;
      d.step(1);
    }
    d.world.fill(d.rider.s, d.chase.cam);
    d.step(1);
  };
  const part = (type, k) => {
    const [a, b] = d.section(type);
    return a + (b - a) * k;
  };
  d.start();
  d.input.enabled = false;
  const out = {};

  go(part('climb', 0.4), 0);
  const lawns = [];
  out.copies = out.batches = 0;
  d.scene.traverse((o) => {
    const n = o.isInstancedMesh ? o.count : o.geometry?.isInstancedBufferGeometry ? o.geometry.instanceCount : 0;
    if (!n || !o.visible) return;
    out.copies += n;
    out.batches++;
    if (!o.isInstancedMesh) lawns.push(o);
  });
  const show = (v) => lawns.forEach((o) => { o.visible = v; });
  out.grass = without(() => show(false), () => show(true));
  out.cascades = d.sky.sun.shadow.getViewportCount();
  out.shadow = without(() => d.sky.sun.shade(false), () => d.sky.sun.shade(true));
  const surf = U.uSurf.value;
  out.layers = surf.image.depth;
  out.texels = surf.image.width;
  out.pbr = without(() => { U.uSurf.value = null; }, () => { U.uSurf.value = surf; });
  out.volume = without(() => { d.pipeline.on.volume = false; }, () => { d.pipeline.on.volume = true; });
  const L = d.sky.look;
  const keep = { sat: L.sat, con: L.con, lift: L.lift.clone(), low: L.low.clone(), high: L.high.clone() };
  out.grade = without(() => {
    L.sat = 1;
    L.con = 0;
    L.lift.set(0, 0, 0);
    L.low.set(1, 1, 1);
    L.high.set(1, 1, 1);
  }, () => {
    Object.assign(L, { sat: keep.sat, con: keep.con });
    for (const k of ['lift', 'low', 'high']) L[k].copy(keep[k]);
  });

  const { body, skin } = d.rex;
  const pose = () => body.bones.map((b) => b.matrix.elements[13]);
  const a = pose();
  d.step(12);
  out.moved = Math.max(...pose().map((v, i) => Math.abs(v - a[i])));
  out.bones = body.bones.length;
  out.skinned = skin.isSkinnedMesh;
  out.vertices = skin.geometry.attributes.position.count;

  // De noche brillan la luna, la lava, los farolitos y el faro.
  go(part('climb', 0.4), 3);
  out.bloom = without(() => { d.pipeline.on.bloom = false; }, () => { d.pipeline.on.bloom = true; });

  // Ni un pixel infinito o sin valor, a ninguna hora.
  out.broken = out.looks = 0;
  const t = d.pipeline.main;
  const raw = new Uint16Array(t.width * t.height * 4);
  const scan = (type, k) => {
    for (let phase = 0; phase < 6; phase += 1.5) {
      go(part(type, k), phase, 12);
      d.draw();
      d.renderer.readRenderTargetPixels(t, 0, 0, t.width, t.height, raw);
      for (let i = 0; i < raw.length; i++) if ((raw[i] & 0x7c00) === 0x7c00) out.broken++;
      out.looks++;
    }
  };
  scan('hairpins', 0.3);
  scan('wall', 0.4);
  scan('lake', 0.2);
  // A la orilla del lago el reflejo ocupa buena parte de la vista.
  go(part('lake', 0.35), 5, 30);
  out.mirror = without(() => { d.mirror.on = false; d.mirror.render(d.scene, d.chase.cam, d.sky.sun, null, 1); }, () => { d.mirror.on = true; });
  scan('canyon', 0.5);
  return out;
}

// Corre dentro de la página: elige carril y salta los troncos.
function autopilot(seconds) {
  const d = window.rexDebug;
  d.start();
  d.input.enabled = false;
  const lanes = [-3, -2.4, -1.8, -1.2, -0.6, 0, 0.6, 1.2, 1.8, 2.4, 3];
  const kinds = new Set();
  let hits = 0;
  let lives = 3;
  let top = 0;
  let ok = true;
  let aim = 0;
  for (let i = 0; i < seconds * 60; i++) {
    const q = d.rider;
    const near = d.course.items.filter((o) => o.alive && o.s > q.s - 1 && o.s < q.s + 34);
    let best = 0;
    let cost = Infinity;
    for (const lane of lanes) {
      // Cambiar de idea cuesta: así no duda entre dos salidas iguales.
      let c = Math.abs(lane - q.lat) * 0.5 + Math.abs(lane) * 0.12 + Math.abs(lane - aim) * 3;
      for (const o of near) {
        const w = 1 / (3 + o.s - q.s);
        const far = Math.abs(o.lat - lane);
        if (o.type === 'rock' || o.type === 'boulder') {
          if (far < o.w + 0.62) c += 900 * w;
          // No cruzarse justo enfrente de una piedra para esquivar la que sigue.
          else if (o.s - q.s < 14 && (o.lat - q.lat) * (o.lat - lane) < 0 && Math.abs(o.lat - q.lat) > o.w + 0.35) c += 900 * w;
        } else if (o.type === 'mud' && far < o.w + 0.4) c += 60 * w;
        else if (o.type === 'coin' && far < 0.6) c -= 9 * w;
      }
      if (c < cost) { cost = c; best = lane; }
    }
    aim = best;
    d.input.aim = best;
    const log = near.find((o) => o.type === 'log');
    if (log && !q.air && log.s - q.s < q.v * 0.2 + 0.9 && log.s - q.s > 0.3) d.doJump();
    d.tick(1 / 60);
    if (d.run.lives < lives) hits++;
    lives = d.run.lives;
    if (d.state !== 'play') { d.start(); d.input.enabled = false; lives = 3; }
    if (!Number.isFinite(q.s + q.lat + d.chase.cam.position.y)) { ok = false; break; }
    top = Math.max(top, q.v * 3.6);
    kinds.add(d.route.sectionAt(q.s).type);
  }
  return { ok, hits, km: ((d.rider.s - 78) / 1000).toFixed(1), kinds: kinds.size, top: Math.round(top) };
}
