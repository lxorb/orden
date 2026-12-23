import { beforeEach, describe, expect, test, vi } from 'vitest'

const held = vi.hoisted(() => ({ disk: null as unknown as import('./disk').Disk }))
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => held.disk.invoke(command, args),
}))
const { Disk, memoryStorage } = await import('./disk')
const disk = (held.disk = new Disk())
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
const { sync } = await import('../src/lib/sync-store/src/api')
const { links } = await import('../src/lib/link-index/src/api')
await import('../src/lib/features')
const { startup } = await import('../src/lib/launch/src/api')
const { undoToast } = await import('../src/lib/undo-toast/src/api')
const { failed } = await import('../src/lib/workspace/src/notices.svelte')
const { keeping } = await import('../src/lib/file-ops/src/api')
const { movedTo, within } = await import('../src/lib/platform/src/space-paths')
const { CanvasStore } = await import('../src/lib/canvas/src/store.svelte')
type FileOp = import('../src/lib/file-ops/src/api').FileOp
const ROOT = '/space'
const HOME = '/home'
const at = (path: string) => (path.startsWith('/') ? path : `${ROOT}/${path}`)
const words = (path: string) => disk.files.get(at(path))
const there = (...paths: string[]) => paths.map((path) => disk.files.has(at(path)))
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
const NOTES = { id: 's', name: 'Notes', root: ROOT }
beforeEach(async () => {
  disk.reset()
  holdSpaces(NOTES)
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.panel = 'tree'
  workspace.undone.stack = []
  await holding({ 'Plan.md': '# Plan\n', 'Idea.md': '# Idea\n', 'Work/Notes.md': '# Notes\n' }, 'Work')
})
async function holding(files: Record<string, string>, ...folders: string[]) {
  for (const [path, text] of Object.entries(files)) {
    disk.files.set(at(path), text)
    if (/\.(pdf|png)$/.test(path)) disk.unreadable.add(at(path))
  }
  for (const folder of folders) disk.folders.add(at(folder))
  await workspace.loadTree()
}
async function indexed(files: Record<string, string>, ...folders: string[]) {
  await holding(files, ...folders)
  void startup.shown()
  await links.build(ROOT)
  for (const [path, text] of disk.files) {
    if (disk.unreadable.has(path)) links.fileAdded([path.slice(ROOT.length + 1)])
    else links.noteSaved(path, text)
  }
}
async function settled(act?: Promise<unknown>) {
  await act
  await workspace.writesSettled()
}
const rename = (path: string, name: string) => settled(workspace.rename(at(path), name))
const move = (path: string, folder: string) => settled(workspace.move(at(path), at(folder)))
const undo = () => settled(workspace.undoFileAction())
const type = (text: string) => workspace.active!.note.live.replace(text, true)
async function holdBack(command: string) {
  let land: () => void = () => undefined
  let ask: () => void = () => undefined
  const landing = new Promise<void>((go) => (land = go))
  const asked = new Promise<void>((go) => (ask = go))
  const real = disk.invoke.bind(disk)
  const spy = vi.spyOn(disk, 'invoke').mockImplementation(async (one, args) => {
    if (one === command) {
      spy.mockRestore()
      ask()
      await landing
    }
    return real(one, args)
  })
  return { asked, land }
}

test('a store the app never heard of follows every rename, move, undo and delete, once each', async () => {
  const kept = new Map(['Plan.md', 'Idea.md', 'Work/Notes.md'].map((path) => [at(path), path]))
  const said: string[] = []
  const stop = [
    workspace.fileOps.follow(
      keeping({
        moved(from: string, to: string) {
          for (const [path, label] of [...kept]) {
            const now = movedTo(path, from, to)
            if (now !== null && kept.delete(path)) kept.set(now, label)
          }
        },
        gone(path: string) {
          for (const one of [...kept.keys()]) if (within(path, one) !== null) kept.delete(one)
        },
      }),
    ),
    workspace.fileOps.follow((op: FileOp) => {
      said.push((op.op === 'moved' ? `${op.from} to ${op.to}` : `${op.op} ${op.path}`).replaceAll(`${ROOT}/`, ''))
    }),
  ]
  await holding({ 'Workshop.md': '' })
  await workspace.open(at('Workshop.md'))
  await rename('Plan.md', 'Goal.md')
  await workspace.moveMany([at('Idea.md')], at('Goal'))
  await rename('Work', 'Desk')
  await undo()
  expect(Object.fromEntries(kept)).toEqual({
    [at('Goal/Goal.md')]: 'Plan.md',
    [at('Goal/Idea.md')]: 'Idea.md',
    [at('Work/Notes.md')]: 'Work/Notes.md',
  })
  await workspace.remove(at('Work/Notes.md'), false)
  expect([...kept.values()]).toEqual(['Plan.md', 'Idea.md'])
  expect(workspace.tabs.map((one) => one.path)).toEqual([at('Workshop.md')])
  await undo()
  expect(there('Work/Notes.md')).toEqual([true])
  for (const one of stop) one()
  expect(said).toEqual([
    'Plan.md to Goal.md',
    'Goal.md to Goal/Goal.md',
    'Idea.md to Goal/Idea.md',
    'Work to Desk',
    'Desk to Work',
    'removed Work',
    'created Work',
  ])
})
test('each store the app keeps by path hears a rename, a delete and a space renamed exactly once', async () => {
  const { bookmarks, folderIcons, arranged, excluded, archive, positions, device, closed, graphSettings } = workspace
  const byPath = [bookmarks, folderIcons, arranged, excluded, archive]
  const once = async (act: () => Promise<unknown>, spies: { mock: { calls: unknown[] } }[]) => {
    await act()
    expect(spies.map((spy) => spy.mock.calls.length)).toEqual(spies.map(() => 1))
    vi.restoreAllMocks()
  }
  const both = () => [vi.spyOn(links, 'follow'), vi.spyOn(sync, 'follow')]
  await once(
    () => rename('Plan.md', 'Goal.md'),
    [
      ...byPath.map((one) => vi.spyOn(one, 'moved')),
      ...[positions, device, closed].map((one) => vi.spyOn(one, 'follow')),
      ...both(),
    ],
  )
  await once(
    () => workspace.remove(at('Idea.md'), false),
    [...[folderIcons, arranged, excluded].map((one) => vi.spyOn(one, 'gone')), ...both()],
  )
  const real = disk.invoke.bind(disk)
  const moved = [...byPath, graphSettings].map((one) => vi.spyOn(one, 'spaceMoved'))
  const heard = [vi.spyOn(device, 'follow'), vi.spyOn(sync, 'follow')]
  vi.spyOn(disk, 'invoke').mockImplementation((command, args) =>
    command === 'rename_space' ? Promise.resolve({ name: 'Studio', path: '/Studio' }) : real(command, args),
  )
  await once(() => workspace.renameSpace('s', 'Studio'), [...moved, ...heard])
})
describe('words still being written', () => {
  test.each([
    ['a note moved into a folder', 'Plan.md', () => move('Plan.md', 'Work'), 'Work/Plan.md'],
    ['a note in a folder renamed', 'Work/Notes.md', () => rename('Work', 'Desk'), 'Desk/Notes.md'],
    ['a note whose move is undone', 'Work/Plan.md', undo, 'Plan.md'],
  ])('follow %s', async (_what, path, act, now) => {
    if (act === undo) await move('Plan.md', 'Work')
    await workspace.open(at(path))
    const note = workspace.active!.note
    const { asked, land } = await holdBack('write_note')
    type('typed before it went\n')
    const writing = workspace.writeNow()
    await asked
    const going = act()
    await new Promise((resolve) => setTimeout(resolve, 20))
    land()
    await Promise.all([writing, going])
    expect([note.path, words(now), there(path)]).toEqual([at(now), 'typed before it went\n', [false]])
  })
  test('hold up no delete of another note (lxorb/orden-issues#1957)', async () => {
    await workspace.open(at('Idea.md'))
    const { asked, land } = await holdBack('write_note')
    type('typed and stuck\n')
    const writing = workspace.writeNow()
    await asked
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await workspace.remove(at('Plan.md'), false)
    vi.useRealTimers()
    expect(there('Plan.md')).toEqual([false])
    land()
    await writing
  })
  test('come back with the note when its delete is undone', async () => {
    await workspace.open(at('Plan.md'))
    type('typed just before the delete\n')
    await workspace.remove(at('Plan.md'), false)
    expect(there('Plan.md')).toEqual([false])
    await undo()
    expect(words('Plan.md')).toBe('typed just before the delete\n')
  })
})
describe('links', () => {
  const FROM = 'see [[Work/Notes]] and [n](Work/Notes.md)\n'
  const SHOT = '![shot](assets/abc.png) see [i](Idea.md)\n'
  const cases: [string, string, string, () => Promise<unknown>, string, string][] = [
    [
      'to a note renamed',
      'Other.md',
      'see [[Plan]]\n',
      () => rename('Plan.md', 'Goal.md'),
      'Other.md',
      'see [[Goal]]\n',
    ],
    ['of a note renamed to itself', 'A.md', 'see [[A#B]]\n', () => rename('A.md', 'C.md'), 'C.md', 'see [[C#B]]\n'],
    [
      'into a folder renamed',
      'Other.md',
      FROM,
      () => rename('Work', 'Desk'),
      'Other.md',
      FROM.replaceAll('Work', 'Desk'),
    ],
    [
      'and pictures of a note moved into a folder',
      'Plan.md',
      SHOT,
      () => move('Plan.md', 'Work'),
      'Work/Plan.md',
      SHOT.replaceAll('](', '](../'),
    ],
    [
      'out of a folder moved into another',
      'Work/Notes.md',
      'back to [p](../Plan.md)\n',
      () => move('Work', 'Archive'),
      'Archive/Work/Notes.md',
      'back to [p](../../Plan.md)\n',
    ],
  ]
  test.each(cases.flatMap((one) => [[...one, 'typed and waiting\n'] as const, [...one, null] as const]))(
    '%s are rewritten in %s, open with typing or closed, and put back by the undo',
    async (_what, path, before, act, now, after, typing) => {
      await indexed({ [path]: before, 'assets/abc.png': '' }, 'assets', 'Archive')
      if (typing) {
        await workspace.open(at(path))
        type(before + typing)
      }
      const note = workspace.active?.note
      await act()
      expect(words(now)).toBe(after + (typing ?? ''))
      if (typing) expect(note?.text).toBe(after + typing)
      if (path !== now) expect(there(path)).toEqual([false])
      await undo()
      expect(words(path)).toBe(before + (typing ?? ''))
      if (path !== now) expect(there(now)).toEqual([false])
    },
  )
  test('of a note merged into another point into it, and the undo gives each note its own words back', async () => {
    const files = {
      'A.md': 'only A [[A#Goals]]\n',
      'B.md': 'see [[B#Goals]] and [[A]]\n',
      'C.md': 'to [[A]]\n',
      'D.md': 'to [[B]]\n',
    }
    await indexed(files)
    await workspace.open(at('A.md'))
    await settled(workspace.mergeInto(at('A.md'), at('B.md')))
    expect(words('B.md')).toContain('see [[B#Goals]] and [[B]]')
    expect(words('B.md')).toContain('only A [[B#Goals]]')
    expect([there('A.md'), words('C.md')]).toEqual([[false], 'to [[B]]\n'])
    await undo()
    expect(Object.fromEntries(Object.keys(files).map((path) => [path, words(path)]))).toEqual(files)
  })
})
test('what moves into another space takes along all the app keeps of it, and to a folder outside every space nothing', async () => {
  await holding({ 'Work/Old.md': '', 'Lost.md': '' }, HOME, '/elsewhere', 'Work/Deep')
  holdSpaces(NOTES, { id: 'h', name: 'Home', root: HOME })
  const { archive, excluded, folderIcons, arranged, bookmarks } = workspace
  await archive.change(ROOT, ['Work/Old.md', 'Idea.md'], [])
  for (const path of ['Work', 'Idea.md', 'Plan.md', 'Lost.md']) excluded.toggle(at(path))
  folderIcons.set(at('Work'), 'star', 'red')
  folderIcons.set(at('Work/Deep'), 'moon')
  arranged.set(at('Work'), ['Notes.md', 'Deep'])
  arranged.set(ROOT, ['Work', 'Plan.md'])
  const marks = [
    { kind: 'note', path: 'Work/Notes.md', text: '' },
    { kind: 'heading', path: 'Idea.md', text: 'Why' },
    { kind: 'search', path: '', text: 'Shelf' },
    { kind: 'note', path: 'Plan.md', text: '' },
  ] as const
  bookmarks.put(ROOT, [...marks, { kind: 'note', path: 'Lost.md', text: '' }])
  await move('Work', HOME)
  await move('Idea.md', HOME)
  await move('Lost.md', '/elsewhere')
  await vi.dynamicImportSettled()
  expect(there(`${HOME}/Work/Old.md`, `${HOME}/Idea.md`, '/elsewhere/Lost.md')).toEqual([true, true, true])
  const kept = (root: string) => ({
    archived: [...archive.keysOf(root)].length,
    excluded: excluded.of(root),
    icons: folderIcons.of(root),
    arranged: arranged.of(root),
    bookmarks: bookmarks.of(root),
  })
  expect([kept(ROOT), kept(HOME)]).toEqual([
    { archived: 0, excluded: ['Plan.md'], icons: {}, arranged: { '': ['Plan.md'] }, bookmarks: marks.slice(2) },
    {
      archived: 2,
      excluded: ['Work', 'Idea.md'],
      icons: { Work: 'star', 'Work/Deep': 'moon' },
      arranged: { Work: ['Notes.md', 'Deep'] },
      bookmarks: marks.slice(0, 2),
    },
  ])
  expect(folderIcons.tintOf(`${HOME}/Work`, HOME)).toBe('red')
})
describe('a canvas or a notebook showing a file that moves', () => {
  const size = { x: 0, y: 0, width: 250, height: 60 }
  const PLAN = { id: 'f', type: 'file', file: 'Plan.md', ...size }
  const TEXT = { id: 'a', type: 'text', text: 'a', ...size }
  interface Node {
    id: string
    file?: string
    x: number
  }
  const plane = (nodes: object[], times?: Record<string, number>) =>
    JSON.stringify({ nodes, edges: [], ...(times && { orden: { version: 1, at: times } }) })
  const saved = (path: string) => (JSON.parse(words(path) ?? '{}') as { nodes: Node[] }).nodes
  const drawnOn = async (path: string, shows: string, text: string, files: Record<string, string> = {}) => {
    await indexed({ ...files, [path]: text }, 'Archive')
    await vi.waitFor(() => expect(links.outgoing(at(path)).map((one) => one.to)).toContain(shows))
  }
  test.each([
    ['Board.canvas', 'Plan.md', 'Plan.md', 'Work', 'Work/Plan.md'],
    ['Board.canvas', 'Work/Notes.md', 'Work', 'Archive', 'Archive/Work/Notes.md'],
    ['Board.canvas', 'Work/shot.png', 'Work', 'Archive', 'Archive/Work/shot.png'],
    ['Doc.pages', 'Ref.pdf', 'Ref.pdf', 'Archive', 'Archive/Ref.pdf'],
    ['Doc.pages', 'Work/Ref.pdf', 'Work', 'Archive', 'Archive/Work/Ref.pdf'],
  ])('(%s with %s) follows %s moved into %s', async (path, file, gone, folder, now) => {
    await drawnOn(path, file, plane([{ ...PLAN, file }]), { 'Work/shot.png': '', 'Ref.pdf': '', 'Work/Ref.pdf': '' })
    await move(gone, folder)
    expect(saved(path).map((one) => one.file)).toEqual([now])
  })
  const BOARD = 'Board.canvas'
  async function surface(text: string) {
    await drawnOn(BOARD, 'Plan.md', text)
    await workspace.open(at(BOARD))
    return workspace.active!
  }
  const drag = (store: InstanceType<typeof CanvasStore>, id: string) =>
    store.edit((canvas) => ({
      ...canvas,
      nodes: canvas.nodes.map((one) => (one.id === id ? { ...one, x: 40 } : one)),
    }))
  const write = async (store?: InstanceType<typeof CanvasStore>) => {
    store?.follow()
    store?.part()
    await settled(workspace.writeNow())
  }
  test.each([
    ['whose drag is written', { f: 1, a: 1 }, true],
    ['whose drag is not yet written', { f: 1, a: 1 }, false],
    ['from another app, with no times in it', undefined, false],
  ])('and drawn on, %s, keeps the drag and the new path, on screen and in the file', async (_what, times, first) => {
    const store = new CanvasStore(await surface(plane([TEXT, PLAN], times)))
    drag(store, 'a')
    if (times) drag(store, 'f')
    if (first) await write(store)
    await rename('Plan.md', 'Road.md')
    await write(store)
    const wanted = [
      ['a', undefined, 40],
      ['f', 'Road.md', times ? 40 : 0],
    ]
    const of = (nodes: readonly Node[]) => nodes.map((one) => [one.id, one.file, one.x])
    expect([of(store.canvas.nodes as readonly Node[]), of(saved(BOARD))]).toEqual([wanted, wanted])
  })
  test('while its tab is in the back keeps what came since, and the surface made next is the one drawn on', async () => {
    const tab = await surface(plane([PLAN], { f: 1 }))
    const back = new CanvasStore(tab)
    back.part()
    const arrived = plane([PLAN, TEXT], { f: 1, a: 5 })
    disk.files.set(at(BOARD), arrived)
    tab.note.readFromDisk(arrived)
    await rename('Plan.md', 'Road.md')
    expect(tab.note.dirty).toBe(false)
    await write()
    expect(saved(BOARD).map((one) => [one.id, one.file])).toEqual([
      ['f', 'Road.md'],
      ['a', undefined],
    ])
    back.gone()
    expect(CanvasStore.drawing(tab.note, workspace.tabs)).toBeNull()
    const now = new CanvasStore(tab)
    expect(CanvasStore.drawing(tab.note, workspace.tabs)).toBe(now)
    drag(now, 'a')
    await write(now)
    expect(saved(BOARD).map((one) => [one.file, one.x])).toEqual([
      ['Road.md', 0],
      [undefined, 40],
    ])
  })
})
describe('an undo asked for while a move is on its way', () => {
  async function moving() {
    const { asked, land } = await holdBack('rename_note')
    const gone = workspace.moveMany([at('Plan.md')], at('Work'))
    await asked
    return { gone, land }
  }
  test('waits for it however late it lands, then takes back the move and not the step before (lxorb/orden-issues#1957)', async () => {
    vi.useFakeTimers()
    try {
      workspace.undone.record({ kind: 'create', path: at('Idea.md') })
      const { gone, land } = await moving()
      let over = false
      const undoing = workspace.undoFileAction().then(() => (over = true))
      await vi.advanceTimersByTimeAsync(60_000)
      expect([over, failed.now]).toEqual([false, null])
      land()
      await Promise.all([gone, undoing])
    } finally {
      vi.useRealTimers()
    }
    expect(there('Plan.md', 'Work/Plan.md', 'Idea.md')).toEqual([true, false, true])
    expect(workspace.undone.stack.map((step) => step.kind)).toEqual(['create'])
  })
  test('from the toast of the step before, takes back neither', async () => {
    await workspace.remove(at('Idea.md'), false)
    undoToast.dismiss()
    undoToast.heard(workspace.undone.stack)
    const { gone, land } = await moving()
    const undoing = undoToast.undo(workspace)
    land()
    await Promise.all([gone, undoing])
    expect(there('Work/Plan.md', 'Idea.md')).toEqual([true, false])
    expect(workspace.undone.stack).toHaveLength(2)
  })
})
