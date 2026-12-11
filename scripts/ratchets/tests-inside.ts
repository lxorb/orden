import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { findModules, ROOT } from '../modules.mjs'

interface Module {
  dir: string
  api: string
  lang: string
  absolute: string
  host: { name: string | null; dir: string } | null
}
const TESTED = /\.(?:test|long)\.(?:ts|js|mjs)$|^(?:apps|packages|services)\/.*\/tests?\/.*\.(?:ts|js|mjs|svelte)$/
const FROM = /(?:^|\n)\s*(?:import|export)\s[^;'"`]*?\bfrom\s*['"]([^'"]+)['"]/g
const BARE = /(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g
const CALL =
  /(?<=(?<![\w$'"`])(?:import|vi\.(?:mock|doMock|importActual|importMock))(?:<[^>]*>)?\(\s*)['"`]([^'"`$]+)['"`]/g
const bare = (path: string) => path.replace(/\?.*$/, '').replace(/\.(?:ts|js|mjs)$/, '')

export function count(): Record<string, number> {
  const modules = (findModules() as Module[]).filter((one) => one.lang === 'ts')
  const own = modules.filter((one) => one.host?.dir === one.absolute)
  const packages = new Map(own.map((one) => [one.host?.name, one.dir]))
  const exportsOf = (dir: string) =>
    (JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')) as { exports?: Record<string, string> }).exports
  const resolved = (test: string, name: string) => {
    if (name.startsWith('.')) return posix.join(posix.dirname(test), name)
    const [, pkg, rest] = /^(@orden\/[^/]+)(?:\/(.*))?$/.exec(name) ?? []
    const dir = pkg && packages.get(pkg)
    const key = rest ? `./${rest}` : '.'
    return dir ? posix.join(dir, exportsOf(dir)?.[key] ?? key) : null
  }
  const inside = (path: string) => {
    const home = modules.find((one) => `${path}/`.startsWith(`${one.dir}/src/`))
    return home !== undefined && bare(path) !== bare(`${home.dir}/${home.api}`)
  }
  const listed = execFileSync('git', ['ls-files', '-z', '--', '*.ts', '*.js', '*.mjs', '*.svelte'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
  const out: Record<string, number> = {}
  for (const test of listed.split('\0').filter((one) => TESTED.test(one) && existsSync(join(ROOT, one)))) {
    const text = readFileSync(join(ROOT, test), 'utf8')
    const names = [FROM, BARE, CALL].flatMap((one) => [...text.matchAll(one)].map((match) => match[1] ?? ''))
    const found = names.filter((name) => {
      const path = resolved(test, name)
      return path !== null && inside(path)
    }).length
    if (found > 0) out[test] = found
  }
  return out
}
