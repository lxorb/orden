import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const SKIPPED = /^apps\/desktop\/src-tauri\/patches\//
const NAMES = '(?:sleep|sleep_until|sleep_ms|park_timeout|usleep|nanosleep|Sleep|SleepEx)'
const SLEEP = new RegExp(`(?<!\\bfn\\s+)\\b${NAMES}\\s*\\(|::${NAMES}\\b(?!\\s*\\()`, 'g')

export function count(): Record<string, number> {
  const listed = execFileSync('git', ['ls-files', '-z', '--', 'apps/desktop/src-tauri/*.rs'], { cwd: ROOT })
  const out: Record<string, number> = {}
  for (const path of listed.toString('utf8').split('\0')) {
    if (!path || SKIPPED.test(path)) continue
    const found = readFileSync(join(ROOT, path), 'utf8').match(SLEEP)?.length ?? 0
    if (found > 0) out[path] = found
  }
  return out
}
