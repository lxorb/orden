import { build } from 'esbuild'
import type { Plugin } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { FiltersEngine } from '@ghostery/adblocker'
import { ENGINE_FILE, LISTS, OPTIONS } from './src/blocking.ts'
import { get } from 'node:https'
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
    'agent-preload': join(here, 'src', 'agent-preload.ts'),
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
function fetched(url: string, hops = 5): Promise<string> {
  return new Promise((done, failed) => {
    const asked = get(url, { timeout: 60000 }, (answer) => {
      const status = answer.statusCode ?? 0
      if (status >= 300 && status < 400 && answer.headers.location && hops > 0) {
        answer.resume()
        done(fetched(new URL(answer.headers.location, url).href, hops - 1))
        return
      }
      if (status !== 200) {
        answer.resume()
        failed(new Error(`the filter list ${url} answered ${status}`))
        return
      }
      const parts: Buffer[] = []
      answer.on('data', (part: Buffer) => parts.push(part))
      answer.on('end', () => done(Buffer.concat(parts).toString('utf8')))
      answer.on('error', failed)
    })
    asked.on('timeout', () => asked.destroy(new Error(`the filter list ${url} took too long`)))
    asked.on('error', failed)
  })
}
async function listed(url: string): Promise<string> {
  for (let tried = 1; ; tried++) {
    try {
      return await fetched(url)
    } catch (error) {
      if (tried === 3) throw error
      await new Promise((done) => setTimeout(done, 2000 * tried))
    }
  }
}
const lists: string[] = []
for (const url of LISTS) lists.push(await listed(url))
await writeFile(join(out, ENGINE_FILE), FiltersEngine.parse(lists.join('\n'), OPTIONS).serialize())
