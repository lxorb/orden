import 'fake-indexeddb/auto'
import { beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { panesOf, type Session } from '../../session/src/api'

vi.mock('../../platform/src/tauri', () => machine())
vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
const { workspace } = await import('./workspace.svelte')
const ROOT = '/spaces/One'
const PATH = `${ROOT}/a.md`
const tab = (fields: object) => ({
  kind: 'note' as const,
  path: PATH,
  name: 'a.md',
  doc: 'base\ntyped\n',
  base: 'base\n',
  dirty: true,
  cursor: 0,
  scroll: 0,
  share: 'k1',
  seenIn: 'disk',
  ...fields,
})
const split = (one: object, other: object, ...beside: object[]) => ({
  panel: null,
  focused: 'p1',
  frame: {
    kind: 'split' as const,
    id: 'x',
    along: 'row' as const,
    fraction: 0.5,
    sides: [
      { kind: 'pane' as const, pane: { id: 'p1', active: 0, linked: false, tabs: [one, ...beside] } },
      { kind: 'pane' as const, pane: { id: 'p2', active: 0, linked: false, tabs: [other] } },
    ] as [never, never],
  },
})
const single = (one: object) => ({
  panel: null,
  focused: 'p1',
  frame: { kind: 'pane' as const, pane: { id: 'p1', active: 0, linked: false, tabs: [one] } },
})
beforeAll(() => workspace.restore())
beforeEach(async () => {
  await workspace.writesSettled()
  disk.reset()
  disk.folders.add(ROOT)
  workspace.changeSpaces(() => [{ id: 'one', name: 'One', root: ROOT }])
  workspace.activeSpaceId = 'one'
  workspace.tabs = []
  workspace.closed.stack = []
  await workspace.loadTree()
})
test('one note in two panes whose file has gone comes back as one draft', async () => {
  await workspace.applyLayout(split(tab({}), tab({})), false)
  expect(workspace.tabs).toHaveLength(2)
  expect(workspace.tabs[0]?.note).toBe(workspace.tabs[1]?.note)
  expect(workspace.tabs[0]?.path).toBeNull()
})
test('files renamed and removed while a layout is read back come back under their names, or not at all', async () => {
  const at = (name: string) => `${ROOT}/${name}`
  const clean = (name: string) => tab({ path: at(name), name, doc: '', base: undefined, dirty: false, share: name })
  const typed = tab({ path: at('typed.md'), name: 'typed.md', share: 'k2' })
  for (const name of ['a.md', 'gone.md', 'last.md']) disk.files.set(at(name), name)
  disk.files.set(at('typed.md'), 'base\n')
  const get = disk.files.get.bind(disk.files)
  const reads = vi.spyOn(disk.files, 'get').mockImplementation((path) => {
    if (path !== at('last.md') || !get(at('gone.md'))) return get(path)
    disk.files.set(at('b.md'), 'a.md')
    disk.files.delete(at('a.md'))
    for (const name of ['gone.md', 'typed.md']) disk.files.delete(at(name))
    void workspace.fileOps.tell({ op: 'moved', from: at('a.md'), to: at('b.md'), kind: 'file', root: ROOT })
    for (const name of ['gone.md', 'typed.md'])
      void workspace.fileOps.tell({ op: 'removed', path: at(name), kind: 'file', root: ROOT })
    return get(path)
  })
  await workspace.applyLayout(split(clean('a.md'), clean('last.md'), clean('gone.md'), typed), false)
  reads.mockRestore()
  expect(workspace.tabs.map((one) => [one.path, one.name, one.doc])).toEqual([
    [at('b.md'), 'b.md', 'a.md'],
    [null, 'typed.md', 'base\ntyped\n'],
    [at('last.md'), 'last.md', 'last.md'],
  ])
})
test('words put back keep to their file though another opening of it found the disk silent', async () => {
  disk.files.set(PATH, 'base\n')
  let free: () => void = () => undefined
  const silent = new Promise<void>((resolve) => {
    free = resolve
  })
  const other = workspace.opened.opening(PATH, () => silent.then(() => () => null))
  const asked = vi.spyOn(workspace.opened, 'opening')
  const back = workspace.applyLayout(single(tab({})) as never, false)
  await vi.waitFor(() => expect(asked).toHaveBeenCalled())
  free()
  await Promise.all([other, back])
  asked.mockRestore()
  expect(workspace.tabs.map((one) => [one.path, one.doc])).toEqual([[PATH, 'base\ntyped\n']])
})
test('a restored tab fetches across for its write, and takes in what the file said since', async () => {
  disk.files.set(PATH, 'base\n')
  const { startAcross } = await import('./across')
  const { fetchAcross } = await import('../../documents/src/api')
  let fetched = 0
  fetchAcross(() => {
    fetched += 1
    return startAcross()
  })
  await workspace.applyLayout(single(tab({})) as never, false)
  disk.files.set(PATH, 'base\nnewer\n')
  await vi.waitFor(() => expect(disk.files.get(PATH)).toContain('typed'), {
    timeout: 3_000,
  })
  expect(fetched).toBe(1)
  expect(disk.files.get(PATH)).toContain('newer')
})
test('a key typed in a restored tab lands, with the words it came back with', async () => {
  disk.files.set(PATH, 'base\n')
  await workspace.applyLayout(single(tab({})) as never, false)
  const note = workspace.tabs[0]?.note
  if (!note) throw new Error('no note')
  const end = note.live.text.length
  note.live.edit([{ from: end, to: end, insert: 'key\n' }], { userEvent: 'input' })
  await workspace.writesSettled()
  expect(disk.files.get(PATH)).toBe('base\ntyped\nkey\n')
})
test('words of a restored note on their way to its file are known to the next start as its own', async () => {
  const { loadWritten, readLayout } = await import('../../session/src/api')
  const { leftSession } = await loadWritten()
  disk.files.set(PATH, 'base\n')
  await workspace.applyLayout(single(tab({})) as never, false)
  workspace.persist()
  await workspace.persisted
  workspace.tabs[0]!.note.replace('base\ntyped on\n')
  await workspace.writesSettled()
  const { session } = await leftSession('orden:workspace')
  const [draft] = panesOf(readLayout((session as Session).layout)!.frame).flatMap((pane) => pane.tabs)
  const own = { share: 'k1', doc: disk.files.get(PATH), next: [disk.files.get(PATH)], seenIn: 'disk' }
  expect(draft).toMatchObject(own)
  localStorage.setItem('orden:workspace', JSON.stringify({ version: 2, tabs: [] }))
  expect((await leftSession('orden:workspace')).lost).toMatchObject([{ ...own, path: PATH }])
})
test('closing it lets it go', async () => {
  disk.files.set(PATH, 'base\n')
  await workspace.loadTree()
  await workspace.applyLayout(single(tab({})) as never, false)
  const id = workspace.tabs[0]?.id
  if (!id) throw new Error('no tab')
  workspace.close(id)
  await workspace.writesSettled()
  expect(disk.files.get(PATH)).toBe('base\ntyped\n')
})
test('words typed in a note this launch opened do not wait for anybody', async () => {
  disk.files.set(PATH, 'base\n')
  await workspace.loadTree()
  await workspace.open(PATH)
  const note = workspace.tabs[0]?.note
  if (!note) throw new Error('no note')
  note.replace('base\nnew\n')
  await workspace.writesSettled()
  expect(disk.files.get(PATH)).toBe('base\nnew\n')
})
test('a tab closed within the pause: once the write has landed the entry holds no words', async () => {
  disk.files.set(PATH, 'base\n')
  await workspace.loadTree()
  await workspace.open(PATH)
  const tab = workspace.tabs[0]!
  tab.note.replace('base\nCHANGED-MY-MIND\n')
  const { id } = tab
  workspace.close(id)
  await workspace.writesSettled()
  expect(disk.files.get(PATH)).toBe('base\nCHANGED-MY-MIND\n')
  const session = JSON.parse((workspace.persist(), localStorage.getItem('orden:workspace')) ?? 'null') as {
    closed?: { draft: { dirty: boolean; doc: string } }[]
  } | null
  if (session?.closed?.length) {
    expect(session.closed.at(-1)?.draft).toMatchObject({ dirty: false, doc: '' })
  }
})
test('of two views of one note, the closed one keeps no words in the session', async () => {
  disk.files.set(PATH, 'base\n')
  await workspace.loadTree()
  await workspace.applyLayout(split(tab({}), tab({})), false)
  workspace.close(workspace.tabs[1]!.id)
  workspace.tabs[0]!.note.replace('base\nNEWER\n')
  workspace.persist()
  const kept = JSON.parse(localStorage.getItem('orden:workspace') ?? 'null') as Session | null
  expect(kept?.closed?.map((one) => one.draft)).toMatchObject([{ path: PATH, dirty: false, doc: '' }])
  await workspace.writesSettled()
})
test('words whose write waits for an answer are in the session once another note takes their tab', async () => {
  const { acrossNow, meetAcross } = await import('../../documents/src/api')
  const { viewport } = await import('../../ui-kit/src/api')
  const { writesAsTold } = await import('../../../../test/writes-as-told')
  const [touch, was] = [vi.spyOn(viewport, 'touch', 'get').mockReturnValue(true), acrossNow()]
  disk.files.set(PATH, 'base\n').set(`${ROOT}/b.md`, 'other\n')
  await workspace.loadTree()
  try {
    meetAcross({ ...writesAsTold, writing: () => Promise.resolve(null) })
    await workspace.open(PATH)
    workspace.tabs[0]?.note.replace('base\ntyped\n')
    await workspace.writesSettled()
    await workspace.open(`${ROOT}/b.md`, { preview: true })
    await workspace.writesSettled()
    expect(workspace.tabs.map((one) => one.path)).toEqual([`${ROOT}/b.md`])
    workspace.persist()
    const kept = JSON.parse(localStorage.getItem('orden:workspace') ?? 'null') as Session | null
    expect(kept?.closed?.map((one) => one.draft)).toMatchObject([
      { path: PATH, doc: 'base\ntyped\n', base: 'base\n', dirty: true },
    ])
  } finally {
    touch.mockRestore()
    if (was) meetAcross(was)
  }
})
test('words of a closed tab go to their file under the name the last session has for them', async () => {
  vi.stubGlobal('navigator', { userAgent: '' })
  vi.resetModules()
  const { loadWritten } = await import('../../session/src/api')
  const { leftSession } = await loadWritten()
  const { acrossStarting, workspace: next } = await import('./api')
  await (await acrossStarting()).startAcross()
  disk.files.set(PATH, 'base\n')
  const spaces = [{ id: 'one', name: 'One', root: ROOT }]
  const closed = [{ draft: tab({}), paneId: 'p1', at: 0 }]
  const layout = { panel: null, focused: 'p1', frame: { kind: 'pane', pane: { id: 'p1', active: 0, tabs: [] } } }
  const last = { version: 2, spaces, activeSpace: 'one', panel: null, layout, closed }
  localStorage.setItem('orden:workspace', JSON.stringify(last))
  next.persist = () => undefined
  await next.restore()
  await vi.waitFor(() => expect(disk.files.get(PATH)).toBe('base\ntyped\n'), { timeout: 5_000 })
  const { session, lost } = await leftSession('orden:workspace')
  expect(lost).toEqual([])
  expect((session as Session).closed?.map((one) => one.draft)).toMatchObject([
    { share: 'k1', doc: 'base\ntyped\n', next: ['base\ntyped\n'] },
  ])
})
