import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transform } from 'lightningcss'
import { expect, test } from 'vitest'
import { ENGINES, LIGHTNINGCSS } from '../engines'
import tauri from '../src-tauri/tauri.conf.json'
import config, { inLatin } from '../vite.config'
import { ROOT, SOURCE, walk } from './files'

const targets = Object.fromEntries(
  ENGINES.map((one) => {
    const [, name = '', major = '0', minor = '0'] = /^([a-z]+)(\d+)(?:\.(\d+))?$/.exec(one) ?? []
    return [name, (Number(major) << 16) | (Number(minor) << 8)]
  }),
)
const built = (css: string) =>
  transform({
    ...LIGHTNINGCSS,
    targets,
    filename: 'one.css',
    code: Buffer.from(css),
    minify: true,
    errorRecovery: true,
  }).code.toString()
const pseudos = (css: string) =>
  new Set(
    [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[{};])\s*([^{};@][^{};]*)\{/g)].flatMap(
      ([, selector = '']) => [...selector.matchAll(/::?([a-z][a-z-]*)/g)].map((one) => one[1]),
    ),
  )

test('the build is lowered to the oldest Android WebView a drive runs on and the oldest iOS the app installs on', () => {
  expect(ENGINES).toEqual(['chrome113', `safari${tauri.bundle.iOS.minimumSystemVersion}`])
  const made = config({ command: 'build', mode: 'production', isSsrBuild: false, isPreview: false })
  if (typeof made !== 'object' || 'then' in made) throw new Error('the config is not made at once')
  expect(made.build?.target).toBe(ENGINES)
  expect(made.css?.lightningcss).toBe(LIGHTNINGCSS)
})
test('a built style keeps every pseudo-class its source names, so no rule stops matching in the build', () => {
  const sheets = [
    ...walk(join(ROOT, 'packages/themes/src'), (path) => path.endsWith('.css')),
    ...walk(SOURCE, (path) => /\.(css|svelte)$/.test(path)),
  ]
  const changed = sheets.flatMap((path) => {
    const text = readFileSync(path, 'utf8')
    const css = path.endsWith('.svelte')
      ? [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((one) => one[1]).join('\n')
      : text
    const plain = css.replace(/:global\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, '$1')
    const kept = pseudos(built(plain))
    return [...pseudos(plain)].filter((name) => !kept.has(name)).map((name) => `${path}: ${String(name)}`)
  })
  expect(sheets.length).toBeGreaterThan(100)
  expect(changed).toEqual([])
})
test('a built script is written in Latin letters alone, which an engine holds in half the room, and says the same (lxorb/orden-issues#3426)', () => {
  const said = String.raw`['… 😀', "\\…", '\…', /[\u200b–—]\\–/u.test('—\\–'), /^😀$/u.test('😀'), ${'`a “b” ${1}`'}]`
  const escaped = inLatin(said)
  expect(escaped).toMatch(/^[\0-\xff]*$/)
  const run = (code: string) => (0, eval)(code) as unknown[]
  expect(run(escaped)).toEqual(run(said))
})
