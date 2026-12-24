import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { entryOf, leftOut, ORDEN_APPS } from '../app-build'
import { ROOT } from './files'

const APP = join(import.meta.dirname, '..')
const LIB = join(APP, 'src/lib')
const FROM = /^[^\S\n]*(?:import|export)\b(?! type\b)(?:[^'"]*?\bfrom)?\s*'([^']+)'/gm
const LAZY = /\bimport\(\s*'([^']+)'\s*\)/g
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((one) => one[1] ?? '')

function packageFile(specifier: string): string | null {
  const [, name = '', rest = ''] = /^@orden\/([^/]+)(\/.*)?$/.exec(specifier) ?? []
  const folder = join(ROOT, 'packages', name)
  if (!name || !existsSync(join(folder, 'package.json'))) return null
  type Target = string | { import?: string; default?: string }
  const { exports } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as {
    exports: Record<string, Target | undefined>
  }
  const target = exports[`.${rest}`]
  const path = typeof target === 'object' ? (target.import ?? target.default) : target
  return path ? resolve(folder, path) : null
}
function fileOf(from: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return packageFile(specifier)
  const base = resolve(dirname(from), specifier)
  return (
    [`${base}.ts`, base, `${base}.svelte`, `${base}.js`, join(base, 'index.ts')].find(
      (one) => /\.\w+$/.test(one) && existsSync(one),
    ) ?? null
  )
}
const texts = new Map<string, string>()
function textOf(file: string): string {
  const text = texts.get(file) ?? readFileSync(file, 'utf8')
  texts.set(file, text)
  return text
}
function reached(starts: string[], lazy: boolean, left: readonly string[]): string[] {
  const seen = new Set(starts)
  for (const file of seen) {
    const asked = [...all(textOf(file), FROM), ...(lazy ? all(textOf(file), LAZY) : [])]
    for (const specifier of asked) {
      const found = fileOf(file, specifier)
      const absent = left.some((module) => found?.startsWith(join(LIB, module, 'src/')))
      if (found && !absent && /\.(?:ts|svelte|js)$/.test(found)) seen.add(found)
    }
  }
  return [...seen]
}
const PAGES = readdirSync(APP).filter((name) => name.endsWith('.html'))
test.each(PAGES)('%s binds at startup every port its code may need, itself and not by way of another file', (page) => {
  const starts = all(readFileSync(join(APP, page), 'utf8'), /<script type="module" src="\/([^"]+)"/g).flatMap((one) => {
    const start = join(APP, one)
    return one.startsWith('src/open/') ? all(textOf(start), LAZY).flatMap((it) => fileOf(start, it) ?? []) : [start]
  })
  expect(starts.length).toBeGreaterThan(0)
  const app = page === 'index.html' ? undefined : ORDEN_APPS.find((one) => entryOf(one) === page)
  const left = app ? leftOut(app) : []
  const startup = reached(starts, false, left)
  const bound = startup.flatMap((file) => all(textOf(file), /\bprovidePort\(\s*'([^']+)'/g))
  const unbound = reached(starts, true, left).flatMap((file) =>
    all(textOf(file), /\bneedPort\(\s*'([^']+)'/g)
      .filter((port) => !bound.includes(port))
      .map((port) => `${port} in ${relative(ROOT, file)}`),
  )
  expect(unbound).toEqual([])
  const own = starts.flatMap((start) => all(textOf(start), FROM).map((one) => fileOf(start, one)))
  const ports = startup.filter((file) => dirname(file) === LIB && file.endsWith('-ports.ts'))
  expect(ports.filter((file) => !own.includes(file))).toEqual([])
})
