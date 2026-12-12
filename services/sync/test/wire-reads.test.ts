import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const SRC = join(import.meta.dirname, '../src')
const UNREAD =
  /(?:JSON\.parse\((?:[^()]|\([^()]*\))*\)\s+)?\bas\s+(?:unknown\s+as\s+)?(?:Message|Post|Event|Logged)\b|\.json<[^>]*\b(?:Message|Post|Event|Logged)\b/g
const INSIDE: Record<string, readonly (readonly [string, string])[]> = {
  'sync-server-chats/src/chats/log.ts': [
    ['.json<{ events: Event', 'the routes read them through postEventsOf before they ask the log'],
    ['JSON.parse(row.post) as Post', 'only the hashes of its files are counted'],
    ['JSON.parse(row.post) as Post', 'only the hashes of its files are counted'],
    ['JSON.parse(row.post) as Post', 'only the hashes of its files are counted'],
    ['JSON.parse(one.post) as Post', 'a scheduled post is placed by the log, whose messages leave through messageOf'],
  ],
  'sync-server-chats/src/chats/placing.ts': [
    [
      'JSON.parse(row.body) as Event',
      'the log applies its own events; devices read them through eventsPageOf and serverFrameOf',
    ],
    ['JSON.parse(row.json) as Message', 'the log applies an event to its own message'],
    ['JSON.parse(placed.body) as Post', 'samePost only, which compares cleaned names on both sides'],
  ],
}
test('a message, post or event the server sends to a person or an agent is read through the wire, never cast (lxorb/orden-issues#2210)', () => {
  const found: Record<string, string[]> = {}
  for (const path of readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
    const name = path.split('\\').join('/')
    if (!name.endsWith('.ts') || name.endsWith('.test.ts')) continue
    const casts = [...readFileSync(join(SRC, path), 'utf8').matchAll(UNREAD)].map((one) => one[0].replace(/\s+/g, ' '))
    if (casts.length) found[name] = casts
  }
  expect(found).toEqual(
    Object.fromEntries(Object.entries(INSIDE).map(([path, casts]) => [path, casts.map(([cast]) => cast)])),
  )
})
