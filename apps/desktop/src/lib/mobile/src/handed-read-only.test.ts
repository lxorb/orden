import { providePort } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { readShared } from '../../import/src/api'

const world = vi.hoisted(() => ({
  readOnly: ['/theirs'] as string[],
  spaces: [] as { id: string; name: string; root: string }[],
  chosen: null as { root: string; into: string; title: string; where: string } | null,
  asked: 0,
  loads: true,
  said: [] as string[],
  shared: 'a link',
  done: 0,
}))
vi.mock('../../sharing/src/api', () => ({
  canWriteAt: (path: string) => !world.readOnly.some((root) => path.startsWith(root)),
}))
const imported: { title: string; root: string; folder: string; into: string | undefined }[] = []
providePort('import.bring', {
  here: () => Promise.resolve(new Set()),
  browser: () => Promise.resolve([]),
  notes: () => Promise.resolve({ picked: false, trouble: null }),
  shared: (json) => Promise.resolve(readShared(json)),
  landShared: (shared, _bytes, root, folder, into) => {
    imported.push({ title: shared.title, root, folder, into })
    return Promise.resolve(`${root}/${into ? `${into}/` : ''}${shared.title}.md`)
  },
})
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  onTheActivity: () => true,
  frameWord: () => Promise.resolve('word'),
  method: (name: string) =>
    ({
      handed: () => '',
      shared: () => JSON.stringify({ items: [{ name: '', mime: 'text/plain', text: world.shared }] }),
      sharedDone: () => {
        world.done++
      },
    })[name],
  answer: () => undefined,
}))
vi.mock('./widgets.svelte', () => ({ watchWidgets: () => () => undefined }))
vi.mock('./share-notes', () => ({
  askNotes: async (
    _shared: unknown,
    _bytes: unknown,
    land: (chosen: { root: string; into: string; title: string }) => Promise<string | null>,
  ) => {
    world.asked++
    if (!world.loads) throw new Error('the share did not load')
    const { chosen } = world
    return chosen && { path: await land(chosen), where: chosen.where }
  },
  sayNotes: (words: string) => {
    world.said.push(words)
    return Promise.resolve()
  },
}))
vi.mock('../../commands/src/api', () => ({ appCommands: () => [] }))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get shownSpaces() {
      return world.spaces
    },
    activeSpace: { id: 'theirs', name: 'Theirs', root: '/theirs' },
    active: null,
    panes: { focusedId: 'a' },
    open: () => Promise.resolve(),
    openEntry: () => Promise.resolve(),
  },
}))
const { startHanded } = await import('./handed')
async function share() {
  const stop = startHanded()
  await new Promise((done) => setTimeout(done, 20))
  stop()
}
const THEIRS = { id: 'theirs', name: 'Theirs', root: '/theirs' }
const MINE = { id: 'mine', name: 'Mine', root: '/mine' }
beforeEach(() => {
  imported.length = 0
  world.readOnly = ['/theirs']
  world.spaces = [THEIRS, MINE]
  world.chosen = { root: '/mine', into: '', title: 'a link', where: 'Mine' }
  world.asked = 0
  world.loads = true
  world.said = []
  world.shared = 'a link'
  world.done = 0
})
describe('a share with a space that may be written in', () => {
  test('asks where once and lands where it was told, then says so', async () => {
    await share()
    await vi.waitFor(() => expect(imported).toHaveLength(1))
    expect(world.asked).toBe(1)
    expect(imported[0]).toEqual({ title: 'a link', root: '/mine', folder: 'assets', into: '' })
    await vi.waitFor(() => expect(world.said).toEqual(['Saved to Mine']))
    expect(world.done).toBe(1)
  })
  test('lands in the folder chosen, under the title as it was typed, its pictures in the space assets', async () => {
    world.chosen = { root: '/mine', into: 'Trips/Alps', title: 'Huts to try', where: 'Alps' }
    await share()
    await vi.waitFor(() => expect(imported).toHaveLength(1))
    expect(imported[0]).toEqual({ title: 'Huts to try', root: '/mine', folder: 'assets', into: 'Trips/Alps' })
    await vi.waitFor(() => expect(world.said).toEqual(['Saved to Alps']))
  })
  test('cancelled, writes nothing and lets the share go', async () => {
    world.chosen = null
    await share()
    await vi.waitFor(() => expect(world.done).toBe(1))
    expect(imported).toEqual([])
    expect(world.said).toEqual([])
  })
  test('is kept, not let go of, when it could not be asked about', async () => {
    world.loads = false
    await share()
    await vi.waitFor(() => expect(world.asked).toBe(1))
    expect(world.done).toBe(0)
  })
})
describe('a share with no space that may be written in', () => {
  test('asks nothing, makes nothing and is kept, not let go of', async () => {
    world.spaces = [THEIRS]
    await share()
    expect(world.asked).toBe(0)
    expect(imported).toEqual([])
    expect(world.done).toBe(0)
  })
})
