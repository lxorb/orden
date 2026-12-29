import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const SERVICE = fileURLToPath(new URL('..', import.meta.url))
const IN_AN_ADDRESS = {
  ids: ['space', 'item', 'ids', 'note', 'group'],
  cursors: ['after', 'from', 'since', 'before'],
  numbers: ['limit', 'rev', 'part', 'parts', 'camera'],
  choices: ['setup', 'closed', 'byline', 'indexed', 'theme', 'expired'],
}
const PLAIN = new Set(Object.values(IN_AN_ADDRESS).flat())
const ELSEWHERE: Record<string, string> = {
  'index.ts searchParams': 'the demo of a published page, by its name alone',
  'sync-server-chats/src/chats/log.ts searchParams': 'the log of a chat, asked from inside the service',
  'sync-server-chats/src/oauth/authorize.ts req.query': 'OAuth sends its ids and scopes in the address',
  'sync-server-chats/src/oauth/authorize.ts searchParams': 'OAuth takes its answer in the address',
  'sync-server-machines/src/ask/index.ts like': 'apps before the next release',
  'sync-server/src/channel.ts searchParams': 'the channel a visitor came by, one of a list',
  'sync-server/src/email.ts console': 'a server under development, which mails nobody',
  'sync-server/src/failed.ts console': 'the one door to the log',
  'sync-server/src/words.ts req.query': 'apps before the next release',
}
const LOOKED_FOR = /\breq\.quer(?:y|ies)\b(?:\(\s*'(\w+)'\s*\))?|\bsearchParams\b|\bconsole\b/g
function filesIn(folder: string, at = ''): string[] {
  return readdirSync(join(folder, at)).flatMap((one) => {
    const path = at ? `${at}/${one}` : one
    if (one.endsWith('.ts')) return [path]
    return one.includes('.') ? [] : filesIn(folder, path)
  })
}
test('what people write goes in the body of a request, and into the log only through the door that leaves it out', () => {
  const src = join(SERVICE, 'src')
  const found = filesIn(src)
    .filter((path) => !/(^|\/)test\/|\.test\.ts$/.test(path))
    .flatMap((path) =>
      [...readFileSync(join(src, path), 'utf8').matchAll(LOOKED_FOR)]
        .filter(([, name]) => name === undefined || !PLAIN.has(name))
        .map(([whole, name]) => `${path} ${name ?? whole}`),
    )
  expect([...new Set(found)].sort()).toEqual(Object.keys(ELSEWHERE).sort())
})
test('the host keeps no line per request, which would hold its address and who asked', () => {
  const [told] = /"observability":.*/.exec(readFileSync(join(SERVICE, 'wrangler.jsonc'), 'utf8')) ?? []
  expect(told).toContain('"invocation_logs": false')
  expect(told).toContain('"redact_query_string": true')
})
