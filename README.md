# Rex on wheels

![Rex, un T-Rex con lentes espejados, junto al letrero de la ruta](assets/portada.jpg)

Un T-Rex con lentes sube y baja la sierra en bici. Juego 3D para el navegador, hecho con Three.js, con controles touch y teclado. No se instala nada, no pide cuenta y no manda datos a ningún lado.

**Jugar:** https://izignamx.github.io/rex-on-wheels/

![Orilla del lago, muro empedrado con porra, puente al anochecer y subida larga de noche](assets/capturas.jpg)

## Controles

Cada control tiene la forma de su señal de carretera, para distinguirlo sin dejar de ver el camino.

| Acción | Touch | Teclado |
| --- | --- | --- |
| Dirigir | Letrero verde: toca una flecha o desliza el pulgar | `←` `→` o `A` `D` |
| Saltar | Rombo amarillo | `Espacio`, `↑` o `W` |
| Pedalear fuerte | Cuadro azul, mantener presionado | `Shift` |
| Rugir | Octágono rojo, cuando se llena con monedas | `R` |
| Pausa | Botón blanco | `Esc` o `P` |

Sobre la escena también se puede arrastrar para dirigir, y tocar o deslizar hacia arriba para saltar. El modo zurdo pone todo en espejo.

## La ruta

No tiene fin y cambia en cada visita. Un generador encadena tramos y el terreno se construye alrededor:

| Tramo | Cómo es |
| --- | --- |
| Subida larga | De 200 a 700 m seguidos, al 8 a 11 % |
| Muro | De 90 a 185 m al 18 a 23 %, empedrado y con porra |
| Herraduras | De 3 a 6 vueltas cerradas de 156°, con radio de 13 a 17 m |
| Curvas abiertas | Radio de 64 a 104 m |
| Eses | Curvas de 21 a 28 m de radio, una tras otra |
| Bajada larga | De la cima al valle, con curvas de todo tipo |
| Cresta, toboganes, cañón, puente y lago | Para respirar, o para no |

La pendiente cuenta: en subida Rex se para en los pedales y baja la velocidad, en bajada se agacha y acelera, y en las curvas cerradas frena y se abre un poco. El tablero muestra la altimetría de lo que viene.

Hay cuatro paisajes (bosque de oyamel, otoño, magueyes y selva jurásica), nieve arriba de cierta altura, un mar de nubes y un ciclo de luz que va de la hora dorada a la noche.

Para repetir una ruta, agrega su número a la dirección: `?ruta=12`.

## Sonido

Suena una cumbia original que se toca en vivo y cambia con la ruta: más percusión en los muros y bajadas, marimba de noche. Las monedas suben por la misma escala. Todo se sintetiza en el navegador y está mezclado para bocinas de celular, que casi no reproducen graves.

El botón «Sonido» alterna entre todo, sin música y nada. En iPhone se oye aunque el teléfono esté en silencio.

## Gráficos

Todo se genera con código al cargar: no hay modelos ni imágenes que descargar.

| Técnica | Dónde se nota | Archivo |
| --- | --- | --- |
| Instanciado procedural | Miles de matas de pasto, hojarasca y carrizos que se mecen y se apartan cuando pasa Rex. Cada copia pesa 20 bytes y su forma sale de una semilla | `grass.js`, `flora.js` |
| Luz direccional | Un sol (o una luna) con sombras en dos cascadas: nítidas junto a Rex y amplias hasta 120 m | `sun.js` |
| Malla 3D con esqueleto | Rex es una sola piel esculpida con 28 huesos. Pedalea, se para en las subidas y mueve la cola y el cuello | `sculpt.js`, `rexmodel.js`, `rex.js` |
| Texturas PBR | Nueve materiales con relieve y rugosidad: escamas, terracería, adoquín, roca, madera, corteza, hojas, suelo y agua | `surfaces.js`, `materials.js` |
| Reflejos planos | Charcos, lagos y ríos reflejan la escena con ondas y salpicaduras | `water.js` |
| Bloom emisivo | El sol, la lava, los farolitos, las luciérnagas y el faro de la bici brillan de verdad | `pipeline.js` |
| Luz volumétrica | Rayos de sol entre los árboles y el haz del faro en la noche | `pipeline.js` |
| Gradación de color | Cada hora del día y cada paisaje tienen su propio tono | `sky.js`, `biomes.js` |

El juego elige un nivel (alto, medio o ligero) según el equipo y, mientras juegas, quita o regresa lo que menos se nota para mantener el ritmo: nitidez, pasto, reflejos y luz volumétrica. La próxima vez empieza con lo que aprendió. También se puede fijar con el botón «Gráficos» del inicio.

Para revisar cómo va en un equipo, agrega `?fps` a la dirección: muestra cuadros por segundo, nivel, nitidez y milisegundos por cuadro. `?graficos=alta`, `media` o `ligera` fuerza un nivel.

## Desarrollo

Es un sitio estático, sin paso de compilación. Se necesita Node 20 o más reciente solo para el servidor local y las pruebas.

```bash
npm start                 # http://localhost:8080
npm test                  # ruta, terreno, cámara, física, obstáculos y calidad gráfica (un par de segundos)
```

Pruebas en un navegador real, con toques de dos dedos, cinco tamaños de pantalla, volumen del sonido y un piloto automático. También apagan cada técnica gráfica por separado para confirmar que hace algo en los tres niveles:

```bash
npm install --no-save playwright && npx playwright install chromium
npm run test:navegador
```

### Dónde está cada cosa

| Archivo | Qué hace |
| --- | --- |
| `src/config.js` | Medidas y ajustes: velocidad, salto, agarre, ancho del camino |
| `src/route.js` | Generador de la ruta. `STAGES` define el orden de los tramos |
| `src/terrain.js` | Altura del terreno en cualquier punto |
| `src/world.js`, `src/flora.js` | Losetas, camino, vegetación y construcciones que se crean y reciclan al avanzar |
| `src/biomes.js`, `src/sky.js` | Colores de cada paisaje y ciclo de luz |
| `src/rexmodel.js`, `src/rex.js` | Modelo de Rex y su bici, postura y animación |
| `src/materials.js`, `src/surfaces.js`, `src/pipeline.js` | Materiales, texturas y efectos de imagen |
| `src/quality.js` | Niveles gráficos y ajuste automático |
| `src/physics.js`, `src/spawner.js`, `src/objects.js` | Física, reparto de obstáculos y choques |
| `src/audio.js`, `src/music.js`, `src/synth.js` | Mezcla y efectos, música e instrumentos |
| `src/input.js`, `src/hud.js`, `styles.css` | Controles, tablero y pantallas |
| `src/main.js` | Arranque, ciclo principal y reglas |

`route.js`, `terrain.js`, `physics.js`, `spawner.js` y `quality.js` no dependen de Three.js, por eso se prueban en Node.

Con `?debug` el juego expone `window.rexDebug` para revisar o automatizar partidas.

### Actualizar Three.js

`vendor/three/three.js` trae solo las piezas que usa el juego (r187). Para regenerarlo:

```bash
npm install --no-save three@0.187.0 esbuild
npm run vendor
```

## Publicación

GitHub Pages sirve la rama `main` desde la raíz (Settings, Pages, Deploy from a branch). Cada push a `main` actualiza el sitio.

## Licencia

Copyright (C) 2026 IzignaMx.

Este juego es software libre bajo la [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`). Puedes usarlo, estudiarlo, modificarlo y compartirlo. Si distribuyes una versión modificada o la ofreces a otras personas por la red, debes darles su código fuente bajo la misma licencia. Se entrega sin garantía.

Los componentes de terceros conservan su propia licencia.

## Créditos

- [Three.js](https://threejs.org), licencia MIT (`vendor/three/LICENSE`).
- [Overpass](https://github.com/RedHatOfficial/Overpass), la tipografía inspirada en señales de carretera, licencia SIL OFL 1.1 (`assets/OFL.txt`).

Los modelos, texturas y sonidos se generan con código. No hay archivos de terceros aparte de los anteriores y del texto de la licencia.
