import { providePort } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { readShared } from '../../import/src/api'

const MINE = { id: 'mine', name: 'Mine', root: '/mine' }
const THEIRS = { id: 'theirs', name: 'Theirs', root: '/theirs' }
const HERE = { root: '/mine', into: 'Trips/Alps', title: 'Huts to try', where: 'Alps' }
const world = vi.hoisted(() => ({
  handed: '',
  shared: '',
  tell: (): void => undefined,
  spaces: [] as { id: string; name: string; root: string }[],
  chosen: null as { root: string; into: string; title: string; where: string } | null,
  loads: true,
  asked: 0,
  landed: [] as unknown[],
  said: [] as string[],
  opened: [] as string[],
  ran: [] as string[],
  ticked: [] as unknown[],
  kept: true,
  logged: [] as string[],
}))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  onTheActivity: () => true,
  log: (_level: string, said: string) => void world.logged.push(said),
}))
vi.mock('../../sharing/src/api', () => ({ canWriteAt: (path: string) => path.startsWith('/mine') }))
vi.mock('../../panes/src/api', () => ({ views: { of: () => null } }))
vi.mock('@orden/contracts', async (original) => ({
  ...(await original<typeof import('@orden/contracts')>()),
  commandRowsLoaded: () => Promise.resolve(),
}))
vi.mock('../../commands/src/api', () => ({
  appCommands: () => ['new', 'signout'].map((id) => ({ id, run: () => void world.ran.push(id) })),
}))
vi.mock('./NotesShare.svelte', () => ({ default: null }))
vi.mock('../../share-sheet/src/api', async (original) => ({
  ...(await original<typeof import('../../share-sheet/src/api')>()),
  shareShown: () =>
    Promise.resolve({
      askOver: (show: (asking: object) => unknown) => show({}),
      showOver: async (_component: unknown, { land }: { land: (chosen: object) => Promise<string | null> }) => {
        world.asked++
        if (!world.loads) throw new Error('the share did not load')
        const { chosen } = world
        return chosen && { path: await land(chosen), where: chosen.where }
      },
      sayShared: (words: string) => void world.said.push(words),
    }),
}))
vi.mock('../../tasks-model/src/api', async (original) => ({
  ...(await original<typeof import('../../tasks-model/src/api')>()),
  tickTask: (...asked: unknown[]) => {
    world.ticked.push(asked)
    return Promise.resolve(world.kept)
  },
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get spaces() {
      return world.spaces
    },
    get shownSpaces() {
      return world.spaces
    },
    panes: { focusedId: 'a' },
    open: (path: string) => Promise.resolve(world.opened.push(path)),
  },
}))
providePort('import.bring', {
  here: () => Promise.resolve(new Set()),
  browser: () => Promise.resolve([]),
  notes: () => Promise.resolve({ picked: false, trouble: null }),
  shared: (json) => Promise.resolve(readShared(json)),
  landShared: (shared, _bytes, root, into) => {
    world.landed.push({ title: shared.title, root, into })
    return Promise.resolve(`${root}/${shared.title}.md`)
  },
})
const link = (text: string) => JSON.stringify({ items: [{ name: '', mime: 'text/plain', text }] })
const page = globalThis as unknown as { __ordenFrame: (word: string) => void; __ordenHanded: () => void }
beforeEach(async () => {
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    askForTheFrame: () => page.__ordenFrame('word'),
    handed: () => world.handed,
    shared: () => world.shared,
    sharedDone: () => (world.shared = ''),
  })
  Object.assign(world, { handed: '', shared: '', spaces: [THEIRS, MINE], chosen: HERE, loads: true, asked: 0 })
  for (const list of ['landed', 'said', 'opened', 'ran', 'ticked', 'logged'] as const) world[list].length = 0
  const { startHanded } = await import('./api')
  const stop = startHanded()
  return () => {
    stop()
    vi.unstubAllGlobals()
  }
})
describe('a share', () => {
  test('is asked about once, lands where the sheet says under the title typed there, and is let go of', async () => {
    world.shared = link('a link')
    page.__ordenHanded()
    page.__ordenHanded()
    await vi.waitFor(() => expect(world.said).toEqual(['Saved to Alps']))
    expect(world.landed).toEqual([{ title: 'Huts to try', root: '/mine', into: 'Trips/Alps' }])
    await vi.waitFor(() => expect(world.shared).toBe(''))
    expect(world.asked).toBe(1)
  })
  test('cancelled, writes nothing and lets the share go', async () => {
    world.shared = link('a link')
    world.chosen = null
    page.__ordenHanded()
    await vi.waitFor(() => expect(world.shared).toBe(''))
    expect([world.landed, world.said]).toEqual([[], []])
  })
  test.each([
    ['the sheet does not load', { loads: false }],
    ['no space may be written in', { spaces: [THEIRS] }],
  ])('stays in the phone while %s', async (_, now) => {
    Object.assign(world, now, { shared: link('a link') })
    page.__ordenHanded()
    await vi.waitFor(() => expect(world.logged).toHaveLength(1))
    expect([world.landed, world.shared]).toEqual([[], link('a link')])
  })
})
describe('what a tile or a widget asked for', () => {
  test('opens a note of a space and no other file, and runs only a command the phone may ask for', async () => {
    for (const asked of [
      { command: 'signout', open: '/mine/Plan.md' },
      { command: 'new', open: '/sdcard/Download/x.md' },
    ]) {
      world.handed = JSON.stringify(asked)
      page.__ordenHanded()
      await vi.waitFor(() => expect(world.opened).toEqual(['/mine/Plan.md']))
    }
    await vi.waitFor(() => expect(world.ran).toEqual(['new']))
    expect(world.opened).toEqual(['/mine/Plan.md'])
  })
  test.each([
    ['the date its row showed', { tickOccurrence: '2026-11-15' }, '2026-11-15'],
    ['no date, for a repeating row that shows none', { tickOccurrence: '' }, null],
    ['nothing, for a row drawn before rows carried their date', {}, undefined],
  ])('ticks its todo naming %s, and a refused tick is written to the log', async (_, shown, seen) => {
    world.kept = false
    world.handed = JSON.stringify({ tick: 't1', ...shown })
    page.__ordenHanded()
    await vi.waitFor(() => expect(world.logged.some((one) => one.includes('t1 was not ticked'))).toBe(true))
    expect(world.ticked).toEqual([['t1', true, seen]])
  })
})
