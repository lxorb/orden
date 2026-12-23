import { beforeEach, describe, expect, test, vi } from 'vitest'
import '../test/storage'

type Ways = Record<string, string>
interface Listed {
  name: string
  path: string
  is_dir: boolean
  unlisted?: boolean
  children: Listed[]
}
interface Server {
  stored: Record<string, Ways>
  most: number
  offline: boolean
  puts: number
  remote: string | null
  trees: Record<string, unknown>
}
const server = vi.hoisted((): Server => ({
  stored: {},
  most: Infinity,
  offline: false,
  puts: 0,
  remote: 's1',
  trees: {},
}))
vi.mock('../../accounts/src/api', () => ({
  account: { signIn: 'token', user: { id: 'u1' } },
  request: (_path: string, options: { method?: string; body?: unknown } = {}) => {
    if (options.method !== 'PUT') return Promise.resolve({ password: null, spaces: server.stored })
    server.puts++
    if (server.offline) return Promise.reject(new Error('offline'))
    const body = options.body as { protected: Ways; base: Ways }
    const held = server.stored.s1 ?? {}
    const out = Object.fromEntries(Object.entries(held).filter(([key]) => !(key in body.base) || key in body.protected))
    for (const [key, way] of Object.entries(body.protected)) if (body.base[key] !== way) out[key] = way
    server.stored = { s1: Object.fromEntries(Object.entries(out).slice(0, server.most)) }
    return Promise.resolve({ password: null, spaces: server.stored })
  },
}))
vi.mock('@orden/contracts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@orden/contracts')>()),
  syncStore: () => ({ remoteIdFor: () => server.remote }),
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: (command: string, args: { root: string }) =>
    command === 'read_tree' && server.trees[args.root]
      ? Promise.resolve(server.trees[args.root])
      : Promise.reject(new Error(`no ${command}`)),
}))
const { Protection, protection, protectedMap } = await import('./protection.svelte')
const { unlocks } = await import('./unlocked.svelte')
const { notesOnly, OLD_MOST } = await import('./notes-only')
const { pulled } = await import('./synced')

let made = 0
let ROOT = ''
const at = (relative: string) => `${ROOT}/${relative}`
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((go) => setTimeout(go, 0))
}
function tree(files: readonly string[], unlisted: readonly string[] = []): Listed {
  const top: Listed = { name: 'Space', path: ROOT, is_dir: true, children: [] }
  const folder = (parts: readonly string[]): Listed => {
    let node = top
    for (let i = 0; i < parts.length; i++) {
      const path = `${ROOT}/${parts.slice(0, i + 1).join('/')}`
      let next = node.children.find((one) => one.path === path)
      if (!next) {
        next = {
          name: parts[i] ?? '',
          path,
          is_dir: true,
          children: [],
          ...(unlisted.includes(path) ? { unlisted: true } : {}),
        }
        node.children.push(next)
      }
      node = next
    }
    return node
  }
  for (const file of files) {
    const parts = file.split('/')
    folder(parts.slice(0, -1)).children.push({ name: parts.at(-1) ?? '', path: at(file), is_dir: false, children: [] })
  }
  return top
}
async function startWith(ways: Ways, files: readonly string[], unlisted: readonly string[] = []) {
  for (const [key, way] of Object.entries(ways)) protection.set(ROOT, key ? at(key) : ROOT, way as 'password')
  await settle()
  server.trees[ROOT] = tree(files, unlisted.map(at))
}
const here = () => protection.ways(ROOT)
beforeEach(async () => {
  made++
  ROOT = `/space${String(made)}`
  server.stored = {}
  server.most = Infinity
  server.offline = false
  server.puts = 0
  server.remote = 's1'
  await pulled('token' as never, 'u1', [{ root: ROOT, spaceId: 's1' }])
  await settle()
})
const DIARY = ['Diary/monday.md', 'Diary/Trips/lisbon.pages', 'Diary/board.canvas', 'Diary/scan.pdf']
describe('protected folders and spaces move over to their notes (#2625)', () => {
  test('a folder becomes one key per note it holds, with the same way, and then goes', async () => {
    await startWith({ Diary: 'device', 'Plans.md': 'password' }, [...DIARY, 'Plans.md', 'Open.md'])
    await notesOnly(ROOT)
    await settle()
    const notes = Object.fromEntries(DIARY.map((one) => [one, 'device']))
    expect(here()).toEqual({ 'Plans.md': 'password', ...notes })
    expect(server.stored.s1).toEqual({ 'Plans.md': 'password', ...notes })
    expect(protection.locked(at('Open.md'))).toBe(false)
  })
  test('the whole space becomes one key per note in it', async () => {
    await startWith({ '': 'password' }, ['a.md', 'Inside/b.md', 'Inside/Deeper/c.base', 'site.url'])
    await notesOnly(ROOT)
    await settle()
    expect(here()).toEqual({
      'a.md': 'password',
      'Inside/b.md': 'password',
      'Inside/Deeper/c.base': 'password',
      'site.url': 'password',
    })
    expect(server.stored.s1).toEqual(here())
  })
  test('keeps the folder until the server holds every note key', async () => {
    await startWith({ Diary: 'password' }, DIARY)
    server.offline = true
    await notesOnly(ROOT)
    await settle()
    expect(Object.keys(here()).sort()).toEqual(['Diary', ...DIARY].sort())
    expect(server.stored.s1).toEqual({ Diary: 'password' })
    expect(new Protection(() => 'u1').ways(ROOT)).toEqual(here())
    server.offline = false
    await notesOnly(ROOT)
    await settle()
    expect(Object.keys(here()).sort()).toEqual([...DIARY].sort())
    expect(server.stored.s1).toEqual(here())
  })
  test('keeps the folder when the server keeps fewer keys than were sent', async () => {
    await startWith({ Diary: 'password' }, DIARY)
    server.most = 3
    await notesOnly(ROOT)
    await settle()
    expect(here().Diary).toBe('password')
    for (const one of DIARY) expect(protection.locked(at(one))).toBe(true)
  })
  test('runs again after a crash between the two steps and finishes', async () => {
    await startWith({ Diary: 'password' }, DIARY)
    for (const one of DIARY) protection.set(ROOT, at(one), 'password')
    await settle()
    await notesOnly(ROOT)
    await settle()
    expect(Object.keys(here()).sort()).toEqual([...DIARY].sort())
    expect(server.stored.s1).toEqual(here())
  })
  test('a space that does not sync moves over at once', async () => {
    server.remote = null
    await startWith({ Diary: 'device' }, DIARY)
    const puts = server.puts
    await notesOnly(ROOT)
    await settle()
    expect(Object.keys(here()).sort()).toEqual([...DIARY].sort())
    expect(server.puts).toBe(puts)
  })
  test('over the limit the folder stays as it is, still protecting its notes', async () => {
    const many = Array.from({ length: OLD_MOST }, (_, i) => `Diary/${String(i)}.md`)
    await startWith({ Diary: 'password' }, many)
    await notesOnly(ROOT)
    await settle()
    expect(here()).toEqual({ Diary: 'password' })
    expect(protection.locked(at('Diary/7.md'))).toBe(true)
  })
  test('a folder it cannot list fully stays as it is', async () => {
    await startWith({ Diary: 'password' }, DIARY, ['Diary/Trips'])
    await notesOnly(ROOT)
    await settle()
    expect(here()).toEqual({ Diary: 'password' })
  })
  test('a note made later in a former folder is not protected', async () => {
    await startWith({ Diary: 'password' }, DIARY)
    await notesOnly(ROOT)
    await settle()
    expect(protection.locked(at('Diary/monday.md'))).toBe(true)
    expect(protection.locked(at('Diary/tuesday.md'))).toBe(false)
  })
  test('an app that only knows the old map reads the note keys as before', async () => {
    await startWith({ Diary: 'password' }, DIARY)
    await notesOnly(ROOT)
    await settle()
    const older = new Protection(() => 'u1')
    older.adopt(ROOT, protectedMap(server.stored.s1), 'u1')
    for (const one of DIARY) expect(older.locked(at(one))).toBe(true)
    expect(older.locked(at('Diary/tuesday.md'))).toBe(false)
    expect(Object.keys(server.stored.s1 ?? {}).length).toBeLessThanOrEqual(OLD_MOST)
    unlocks.lockAll()
  })
})
