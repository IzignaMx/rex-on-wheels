// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Dibuja un shader sobre toda la superficie de un buffer (o de la pantalla).

import { BufferAttribute, BufferGeometry, Camera, Mesh, Scene } from '../vendor/three/three.js';

export class Quad {
  constructor(renderer) {
    this.renderer = renderer;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new Mesh(g);
    this.mesh.frustumCulled = false;
    this.scene = new Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(this.mesh);
    this.camera = new Camera();
  }

  // `layer`: capa, si el destino es un arreglo de texturas.
  draw(material, target, layer = 0) {
    this.mesh.material = material;
    this.renderer.setRenderTarget(target, layer);
    this.renderer.render(this.scene, this.camera);
  }

  // Manda a compilar varios shaders a la vez mientras se hace otra cosa.
  // `target` importa: la variante que se compila depende del destino.
  warm(materials, target) {
    const scene = new Scene();
    for (const m of materials) scene.add(new Mesh(this.mesh.geometry, m));
    this.renderer.setRenderTarget(target);
    const done = this.renderer.compileAsync(scene, this.camera);
    this.renderer.setRenderTarget(null);
    return done;
  }
}

Quad.VERTEX = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
