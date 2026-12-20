import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const SHARED = 'scripts/native_app.py'
const PAGE_SCRIPT = /<script\b(?:(?!<\/script>|\.eval\(|\bdef\s)[\s\S])*<\/script>/g
const OWN = [
  /\.click(?:\(\s*\)|\.(?:call|apply)\()/g,
  /\bnew\s+(?:window\.)?(?:Mouse|Pointer)Event\s*\(/g,
  /\bnew\s+(?:window\.)?Event\s*\(\s*['"](?:click|(?:mouse|pointer)(?:down|up))['"]/g,
  /\bInput\.dispatchMouseEvent\b/g,
  /\bCGEventCreateMouseEvent\b/g,
  /\bmouse_event\s*\(/g,
  /(?<!class\s+)\b_?MOUSEINPUT\s*\(/g,
  /\b(?:Post|Send)MessageW?\s*\([^\n]*\bWM_[LMR]BUTTON(?:DOWN|UP)\b/g,
  /\bfake_input\s*\([^\n]*\b(?:Button|Motion)/g,
  /\bxdo\w*\b[^\n]*["'](?:click|mousedown|mouseup|mousemove)["']/gi,
]

export function presses(text: string): number {
  const own = text.replace(PAGE_SCRIPT, '')
  return OWN.reduce((sum, one) => sum + (own.match(one) ?? []).length, 0)
}

export function count(): Record<string, number> {
  const out: Record<string, number> = {}
  const files = execFileSync('git', ['ls-files', '-z', '--', 'scripts/*.py'], { cwd: ROOT, encoding: 'utf8' })
  for (const path of files.split('\0').sort()) {
    if (!path || path === SHARED || !existsSync(join(ROOT, path))) continue
    const found = presses(readFileSync(join(ROOT, path), 'utf8'))
    if (found > 0) out[path] = found
  }
  return out
}
