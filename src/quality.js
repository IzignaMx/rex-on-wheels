// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Calidad gráfica, en dos partes:
//
//   Nivel       alta, media o ligera. Se elige al cargar porque define qué se compila.
//               Los tres usan las mismas técnicas; cambia con cuánto detalle.
//   Regulador   vigila los cuadros por segundo mientras juegas y quita o regresa lo
//               que menos se nota: nitidez, pasto, reflejos, luz volumétrica.
//
// Al cerrar se recuerda cómo le fue a este equipo, para empezar mejor la próxima vez.

// samples      suavizado de orillas (MSAA); con 0 lo hace la última pasada (FXAA), que en
//              celular gasta mucha menos memoria y batería
// volume       pasos de la luz volumétrica; volumeScale: qué tan chico se calcula
// bloom        niveles de desenfoque; bloomStart: tamaño del primero
// shadow       lado del mapa de sombras de cada cascada
// soft         orilla suave en las sombras
// mirror       tamaño del reflejo del agua respecto a la pantalla; skip: cuadros que se salta
// grass        densidad del pasto
// surface      pixeles por lado de cada textura; aniso: nitidez de las que se ven de canto
// ratio        pixeles por punto de pantalla, como máximo
// rex          metros por celda al esculpir a Rex
export const TIERS = {
  alta: { name: 'alta', samples: 4, volume: 18, volumeScale: 3, bloom: 6, bloomStart: 2, shadow: 2048, soft: true, mirror: 0.5, skip: 0, grass: 1, surface: 512, aniso: 4, ratio: 2, rex: 0.028 },
  media: { name: 'media', samples: 0, volume: 12, volumeScale: 4, bloom: 5, bloomStart: 4, shadow: 1280, soft: false, mirror: 0.4, skip: 0, grass: 0.62, surface: 512, aniso: 2, ratio: 1.5, rex: 0.033 },
  ligera: { name: 'ligera', samples: 0, volume: 7, volumeScale: 5, bloom: 4, bloomStart: 4, shadow: 1024, soft: false, mirror: 0.3, skip: 1, grass: 0.34, surface: 256, aniso: 1, ratio: 1.25, rex: 0.041 },
};
export const LEVELS = ['auto', 'alta', 'media', 'ligera'];
const ORDER = ['ligera', 'media', 'alta'];

// Nivel para este equipo.
//   asked   lo que pidió la persona ('auto' o un nivel)
//   past    lo que se aprendió la última vez: { tier, top }
//   gpu     nombre de la tarjeta; touch: es celular o tableta; memory: GB, si se sabe
export function chooseTier({ asked = 'auto', past = null, gpu = '', touch = false, memory = 0 }) {
  if (TIERS[asked]) return asked;
  if (TIERS[past?.tier]) return past.tier;
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 'ligera';
  if (/Mali-(4|T|G3|G5[127])|Adreno \(TM\) [3-5]\d\d|Adreno \(TM\) 61\d|PowerVR/i.test(gpu)) return 'ligera';
  if (touch) return memory && memory < 4 ? 'ligera' : 'media';
  return /Intel.*(HD|UHD) Graphics/i.test(gpu) ? 'media' : 'alta';
}

// Escalones del regulador, del mejor al más ligero. `cost` es lo que pesa cada uno
// comparado con el primero (aproximado: sirve para saber por dónde empezar).
export const STEPS = [
  { ratio: 1, grass: 1, mirror: 0, volume: true, cost: 1 },
  { ratio: 0.88, grass: 1, mirror: 0, volume: true, cost: 0.82 },
  { ratio: 0.82, grass: 0.75, mirror: 1, volume: true, cost: 0.7 },
  { ratio: 0.74, grass: 0.6, mirror: 1, volume: true, cost: 0.6 },
  { ratio: 0.68, grass: 0.5, mirror: 2, volume: false, cost: 0.5 },
  { ratio: 0.6, grass: 0.4, mirror: 2, volume: false, cost: 0.42 },
  { ratio: 0.52, grass: 0.3, mirror: -1, volume: false, cost: 0.34 },
  { ratio: 0.52, grass: 0.3, mirror: -1, volume: false, shadows: false, cost: 0.28 },
];
const SHARP = 0.7; // menos pixeles por punto que esto ya se ve borroso

const SLOW = 22.5; // ms por cuadro: menos de 45 por segundo se siente trabado
const FAST = 17.8;
const WINDOW = 70; // cuadros que se promedian
const BUDGET = 12.5; // ms de trabajo por cuadro que dejan margen para 60 por segundo

export class Governor {
  // `screen`: pixeles por punto que tiene la pantalla. `apply(ajustes)` los pone en uso.
  constructor({ tier, screen, apply }) {
    this.tier = tier;
    this.best = Math.min(screen, tier.ratio);
    this.apply = apply;
    this.step = 0;
    this.roof = 0; // mejor escalón que ha aguantado: no se vuelve a probar uno que falló
    this.skip = WINDOW; // los primeros cuadros no cuentan
    this.n = this.sum = this.good = 0;
    this.window = WINDOW;
    this.ms = 0;
    this.cost = 0;
    this.doubt = false; // hubo cuadros lentos y falta saber por qué
    this.capped = false; // el sistema limita los cuadros, no el juego
    this.probing = [];
    this.beats = [];
    this.beat = 0; // ms entre refrescos de la pantalla
    this.halved = false; // pantalla rápida a la que se le dibuja un cuadro sí y uno no
    this.set(0);
  }

  set(step) {
    this.step = Math.max(0, Math.min(STEPS.length - 1, step));
    const q = STEPS[this.step];
    this.now = {
      ratio: Math.max(Math.min(SHARP, this.best), this.best * q.ratio),
      grass: q.grass, volume: q.volume, mirror: q.mirror < 0 ? -1 : Math.max(q.mirror, this.tier.skip), shadows: q.shadows !== false,
    };
    this.apply(this.now);
  }

  // Punto de partida: `cost` son los ms que tardó de verdad un cuadro completo.
  begin(cost) {
    this.cost = cost;
    // Nunca se empieza en el último, que es el que quita las sombras.
    if (cost > BUDGET) this.set(STEPS.findIndex((q, i) => cost * q.cost <= BUDGET || i === STEPS.length - 2));
  }

  // Falta tan poco desde el cuadro anterior que este se salta.
  tooSoon(ms) { return this.halved && ms < 12; }

  // ¿Conviene medir este cuadro completo, esperando a la tarjeta gráfica?
  get wantsProbe() { return this.probing.length < 3 && this.doubt; }

  probe(ms) {
    this.probing.push(ms);
  }

  // Una vez por cuadro, con los ms que pasaron desde el anterior.
  frame(ms) {
    if (ms > 250) return;
    if (this.skip > 0) {
      if (!this.beat) this.beats.push(ms);
      if (--this.skip === 0 && !this.beat) this.beat = this.beats.sort((a, b) => a - b)[Math.floor(this.beats.length * 0.2)];
      return;
    }
    this.sum += ms;
    if (++this.n < this.window) return;
    const avg = (this.ms = this.sum / this.n);
    this.n = this.sum = 0;
    this.window = WINDOW;
    if (avg > SLOW) {
      this.good = 0;
      // Antes de quitar algo: ¿de verdad no alcanza, o el sistema limita los cuadros?
      // (ahorro de batería). Se sabe midiendo cuánto tarda el trabajo.
      if (!this.doubt) {
        this.doubt = true;
        this.probing = [];
        this.window = 14;
        return;
      }
      this.doubt = false;
      const real = this.probing.length ? [...this.probing].sort((a, b) => a - b)[this.probing.length >> 1] : avg;
      this.cost = real;
      this.capped = real < avg * 0.42;
      if (this.capped || this.step === STEPS.length - 1) return;
      this.roof = Math.min(STEPS.length - 1, this.step + 1);
      this.set(this.step + (avg > 32 ? 2 : 1));
      this.skip = 20;
    } else {
      this.doubt = this.capped = false;
      // En pantallas de 120 cuadros, ir saltando entre 60 y 120 se siente a tirones.
      // Si no los alcanza parejo, es mejor quedarse en 60 constantes.
      if (this.beat < 9.5 && avg > this.beat * 1.2) this.halved = true;
      if (avg < FAST && this.step > this.roof && ++this.good >= 3) {
        this.good = 0;
        this.set(this.step - 1);
        this.skip = 20;
      }
    }
  }

  // Lo que conviene recordar para la próxima vez que se abra el juego.
  lesson(past) {
    const i = ORDER.indexOf(this.tier.name);
    const top = past?.top ?? 'alta';
    if (this.step >= 5 && i > 0) return { tier: ORDER[i - 1], top: ORDER[i - 1] };
    const roomy = this.step === 0 && this.cost > 0 && this.cost < 5.5 && this.ms > 0 && this.ms < FAST;
    if (roomy && i < ORDER.indexOf(top)) return { tier: ORDER[i + 1], top };
    return { tier: this.tier.name, top };
  }
}
