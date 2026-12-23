import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const SKIPPED =
  /\/(?:patches|linux|tests|drive)\/|\/crates\/base\/src\/(?:lib|one_app)\.rs$|\/src-tauri\/src\/(?:calls|scans)\.rs$/
const TESTS = /#\[cfg\((?:all\()?test\b.*\]\n(?:pub(?:\(\w+\))? )?mod \w+ \{/
const REPLACE = 'pub fn replace(from: &Path, to: &Path) -> io::Result<()> {\n    fs::rename(from, to)?;'
const RAW = [
  /\bfs::rename\b|\bRwLock\b|\.try_lock\(\)/g,
  /\.lock\(\)\s*(?:\?|\.(?:ok|map|is_ok|is_err|unwrap|expect|and_then)\w*\()/g,
  /\b(?:Ok|Err)\([^()]*\)\s*=(?!>)[^;{]*\.lock\(\)/g,
]
const LOCK = /(?<!stdin\(\))\s*\.lock\(\)(?!\s*\.await)/g

export function count(): Record<string, number> {
  const listed = execFileSync('git', ['ls-files', '-z', '--', 'apps/desktop/src-tauri/*.rs'], { cwd: ROOT })
  const out: Record<string, number> = {}
  for (const path of listed.toString('utf8').split('\0')) {
    if (!path || SKIPPED.test(path)) continue
    const code = (readFileSync(join(ROOT, path), 'utf8').split(TESTS)[0] ?? '').replace(REPLACE, '')
    const banned = code.includes('fn lock(&self)') ? RAW : [...RAW, LOCK]
    const found = banned.reduce((sum, one) => sum + (code.match(one)?.length ?? 0), 0)
    if (found > 0) out[path] = found
  }
  return out
}
