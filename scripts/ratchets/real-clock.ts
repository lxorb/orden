import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const CLOCK = /\bnew Date\(\)|\bDate\.now\(\)/g
const TODO = /tasks?|todo|occurrence|recurrence|agent-verbs/i

const tested = (path: string) =>
  /\.(?:test|long)\.(?:ts|js|mjs)$/.test(path) ||
  /^(?:apps|packages|services)\/.*\/tests?\/.*\.(?:ts|js|mjs)$/.test(path)

export function count(): Record<string, number> {
  const listed = execFileSync('git', ['ls-files', '-z', '--', '*.ts', '*.js', '*.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
  const out: Record<string, number> = {}
  for (const path of listed.split('\0')) {
    if (!tested(path) || !TODO.test(path)) continue
    if (!existsSync(join(ROOT, path))) continue
    const found = readFileSync(join(ROOT, path), 'utf8').match(CLOCK)?.length ?? 0
    if (found > 0) out[path] = found
  }
  return out
}
