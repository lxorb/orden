import { beforeEach, describe, expect, test, vi } from 'vitest'
import { disk as drive, machine } from '../../../../test/machine'

const disk = drive.files
const kept = new Map<string, unknown>()
vi.mock('../../platform/src/tauri', () => machine({ platform: () => 'linux' }))
vi.mock('../../platform/src/stored', () => ({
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
  keptAway.clear()
  drive.reset()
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
  test('are asked for together where the browser keeps them away', async () => {
    const notes = Object.fromEntries(['Plan', 'Trip', 'Road'].map((name) => [`${SPACE}/${name}.md`, `# ${name}\n`]))
    const ws = space(notes)
    const asked: string[][] = []
    keptAway.keep(
      Object.keys(notes).map((path) => ({ id: path, path, size: 1, modified: 1 })),
      (...paths) => Promise.resolve(asked.push(paths) > 0),
    )
    keptAway.answeredBy(new Map(), (_root, _query, _terms, _limit, onFound) => {
      onFound({ hits: Object.keys(notes).map((path) => ({ path })), loose: [] } as never)
      return Promise.resolve('whole')
    })
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(3)
    expect(asked).toEqual([Object.keys(notes)])
  })
  test.each([
    ['not saved', { dirty: true, shared: null }],
    ['shared with others', { dirty: false, shared: 'room' }],
  ])('is done in a later launch for a note that was open and %s in the first', async (_how, state) => {
    const path = `${SPACE}/Plan.md`
    const ws = space({ [path]: '# Plan\nwords' })
    let open: object | null = { path, text: '# Plan\nwords', revision: 0, ...state }
    Object.assign(ws, { documentAt: () => open })
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(0)
    expect(disk.get(path)).toBe('# Plan\nwords')
    open = null
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(1)
    expect(disk.get(path)).toBe('words')
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(0)
  })
  test('are owed to a later launch where the account could not hand them over in the first', async () => {
    const path = `${SPACE}/Plan.md`
    const ws = space({ [path]: '# Plan\n' })
    disk.delete(path)
    let online = false
    keptAway.keep([{ id: 'x', path, size: 1, modified: 1 }], () => Promise.resolve(online))
    keptAway.answeredBy(new Map(), (_root, _query, _terms, _limit, onFound) => {
      onFound({ hits: [{ path }], loose: [] } as never)
      return Promise.resolve('whole')
    })
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(0)
    online = true
    disk.set(path, '# Plan\n')
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(1)
    expect(disk.get(path)).toBe('')
    expect(await moveTitles(ws, SPACE, signedOut, 0)).toBe(0)
  })
})
