import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { transform } from 'lightningcss'
import { describe, expect, test } from 'vitest'
import { ENGINES, LIGHTNINGCSS } from '../engines'
import config from '../vite.config'
import tauri from '../src-tauri/tauri.conf.json'

const HERE = resolve(import.meta.dirname, '..')
const THEMES = resolve(HERE, '../../packages/themes/src')
const BROWSERS: Record<string, string> = { chrome: 'chrome', safari: 'safari' }
const targets = Object.fromEntries(
  ENGINES.map((one) => {
    const [, name = '', major = '0', minor = '0'] = /^([a-z]+)(\d+)(?:\.(\d+))?$/.exec(one) ?? []
    return [BROWSERS[name] ?? name, (Number(major) << 16) | (Number(minor) << 8)]
  }),
)
const built = (code: string, filename: string) =>
  transform({
    ...LIGHTNINGCSS,
    targets,
    filename,
    code: Buffer.from(code),
    minify: true,
    errorRecovery: true,
  }).code.toString()
const PRELUDE = /(?:^|[{};])\s*([^{};@][^{};]*)\{/g
const PSEUDO = /::?([a-z][a-z-]*)/g
function pseudos(css: string): Set<string> {
  const found = new Set<string>()
  for (const [, prelude = ''] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(PRELUDE))
    for (const [, name = ''] of prelude.matchAll(PSEUDO)) found.add(name)
  return found
}
function unglobal(css: string): string {
  for (let at = css.indexOf(':global('); at >= 0; at = css.indexOf(':global(')) {
    let depth = 0
    let end = at + ':global'.length
    for (; end < css.length; end++) {
      if (css[end] === '(') depth++
      else if (css[end] === ')' && --depth === 0) break
    }
    css = css.slice(0, at) + css.slice(at + ':global('.length, end) + css.slice(end + 1)
  }
  return css
}
function sheets(folder: string): { file: string; css: string }[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = join(folder, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sheets(full)
    if (entry.name.endsWith('.css')) return [{ file: full, css: readFileSync(full, 'utf8') }]
    if (!entry.name.endsWith('.svelte')) return []
    const styles = [...readFileSync(full, 'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
    return styles.map(([, css = '']) => ({ file: full, css: unglobal(css) }))
  })
}
describe('the engines Orden supports', () => {
  test('are the oldest Android WebView a drive runs on and the Safari of the oldest iOS the app installs on', () => {
    expect(ENGINES).toEqual(['chrome113', `safari${tauri.bundle.iOS.minimumSystemVersion}`])
  })
  test('are what the build lowers its code and its styles to, with the floor in a chunk of its own', () => {
    const made = config({ command: 'build', mode: 'production', isSsrBuild: false, isPreview: false })
    if (typeof made !== 'object' || 'then' in made) throw new Error('the config is not made at once')
    expect(made.build?.target).toBe(ENGINES)
    expect(made.css?.lightningcss).toBe(LIGHTNINGCSS)
    const output = made.build?.rolldownOptions?.output as
      { codeSplitting?: { groups?: { name: unknown; test?: unknown }[] } } | undefined
    const groups = output?.codeSplitting?.groups ?? []
    const floor = resolve(HERE, 'src/floor.ts')
    const takes = (test: unknown) => typeof test === 'function' && (test as (id: string) => unknown)(floor) === true
    expect(groups.filter((one) => takes(one.test)).map((one) => one.name)).toEqual(['floor'])
  })
})
describe('a style built for them', () => {
  test('keeps :dir(), which an html of lang "en" with its direction from the words would never match as :lang()', () => {
    const out = built('.tab:dir(rtl) .name { mask-image: linear-gradient(to left, #000, #0000) }', 'tab.css')
    expect(out).toContain(':dir(rtl)')
    expect(out).toContain('-webkit-mask-image')
  })
  test('keeps every pseudo-class and pseudo-element its source names, in the themes and in every component', () => {
    const changed = [...sheets(THEMES), ...sheets(resolve(HERE, 'src'))].flatMap(({ file, css }) => {
      const kept = pseudos(built(css, file))
      return [...pseudos(css)].filter((name) => !kept.has(name)).map((name) => `${relative(HERE, file)}: ${name}`)
    })
    expect(changed).toEqual([])
  })
})
