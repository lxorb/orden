import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const SRC = fileURLToPath(new URL('../src', import.meta.url))
const HERE = 'sync-server/src/objects.ts'
const NO_RIGHT_ENDS: Record<string, readonly string[]> = {
  'sync-server/src/locks/closing.ts': ['1000'],
  'sync-server/src/locks/sockets.ts': ['4408'],
  'sync-server/src/shut-door.ts': ['code'],
  'sync-server-engine/src/hub/hub.ts': ['4000', 'TRY_AGAIN', '4408'],
  'sync-server-engine/src/rooms/room.ts': ['REBUILT', 'TOO_LARGE', 'NEW_EPOCH', 'REBUILT'],
  'sync-server-machines/src/apps/relay.ts': ['GONE', 'GONE'],
  'sync-server-machines/src/machines/machine.ts': ['4429', 'code', '1000'],
  'sync-server-machines/src/machines/refuse.ts': ['REFUSED_CLOSE'],
}
function filesIn(folder: string, at = ''): string[] {
  return readdirSync(join(folder, at)).flatMap((one) => {
    const path = at ? `${at}/${one}` : one
    if (one.endsWith('.ts')) return one.endsWith('.test.ts') ? [] : [path]
    return one.includes('.') || one === 'test' ? [] : filesIn(folder, path)
  })
}
test('a connection whose right ends is closed in one place, which leaves nothing on it (lxorb/orden-issues#3336)', () => {
  const found: Record<string, string[]> = {}
  for (const name of filesIn(SRC)) {
    if (name === HERE) continue
    const codes = [...readFileSync(join(SRC, name), 'utf8').matchAll(/\.close\(\s*([^\s,)]*)/g)].map(
      (one) => one[1] ?? '',
    )
    if (codes.length) found[name] = codes
  }
  expect(found).toEqual(NO_RIGHT_ENDS)
})
