import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const PLACES = /^(apps\/desktop\/src|packages\/[^/]+\/src|services\/[^/]+\/src)\/.*\.(ts|svelte|js|mjs)$/
const TESTS = /\.test\.m?[jt]s$|\.long\.ts$|\/tests?\//
const DEFERRAL =
  /(?<![\w$]|typeof\s+)(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|queueMicrotask)(?![\w$])/g

export function count(): Record<string, number> {
  const listed = execFileSync('git', ['ls-files', '-z', 'apps/desktop/src', 'packages', 'services'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  const out: Record<string, number> = {}
  for (const path of listed.split('\0')) {
    if (!PLACES.test(path) || TESTS.test(path)) continue
    const found = readFileSync(join(ROOT, path), 'utf8').match(DEFERRAL)?.length ?? 0
    if (found > 0) out[path] = found
  }
  return out
}
