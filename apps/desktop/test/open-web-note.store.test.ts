import '../src/lib/sync-ports'
import { providePort } from '@orden/contracts'
import { changeOf } from '@orden/scan/search/replace'
import { writeShortcut } from '@orden/scan/shortcut'
import { beforeEach, expect, test, vi } from 'vitest'
import { withLook } from './look'
const { Disk, memoryStorage } = await import('./disk')
const disk = new Disk()
const ROOT = '/space'
const LINK = `${ROOT}/Site.url`
let rows: { label: string; run: () => void }[] = []
vi.mock('../src/lib/ui-kit/src/api', async (original) => ({
  ...(await original<typeof import('../src/lib/ui-kit/src/api')>()),
  menu: { replace: (made: typeof rows) => (rows = made) },
}))
vi.mock('../src/lib/sharing/src/api', async (original) => ({
  ...(await original<typeof import('../src/lib/sharing/src/api')>()),
  canWriteAt: () => true,
}))
providePort('backend.web', {
  invoke: withLook(async <T>(command: string, args?: Record<string, unknown>) =>
    command === 'path_exists'
      ? ((disk.spelled(String(args?.path)) !== null) as T)
      : (disk.invoke(command, args) as Promise<T>),
  ),
})
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
await import('../src/lib/features')
const { NoteDoc, Tab } = await import('../src/lib/documents/src/api')
const { showWebData } = await (await import('../src/lib/web-tab/src/api')).webDataSheet()
const onDisk = () => disk.files.get(LINK) ?? ''
const inTab = () => workspace.documents.find((one) => one.path === LINK)?.text
beforeEach(async () => {
  await workspace.writesSettled()
  disk.reset()
  disk.folders.add(ROOT)
  disk.files.set(LINK, writeShortcut('https://example.com/', 'Here', new Date(2026, 0)))
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: ROOT }])
  workspace.activeSpaceId = 's'
  workspace.undone.stack = []
  await workspace.loadTree()
  const web = { kind: 'web', path: LINK, name: 'Site.url', text: onDisk(), dirty: false } as const
  const note = new NoteDoc(web, () => undefined)
  workspace.tabs = [new Tab(note, workspace.panes.focusedId)]
})
test('a website in its tab has no words to edit, so a change to its file goes to the file', () => {
  expect(inTab()).toContain('example.com')
  expect(workspace.documentAt(LINK)).toBeNull()
  expect(workspace.isOpen(LINK)).toBe(true)
})
test('its own web data chosen in the menu is written, and its tab says so', async () => {
  await showWebData(LINK)
  rows.find((one) => one.label === 'Separate')!.run()
  await vi.waitFor(() => expect(onDisk()).toContain('Orden-Data'))
  await vi.waitFor(() => expect(inTab()).toBe(onDisk().replaceAll('\r', '')))
})
test('its icon is written and taken back, and its tab says so', async () => {
  const [before, at] = [(await workspace.noteText(LINK)) ?? '', onDisk().length]
  const icon = { from: at, to: at, insert: 'Orden-Chosen-Icon=star\r\n' }
  await workspace.replaceInNotes([changeOf(LINK, before, [icon])], { anyFile: true })
  expect(onDisk()).toContain('star')
  await vi.waitFor(() => expect(inTab()).toContain('star'))
  await workspace.undoFileAction()
  expect(onDisk()).not.toContain('star')
  await vi.waitFor(() => expect(inTab()).not.toContain('star'))
})
