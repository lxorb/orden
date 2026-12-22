import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const SKIPPED = /\/(?:patches|tests)\/|\/crates\/base\/src\/kept\.rs$/
const READS = /\bserde_json::from_(?:str|slice|reader)\b/g
const WRITES = /\b(?:write_atomically|write_privately|write_in_place|fs::write|fs::rename|File::create|OpenOptions)\b/
const TESTS = /#\[cfg\(test\)\]\n(?:pub(?:\(\w+\))? )?mod /

export function count(): Record<string, number> {
  const listed = execFileSync('git', ['ls-files', '-z', '--', 'apps/desktop/src-tauri/*.rs'], { cwd: ROOT })
  const out: Record<string, number> = {}
  for (const path of listed.toString('utf8').split('\0')) {
    if (!path || SKIPPED.test(path)) continue
    const code = readFileSync(join(ROOT, path), 'utf8').split(TESTS)[0] ?? ''
    if (WRITES.test(code)) {
      const found = code.match(READS)?.length ?? 0
      if (found > 0) out[path] = found
    }
  }
  return out
}
