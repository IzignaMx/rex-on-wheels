// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Paisajes. La ruta cambia de uno a otro en los puentes y los lagos.
// `lawn`, `tall` y `litter`: cuánto pasto hay, qué tan alto crece y cuánta hojarasca.
// `wet` es qué tan húmeda está la tierra del camino.
// `look` ajusta la gradación de color: saturación, rayos de luz, contraste y tinte de sombras.
import { Color } from '../vendor/three/three.js';
import { lin } from './gfx.js';

const cols = (list) => list.map((h) => new Color(h));

export const BIOMES = [
  { // Bosque de oyamel
    key: 'oyamel', wet: 0.9, lawn: 1, tall: 0.9,
    grassA: 0x8cba4c, grassB: 0x5f9a42, dry: 0xb4bd5c, floor: 0x62743a, rockA: 0x9a8c82, rockB: 0x776c68, dirt: 0xb18458, road: 0xe2b57c,
    pines: cols([0x3a8f5a, 0x4aa05e, 0x357c60, 0x67b268, 0x48944f]), leaves: cols([0x86b84a, 0x9cc455, 0x74a847]), bush: cols([0x5d9d46, 0x7bb04c, 0x4d8c46]),
    grass: cols([0x86b84a, 0x6fa545, 0xa3c45a]), flowers: cols([0xffffff, 0xffd84d, 0xff9ecb, 0xb79bff]),
    mix: { pine: 0.62, fir: 0.2, broadleaf: 0.12, birch: 0.06 }, trees: 1, under: { bush: 0.4, fern: 0.24, rock: 0.16, mushroom: 0.1, stump: 0.1 }, bloom: 0.5,
    look: { sat: 1, air: 1.1, con: 0, r: 0.98, g: 1, b: 1.03 },
  },
  { // Otoño
    key: 'otono', wet: 0.8, lawn: 0.8, tall: 0.8, litter: 0.42,
    grassA: 0xc9b04a, grassB: 0xa08f42, dry: 0xdcb257, floor: 0xa06a34, rockA: 0x9b8576, rockB: 0x7a675d, dirt: 0xa9764a, road: 0xdba872,
    pines: cols([0x5a8f57, 0x6e9a54, 0x4d8058]), leaves: cols([0xe8822d, 0xdd5a2c, 0xf0ab33, 0xc7422c, 0xf3c23f]), bush: cols([0xd2912f, 0xb95a2c, 0xa8963c]),
    grass: cols([0xd1b552, 0xb99a45, 0xe0c263]), flowers: cols([0xffe27a, 0xff8f4f, 0xffffff]),
    mix: { pine: 0.18, fir: 0.08, broadleaf: 0.48, birch: 0.26 }, trees: 0.95, under: { bush: 0.4, fern: 0.08, rock: 0.2, mushroom: 0.18, stump: 0.14 }, bloom: 0.25,
    look: { sat: 1.05, air: 1, con: 0.02, r: 1.04, g: 0.98, b: 1 },
  },
  { // Magueyes y nopales
    key: 'magueyes', wet: 0.12, lawn: 0.62, tall: 1.15,
    grassA: 0xd9c273, grassB: 0xb9ad5c, dry: 0xe8cd86, floor: 0xb59a58, rockA: 0xc08261, rockB: 0x9a624b, dirt: 0xc58f61, road: 0xeec490,
    pines: cols([0x7d9a4e, 0x6b8c4c]), leaves: cols([0x9bb255, 0x87a34f, 0xb3bd60]), bush: cols([0x9aa64e, 0xb5a653, 0x7f9a50]),
    grass: cols([0xe3cc7c, 0xcdb768, 0xb9b45f]), flowers: cols([0xff5f8a, 0xffd23f, 0xff7a3d]),
    mix: { pine: 0.05, fir: 0, broadleaf: 0.95, birch: 0 }, trees: 0.34, under: { maguey: 0.42, nopal: 0.3, rock: 0.2, bush: 0.08 }, bloom: 0.42,
    look: { sat: 0.96, air: 0.7, con: 0.06, r: 1.02, g: 0.99, b: 1.01 },
  },
  { // Selva jurásica
    key: 'jurasico', wet: 1, lawn: 1, tall: 1.3,
    grassA: 0x5fb457, grassB: 0x3f9250, dry: 0x8cc65c, floor: 0x35693f, rockA: 0x7c8a74, rockB: 0x5f6f61, dirt: 0x9a6a48, road: 0xd09a6c,
    pines: cols([0x35925f, 0x46a86c]), leaves: cols([0x46a955, 0x5fbf5b, 0x379a5c]), bush: cols([0x3fa257, 0x5cb85a, 0x2f8a55]),
    grass: cols([0x62ba5a, 0x4aa354, 0x8bd065]), flowers: cols([0xff4fa0, 0xff8a3d, 0xc77dff, 0xffffff]),
    mix: { pine: 0.1, fir: 0.06, broadleaf: 0.24, treefern: 0.6 }, trees: 1.05, under: { fern: 0.56, bush: 0.18, mushroom: 0.16, rock: 0.1 }, bloom: 0.55,
    look: { sat: 0.98, air: 1.3, con: 0.02, r: 0.97, g: 1, b: 1 },
  },
].map((b) => {
  const pal = {};
  for (const k of ['grassA', 'grassB', 'dry', 'floor', 'rockA', 'rockB', 'dirt', 'road']) pal[k] = lin(b[k]);
  return { ...b, pal };
});

export const biomeAt = (bi) => {
  const n = BIOMES.length;
  const i = Math.floor(bi);
  return [BIOMES[((i % n) + n) % n], BIOMES[(((i + 1) % n) + n) % n], bi - i];
};
