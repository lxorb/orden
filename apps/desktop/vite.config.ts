import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin, type Rolldown } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { everySurface } from '@orden/themes/write'
import { brandIcons } from './brand-icons'
import { emojiOutlines } from './emoji-outlines'
import { woff2Faces } from './font-faces'
import { licences } from './licences'
import { dirOnWords } from './svelte-dir'
import tauri from './src-tauri/tauri.conf.json'
import { CSP } from './src/csp'
import { carriesAi, carriesWebBackend } from './carries'
import { distOf, entryOf, iconSetDefines, leftOut, ordenApp } from './app-build'
import { releaseHistory } from '../../scripts/release-notes.mjs'
import { ENGINES, LIGHTNINGCSS } from './engines'

const host = process.env.TAURI_DEV_HOST
const AI_MODULES =
  /\/src\/lib\/(ai-chat|ai-sidebar|ai-providers|agents|mcp-servers|agent-verbs|agent-host|agent-docs|agent-protocol)\/src\//
const NAMES_AI = /ai-chat|ai-sidebar|ai-providers|agents|mcp-servers|agent-verbs|agent-host|agent-docs|agent-protocol/
const ABSENT = '\0orden-absent:'
const LOADED = '?loaded'
const slashed = (id: string) => id.replace(/\\/g, '/')
function without(named: RegExp, inside: RegExp, strict: boolean): Plugin {
  const left = (id: string) => inside.exec(slashed(id))?.[1]
  return {
    name: 'orden-without',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || !named.test(source) || inside.test(slashed(importer))) return null
      const found = await this.resolve(source, importer, { ...options, skipSelf: true })
      const name = found ? left(found.id) : undefined
      if (!name) return null
      return ABSENT + name + ((options as { kind?: string }).kind === 'dynamic-import' ? LOADED : '')
    },
    load: (id) => (id.startsWith(ABSENT) ? { code: 'export {}', meta: { from: [] } } : null),
    generateBundle(_options, bundle) {
      if (!strict) return
      const chunks = Object.values(bundle).filter((one) => one.type === 'chunk')
      const live = (ids: readonly string[] = []) =>
        ids.filter((one) => chunks.some((held) => (held.modules[one]?.renderedLength ?? 0) > 0)).map(slashed)
      const said: string[] = []
      for (const chunk of chunks) {
        for (const [id, { renderedLength }] of Object.entries(chunk.modules)) {
          const name = id.startsWith(ABSENT) ? left(`/src/lib/${id.slice(ABSENT.length).replace(LOADED, '')}/src/`) : ''
          if (!name) continue
          const info = this.getModuleInfo(id)
          if (id.endsWith(LOADED))
            said.push(`${name} is loaded by one of\n  ${live(info?.dynamicImporters).join('\n  ')}`)
          else if (renderedLength > 0) said.push(`${name} is used by one of\n  ${live(info?.importers).join('\n  ')}`)
        }
      }
      if (said.length) this.error(`this app leaves these modules out, yet\n${said.join('\n')}`)
    },
  }
}
function asIndex(entry: string): Plugin {
  return {
    name: 'orden-entry-as-index',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const page = bundle[entry]
      if (page) page.fileName = 'index.html'
    },
  }
}
const LOADING = JSON.stringify(slashed(resolve(import.meta.dirname, '../../packages/contracts/src/loading.ts')))
const DOORS = [
  [
    'export const __vitePreload = ',
    `import { arrived } from ${LOADING}; export const __vitePreload = (...asked) => arrived(() => fetched(...asked)); const fetched = `,
  ],
  [
    'const seen = {};',
    'const asked = new Set(); const seen = {}; for (const link of document.querySelectorAll("link[rel=modulepreload], link[rel=stylesheet]")) seen[link.href] = true;',
  ],
  ['const links = document.getElementsByTagName("link");', 'const links = [];'],
  ['deps && deps.length > 0', 'deps && (deps = deps.filter((dep) => !asked.has(dep))).length > 0'],
  ['dep = assetsURL(dep, importerUrl);', 'const door = dep; asked.add(door); dep = assetsURL(dep, importerUrl);'],
  [
    'link.addEventListener("error"',
    'link.addEventListener("error", () => { link.remove(); delete seen[dep]; asked.delete(door); }); link.addEventListener("error"',
  ],
] as const
let doors = 0
const doorsAskedOnce: Plugin = {
  name: 'orden-doors-asked-once',
  apply: 'build',
  buildStart: () => void (doors = 0),
  transform: {
    filter: { id: /vite\/preload-helper/ },
    handler(code) {
      doors++
      return {
        code: DOORS.reduce((held, [was, now]) => {
          if (held.split(was).length !== 2) this.error(`the preload helper changed: ${was}`)
          return held.replace(was, () => now)
        }, code),
        map: null,
      }
    },
  },
  generateBundle: {
    order: 'pre',
    handler(_options, bundle) {
      if (doors !== 1) this.error(`the preload helper was changed ${doors} times`)
      for (const [file, chunk] of Object.entries(bundle)) {
        if (chunk.type !== 'chunk') continue
        const [fetches = 0, wrapped = 0] = [/\bimport\((?:["'`]\.\/|[\w$.]+\))/g, /__VITE_PRELOAD__/g].map(
          (one) => chunk.code.match(one)?.length,
        )
        if (fetches !== wrapped) this.error(`${file} fetches ${fetches} parts, ${wrapped} of them by the door`)
      }
    },
  },
}
const MOST_FILES = 40
const pageAhead: Plugin = {
  name: 'orden-page-ahead',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html, { chunk, bundle }) => {
      const files = new Set<string>()
      const styles = new Set<string>()
      const take = (file: string): void => {
        const held = bundle?.[file]
        if (held?.type !== 'chunk' || files.has(file)) return
        files.add(file)
        held.imports.forEach(take)
        for (const one of held.viteMetadata?.importedCss ?? []) styles.add(one)
      }
      if (chunk?.isEntry) chunk.dynamicImports.forEach(take)
      if (files.size > MOST_FILES) throw new Error(`a page begins with ${files.size} files, not with ${MOST_FILES}`)
      const link = (rel: string) => (file: string) => ({
        tag: 'link',
        attrs: { rel, crossorigin: true, href: `/${file}` },
        injectTo: 'head' as const,
      })
      return [...[...styles].map(link('stylesheet')), ...[...files].map(link('modulepreload'))].filter(
        ({ attrs }) => !html.includes(attrs.href),
      )
    },
  },
}
const RAW = /\bString\.raw`[^`]*[^\0-\xff]/
export const inLatin = (code: string) =>
  code.replace(/(\\*)([^\0-\xff])/g, (_, before: string, wide: string) => {
    const kept = before.length % 2 ? before.slice(1) : before
    return `${kept}\\u${wide.charCodeAt(0).toString(16).padStart(4, '0')}`
  })
const latin: Plugin = {
  name: 'orden-latin',
  apply: 'build',
  generateBundle: {
    order: 'post',
    handler(_options, bundle) {
      for (const [file, chunk] of Object.entries(bundle)) {
        if (chunk.type !== 'chunk') continue
        if (RAW.test(chunk.code)) this.error(`${file} holds a raw string that would read otherwise once escaped`)
        chunk.code = inLatin(chunk.code)
      }
    },
  },
}
const FLOOR = resolve(import.meta.dirname, 'src/floor.ts')
const floor: Plugin = {
  name: 'orden-floor',
  transformIndexHtml: {
    order: 'pre',
    handler: () => [{ tag: 'script', attrs: { type: 'module', src: '/src/floor.ts' }, injectTo: 'head-prepend' }],
  },
  transform: {
    filter: { id: /-worker\.ts(?:\?worker_file|$)/ },
    handler: (code) => ({ code: `import ${JSON.stringify(FLOOR)};\n${code}`, map: null }),
  },
}
const AWAITED = /\/web-backend\/src\/internal\/spaces\.ts$|\/@tauri-apps\/api\/window\.js$/
const NONE = /(?!)/
function startFiles(page: string, others: string[]): Rolldown.CodeSplittingNameFunction {
  const files = new Map<string, string>()
  return (id, all) => {
    const late = (one: string) => all.getModuleInfo(one)?.dynamicallyImportedIds ?? []
    const reached = (from: string[], along = NONE) => {
      const met = new Set(from)
      for (const one of met) {
        for (const next of all.getModuleInfo(one)?.importedIds ?? []) met.add(next)
        for (const next of late(one)) if (along.test(slashed(next))) met.add(next)
      }
      return met
    }
    const opening = (pages: string[]) => reached(pages.flatMap((one) => [one, slashed(one)]))
    const opened = (pages: string[], along?: RegExp) => reached([...opening(pages)].flatMap(late), along)
    if (!files.size) {
      const elsewhere = opened(others)
      for (const one of opened([page], AWAITED)) files.set(one, elsewhere.has(one) ? 'shared' : 'start')
      for (const one of opening([page, ...others])) files.delete(one)
    }
    return files.get(id)
  }
}
const startWhole: Plugin = {
  name: 'orden-start-whole',
  transformIndexHtml: {
    order: 'pre',
    handler: () => [{ tag: 'script', children: startScript(), injectTo: 'head' }],
  },
}
function startScript(): string {
  return readFileSync(resolve(import.meta.dirname, 'src/start-whole.js'), 'utf8').replace(/\r\n?/g, '\n')
}
function releaseChannel(given: string | undefined): 'stable' | 'unstable' | null {
  if (given === 'stable' || given === 'true') return 'stable'
  return given === 'unstable' ? 'unstable' : null
}
function appVersion(): string {
  const given = process.env.ORDEN_VERSION?.trim()
  if (given) return given
  try {
    const given: unknown = JSON.parse(process.env.TAURI_CONFIG ?? '{}')
    const version = (given as { version?: unknown } | null)?.version
    if (typeof version === 'string' && version.trim()) return version.trim()
  } catch {
    // Not JSON, or a path: the file's version is the one to say.
  }
  return tauri.version
}
function stamp(serving: boolean): string {
  if (serving) return `${appVersion()} dev server started ${when()}`
  return `${appVersion()} ${commit(false) || 'unknown'} ${committed() || when()}`
}
function committed(): string {
  try {
    const at = execSync('git show -s --format=%cI HEAD', { encoding: 'utf8' }).trim()
    return `${new Date(at).toISOString().slice(0, 16)}Z`
  } catch {
    return ''
  }
}
function commit(serving: boolean): string {
  if (serving) return ''
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}
function when(): string {
  return `${new Date().toISOString().slice(0, 16)}Z`
}
const everyPage = {
  postcssPlugin: 'orden-every-page',
  Rule(rule: { selector: string }) {
    const wide = everySurface(rule.selector)
    if (wide !== rule.selector) rule.selector = wide
  },
}
export default defineConfig(({ command, mode }) => {
  const ai = carriesAi(mode)
  const app = ordenApp()
  const left = leftOut(app)
  const names = left.join('|')
  const page = resolve(import.meta.dirname, entryOf(app))
  const others =
    app === 'orden'
      ? {
          quickAdd: resolve(import.meta.dirname, 'quick-add.html'),
          handoff: resolve(import.meta.dirname, 'handoff.html'),
          passLink: resolve(import.meta.dirname, 'pass-link.html'),
          pass: resolve(import.meta.dirname, 'pass.html'),
        }
      : {}
  const licence = licences(mode === 'production')
  return {
    plugins: [
      svelte(),
      dirOnWords(),
      brandIcons(),
      emojiOutlines(),
      doorsAskedOnce,
      floor,
      startWhole,
      pageAhead,
      latin,
      licence.app,
      ...(ai ? [] : [without(NAMES_AI, AI_MODULES, app !== 'orden')]),
      ...(entryOf(app) === 'index.html' ? [] : [asIndex(entryOf(app))]),
      ...(left.length ? [without(new RegExp(names), new RegExp(`/src/lib/(${names})/src/`), true)] : []),
    ],
    define: {
      __ORDEN_BUILD__: JSON.stringify(stamp(command === 'serve')),
      __APP_VERSION__: JSON.stringify(appVersion()),
      __ORDEN_RELEASE__: JSON.stringify(releaseChannel(process.env.ORDEN_RELEASE)),
      __RELEASE_NEWS__: JSON.stringify(command === 'serve' ? [] : releaseHistory(import.meta.dirname)),
      __APP_COMMIT__: JSON.stringify(commit(command === 'serve')),
      __AI__: JSON.stringify(ai),
      __WEB_BACKEND__: JSON.stringify(carriesWebBackend()),
      __ORDEN_APP__: JSON.stringify(app),
      ...iconSetDefines(app),
      __CLAUDE_CODE__: JSON.stringify(!['off', '0', 'false'].includes(process.env.ORDEN_CLAUDE_CODE ?? '')),
      __DRIVEABLE__: JSON.stringify(command === 'serve' || mode === 'drive' || mode === 'development'),
    },
    css: { postcss: { plugins: [everyPage, woff2Faces, licence.styles] }, lightningcss: LIGHTNINGCSS },
    clearScreen: false,
    optimizeDeps: { entries: ['*.html', 'src/**/*.svelte'] },
    server: {
      port: 1420,
      strictPort: true,
      host: host || false,
      ...(host ? { hmr: { protocol: 'ws', host, port: 1421 } } : {}),
      watch: { ignored: ['**/src-tauri/**'] },
      headers: { 'Content-Security-Policy': CSP },
    },
    preview: {
      headers: { 'Content-Security-Policy': CSP },
    },
    envPrefix: ['VITE_', 'TAURI_ENV_*'],
    worker: { plugins: () => [floor, latin, licence.worker] },
    build: {
      target: ENGINES,
      outDir: distOf(app),
      sourcemap: !!process.env.TAURI_ENV_DEBUG,
      rolldownOptions: {
        shimMissingExports: !ai || left.length > 0,
        input: { main: page, ...others },
        output: {
          strictExecutionOrder: true,
          codeSplitting: {
            groups: [
              { name: 'floor', test: (id) => id === FLOOR },
              { name: startFiles(page, Object.values(others)), includeDependenciesRecursively: false },
            ],
          },
        },
      },
    },
  }
})
