import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const SHELL = /\bsleep[ \t]+\S/g
const TIMERS = /\b(?:setTimeout|setInterval|waitForTimeout)\b/g
const RULES: [RegExp, RegExp[]][] = [
  [/\.py$/, [/\b(?:sleep|wait_for_timeout|setTimeout|setInterval)\(/g]],
  [/\.sh$/, [SHELL]],
  [/^\.github\/workflows\/.*\.yml$/, [SHELL, /\bStart-Sleep\b/gi]],
  [/^scripts\/.*\.ps1$/, [/\bStart-Sleep\b/gi]],
  [/^(scripts\/.*\.(mjs|ts)|apps\/desktop\/test\/e2e\/.*\.(ts|mjs))$/, [TIMERS]],
  [/^apps\/desktop\/test\/agents\/.*\.json$/, [TIMERS, /"pause"\s*:/g]],
]
const PLACES = [
  'scripts',
  'apps/desktop/test/e2e',
  'apps/desktop/test/agents',
  '.github/workflows',
  'services/*/test/*',
]
const SKIP = /^(scripts\/ratchets\/|scripts\/ratchet\.ts$|apps\/desktop-electron\/|\.github\/workflows\/electron-)/

export function count(): Record<string, number> {
  const out: Record<string, number> = {}
  const files = execFileSync('git', ['ls-files', '-z', '--', ...PLACES], { cwd: ROOT, encoding: 'utf8' })
  for (const path of files.split('\0').sort()) {
    const rule = RULES.find(([kind]) => kind.test(path))
    if (!rule || SKIP.test(path) || !existsSync(join(ROOT, path))) continue
    const text = readFileSync(join(ROOT, path), 'utf8')
    const found = rule[1].reduce((sum, one) => sum + (text.match(one) ?? []).length, 0)
    if (found > 0) out[path] = found
  }
  return out
}
