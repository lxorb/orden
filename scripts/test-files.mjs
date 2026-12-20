import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const tested = (path) =>
  /\.(?:test|long)\.(?:ts|js|mjs)$/.test(path) ||
  /^(?:apps|packages|services)\/.*\/tests?\/.*\.(?:ts|js|mjs)$/.test(path)

export function perTestFile(measure, except = []) {
  const listed = execFileSync('git', ['ls-files', '-z', '--', '*.ts', '*.js', '*.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
  const found = listed
    .split('\0')
    .filter((path) => tested(path) && !except.includes(path) && existsSync(join(ROOT, path)))
    .map((path) => [path, measure(readFileSync(join(ROOT, path), 'utf8'))])
  return Object.fromEntries(found.filter(([, many]) => many > 0))
}
