import { beforeEach, expect, test, vi } from 'vitest'
import type { NoteJump } from '@orden/editor'

const held = vi.hoisted(() => {
  ;(globalThis as { window?: unknown }).window = {
    __TAURI_INTERNALS__: {},
    __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'linux' },
  }
  return { disk: null as import('../../../../test/disk').Disk | null }
})
vi.mock('../../crate/src/api', async (original) => ({
  ...(await original<typeof import('../../crate/src/api')>()),
  invoke: (command: string, args?: Record<string, unknown>) => held.disk!.invoke(command, args),
}))
const THEIRS = '/notes/Theirs'
vi.mock('../../sharing/src/api', async (original) => {
  const real = await original<typeof import('../../sharing/src/api')>()
  return {
    ...real,
    canWriteAt: (path: string) => path !== THEIRS && !path.startsWith(`${THEIRS}/`) && real.canWriteAt(path),
  }
})
vi.mock('../../gates/src/api', async (original) => ({
  ...(await original<typeof import('../../gates/src/api')>()),
  basesOn: () => true,
}))
const { Disk, memoryStorage } = await import('../../../../test/disk')
const disk = new Disk()
held.disk = disk
vi.stubGlobal('localStorage', memoryStorage())
const { notices, SHARED_TO_READ, workspace } = await import('./api')
let why: 'read' | 'unguarded' = 'read'
const { providePort } = await import('@orden/contracts')
providePort('writes.gate', {
  refuses: (path) => (path === THEIRS || path.startsWith(`${THEIRS}/`) ? why : null),
  holdsSpaceAt: (path) => path === THEIRS || path === '/notes/Mine',
})
const { gateNote: told } = await notices()
providePort('shell.notice', { say: (words) => told.show(words) })
const { startup } = await import('../../launch/src/api')
void startup.shown()
const NOTE = `${THEIRS}/a.md`
const writes: Record<string, () => Promise<unknown>> = {
  'a new note': () => workspace.createNote(THEIRS, 'New'),
  'a note from words': () => workspace.noteFrom('Some words', THEIRS),
  'a new canvas': () => workspace.createCanvas(THEIRS, 'New'),
  'new pages': () => workspace.createPages(THEIRS, 'New'),
  'a new website': () => workspace.createWebsite(THEIRS, 'New'),
  'a new database': async () => (await import('../../views/src/api')).createDatabase(THEIRS, 'New'),
  'a note made inside a folder': () => workspace.createInside(`${THEIRS}/F`),
  'a note with a unique name': () => workspace.createUniqueNote(THEIRS),
  'a note a link names that is not there yet': () =>
    workspace.followLink({ target: 'Not yet', kind: 'wikilink' } as NoteJump, 'plain', NOTE),
  'a rename': () => workspace.rename(NOTE, 'b.md'),
  'a move out': () => workspace.move(NOTE, '/notes/Mine', undefined, true),
  'a removal': () => workspace.remove(NOTE, false),
  'a removal of many': () => workspace.removeMany([NOTE], true),
  'a duplicate': () => workspace.duplicateMany([NOTE]),
  'a version put back': async () => {
    await workspace.open(NOTE)
    await workspace.restoreVersion('Before')
  },
  'a draft kept there': async () => {
    workspace.openBlank('Draft', 'Draft words')
    const tab = workspace.active
    if (tab) await workspace.save(tab, THEIRS)
  },
}
beforeEach(async () => {
  disk.reset()
  disk.folders.add('/notes/Mine')
  disk.folders.add(THEIRS)
  disk.folders.add(`${THEIRS}/F`)
  disk.files.set(NOTE, 'Words')
  workspace.tabs = []
  workspace.spaces = [
    { id: 'mine', name: 'Mine', root: '/notes/Mine' },
    { id: 'theirs', name: 'Theirs', root: THEIRS },
  ]
  workspace.activeSpaceId = 'theirs'
  why = 'read'
  await workspace.loadTree()
  ;(await notices()).gateNote.dismiss()
})
test('every change asked of a folder that may only be read writes nothing there and tells the person', async () => {
  const { gateNote } = await notices()
  const there = () => [...disk.files.keys(), ...disk.folders].filter((one) => one.startsWith(THEIRS)).sort()
  const before = there()
  const told: Record<string, string | null> = {}
  for (const [name, write] of Object.entries(writes)) {
    gateNote.dismiss()
    await write()
    told[name] = gateNote.said
  }
  expect(told).toEqual(Object.fromEntries(Object.keys(writes).map((name) => [name, SHARED_TO_READ])))
  expect(there()).toEqual(before)
  expect(disk.files.get(NOTE)).toBe('Words')
})
test('a draft a phone keeps on its own as another tab comes in front says nothing where it may not be kept', async () => {
  const { gateNote } = await notices()
  const { viewport } = await import('../../ui-kit/src/api')
  const touch = vi.spyOn(viewport, 'touch', 'get').mockReturnValue(true)
  try {
    workspace.openBlank('Draft', 'Draft words')
    gateNote.dismiss()
    const saving = vi.spyOn(workspace, 'save')
    await workspace.open(NOTE)
    await vi.waitFor(() => expect(saving).toHaveBeenCalled())
    await Promise.all(saving.mock.results.map((one) => one.value as Promise<string | null>))
    expect(gateNote.said).toBeNull()
    expect([...disk.files.keys()].filter((one) => one.startsWith(`${THEIRS}/`))).toEqual([NOTE])
  } finally {
    touch.mockRestore()
  }
})
test('a space whose role is not known is told as shared to read, by the check before a write and by the gate alike', async () => {
  const { gateNote } = await notices()
  why = 'unguarded'
  const told: string[] = []
  for (const write of [() => workspace.noteFrom('Some words', THEIRS), () => workspace.createNote(THEIRS, 'New')]) {
    gateNote.dismiss()
    await write()
    told.push(gateNote.said ?? '')
  }
  expect(told).toEqual([SHARED_TO_READ, SHARED_TO_READ])
  expect([...disk.files.keys()].filter((one) => one.startsWith(`${THEIRS}/`))).toEqual([NOTE])
})
