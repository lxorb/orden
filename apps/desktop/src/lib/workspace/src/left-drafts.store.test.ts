import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import type { Older } from '../../storage/src/api'

vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: (command: string, args?: Record<string, unknown>) =>
      command === 'file_there' && String(args?.path).startsWith('/away/')
        ? Promise.reject(new Error('outside every space'))
        : disk.invoke(command, args),
  }),
)
disk.folders.add('/spaces/One').add('/spaces/Two')
function fakeLocks(): LockManager {
  return {
    request(name: string, ...rest: unknown[]) {
      const run = rest.at(-1) as (lock: unknown) => unknown
      return Promise.resolve(run({ name }))
    },
  } as unknown as LockManager
}
vi.stubGlobal('navigator', { userAgent: '', locks: fakeLocks() })
vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
const pane = (id: string, tabs: object[]) => ({
  frame: { kind: 'pane', pane: { id, active: 0, linked: false, tabs } },
  focused: id,
  panel: null,
})
const draft = (name: string, doc: string, space?: string) => ({
  kind: 'note',
  path: null,
  name,
  doc,
  dirty: true,
  cursor: 0,
  scroll: 0,
  ...(space ? { space } : {}),
})
const spaces = [
  { id: 'one', name: 'One', root: '/spaces/One' },
  { id: 'two', name: 'Two', root: '/spaces/Two' },
]
const left = JSON.stringify({
  version: 2,
  spaces,
  activeSpace: 'two',
  panel: null,
  layout: pane('q1', [draft('Away', 'WRITTEN IN TWO', 'two'), draft('Nowhere', 'WRITTEN IN NO SPACE')]),
  closed: [],
})
async function start() {
  vi.resetModules()
  const { startup } = await import('../../launch/src/api')
  const turn = startup.turn.bind(startup)
  startup.turn = (stage) => (stage === 'doors' ? new Promise(() => undefined) : turn(stage))
  const { workspace } = await import('./workspace.svelte')
  await workspace.restore()
  const left = () => ['orden:workspace:1', 'orden:workspace:2'].map((key) => localStorage.getItem(key))
  await vi.waitFor(() => expect(left()).toEqual([null, null]), { timeout: 15_000 })
  const { sets } = await import('./sets.svelte')
  await sets.wake()
  const here = workspace.tabs.filter((one) => workspace.panes.at(one.paneId))
  const saying = () => [here, sets.tabsOf('two')].map((tabs) => tabs.map((one) => one.doc))
  const typed = async () => {
    for (const tab of here) tab.note.replace(`${tab.doc}, AND ON`)
    workspace.persist()
    await workspace.persisted
    workspace.persist = () => undefined
  }
  return { saying, typed, workspace }
}
const apart = [['WRITTEN IN NO SPACE'], ['WRITTEN IN TWO']]
test("a closed window's leftover draft goes to its own space's set, one of no space to the set on screen, and neither comes twice where the window that took them ended before it could say so", async () => {
  localStorage.setItem('orden:spaces', JSON.stringify(spaces))
  localStorage.setItem(
    'orden:workspace',
    JSON.stringify({ version: 2, spaces, activeSpace: 'one', panel: null, layout: pane('p1', []), closed: [] }),
  )
  localStorage.setItem('orden:workspace:1', left)
  const { saying, typed } = await start()
  expect(saying()).toEqual(apart)
  await typed()
  localStorage.setItem('orden:workspace:1', left)
  expect((await start()).saying()).toEqual([['WRITTEN IN NO SPACE, AND ON'], ['WRITTEN IN TWO']])
})
test('a changed file another window left comes back though a draft of another name says the same', async () => {
  localStorage.clear()
  disk.files.set('/spaces/One/Plan.md', 'before')
  const plan = { ...draft('Plan', 'TODO'), path: '/spaces/One/Plan.md', base: 'before' }
  const session = (tabs: object[]) =>
    JSON.stringify({ version: 2, spaces, activeSpace: 'one', panel: null, layout: pane('p1', tabs), closed: [] })
  localStorage.setItem('orden:workspace', session([draft('Bar', 'TODO')]))
  localStorage.setItem('orden:workspace:1', session([plan]))
  expect((await start()).saying()).toEqual([['TODO', 'TODO'], []])
  localStorage.setItem('orden:workspace:1', session([plan]))
  expect((await start()).saying()).toEqual([['TODO', 'TODO'], []])
})
test('a draft of a window closed just before the start is there as soon as that window can no longer be a reload', async () => {
  localStorage.clear()
  const session = (tabs: object[]) =>
    JSON.stringify({ version: 2, spaces, activeSpace: 'one', panel: null, layout: pane('p1', tabs), closed: [] })
  localStorage.setItem('orden:workspace', session([]))
  localStorage.setItem('orden:workspace:1', session([draft('Bar', 'JUST LEFT')]))
  const ends = Date.now() + 2_000
  localStorage.setItem('orden:window-left:1', String(ends - 10_000))
  expect((await start()).saying()).toEqual([['JUST LEFT'], []])
  const late = Date.now() - ends
  expect(late).toBeGreaterThanOrEqual(0)
  expect(late).toBeLessThan(4_500)
})
test('a draft typed in differently by the window it came from and the one that took it is kept as both', async () => {
  localStorage.clear()
  const session = (tabs: object[]) =>
    JSON.stringify({ version: 2, spaces, activeSpace: 'one', panel: null, layout: pane('p1', tabs), closed: [] })
  localStorage.setItem('orden:workspace', session([]))
  localStorage.setItem('orden:workspace:1', session([{ ...draft('Bar', 'X'), share: 's' }]))
  await (await start()).typed()
  localStorage.setItem('orden:workspace:1', session([{ ...draft('Bar', 'X THREE'), share: 's' }]))
  expect((await start()).saying()).toEqual([['X, AND ON', 'X THREE'], []])
})

const BASE = '# Plan\n\nfirst\n\nsecond\n'
const MINE = BASE.replace('first', 'first MINE')
const FILES = {
  'as it was': BASE,
  'gone on elsewhere': `${BASE}\nTHEIRS\n`,
  'changed in the same place': BASE.replace('first', 'THEIRS'),
  'saying the words': MINE,
  'not there': null,
  'not to be read': BASE,
  'outside every space': BASE,
  'out of reach': BASE,
}
const cases = (Object.keys(FILES) as (keyof typeof FILES)[]).flatMap((file) =>
  [true, false].flatMap((based) =>
    [true, false].flatMap((open) =>
      [1, 2].map((windows) => ({ file, based, open, windows, run: `${file} ${based} ${open} ${windows}` })),
    ),
  ),
)
test.each(cases)(
  'words of a file $file, are there once (typed on a known version: $based, tab open: $open, windows left: $windows)',
  async ({ file, based, open, windows, run }) => {
    localStorage.clear()
    disk.reset()
    disk.folders.add('/spaces/One').add('/spaces/Two')
    const folder = { 'outside every space': '/config', 'out of reach': '/away' }[file as string] ?? '/spaces/One'
    const path = `${folder}/${run}.md`
    const says = FILES[file]
    if (says !== null) disk.files.set(path, says)
    if (file === 'not to be read') disk.unreadable.add(path)
    const session = (tabs: object[]) =>
      JSON.stringify({ version: 2, spaces, activeSpace: 'one', panel: null, layout: pane('p1', tabs), closed: [] })
    const plan = { ...draft(`${run}.md`, MINE), path, base: based ? BASE : undefined, seenIn: 'disk', share: run }
    localStorage.setItem('orden:workspace', session(open ? [{ ...plan, doc: '', dirty: false, base: undefined }] : []))
    const typed = [MINE, BASE.replace('second', 'second OURS')].slice(0, windows)
    for (const [at, doc] of typed.entries())
      localStorage.setItem(`orden:workspace:${at + 1}`, session([{ ...plan, doc, share: `${run} ${at}` }]))
    const { workspace } = await start()
    workspace.persist = () => undefined
    const onFile =
      workspace.documents.find((note) => note.path === path && note.dirty)?.text ?? disk.files.get(path) ?? ''
    const beside = workspace.tabs.filter((tab) => tab.path === null).map((tab) => tab.doc)
    const places = [...beside, onFile]
    const times = (word: string) => places.filter((text) => text.includes(word)).length
    expect.soft(times('MINE')).toBe(1)
    if (windows === 2) expect.soft(times('OURS')).toBe(1)
    if (says?.includes('THEIRS')) expect.soft(onFile).toContain('THEIRS')
    const paths = workspace.tabs.flatMap((tab) => tab.path ?? [])
    expect.soft(paths).toHaveLength(new Set(paths).size)
    if (file === 'outside every space' && !open) expect.soft(paths).toEqual([])
    const home = based && ['as it was', 'gone on elsewhere', 'outside every space'].includes(file)
    if (home)
      expect.soft([onFile, beside]).toEqual([expect.stringMatching(windows === 2 ? /MINE[^]*OURS/ : /MINE/), []])
  },
)

const card = (...texts: string[]) =>
  JSON.stringify({
    nodes: texts.map((text, at) => ({ id: `n${at}`, type: 'text', text, x: at * 300, y: 0, width: 200, height: 100 })),
    edges: [],
  })
const begun = { doc: MINE, next: [MINE] }
const plane = { kind: 'canvas', base: card('one'), doc: card('one', 'MINE') }
const FATES = {
  'a first write was begun and the file is not there': { row: begun, file: null, beside: true },
  'a first write was begun and the file is not to be read': { row: begun, file: `${MINE}THEIRS\n`, beside: true },
  'a later write was begun and the file is not there': { row: { ...begun, base: BASE }, file: null, beside: true },
  'the file is empty': { row: { doc: MINE, base: BASE }, file: '', beside: true },
  'the file is empty, in a tab': { row: { doc: MINE, base: BASE }, file: '', beside: true, open: true },
  'the canvas is as it was': { row: plane, file: plane.base, beside: false },
  'the canvas is as it was, in a tab': { row: plane, file: plane.base, beside: false, open: true },
}
test.each(Object.entries(FATES))('words left where %s are whole, and in one place', async (name, fate) => {
  localStorage.clear()
  disk.reset()
  disk.folders.add('/spaces/One').add('/spaces/Two')
  const { row, file, beside } = fate
  const path = `/spaces/One/${name}.${row === plane ? 'canvas' : 'md'}`
  if (file !== null) disk.files.set(path, file)
  if (name.endsWith('not to be read')) disk.unreadable.add(path)
  const session = (tabs: object[]) =>
    JSON.stringify({ version: 2, spaces, activeSpace: 'one', panel: null, layout: pane('p1', tabs), closed: [] })
  const one = { ...draft(name, ''), path, seenIn: 'disk' }
  localStorage.setItem('orden:workspace', session('open' in fate ? [{ ...one, ...row, doc: '', dirty: false }] : []))
  localStorage.setItem('orden:workspace:1', session([{ ...one, ...row, share: name }]))
  const { workspace } = await start()
  workspace.persist = () => undefined
  const owed = workspace.documents.filter((note) => note.dirty)
  expect(owed.map((note) => [note.path, note.text])).toEqual([[beside ? null : path, row.doc]])
})
async function opens(copy: () => Older | null) {
  vi.resetModules()
  const asked: string[] = []
  const invoke = (command: string) => {
    asked.push(command)
    return Promise.resolve().then(() => (command === 'kept_left' ? copy() : null))
  }
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } })
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  await (await import('../../../open')).open(() => Promise.resolve())
  vi.stubGlobal('window', undefined)
  vi.stubGlobal('document', undefined)
  const { recorded, storage } = await import('../../storage/src/api')
  await recorded()
  return { asked, recorded, storage }
}
test.each([
  ['no older version had written that session before', false],
  ['the copy could not be read once', true],
])('words an older version kept come as drafts, once, where %s', async (_name, unread) => {
  localStorage.clear()
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
  const session = (...tabs: object[]) =>
    JSON.stringify({ version: 2, spaces, activeSpace: 'one', panel: null, layout: pane('p1', tabs), closed: [] })
  const both = { ...draft('Both', 'BOTH'), share: 'b' }
  const older = {
    'orden:workspace': session(both, { ...draft('Bar', 'TYPED THERE'), share: 's' }),
    'orden:workspace:1': session({ ...draft('Second', 'IN ITS SECOND WINDOW'), share: 't' }),
    'orden:font': 'theirs',
  }
  const copy = (at: number) => ({
    values: older,
    gone: [],
    written: Object.fromEntries(Object.keys(older).map((key) => [key, at])),
  })
  const shown = async (thrownAway?: string) => {
    const { workspace } = await start()
    const left = () => Object.keys(localStorage).filter((key) => key.startsWith('orden:workspace:'))
    await vi.waitFor(() => expect(left()).toEqual([]), { timeout: 5_000 })
    const words = workspace.tabs.map((one) => one.doc).sort()
    workspace.tabs = workspace.tabs.filter((one) => one.doc !== thrownAway)
    workspace.persist()
    await workspace.persisted
    return words
  }
  if (unread) await opens(() => copy(1))
  const { recorded, storage } = await opens(() => null)
  storage.setItem('orden:workspace', session(both))
  storage.setItem('orden:workspace:1', session())
  storage.setItem('orden:font', 'mine')
  await recorded()
  for (const [key, text] of Object.entries(older)) localStorage.setItem(key, text)
  if (unread) {
    const failed = await opens(() => {
      throw new Error('held by another program')
    })
    failed.storage.setItem('orden:size', '12')
    await failed.recorded()
    expect(failed.asked).toEqual(['kept_left'])
  }
  const { asked, storage: now } = await opens(() => copy(2))
  await vi.waitFor(() => expect(asked).toEqual(['kept_left', 'kept_taken']))
  expect(now.getItem('orden:font')).toBe('mine')
  expect(await shown()).toEqual(['BOTH', 'IN ITS SECOND WINDOW', 'TYPED THERE'])
  await opens(() => copy(2))
  expect(await shown('TYPED THERE')).toEqual(['BOTH', 'IN ITS SECOND WINDOW', 'TYPED THERE'])
  await opens(() => copy(2))
  expect(await shown()).toEqual(['BOTH', 'IN ITS SECOND WINDOW'])
})
