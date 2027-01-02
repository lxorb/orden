import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  answer: false,
  asked: [] as { title: string; detail: string | undefined }[],
  list: [] as { id?: string; path: string | null; name: string | null; lastSeq: number }[],
  ended: [] as string[],
  under: new Map<string, string[]>(),
  left: new Map<string, string>(),
  unread: false,
  told: [] as string[],
}))
vi.mock('../../ui-kit/src/api', () => ({
  said: { say: (words: string) => world.told.push(words) },
  prompt: {
    confirm: (_: unknown, options: { title: string; detail?: string }) => {
      world.asked.push({ title: options.title, detail: options.detail })
      return Promise.resolve(world.answer)
    },
  },
}))
vi.mock('./store.svelte', () => ({
  chats: {
    get list() {
      return world.list
    },
  },
}))
vi.mock('../../accounts/src/api', () => ({
  account: { user: { id: 'u1' }, signIn: { stands: () => true } },
}))
vi.mock('./http', () => ({
  endChat: (_token: string, chat: string) => {
    world.ended.push(chat)
    return Promise.resolve(true)
  },
}))
vi.mock('./pointers', () => ({
  chatsUnder: (path: string) => Promise.resolve(world.under.get(path) ?? []),
  pointersLeft: (unread: (path: string) => void) => {
    if (!world.unread) return Promise.resolve([...world.left.keys()])
    unread('/space/Held.chat')
    return Promise.resolve(null)
  },
}))
const { ending, mayDelete } = await import('./deleting')
beforeEach(() => {
  world.answer = false
  world.asked = []
  world.ended = []
  world.left = new Map()
  world.unread = false
  world.told = []
  world.under = new Map([
    ['/space/Plans.chat', ['c_plans']],
    ['/space/Plans copy.chat', ['c_plans']],
    ['/space/Quiet.chat', ['c_quiet']],
    ['/space', ['c_plans', 'c_quiet', 'c_trip']],
    ['/space/New.chat', ['c_new']],
  ])
  world.list = [
    { id: 'c_plans', path: '/space/Plans.chat', name: 'Plans', lastSeq: 12 },
    { id: 'c_quiet', path: '/space/Quiet.chat', name: 'Quiet', lastSeq: 0 },
    { id: 'c_trip', path: '/space/Trip.chat', name: 'Trip', lastSeq: 3 },
  ]
})
describe('deleting a chat', () => {
  test('with no messages goes without a word', async () => {
    expect(await mayDelete(['/space/Quiet.chat', '/space/Notes.md'])).toBeNull()
    expect(world.asked).toEqual([])
  })
  test('with messages asks first, by its name, and Cancel keeps it', async () => {
    expect(await mayDelete(['/space/Plans.chat'])).toBe(false)
    expect(world.asked.map((one) => one.title)).toEqual(['Delete Plans?'])
    expect(world.asked[0]?.detail).toContain('Recently deleted')
    world.answer = true
    expect(await mayDelete(['/space/Plans.chat'])).toBe(true)
  })
  test('asks once for every chat with messages a gesture deletes', async () => {
    world.answer = true
    expect(await mayDelete(['/space/Plans.chat', '/space/Trip.chat', '/space/Quiet.chat'])).toBe(true)
    expect(world.asked.map((one) => one.title)).toEqual(['Delete 2 chats with messages?'])
  })
})
test('every way a person deletes asks through it: the rest are agents, and the undo of what was made', () => {
  const lib = join(import.meta.dirname, '..', '..')
  const deleting = readdirSync(lib, { recursive: true, encoding: 'utf8' })
    .filter((one) => /(?<!\.test)\.ts$|\.svelte$/.test(one))
    .filter((one) => /\bworkspace\.remove(Many)?\(/.test(readFileSync(join(lib, one), 'utf8')))
  expect(deleting.map((one) => one.replaceAll('\\', '/')).sort()).toEqual([
    'agent-host/src/tree.ts',
    'ai-chat/src/review/file-ops.ts',
    'automation/src/acts.ts',
    'row-menu/src/row-menu.ts',
    'workspace/src/UndoToast.svelte',
  ])
})
describe('a chat deleted here (#2321)', () => {
  test('is ended on the account once the workspace says its pointer went', async () => {
    const finish = await ending(['/space/Quiet.chat', '/space/Notes.md'])
    expect(world.ended).toEqual([])
    await finish()
    expect(world.ended).toEqual(['c_quiet'])
  })
  test('in a folder deleted here, is ended with the folder', async () => {
    await (
      await ending(['/space'])
    )()
    expect(world.ended.sort()).toEqual(['c_plans', 'c_quiet', 'c_trip'])
  })
  test('just made and not listed yet, is ended by what its pointer says', async () => {
    await (
      await ending(['/space/New.chat'])
    )()
    expect(world.ended).toEqual(['c_new'])
  })
  test('is not ended while the deleting has not happened, nor when nothing of it was a chat', async () => {
    await ending(['/space/Quiet.chat'])
    await (
      await ending(['/space/Notes.md'])
    )()
    expect(world.ended).toEqual([])
  })
  test('is ended only once no pointer to it is left in any space, so deleting a duplicate keeps it for everyone (lxorb/orden-issues#2158)', async () => {
    world.left.set('c_plans', '/space/Plans.chat')
    await (
      await ending(['/space/Plans copy.chat', '/space/Quiet.chat'])
    )()
    expect(world.ended).toEqual(['c_quiet'])
    world.left.clear()
    await (
      await ending(['/space/Plans.chat'])
    )()
    expect(world.ended).toEqual(['c_quiet', 'c_plans'])
  })
  test('is not ended while a space could not be looked through for its other pointers (lxorb/orden-issues#2158)', async () => {
    world.unread = true
    await (
      await ending(['/space/Quiet.chat'])
    )()
    expect([world.ended, world.told]).toEqual([
      [],
      ['Held.chat could not be read, so the deleted chat stays open for its members'],
    ])
  })
})
