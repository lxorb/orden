import { beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { server, type Ways } from '../test/server'

interface Listed {
  name: string
  path: string
  is_dir: boolean
  unlisted?: boolean
  children: Listed[]
}
vi.mock('../../accounts/src/api', async () => (await import('../test/server')).accounts)
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: (command: string, args: { root: string }) =>
    command === 'read_tree' && trees[args.root]
      ? Promise.resolve(trees[args.root])
      : Promise.reject(new Error(`no ${command}`)),
}))
const { Protection, protection } = await import('./protection.svelte')
const { protectedMap } = await import('./ways')
const { unlocks } = await import('./unlocked.svelte')
const { notesOnly, OLD_MOST } = await import('./notes-only')
const { pulled } = await import('./synced')

const trees: Record<string, unknown> = {}
let made = 0
let ROOT = ''
const at = (relative: string) => `${ROOT}/${relative}`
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
  trees[ROOT] = tree(files, unlisted.map(at))
}
const here = () => protection.ways(ROOT)
beforeEach(async () => {
  made++
  ROOT = `/space${String(made)}`
  server.spaces = {}
  server.most = Infinity
  server.refuses = null
  server.puts = []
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
    expect(server.spaces.s1).toEqual({ 'Plans.md': 'password', ...notes })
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
    expect(server.spaces.s1).toEqual(here())
  })
  test('keeps the folder until the server holds every note key', async () => {
    await startWith({ Diary: 'password' }, DIARY)
    server.refuses = 'PUT'
    await notesOnly(ROOT)
    await settle()
    expect(Object.keys(here()).sort()).toEqual(['Diary', ...DIARY].sort())
    expect(server.spaces.s1).toEqual({ Diary: 'password' })
    expect(new Protection(() => 'u1').ways(ROOT)).toEqual(here())
    server.refuses = null
    await notesOnly(ROOT)
    await settle()
    expect(Object.keys(here()).sort()).toEqual([...DIARY].sort())
    expect(server.spaces.s1).toEqual(here())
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
    expect(server.spaces.s1).toEqual(here())
  })
  test('a space that does not sync moves over at once', async () => {
    server.remote = null
    await startWith({ Diary: 'device' }, DIARY)
    const puts = server.puts.length
    await notesOnly(ROOT)
    await settle()
    expect(Object.keys(here()).sort()).toEqual([...DIARY].sort())
    expect(server.puts).toHaveLength(puts)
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
    older.adopt(ROOT, 's1', 'u1', protectedMap(server.spaces.s1))
    for (const one of DIARY) expect(older.locked(at(one))).toBe(true)
    expect(older.locked(at('Diary/tuesday.md'))).toBe(false)
    expect(Object.keys(server.spaces.s1 ?? {}).length).toBeLessThanOrEqual(OLD_MOST)
    unlocks.lockAll()
  })
})
