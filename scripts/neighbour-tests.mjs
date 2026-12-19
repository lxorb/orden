import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'

const DESKTOP = 'apps/desktop'
const READS = /readFileSync|readdirSync|readFile\(|readdir\(|import\.meta\.glob|globSync|ls-files|statSync|existsSync/
const IMPORTED = /(from|import\(|mock\(|require\(|importActual(<[^>]*>)?\()\s*(['"`])[^'"`]*\3/g
const JOINED =
  /(?:(?:const|let)\s+(\w+)\s*=\s*)?(?:join|resolve)\(\s*(import\.meta\.dirname|__dirname|\w+)\s*((?:,\s*'[^']*'\s*)*)[,)]/g
const EXPECTED = /\.toEqual\(\[[^\]]*\]\)/g
const FROM_ROOT = /import\s*\{[^}]*\bROOT\b[^}]*\}\s*from\s*'[^']*test\/files'/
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

export function scanningTests(files, modules, read) {
  const dirs = modules.map((one) => one.dir).sort((a, b) => b.length - a.length)
  const homeOf = (path) =>
    dirs.find((dir) => `${path}/`.startsWith(`${dir}/`)) ?? /^(packages|services)\/[^/]+/.exec(path)?.[0]
  return files.filter((test) => {
    if (posix.dirname(test) === `${DESKTOP}/test`) return false
    const text = read(test)
    if (!READS.test(text)) return false
    const home = homeOf(test) ?? test.replace(/\.test\.ts$/, '')
    const app = test.startsWith(`${DESKTOP}/`) ? DESKTOP : home
    const body = text.replace(IMPORTED, '').replace(EXPECTED, '')
    const paths = [...body.matchAll(/(['"`])([^'"`\n$]*)\1/g)].map(([, , path]) => {
      if (/^\.\.?\//.test(path)) return posix.join(posix.dirname(test), path)
      if (/^(apps|packages|services|scripts|crates)\//.test(path)) return path
      if (/^\/?(src|test|src-tauri|public)\//.test(path)) return posix.join(app, path)
    })
    const known = new Map([
      ['import.meta.dirname', posix.dirname(test)],
      ['__dirname', posix.dirname(test)],
    ])
    if (FROM_ROOT.test(text)) known.set('ROOT', '.')
    for (const [, name, base, parts] of body.matchAll(JOINED)) {
      if (!known.has(base)) continue
      const path = posix.join(known.get(base), ...[...parts.matchAll(/'([^']*)'/g)].map((one) => one[1]))
      paths.push(path)
      if (name) known.set(name, path)
    }
    for (const [, base, rest] of body.matchAll(/`\$\{(\w+)\}([^`$]*)`/g))
      if (known.has(base)) paths.push(posix.join(known.get(base), rest))
    return paths.some((path) => path && !`${path}/`.startsWith(`${home}/`) && !path.startsWith(`${home}.`))
  })
}

const REACHED = /@orden\/([\w-]+)|\b((?:apps|packages|services|crates)\/[\w./-]+)/g
const PACKAGE = /^(packages|services)\/[^/]+/

export function packageNeighbours(changed, sources, modules) {
  const dirs = modules.map((one) => one.dir).sort((a, b) => b.length - a.length)
  const unitOf = (path) =>
    dirs.find((dir) => `${path}/`.startsWith(`${dir}/`)) ?? PACKAGE.exec(path)?.[0] ?? path.replace(/\.[^./]+$/, '')
  const touched = new Set(changed.filter((one) => !one.endsWith('.test.ts')).map(unitOf))
  return Object.keys(sources).filter((pkg) =>
    [...sources[pkg].matchAll(REACHED)].some(([, name, path]) => {
      const at = (name ? `packages/${name}` : path).replace(/\/+$/, '')
      return PACKAGE.exec(at)?.[0] !== pkg && touched.has(unitOf(at))
    }),
  )
}

export function packageSources(root) {
  const files = execFileSync('git', ['ls-files', '-coz', '--exclude-standard', 'packages', 'services'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => /\.(ts|mts|mjs|js|svelte)$/.test(file) && existsSync(join(root, file)))
  const sources = {}
  for (const file of files) {
    const pkg = PACKAGE.exec(file)[0]
    sources[pkg] = `${sources[pkg] ?? ''}${readFileSync(join(root, file), 'utf8')}\n`
  }
  return sources
}

export const testFiles = (root) =>
  execFileSync('git', ['ls-files', '-coz', '--exclude-standard', '*.test.ts'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file && existsSync(join(root, file)))

if (process.argv[2] === 'list') {
  const root = process.cwd()
  const { findModules } = await import(pathToFileURL(join(root, 'scripts/modules.mjs')).href)
  const changed = readFileSync(0, 'utf8').split('\n').filter(Boolean)
  const modules = findModules(root).filter((one) => one.lang === 'ts')
  for (const one of neighbourTests(changed, desktopTests(root), modules)) console.log(one.slice(DESKTOP.length + 1))
}

if (process.argv[2] === 'packages') {
  const root = process.cwd()
  const { findModules } = await import(pathToFileURL(join(root, 'scripts/modules.mjs')).href)
  const changed = readFileSync(0, 'utf8').split('\n').filter(Boolean)
  const modules = findModules(root).filter((one) => one.lang === 'ts')
  for (const one of packageNeighbours(changed, packageSources(root), modules)) console.log(one)
}
