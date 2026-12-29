import { describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

const held = new Set<string>()
vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: (command: string, args?: Record<string, unknown>) =>
      ['rename_note', 'copy_path'].includes(command) && held.has(String(args?.from))
        ? Promise.reject(new Error('used by another program'))
        : disk.invoke(command, args),
  }),
)
const { workspace } = await import('./workspace.svelte')
await (await (await import('./api')).acrossStarting()).startAcross()
const { startup } = await import('../../launch/src/api')
void startup.shown()
const { busy } = await import('../../ui-kit/src/api')
const said = vi.spyOn(busy, 'failed').mockImplementation(() => undefined)
async function fresh(files: Record<string, string>) {
  await workspace.writesSettled()
  disk.reset()
  disk.folders.add('/s')
  for (const [path, words] of Object.entries(files)) {
    disk.files.set(path, words)
    const folder = path.slice(0, path.lastIndexOf('/'))
    if (folder !== '/s') disk.folders.add(folder)
  }
  workspace.tabs = []
  workspace.undone.stack = []
  workspace.undone.ahead = []
  said.mockClear()
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
}
async function opened(path: string) {
  await workspace.open(path)
  const tab = workspace.tabs.find((one) => one.path === path)
  if (!tab) throw new Error(`${path} did not open`)
  return tab.note
}
type Note = Awaited<ReturnType<typeof opened>>
const at = (note: Note, head: number, typed = false, focused = true) => note.live!.moved({ head, focused, typed })
function typed(note: Note, text: string, head = 3) {
  note.live!.replace(text)
  at(note, head, true)
}
const files = () => [...disk.files.keys()].sort()
const settled = async () => {
  await vi.waitFor(() => expect(workspace.writing).toBe(false))
  await workspace.writesSettled()
}
const { faultSaid, nameOf } = await import('../../platform/src/api')
const { failed, titleOf } = await import('./api')
const { notice } = await import('../../ui-kit/src/api')
describe('a note is named only by its path, and its words never rename it', () => {
  test('a heading typed in the text, the same as the name or not, leaves the name alone', async () => {
    await fresh({ '/s/Plan.md': '# Plan\n\nWords\n' })
    const note = await opened('/s/Plan.md')
    at(note, 3)
    typed(note, '# Road\n\nWords\n')
    at(note, 12)
    const tab = workspace.tabs.find((one) => one.note === note)
    workspace.close(tab?.id ?? '')
    await settled()
    expect(files()).toEqual(['/s/Plan.md'])
  })
  test('a rename changes the path and never the words, and undo and redo do the same', async () => {
    await fresh({ '/s/Plan.md': '# Plan\n\nWords\n' })
    await workspace.rename('/s/Plan.md', 'Road.md')
    await settled()
    expect([files(), disk.files.get('/s/Road.md')]).toEqual([['/s/Road.md'], '# Plan\n\nWords\n'])
    await workspace.undoFileAction()
    await settled()
    expect([files(), disk.files.get('/s/Plan.md')]).toEqual([['/s/Plan.md'], '# Plan\n\nWords\n'])
    await workspace.redoFileAction()
    await settled()
    expect([files(), disk.files.get('/s/Road.md')]).toEqual([['/s/Road.md'], '# Plan\n\nWords\n'])
  })
})
describe('retitle, the one way a typed title becomes a name', () => {
  test('renames the open note, and its title follows the path', async () => {
    await fresh({ '/s/Plan.md': 'Words\n' })
    const note = await opened('/s/Plan.md')
    expect(await workspace.retitle('/s/Plan.md', '  Road trip ')).toBeNull()
    await settled()
    expect(files()).toEqual(['/s/Road trip.md'])
    expect(note.path).toBe('/s/Road trip.md')
    expect(titleOf(note.path ?? '')).toBe('Road trip')
    expect(disk.files.get('/s/Road trip.md')).toBe('Words\n')
  })
  test.each<[string, string | null]>([
    ['', 'A note needs a name'],
    ['a/b', faultSaid('separator')],
    ['a\\b', faultSaid('separator')],
    ['a\u0007b', faultSaid('control')],
    ['..', faultSaid('dots')],
    ['x'.repeat(201), faultSaid('long')],
    ['Road', faultSaid('taken')],
    ['road', faultSaid('taken')],
  ])('refuses %j the way the sidebar does, and nothing moves', async (title, said) => {
    await fresh({ '/s/Plan.md': 'Words\n', '/s/Road.md': 'other\n' })
    expect(await workspace.retitle('/s/Plan.md', title)).toBe(said)
    await settled()
    expect(files()).toEqual(['/s/Plan.md', '/s/Road.md'])
  })
  test.each(['What? Now', 'Q1: costs', 'a<b>c|d*e"f', 'Trip.', 'CON'])(
    'takes %j, which a disk could not hold but a space can',
    async (title) => {
      await fresh({ '/s/Plan.md': 'Words\n' })
      expect(await workspace.retitle('/s/Plan.md', title)).toBeNull()
      await settled()
      expect(files()).toEqual([`/s/${title}.md`])
    },
  )
  test('takes a name of 200 characters', async () => {
    await fresh({ '/s/Plan.md': 'Words\n' })
    expect(await workspace.retitle('/s/Plan.md', 'x'.repeat(200))).toBeNull()
    await settled()
    expect(files()).toEqual([`/s/${'x'.repeat(200)}.md`])
  })
  test('the same title changes nothing, and a case change is a rename', async () => {
    await fresh({ '/s/Plan.md': 'Words\n' })
    expect(await workspace.retitle('/s/Plan.md', 'Plan')).toBeNull()
    expect(workspace.undone.stack).toEqual([])
    expect(await workspace.retitle('/s/Plan.md', 'plan')).toBeNull()
    await settled()
    expect(files()).toEqual(['/s/plan.md'])
  })
  test('a row with subnotes is renamed as one step, or not at all and says so (lxorb/orden-issues#2389)', async () => {
    const was = { '/s/Links.md': '[[Trip]] [[Trip/Day]]\n', '/s/Trip/Day.md': 'Sun\n', '/s/Trip/Trip.md': 'Words\n' }
    await fresh(was)
    held.add('/s/Trip')
    await workspace.renameRow('/s/Trip/Trip.md', 'Tour')
    expect(Object.fromEntries(disk.files)).toEqual(was)
    expect(failed.now?.words).toBe('Not done')
    held.clear()
    failed.again()
    await vi.waitFor(() => expect(files()).toEqual(['/s/Links.md', '/s/Tour/Day.md', '/s/Tour/Tour.md']))
    await workspace.undone.turn(() => Promise.resolve())
    await settled()
    expect(disk.files.get('/s/Links.md')).toBe('[[Tour]] [[Tour/Day]]\n')
    await workspace.undoFileAction()
    await settled()
    expect(Object.fromEntries(disk.files)).toEqual(was)
    await workspace.renameRow('/s/Trip/Trip.md', 'Day')
    expect(Object.fromEntries(disk.files)).toEqual(was)
    expect(notice.now).toBe(faultSaid('taken'))
  })
  test('a note named like its space is a note of its own: renamed alone, and kept when it is the last (lxorb/orden-issues#2552)', async () => {
    await fresh({ '/s/s.md': 'Home\n', '/s/Plan.md': 'Words\n' })
    expect(await workspace.retitle('/s/s.md', 'Overview')).toBeNull()
    await settled()
    expect(files()).toEqual(['/s/Overview.md', '/s/Plan.md'])
    await workspace.renameRow('/s/Overview.md', 's.md')
    await workspace.remove('/s/Plan.md', false)
    await settled()
    expect(files()).toEqual(['/s/s.md'])
  })
})
describe('every new note starts without its name written into the text', () => {
  test('a new note and a unique note', async () => {
    await fresh({ '/s/Links.md': '[[Far away]]\n' })
    workspace.panel = null
    await workspace.createNote('/s')
    await workspace.createUniqueNote('/s')
    await settled()
    const made = files().filter((one) => one !== '/s/Links.md')
    expect(made).toHaveLength(2)
    for (const path of made) expect(disk.files.get(path)).toBe('')
    const unique = made.find((one) => /\/\d{12}\.md$/.test(one))
    expect(workspace.titling).toBe(unique)
    expect(workspace.undone.stack.filter((one) => one.kind === 'create')).toHaveLength(2)
  })
  test('a note from words drops a first heading that is exactly its name, and keeps any other', async () => {
    await fresh({})
    const one = await workspace.noteFrom('# Groceries\n\nMilk\n', '/s')
    const two = await workspace.noteFrom('# What? Now\n\nWords\n', '/s')
    const four = await workspace.noteFrom('# a/b\n\nWords\n', '/s')
    const three = await workspace.noteFrom('---\ntags: [a]\n---\n# Trip\n\nGo\n', '/s')
    await settled()
    expect(one && disk.files.get(one)).toBe('Milk\n')
    expect(two && disk.files.get(two)).toBe('Words\n')
    expect(four && disk.files.get(four)).toBe('# a/b\n\nWords\n')
    expect(three && disk.files.get(three)).toBe('---\ntags: [a]\n---\nGo\n')
  })
  test('the same heading in a second note of that name stays, since its name has a number', async () => {
    await fresh({ '/s/Groceries.md': 'old\n' })
    const path = await workspace.noteFrom('# Groceries\n\nMilk\n', '/s')
    await settled()
    expect(path).toBe('/s/Groceries 2.md')
    expect(path && disk.files.get(path)).toBe('# Groceries\n\nMilk\n')
  })
})
test('a rename that was refused is tried again on the note where it is by then (lxorb/orden-issues#3327)', async () => {
  await fresh({ '/s/Plan.md': 'Words\n' })
  held.add('/s/Plan.md')
  await workspace.renameRow('/s/Plan.md', 'Road.md')
  expect(failed.now?.words).toBe('Not done')
  held.clear()
  await disk.invoke('rename_note', { from: '/s/Plan.md', to: '/s/Goals.md' })
  await workspace.fileMoved('/s/Plan.md', '/s/Goals.md', 'file')
  failed.again()
  await vi.waitFor(() => expect(files()).toEqual(['/s/Road.md']))
})
test.each([
  ['a move', () => workspace.moveMany(['/s/Plan.md'], '/s/Box', false, true), 'Not moved', '/s/Box/Goals.md'],
  ['a duplicate', () => workspace.duplicateMany(['/s/Plan.md'], true), 'Not done', '/s/Goals copy.md'],
] as const)(
  '%s that was refused is tried again on the note where it is by then (lxorb/orden-issues#3327)',
  async (_, act, words, lands) => {
    await fresh({ '/s/Plan.md': 'Words\n', '/s/Box/In.md': 'In\n' })
    held.add('/s/Plan.md')
    await act()
    expect(failed.now?.words).toBe(words)
    held.clear()
    await disk.invoke('rename_note', { from: '/s/Plan.md', to: '/s/Goals.md' })
    await workspace.fileMoved('/s/Plan.md', '/s/Goals.md', 'file')
    failed.again()
    await vi.waitFor(() => expect(files()).toContain(lands))
  },
)
test.each([
  ['a rename', () => workspace.rename('/s/Plan.md', 'Road.md'), ['/s/Box/In.md', '/s/Road.md']],
  ['a move', () => workspace.move('/s/Plan.md', '/s/Box', undefined, true), ['/s/Box/Goals.md', '/s/Box/In.md']],
  ['a deletion', () => workspace.remove('/s/Plan.md', false), ['/s/Box/In.md']],
  ['a deletion of many', () => workspace.removeMany(['/s/Plan.md'], true), ['/s/Box/In.md']],
  ['a deletion by the app', () => workspace.bin('/s/Plan.md', false), ['/s/Box/In.md']],
] as const)(
  '%s is done to the note where sync says it is, once sync leaves it alone (lxorb/orden-issues#3327)',
  async (_, act, left) => {
    await fresh({ '/s/Plan.md': 'Words\n', '/s/Box/In.md': 'In\n' })
    let moves = true
    const holding = vi.spyOn(workspace.fileOps, 'holding').mockImplementation(async (where, run) => {
      if (where() === '/s/Plan.md' && moves) {
        moves = false
        await disk.invoke('rename_note', { from: '/s/Plan.md', to: '/s/Goals.md' })
        await workspace.fileMoved('/s/Plan.md', '/s/Goals.md', 'file')
      }
      const at = where()
      if (at !== null) await run(at)
    })
    await act()
    holding.mockRestore()
    expect([moves, files()]).toEqual([false, left])
  },
)
test('a note goes into the folder it was put in, though sync renames that folder first (lxorb/orden-issues#3327)', async () => {
  await fresh({ '/s/Plan.md': 'Words\n', '/s/Box/In.md': 'In\n' })
  let moves = true
  const holding = vi.spyOn(workspace.fileOps, 'holding').mockImplementation(async (where, run) => {
    if (where() === '/s/Box' && moves) {
      moves = false
      await disk.invoke('rename_note', { from: '/s/Box', to: '/s/Case' })
      await workspace.fileMoved('/s/Box', '/s/Case', 'folder')
    }
    const at = where()
    if (at !== null) await run(at)
  })
  await workspace.move('/s/Plan.md', '/s/Box', undefined, true)
  holding.mockRestore()
  expect(files()).toEqual(['/s/Case/In.md', '/s/Case/Plan.md'])
})
test('undo gives the former name to the note where sync says it is (lxorb/orden-issues#3327)', async () => {
  await fresh({ '/s/Plan.md': 'Words\n' })
  await workspace.rename('/s/Plan.md', 'Road.md')
  let moves = true
  const holding = vi.spyOn(workspace.fileOps, 'holding').mockImplementation(async (where, run) => {
    if (moves) {
      moves = false
      await disk.invoke('rename_note', { from: '/s/Road.md', to: '/s/Goals.md' })
      await workspace.fileMoved('/s/Road.md', '/s/Goals.md', 'file')
      await workspace.undone.moved('/s/Road.md', '/s/Goals.md')
    }
    const at = where()
    if (at !== null) await run(at)
  })
  await workspace.undoFileAction()
  holding.mockRestore()
  expect([moves, files()]).toEqual([false, ['/s/Plan.md']])
})
const comesBack = {
  'a deletion undone': async () => {
    await workspace.remove('/s/Box/In/Plan.md', false)
    return () => workspace.undoFileAction()
  },
  'a deletion the account holds undone': () => {
    disk.files.delete('/s/Box/In/Plan.md')
    workspace.undone.record({ kind: 'delete', path: '/s/Box/In/Plan.md', content: 'Words\n' })
    return Promise.resolve(() => workspace.undoFileAction())
  },
  'a new note made again': async () => {
    workspace.undone.record({ kind: 'create', path: '/s/Box/In/Plan.md' })
    await workspace.undoFileAction()
    return () => workspace.redoFileAction()
  },
}
test.each(
  (Object.keys(comesBack) as (keyof typeof comesBack)[]).flatMap((what) =>
    [true, false].map((told) => [what, told] as const),
  ),
)(
  '%s lands in its folder where sync says that is, the window told of the move before or not: %s (lxorb/orden-issues#3332)',
  async (what, told) => {
    await fresh({ '/s/Box/In/Plan.md': 'Words\n', '/s/Box/In/Other.md': 'Other\n' })
    disk.folders.add('/s/Box')
    const back = await comesBack[what]()
    const holding = vi.spyOn(workspace.fileOps, 'holding').mockImplementation(async (where, run) => {
      const free = nameOf(where() ?? '')
      expect([where(), free === 'Plan.md']).toEqual([`/s/Box/In/${free}`, false])
      await disk.invoke('rename_note', { from: '/s/Box', to: '/s/Case' })
      if (told) {
        await workspace.fileMoved('/s/Box', '/s/Case', 'folder')
        await workspace.undone.moved('/s/Box', '/s/Case')
        expect(where()).toBe(`/s/Case/In/${free}`)
      }
      await run(`/s/Case/In/${free}`)
    })
    await back()
    expect(holding).toHaveBeenCalledOnce()
    holding.mockRestore()
    expect(files()).toEqual(['/s/Case/In/Other.md', '/s/Case/In/Plan.md'])
    expect([...disk.folders].filter((path) => path.startsWith('/s/Box'))).toEqual([])
  },
)
test('a new note made again keeps its name, though sync renames the note that has it by then (lxorb/orden-issues#3332)', async () => {
  await fresh({ '/s/Box/In/Plan.md': 'Words\n' })
  const redo = await comesBack['a new note made again']()
  disk.files.set('/s/Box/In/Plan.md', 'Another\n')
  const holding = vi.spyOn(workspace.fileOps, 'holding').mockImplementation(async (where, run) => {
    const [from, to] = ['/s/Box/In/Plan.md', '/s/Box/In/Goals.md']
    await disk.invoke('rename_note', { from, to })
    await workspace.fileMoved(from, to, 'file')
    await workspace.undone.moved(from, to)
    await run(where() ?? '')
  })
  await redo()
  holding.mockRestore()
  expect(files()).toEqual(['/s/Box/In/Goals.md', '/s/Box/In/Plan.md'])
})
test('an undo whose note is gone by then is told as not done, and stays to be tried again (lxorb/orden-issues#3327)', async () => {
  await fresh({ '/s/Plan.md': 'Words\n' })
  await workspace.rename('/s/Plan.md', 'Road.md')
  const holding = vi.spyOn(workspace.fileOps, 'holding').mockImplementation(() => Promise.resolve())
  await workspace.undoFileAction()
  holding.mockRestore()
  expect([failed.now?.words, workspace.undone.last?.kind, files()]).toEqual(['Not undone', 'rename', ['/s/Road.md']])
})
