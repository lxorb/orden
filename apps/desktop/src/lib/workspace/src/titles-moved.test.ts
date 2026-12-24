import { beforeEach, describe, expect, test, vi } from 'vitest'
import { withLook } from '../../../../test/look'

const disk = new Map<string, string>()
const read: string[] = []
const kept = new Map<string, unknown>()
vi.mock('../../platform/src/tauri', () => ({
  isNative: false,
  platform: () => 'linux',
  invoke: withLook((command: string, args?: Record<string, unknown>) => {
    const path = typeof args?.path === 'string' ? args.path : ''
    if (command === 'read_note') {
      read.push(path)
      const held = disk.get(path)
      return held === undefined ? Promise.reject(new Error('no such note')) : Promise.resolve(held)
    }
    if (command === 'write_note' && typeof args?.content === 'string') disk.set(path, args.content)
    return Promise.resolve('')
  }),
}))
vi.mock('../../sync-store/src/api', () => ({ sync: { nudge: () => undefined } }))
vi.mock('../../sharing/src/api', () => ({ canWriteAt: () => true }))
vi.mock('../../protect/src/api', () => ({ protection: { locked: () => true } }))
vi.mock('../../platform/src/stored', async (original) => ({
  ...(await original<object>()),
  stored: (key: string) => kept.get(key) ?? null,
  amend: (key: string, make: (was: () => unknown) => unknown) => {
    kept.set(
      key,
      make(() => kept.get(key) ?? null),
    )
    return true
  },
}))
const { moveTitles, TITLES_MOVED, TITLES_KEY } = await import('./titles-moved')
const { FileActions } = await import('../../file-undo/src/api')
const { keptAway } = await import('../../away/src/api')
type HoldsNotes = import('./note-text').HoldsNotes & import('./setext').MarksNotes
type ItemMeta = import('@orden/sync-core').ItemMeta
type MetaPatch = import('@orden/sync-core').MetaPatch
const SPACE = '/space'
const signedOut = () => false
const signedIn = () => true
let marked: Record<string, MetaPatch>[] = []
function space(notes: Record<string, string>, items: Record<string, ItemMeta> = {}, describes = true): HoldsNotes {
  for (const [path, text] of Object.entries(notes)) disk.set(path, text)
  return {
    itemMeta: {
      describes: () => describes,
      fromEngine: () => Promise.resolve(),
      itemsOf: () => items,
      setMany: (_: string, patches: Record<string, MetaPatch>) => {
        marked.push(patches)
      },
    },
    activeSpace: { id: 's', name: 'Space', root: SPACE },
    notes: Object.keys(notes).map((path) => ({ path })),
    documents: [],
    documentAt: () => null,
    undone: new FileActions(),
    tags: [],
    loadTree: () => Promise.resolve(),
    persist: () => undefined,
  } as unknown as HoldsNotes
}
beforeEach(() => {
  read.length = 0
  keptAway.clear()
  disk.clear()
  kept.clear()
  marked = []
})
describe('old notes that carry their name as their first heading', () => {
  test('lose that heading once, when it is exactly the name, and nothing else changes', async () => {
    const ws = space({
      [`${SPACE}/Plan.md`]: '# Plan\n\nWords\n',
      [`${SPACE}/Trip.md`]: '---\ntags: [a]\n---\n# Trip\n\nGo\n',
      [`${SPACE}/What Now.md`]: '# What? Now\n\nWords\n',
      [`${SPACE}/Other.md`]: '# Something else\n',
      [`${SPACE}/Plain.md`]: 'No heading\n# Plain\n',
      [`${SPACE}/Work/Road.md`]: '# Road\n',
    })
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(3)
    expect(disk.get(`${SPACE}/Plan.md`)).toBe('Words\n')
    expect(disk.get(`${SPACE}/Trip.md`)).toBe('---\ntags: [a]\n---\nGo\n')
    expect(disk.get(`${SPACE}/What Now.md`)).toBe('# What? Now\n\nWords\n')
    expect(disk.get(`${SPACE}/Other.md`)).toBe('# Something else\n')
    expect(disk.get(`${SPACE}/Plain.md`)).toBe('No heading\n# Plain\n')
    expect(disk.get(`${SPACE}/Work/Road.md`)).toBe('')
    expect(kept.get(TITLES_MOVED)).toEqual([SPACE])
    expect(ws.undone.stack).toEqual([])
  })
  test('is done once, so a heading typed later stays', async () => {
    const ws = space({ [`${SPACE}/Plan.md`]: '# Plan\n' })
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(1)
    disk.set(`${SPACE}/Plan.md`, '# Plan\n')
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(0)
    expect(disk.get(`${SPACE}/Plan.md`)).toBe('# Plan\n')
  })
  test('is done in a later launch for a note that would not be written, and for no other', async () => {
    const [plan, week] = [`${SPACE}/Plan.md`, `${SPACE}/Week.md`]
    const ws = space({ [plan]: '# Plan\n', [week]: '# Week\n' })
    vi.spyOn(disk, 'set').mockImplementationOnce(() => {
      throw new Error('the disk is full')
    })
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(1)
    disk.set(week, '# Week\n')
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(1)
    expect(Object.fromEntries(disk)).toEqual({ [plan]: '', [week]: '# Week\n' })
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(0)
  })
  test('is left alone on a device that comes to it after another device did it', async () => {
    const ws = space({ [`${SPACE}/Plan.md`]: '# Plan\n' }, { 'old.md': { [TITLES_KEY]: 'gone' } })
    expect(await moveTitles(ws, SPACE, signedIn, 0)).toBe(0)
    expect(disk.get(`${SPACE}/Plan.md`)).toBe('# Plan\n')
    expect(kept.get(TITLES_MOVED)).toEqual([SPACE])
  })
})
