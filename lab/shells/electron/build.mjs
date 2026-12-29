import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const own = dirname(fileURLToPath(import.meta.url))
const lab = join(own, '..', '..')
const shell = process.argv[2]
if (!shell?.startsWith('electron-')) throw new Error('usage: node build.mjs electron-webview|electron-view')
const from = join(own, '..', shell)
const app = join(from, 'dist', 'app')

const made = spawnSync(process.execPath, [join(lab, 'ui', 'build.mjs'), shell], { stdio: 'inherit' })
if (made.status !== 0) process.exit(made.status ?? 1)
await rm(app, { recursive: true, force: true })
await mkdir(app, { recursive: true })
const shared = { bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron'], define: { 'import.meta.dirname': '__dirname' } }
await build({ ...shared, entryPoints: [join(from, 'main.ts')], outfile: join(app, 'main.cjs') })
for (const name of ['preload', 'page-preload']) await build({ ...shared, entryPoints: [join(own, `${name}.ts`)], outfile: join(app, `${name}.cjs`) })
await cp(join(from, 'dist', 'ui'), join(app, 'ui'), { recursive: true })
await writeFile(join(app, 'package.json'), JSON.stringify({ name: `web-lab-${shell}`, version: '0.0.0', main: 'main.cjs' }))
console.log(app)
