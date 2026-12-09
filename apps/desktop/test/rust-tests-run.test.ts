import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { expect, test } from 'vitest'

const ROOT = join(import.meta.dirname, '../../..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')
const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n')
const crates = new Map(
  files
    .filter((path) => posix.basename(path) === 'Cargo.toml' && /^\[package\]/m.test(read(path)))
    .map((path) => {
      const own = read(path)
        .split(/^\[package\]/m)[1]!
        .split(/^\[/m)[0]!
      return [posix.dirname(path), /^name = "([^"]+)"/m.exec(own)![1]!]
    }),
)
const crateOf = (path: string) => {
  for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir)) if (crates.has(dir)) return dir
}
const members = (dir: string) =>
  [...read(`${dir}/Cargo.toml`).matchAll(/^(?:default-)?members = \[([^\]]*)\]/gm)]
    .flatMap(([, list]) => [...list!.matchAll(/"([^"]+)"/g)].map(([, one]) => one!))
    .flatMap((one) =>
      one.endsWith('/*')
        ? readdirSync(join(ROOT, dir, dirname(one)), { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => posix.join(dir, dirname(one), entry.name))
        : [posix.join(dir, one)],
    )

test('every Rust crate with tests has them run by a workflow on each push or pull request', () => {
  const tested = new Set(
    files.filter((path) => path.endsWith('.rs') && /#\[(?:tokio::)?test\b/.test(read(path))).map(crateOf),
  )
  const run = new Set<string>()
  for (const name of readdirSync(join(ROOT, '.github/workflows'))) {
    const flow = read(`.github/workflows/${name}`).replace(/\\\n\s*/g, ' ')
    if (!/^ {2}(?:push|pull_request):/m.test(flow.split(/^jobs:/m)[0]!)) continue
    let at = '.'
    for (const line of flow.split('\n')) {
      at = /^ {2}[\w-]+:\s*$/.test(line) ? '.' : (/^\s*working-directory: (\S+)/.exec(line)?.[1] ?? at)
      if (!/\bcargo test\b/.test(line)) continue
      const named = [...line.matchAll(/(?:^|\s)(?:-p|--package) '?([\w*-]+)/g)].map(
        ([, one]) => new RegExp(`^${one!.replaceAll('*', '.*')}$`),
      )
      const manifest = /--manifest-path (\S+)/.exec(line)?.[1]
      const dir = manifest ? posix.dirname(manifest) : at
      const covered = named.length
        ? [...crates.values()].filter((crate) => named.some((one) => one.test(crate)))
        : crates.has(dir)
          ? [dir, ...members(dir)].map((one) => crates.get(one) ?? one)
          : []
      covered.forEach((one) => run.add(one))
    }
  }
  expect([...tested].filter((dir) => dir && !run.has(crates.get(dir)!))).toEqual([])
})
