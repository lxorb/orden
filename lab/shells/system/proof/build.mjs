import { build } from 'esbuild'
import { cp } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const from = dirname(fileURLToPath(import.meta.url))
const out = join(from, '..', 'dist', 'ui', 'proof')
await build({ entryPoints: [join(from, 'proof.ts')], outfile: join(out, 'proof.js'), bundle: true, format: 'esm', target: 'es2023' })
await cp(join(from, 'index.html'), join(out, 'index.html'))
await cp(join(from, 'page.html'), join(out, 'page.html'))
await cp(join(from, 'extension'), join(out, 'extension'), { recursive: true })
