import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const here = import.meta.dirname
const out = join(here, 'dist')
await mkdir(out, { recursive: true })
await build({
  entryPoints: {
    main: join(here, 'src', 'main.ts'),
    preload: join(here, 'src', 'preload.ts'),
    'page-preload': join(here, 'src', 'page-preload.ts'),
  },
  outdir: out,
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  define: { 'process.env.TAURI_CONFIG': JSON.stringify(process.env.TAURI_CONFIG ?? '') },
  logLevel: 'warning',
})
for (const icon of ['icon.png', 'icon.ico', 'tray.png'])
  await copyFile(join(here, '..', 'desktop', 'src-tauri', 'icons', icon), join(out, icon))
