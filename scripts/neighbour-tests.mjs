import { readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'

const DESKTOP = 'apps/desktop'
const NAMED = /['"`](\.{1,2}\/[^'"`\n?]+|@orden\/[^'"`\n?]+)/g

export function neighbourTests(changed, tests, modules) {
  const dirs = modules.map((one) => one.dir).sort((a, b) => b.length - a.length)
  const homeOf = (path) => dirs.find((dir) => `${path}/`.startsWith(`${dir}/`)) ?? /^packages\/[^/]+/.exec(path)?.[0]
  const bare = (path) => path.replace(/\.[^./]+$/, '')
  const unitOf = (file) => homeOf(file) ?? bare(file)
  const ran = new Set(changed.map(unitOf))
  const touched = new Set(changed.filter((one) => !one.endsWith('.test.ts')).map(unitOf))
  const names = (test, name) => {
    const path = name.startsWith('.') ? posix.join(posix.dirname(test), name) : name.replace('@orden', 'packages')
    return touched.has(homeOf(path) ?? path) || touched.has(unitOf(path))
  }
  return Object.keys(tests).filter(
    (test) => !ran.has(unitOf(test)) && [...tests[test].matchAll(NAMED)].some(([, name]) => names(test, name)),
  )
}

export function desktopTests(root) {
  const files = ['src', 'test'].flatMap((under) =>
    readdirSync(join(root, DESKTOP, under), { recursive: true }).map(
      (one) => `${DESKTOP}/${under}/${one.replaceAll('\\', '/')}`,
    ),
  )
  const guard = (file) => posix.dirname(file) === `${DESKTOP}/test`
  return Object.fromEntries(
    files
      .filter((file) => file.endsWith('.test.ts') && !guard(file))
      .sort()
      .map((file) => [file, readFileSync(join(root, file), 'utf8')]),
  )
}

if (process.argv[2] === 'list') {
  const root = process.cwd()
  const { findModules } = await import(pathToFileURL(join(root, 'scripts/modules.mjs')).href)
  const changed = readFileSync(0, 'utf8').split('\n').filter(Boolean)
  const modules = findModules(root).filter((one) => one.lang === 'ts')
  for (const one of neighbourTests(changed, desktopTests(root), modules)) console.log(one.slice(DESKTOP.length + 1))
}
