import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const ENTRY = join(import.meta.dirname, '../src/main.ts')
const WORKSPACE = new Map(
  readdirSync(join(ROOT, 'packages')).flatMap((one) => {
    const folder = join(ROOT, 'packages', one)
    const file = join(folder, 'package.json')
    if (!existsSync(file)) return []
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as {
      name: string
      exports?: Record<string, string>
      sideEffects?: boolean
    }
    return [[manifest.name, { folder, exports: manifest.exports ?? {}, pure: manifest.sideEffects === false }] as const]
  }),
)
const packageOf = (specifier: string) => specifier.split('/', 2).join('/')
function workspaceFile(specifier: string): string | null {
  const name = packageOf(specifier)
  const held = WORKSPACE.get(name)
  const sub = specifier.slice(name.length)
  const target = held?.exports[`.${sub}`] ?? held?.exports['./*']?.replace('*', sub.slice(1))
  if (held && target) return resolve(held.folder, target)
  if (specifier.startsWith('@orden/')) throw new Error(`no workspace package exports ${specifier}`)
  return null
}
function relativeFile(from: string, specifier: string): string | null {
  const base = resolve(dirname(from), specifier)
  const tries = [base, `${base}.ts`, `${base}.svelte`, `${base}.js`, join(base, 'index.ts')]
  return tries.find((one) => existsSync(one) && statSync(one).isFile()) ?? null
}
const STATIC =
  /(?:^|[\n;}])[^\S\n]*(?:import|export)\b[^'"]*?\bfrom\s*['"]([^'"]+)['"]|(?:^|[\n;}])[^\S\n]*import\s*['"]([^'"]+)['"]/g
const COMMENTS = /\/\*[\s\S]*?\*\/|(^|[^:'"`\\])\/\/[^\n]*/g
function statics(file: string): { clause: string; specifier: string }[] {
  const source = readFileSync(file, 'utf8').replace(COMMENTS, (_whole, head?: string) => head ?? '')
  const found: { clause: string; specifier: string }[] = []
  for (const match of source.matchAll(STATIC)) {
    const specifier = match[1] ?? match[2]
    if (specifier === undefined) continue
    if (/\b(?:import|export)\s+type\b/.test(match[0])) continue
    found.push({ clause: match[0], specifier })
  }
  return found
}
const asked = (file: string) => statics(file).map((one) => one.specifier)
function definedIn(barrel: string, clause: string): string[] {
  const list = /\{([^}]*)\}/.exec(clause)?.[1]
  if (list === undefined) return [barrel]
  const names = list.split(',').map((one) => one.trim().split(' as ')[0] ?? '')
  const parts = asked(barrel).flatMap((one) => relativeFile(barrel, one) ?? [])
  return names
    .filter((one) => one && !one.startsWith('type '))
    .map((name) => {
      const defines = new RegExp(`^export (?:async )?(?:const|function|class) ${name}\\b`, 'm')
      return parts.find((one) => defines.test(readFileSync(one, 'utf8'))) ?? barrel
    })
}
const TEXT = /\?(?:raw|inline)$/
function assetFile(from: string, specifier: string): string | null {
  const bare = specifier.replace(/\?.*$/, '')
  const tries: string[] = []
  if (bare.startsWith('.')) tries.push(resolve(dirname(from), bare))
  else {
    let folder = dirname(from)
    for (;;) {
      tries.push(join(folder, 'node_modules', bare))
      const up = dirname(folder)
      if (up === folder || !folder.startsWith(ROOT.replace(/[\\/]$/, ''))) break
      folder = up
    }
  }
  return tries.find((one) => existsSync(one) && statSync(one).isFile()) ?? null
}
function eagerGraph(...entries: string[]): {
  files: string[]
  packages: Set<string>
  bytes: number
  assets: string[]
  assetBytes: number
} {
  const files: string[] = []
  const packages = new Set<string>()
  const assets: string[] = []
  const queue = [...entries]
  while (queue.length) {
    const file = queue.shift()
    if (file === undefined || files.includes(file)) continue
    files.push(file)
    for (const { clause, specifier } of statics(file)) {
      if (TEXT.test(specifier)) {
        const text = assetFile(file, specifier)
        if (text && !assets.includes(text)) assets.push(text)
        continue
      }
      if (specifier.endsWith('.css')) continue
      const found = specifier.startsWith('.') ? relativeFile(file, specifier) : workspaceFile(specifier)
      if (found && WORKSPACE.get(packageOf(specifier))?.pure) queue.push(...definedIn(found, clause))
      else if (found) queue.push(found)
      else if (!specifier.startsWith('.')) packages.add(specifier)
    }
  }
  const bytes = files.reduce((sum, one) => sum + statSync(one).size, 0)
  const assetBytes = assets.reduce((sum, one) => sum + statSync(one).size, 0)
  return { files, packages, bytes, assets, assetBytes }
}
const graph = eagerGraph(ENTRY)
const reached = (entry: string) =>
  eagerGraph(join(import.meta.dirname, '../src', entry)).files.map((one) => one.replace(/\\/g, '/'))
const BUDGET = 2_380_000
const MOST_FILES = 558
const MOST_TEXT = 6_500
const LAZY_PACKAGES =
  /^(lucide$|lucide-static|katex|node-emoji|mermaid|flowchart\.js|pdfjs-dist|docx|jszip|pdf-lib|emojilib|unicode-emoji-json|@tauri-apps\/|yjs|y-protocols|turndown|@codemirror\/(language-data|lang-(html|css|javascript)|autocomplete|search)$|@lezer\/(html|css|javascript|lr)$)/
const LAZY_MODULES =
  /\/lib\/(agents|agent-docs|ai-sidebar|canvas|plane|collab-rooms|context-menu|export|files-out|graph-view|graph-drawing|history|links-panel|mascot|pdf|profiles|rows|trash|views)\/|\/lib\/(icon-picker|pages|search|settings|web-tab)\/.*\.svelte$|\/(src\/late|sync-core\/src\/api|rooms\/src\/index|bases\/src\/index|scan\/src\/typed|markdown\/src\/escapes)\.ts$/
describe('what the app evaluates before it draws anything', () => {
  test('stays under its budget in bytes, in modules and in files quoted as text', () => {
    expect(graph.files.length).toBeGreaterThan(300)
    expect(graph.bytes).toBeLessThan(BUDGET)
    expect(graph.files.length).toBeLessThan(MOST_FILES)
    expect(graph.assetBytes, graph.assets.join(', ')).toBeLessThan(MOST_TEXT)
  })
  test('holds no library and no part of the app that comes when it is asked for', () => {
    expect([...graph.packages].filter((one) => LAZY_PACKAGES.test(one))).toEqual([])
    expect(graph.files.map((one) => one.replace(/\\/g, '/')).filter((one) => LAZY_MODULES.test(one))).toEqual([])
  })
  test('gets the HTML grammar and the completions through doors of its own that load them late', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      pnpm: { overrides: Record<string, string> }
    }
    for (const [name, late] of [
      ['lang-html', '@codemirror/lang-html'],
      ['autocomplete', '@codemirror/autocomplete'],
    ] as const) {
      expect(manifest.pnpm.overrides[`@codemirror/lang-markdown>${late}`]).toBe(`workspace:@orden/${name}@*`)
      expect(asked(join(ROOT, 'packages', name, 'src/index.ts'))).not.toContain(late)
    }
  })
})
describe('what notes are kept with', () => {
  const FETCH = /(?<!typeof |Loaded\(\(\) => )import\(\s*'([^']+)'\s*\)/g
  const BEGUN = /(?:(?:void|=) |whenLoaded\(\s*\(\) =>\s*)(?:Promise\.all\(\[)?import\('([^']+)'\)/g
  const LIB = join(import.meta.dirname, '../src/lib')
  const targets = (file: string, pattern = FETCH, from = 0) =>
    [...readFileSync(file, 'utf8').slice(from).matchAll(pattern)].flatMap(([, one = '']) =>
      /\/[A-Z]\w*\.svelte$/.test(one) || one.startsWith('@tauri-apps/')
        ? []
        : [(one.startsWith('.') ? relativeFile(file, one) : workspaceFile(one)) ?? one],
    )
  test('is all there once the app has started', () => {
    const list = readFileSync(join(LIB, 'note-parts.ts'), 'utf8')
    const modules = [...list.matchAll(/'\.\/([\w-]+)\/src\/api'/g)].map(([, one = '']) => join(LIB, one, 'src'))
    const parts = modules.flatMap((folder) => {
      const api = join(folder, 'api.ts')
      const own = targets(api, FETCH, readFileSync(api, 'utf8').indexOf('export const parts = '))
      return [api, ...own, ...own.filter((one) => one.endsWith('/parts.ts')).flatMap((one) => targets(one))]
    })
    const begun = ['start.ts', 'later.ts'].flatMap((one) => targets(join(LIB, one), BEGUN))
    const fetched = [...parts, ...begun]
    const there = new Set(fetched)
    const read = modules.flatMap((folder) =>
      readdirSync(folder, { recursive: true, encoding: 'utf8' })
        .filter((one) => /\.(ts|svelte)$/.test(one) && !one.includes('.test.'))
        .map((one) => join(folder, one)),
    )
    const missing = [...read, join(LIB, 'workspace-ports.ts')].flatMap((file) =>
      targets(file)
        .filter((part) => !there.has(part))
        .map((part) => `${file} fetches ${part}`),
    )
    expect(modules.length).toBeGreaterThan(5)
    expect(missing).toEqual([])
  })
})
describe('what a smaller surface fetches first', () => {
  test('reading a note does not fetch the exporter', () => {
    const heavy = /\/(export|files-out)\/src\/|\/export-formats\/src\/formats\.ts$|\/themes\/src\/raw\.ts$/
    expect(reached('lib/reading/src/render.ts').filter((one) => heavy.test(one))).toEqual([])
  })
  test('the quick add window waits for neither dictation, the AI providers nor the workspace', () => {
    const heavy = /\/(dictation|ai-providers|workspace)\/src\/api\.ts$/
    expect(reached('lib/quick-add/src/Window.svelte').filter((one) => heavy.test(one))).toEqual([])
  })
  test('a start leaves what nobody awaits to whenLoaded, which waits for what is shown first', () => {
    const start = readFileSync(join(import.meta.dirname, '../src/lib/start.ts'), 'utf8')
    expect(start.match(/loadsAfter\(startup\.turn\('doors'\)\)/g)).toHaveLength(1)
    expect(start.match(/\bvoid import\(/g)).toBeNull()
  })
  test.each(['quick-add.ts', 'pass-web.ts'])('%s starts sync without the workspace', (entry) => {
    expect(reached(entry).filter((one) => one.includes('/lib/workspace/'))).toEqual([])
  })
})
