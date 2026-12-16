import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const EMPTY = String.raw`\)*\s*(?:\?\?|\|\|) ''`
const BLIND = new RegExp(
  [
    String.raw`['"]read_note['"]\s*,\s*\{[^}]*\}\s*\)\s*(?:\.catch\(\(\) => (?:null|undefined|''|"")\)|${EMPTY})`,
    String.raw`\breadText\([^()]*(?:\([^()]*\)[^()]*)*\)${EMPTY}`,
  ].join('|'),
  'g',
)
const OWNER = 'apps/desktop/src/lib/platform/src/note-files.ts'
const AWAY = /(?:^|\/)(?:sync-client|node_modules|dist|build)\/|\.(?:test|long)\.[jt]s$|(?:^|\/)tests?\//

export const blind = (text: string): number => text.match(BLIND)?.length ?? 0

export function count(): Record<string, number> {
  const listed = execFileSync('git', ['ls-files', '-z', '--', '*.ts', '*.js', '*.mjs', '*.svelte'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
  const out: Record<string, number> = {}
  for (const path of listed.split('\0')) {
    if (!path || path === OWNER || AWAY.test(path)) continue
    if (!existsSync(join(ROOT, path))) continue
    const found = blind(readFileSync(join(ROOT, path), 'utf8'))
    if (found > 0) out[path] = found
  }
  return out
}
