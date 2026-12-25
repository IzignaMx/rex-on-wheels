// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Medidas en metros y segundos. Aquí se ajusta casi todo el "feeling" del juego.

export const ROAD = {
  half: 3.5, // mitad del ancho rodable
  edge: 4.5, // hasta aquí llega la orilla de tierra
  flat: 6.8, // hasta aquí el terreno se aplana junto al camino
};

export const ROUTE = {
  maxHeading: 80, // grados. Nunca llega a 90, así la ruta jamás se cruza consigo misma
  hairpin: 78, // grados a cada lado en las herraduras (giro total de 156°)
};

export const RIDE = {
  v0: 11.5, // velocidad base al arrancar (m/s)
  vMax: 20.5,
  accel: 0.075, // cuánto sube la velocidad base por segundo de partida
  climb: 2.25, // cuánto frena cada unidad de pendiente en subida
  descend: 1.9, // cuánto acelera en bajada
  grip: 14.5, // aceleración lateral máxima: define a qué velocidad se toma una curva
  drift: 0.1, // qué tanto te abre una curva
  steer: 7.4, // velocidad lateral máxima (m/s)
  jump: 7.5,
  gravity: 24,
  lat: 3.25, // límite lateral del centro de la bici
};

export const VIEW = {
  ahead: 330,
  behind: 75,
  side: 176,
};
