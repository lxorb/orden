import { build } from 'esbuild'
import { cp, mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ui = dirname(fileURLToPath(import.meta.url))
const shell = process.argv[2]
if (!shell) throw new Error('usage: node ui/build.mjs <shell>')
const from = join(ui, '..', 'shells', shell)
const out = join(from, 'dist', 'ui')

await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
await build({
  entryPoints: [join(ui, 'app.ts')],
  outfile: join(out, 'app.js'),
  alias: { 'lab-host': join(from, 'host.ts') },
  bundle: true,
  format: 'esm',
  target: 'es2023',
  sourcemap: true,
})
await cp(join(ui, 'index.html'), join(out, 'index.html'))
await cp(join(ui, 'style.css'), join(out, 'style.css'))
await cp(join(ui, 'samples'), join(out, 'samples'), { recursive: true })
console.log(out)
