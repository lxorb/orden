import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../', import.meta.url))
const TESTED = /\.(?:test|long)\.(?:ts|js|mjs)$|^(?:apps|packages|services)\/.*\/tests?\/.*\.(?:ts|js|mjs)$/

export function perFile(places, measure, wanted) {
  const listed = execFileSync('git', ['ls-files', '-z', '--', ...places], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
  const files = listed.split('\0').filter((path) => path && wanted(path) && existsSync(join(ROOT, path)))
  return Object.fromEntries(files.map((path) => [path, measure(readFileSync(join(ROOT, path), 'utf8'), path)]))
}

export function perTestFile(measure, wanted) {
  return perFile(['*.ts', '*.js', '*.mjs'], measure, (path) => TESTED.test(path) && (wanted?.(path) ?? true))
}

export function matches(text, patterns) {
  return patterns.reduce((sum, one) => sum + (text.match(one)?.length ?? 0), 0)
}
