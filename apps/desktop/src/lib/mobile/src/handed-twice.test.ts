import { providePort } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'
import { readShared } from '../../import/src/api'

const world = vi.hoisted(() => ({
  shared: JSON.stringify({ items: [{ name: '', mime: 'text/plain', text: 'a link' }] }),
  asked: 0,
  done: 0,
  handed: null as (() => void) | null,
}))
vi.mock('../../sharing/src/api', () => ({ canWriteAt: () => true }))
providePort('import.bring', {
  here: () => Promise.resolve(new Set()),
  browser: () => Promise.resolve([]),
  notes: () => Promise.resolve({ picked: false, trouble: null }),
  shared: (json) => Promise.resolve(readShared(json)),
  landShared: () => Promise.resolve(null),
})
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  onTheActivity: () => true,
  frameWord: () => Promise.resolve('word'),
  wordSaid: () => new Promise(() => undefined),
  method: (name: string) =>
    ({
      handed: () => '',
      shared: () => world.shared,
      sharedBytes: () => '',
      sharedDone: () => {
        world.shared = ''
        world.done++
      },
    })[name],
  answer: (_name: string, heard: (() => void) | undefined) => {
    world.handed = heard ?? null
  },
}))
vi.mock('./widgets.svelte', () => ({ watchWidgets: () => () => undefined }))
vi.mock('../../commands/src/api', () => ({ appCommands: () => [] }))
vi.mock('../../panes/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../panes/src/api')>()),
  views: { of: () => null },
}))
vi.mock('./share-notes', () => ({
  askNotes: async (
    _shared: unknown,
    _bytes: unknown,
    land: (chosen: { root: string; into: string; title: string }) => Promise<string | null>,
  ) => {
    world.asked++
    await new Promise((done) => setTimeout(done, 200))
    return { path: await land({ root: '/mine', into: '', title: 'a link' }), where: 'Mine' }
  },
  sayNotes: () => Promise.resolve(),
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    shownSpaces: [{ id: 'mine', name: 'Mine', root: '/mine' }],
    activeSpace: { id: 'mine', name: 'Mine', root: '/mine' },
    active: null,
    panes: { focusedId: 'a' },
    open: () => Promise.resolve(),
    openEntry: () => Promise.resolve(),
  },
}))
const { startHanded } = await import('./handed')
beforeEach(() => {
  world.shared = JSON.stringify({ items: [{ name: '', mime: 'text/plain', text: 'a link' }] })
  world.asked = 0
  world.done = 0
  world.handed = null
})
test('a share handed while the page starts, and heard again in the same moment, is asked about once', async () => {
  const stop = startHanded()
  world.handed?.()
  world.handed?.()
  await vi.waitFor(() => expect(world.done).toBe(1))
  await new Promise((done) => setTimeout(done, 100))
  expect(world.asked).toBe(1)
  expect(world.done).toBe(1)
  stop()
})
test('a share that comes while the sheet is open is kept and asked about next', async () => {
  world.asked = 0
  world.done = 0
  world.shared = JSON.stringify({ items: [{ name: '', mime: 'text/plain', text: 'first' }] })
  const stop = startHanded()
  await vi.waitFor(() => expect(world.asked).toBe(1))
  world.shared = JSON.stringify({ items: [{ name: '', mime: 'text/plain', text: 'second' }] })
  world.handed?.()
  await vi.waitFor(() => expect(world.done).toBe(1))
  expect(world.asked).toBe(2)
  expect(world.shared).toBe('')
  stop()
})
