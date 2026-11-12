#!/usr/bin/env node
// Writes a .gz beside each compressible file of dist, which anvil-web sends a browser that accepts gzip, so a remote
// first load moves a third of the bytes and the box spends no CPU compressing them. gzip, not brotli: browsers offer br
// only over https, and the box serves http.
//
//   node scripts/gzip.mjs                          # what `pnpm build` runs last
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { constants, gzip } from 'node:zlib'

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), '../dist')
// What is not compressed already: images, fonts but ttf, and meshes are.
const COMPRESSIBLE = new Set(['.css', '.html', '.js', '.json', '.svg', '.ttf'])
// Below this, the bytes saved are fewer than a round trip's worth.
const MIN_BYTES = 1024

const files = readdirSync(DIST, { recursive: true })
  .map((name) => join(DIST, name))
  .filter((path) => COMPRESSIBLE.has(extname(path)) && statSync(path).size >= MIN_BYTES)
await Promise.all(
  files.map(async (path) => {
    const compressed = await promisify(gzip)(readFileSync(path), { level: constants.Z_BEST_COMPRESSION })
    writeFileSync(`${path}.gz`, compressed)
  })
)
console.log(`gzipped ${files.length} files in ${DIST}`)
