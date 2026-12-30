import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { fakeLocks } from '../../../../test/fake-locks'

const disk = vi.hoisted(() => new Map<string, string>())
const place = vi.hoisted(() => ({
  spaces: [{ id: 'home', name: 'Home', root: '/notes/Home' }],
  activeSpace: { id: 'home', name: 'Home', root: '/notes/Home' },
  activeSpaceId: 'home',
  active: null,
  notes: [],
  documents: [],
  panes: { focusedId: '' },
  fileOps: { follow: () => () => undefined },
  windowSlot: 0,
  spacesKnown: () => Promise.resolve(),
  leftOutOf: () => [],
  noteText: () => Promise.resolve(null),
}))
vi.mock('../../workspace/src/api', () => ({ workspace: place }))
vi.mock('../../platform/src/api', () => ({
  isNative: true,
  isDesktop: true,
  invoke: (command: string, { space, id, body }: { space: string; id: string; body: string }) => {
    const at = `${space}/${id}`
    if (command === 'ai_thread_write') disk.set(at, body)
    if (command === 'ai_thread_delete') disk.delete(at)
    const heads = [...disk].filter(([one]) => one.startsWith(`${space}/`)).map(([, one]) => JSON.parse(one) as object)
    if (command === 'ai_threads_list') return Promise.resolve(heads)
    return Promise.resolve(command === 'ai_thread_read' ? (disk.get(at) ?? null) : null)
  },
}))
test('the chats of the old app come into the first space, never over one that is there', async () => {
  Object.defineProperty(navigator, 'locks', { value: fakeLocks(), configurable: true })
  const thread = (id: string, space: string, title: string) => JSON.stringify({ id, space, title })
  disk.set('former/a', thread('a', 'gone', 'old'))
  disk.set('former/b', thread('b', 'gone', 'old'))
  disk.set('home/b', thread('b', 'home', 'now'))
  await (await import('../src/api')).chatStore()
  await vi.waitFor(() =>
    expect([...disk].sort()).toEqual([
      ['home/a', thread('a', 'home', 'old')],
      ['home/b', thread('b', 'home', 'now')],
    ]),
  )
})
