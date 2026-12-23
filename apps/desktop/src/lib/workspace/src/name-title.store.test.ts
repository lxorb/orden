import { describe, expect, test, vi } from 'vitest'

const disk = vi.hoisted(() => ({ current: null as import('../../../../test/disk').Disk | null }))
const held = new Set<string>()
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: async (command: string, args?: Record<string, unknown>) => {
    if (command === 'rename_note' && held.has(String(args?.from))) throw new Error('used by another program')
    if (command !== 'scan_links') return disk.current!.invoke(command, args)
    const { scanNote } = await import('@orden/scan/note')
    const notes = [...disk.current!.files].filter(([path]) => path.startsWith('/s/') && path.endsWith('.md'))
    return { notes: notes.map(([path, text]) => scanNote(path.slice('/s/'.length), text)), files: [] }
  },
}))
const { Disk, memoryStorage } = await import('../../../../test/disk')
const d = new Disk()
disk.current = d
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./workspace.svelte')
await (await (await import('./api')).acrossStarting()).startAcross()
const { startup } = await import('../../launch/src/api')
void startup.shown()
const { busy } = await import('../../ui-kit/src/api')
const said = vi.spyOn(busy, 'failed').mockImplementation(() => undefined)
async function fresh(files: Record<string, string>) {
  await workspace.writesSettled()
  d.reset()
  d.folders.add('/s')
  for (const [path, words] of Object.entries(files)) {
    d.files.set(path, words)
    const folder = path.slice(0, path.lastIndexOf('/'))
    if (folder !== '/s') d.folders.add(folder)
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
const at = (note: Note, head: number, typed = false, focused = true) => note.live.moved({ head, focused, typed })
function typed(note: Note, text: string, head = 3) {
  note.live.replace(text)
  at(note, head, true)
}
const files = () => [...d.files.keys()].sort()
const settled = async () => {
  await vi.waitFor(() => expect(workspace.writing).toBe(false))
  await workspace.writesSettled()
}
const { faultSaid } = await import('../../platform/src/api')
const { notices, titleOf } = await import('./api')
const { failed, gateNote } = await notices()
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
    expect([files(), d.files.get('/s/Road.md')]).toEqual([['/s/Road.md'], '# Plan\n\nWords\n'])
    await workspace.undoFileAction()
    await settled()
    expect([files(), d.files.get('/s/Plan.md')]).toEqual([['/s/Plan.md'], '# Plan\n\nWords\n'])
    await workspace.redoFileAction()
    await settled()
    expect([files(), d.files.get('/s/Road.md')]).toEqual([['/s/Road.md'], '# Plan\n\nWords\n'])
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
    expect(d.files.get('/s/Road trip.md')).toBe('Words\n')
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
    expect(Object.fromEntries(d.files)).toEqual(was)
    expect(failed.now?.words).toBe('Not done')
    held.clear()
    failed.again()
    await vi.waitFor(() => expect(files()).toEqual(['/s/Links.md', '/s/Tour/Day.md', '/s/Tour/Tour.md']))
    await workspace.undone.turn(() => Promise.resolve())
    await settled()
    expect(d.files.get('/s/Links.md')).toBe('[[Tour]] [[Tour/Day]]\n')
    await workspace.undoFileAction()
    await settled()
    expect(Object.fromEntries(d.files)).toEqual(was)
    await workspace.renameRow('/s/Trip/Trip.md', 'Day')
    expect(Object.fromEntries(d.files)).toEqual(was)
    expect(gateNote.said).toBe(faultSaid('taken'))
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
    for (const path of made) expect(d.files.get(path)).toBe('')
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
    expect(one && d.files.get(one)).toBe('Milk\n')
    expect(two && d.files.get(two)).toBe('Words\n')
    expect(four && d.files.get(four)).toBe('# a/b\n\nWords\n')
    expect(three && d.files.get(three)).toBe('---\ntags: [a]\n---\nGo\n')
  })
  test('the same heading in a second note of that name stays, since its name has a number', async () => {
    await fresh({ '/s/Groceries.md': 'old\n' })
    const path = await workspace.noteFrom('# Groceries\n\nMilk\n', '/s')
    await settled()
    expect(path).toBe('/s/Groceries 2.md')
    expect(path && d.files.get(path)).toBe('# Groceries\n\nMilk\n')
  })
})
