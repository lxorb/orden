import { build } from 'esbuild'
import type { Plugin } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { FiltersEngine } from '@ghostery/adblocker'
import { ENGINE_FILE, LISTS, OPTIONS } from './src/blocking.ts'
import { join } from 'node:path'

const here = import.meta.dirname
const out = join(here, 'dist')
const pages = join(here, '..', 'desktop', 'src-tauri', 'crates', 'web', 'src')
const script = async (name: string): Promise<string> => JSON.stringify(await readFile(join(pages, name), 'utf8'))
const PAGE = /^page:(web_\w+)$/
const scripts: Plugin = {
  name: 'page-scripts',
  setup(built) {
    built.onResolve({ filter: PAGE }, (asked) => ({ path: asked.path, namespace: 'page' }))
    built.onLoad({ filter: /.*/, namespace: 'page' }, async (asked) => ({
      contents: `export default function () {\n${await readFile(join(pages, `${PAGE.exec(asked.path)?.[1] ?? ''}.js`), 'utf8')}\n}`,
      loader: 'js',
    }))
  },
}
await mkdir(out, { recursive: true })
await build({
  plugins: [scripts],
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
    'process.env.ORDEN_PAGE_DUMP': await script('web_state/scripts/dump.js'),
    'process.env.ORDEN_PAGE_RESTORE': await script('web_state/scripts/restore.js'),
  },
  logLevel: 'warning',
})
for (const icon of ['icon.png', 'icon.ico', 'tray.png'])
  await copyFile(join(here, '..', 'desktop', 'src-tauri', 'icons', icon), join(out, icon))
const lists = await Promise.all(
  LISTS.map(async (url) => {
    const answer = await fetch(url, { signal: AbortSignal.timeout(60000) })
    if (!answer.ok) throw new Error(`the filter list ${url} answered ${answer.status}`)
    return answer.text()
  }),
)
await writeFile(join(out, ENGINE_FILE), FiltersEngine.parse(lists.join('\n'), OPTIONS).serialize())
