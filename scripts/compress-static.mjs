import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
async function compress(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) { await compress(path); continue }
    if (!/\.(?:html|js|css|svg)$/.test(entry.name)) continue
    const original = await readFile(path)
    if (original.length < 1024) continue
    for (const [extension, bytes] of [
      ['br', brotliCompressSync(original, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } })],
      ['gz', gzipSync(original, { level: 9 })],
    ]) {
      if (bytes.length < original.length) await writeFile(`${path}.${extension}`, bytes)
    }
  }
}
await compress(dist)
console.log('Precompressed static text assets: Brotli and gzip; private API responses excluded.')
