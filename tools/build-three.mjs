// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 IzignaMx
// Regenera vendor/three/three.js con solo lo que el juego importa de Three.js.
//
//   npm install --no-save three@0.187.0 esbuild
//   node tools/build-three.mjs
//
// THREE_SRC permite usar una copia local del archivo three.module.js.

import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const { build } = require(process.env.ESBUILD ?? 'esbuild');
const source = process.env.THREE_SRC ?? require.resolve('three').replace(/three\.cjs$/, 'three.module.js');

const names = new Set();
for (const file of await readdir(`${root}src`)) {
  const code = await readFile(`${root}src/${file}`, 'utf8');
  for (const [, list] of code.matchAll(/import\s*\{([^}]+)\}\s*from\s*'\.\.\/vendor\/three\/three\.js'/g)) {
    for (const name of list.split(',')) if (name.trim()) names.add(name.trim());
  }
}
const list = [...names].sort();
const result = await build({
  stdin: { contents: `export { ${list.join(', ')} } from ${JSON.stringify(source)};`, resolveDir: root },
  bundle: true, format: 'esm', minify: true, legalComments: 'inline', target: 'es2021', outfile: `${root}vendor/three/three.js`, metafile: true,
});
const size = Object.values(result.metafile.outputs)[0].bytes;
console.log(`three.js: ${list.length} nombres, ${(size / 1024).toFixed(0)} KB`);
