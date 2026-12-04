import { build } from 'esbuild'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const here = import.meta.dirname
const out = join(here, 'dist')
const pages = join(here, '..', 'desktop', 'src-tauri', 'crates', 'web', 'src')
const script = async (name: string): Promise<string> => JSON.stringify(await readFile(join(pages, name), 'utf8'))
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
  define: {
    'process.env.TAURI_CONFIG': JSON.stringify(process.env.TAURI_CONFIG ?? ''),
    'process.env.ORDEN_PAGE_READER': await script('web_tabs/reader.js'),
    'process.env.ORDEN_PAGE_TINT': await script('web_tint.js'),
  },
  logLevel: 'warning',
})
for (const icon of ['icon.png', 'icon.ico', 'tray.png'])
  await copyFile(join(here, '..', 'desktop', 'src-tauri', 'icons', icon), join(out, icon))
