import '../../sync-ports'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Disk } from './api'

const here = vi.hoisted((): { files: Set<string>; disk: unknown } => ({ files: new Set<string>(), disk: null }))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  onDisk: (path: string) => Promise.resolve(here.files.has(path) ? 'there' : 'gone'),
}))
vi.mock('./store', async (original) => ({
  ...(await original<object>()),
  openSyncStore: async (id: string) => new (await import('./api')).MemoryStore(id).open(),
  forgetSyncStore: () => Promise.resolve(),
}))
vi.mock('./app-world', async () => {
  const { testWorld } = await import('../test/test-world')
  return { appWorld: () => testWorld(here.disk as Disk) }
})
const { memoryStorage } = await import('../../../../test/disk')
vi.stubGlobal('localStorage', memoryStorage())
const { MemoryDisk, runner } = await import('./api')
const { account } = await import('../../accounts/src/api')
const { workspace } = await import('../../workspace/src/api')
const { NoteDoc } = await import('../../documents/src/api')
const { writeBy } = await import('../../file-writes/src/api')
async function engineHearing() {
  const disk = new MemoryDisk()
  here.disk = disk
  const page = { addEventListener: () => undefined, removeEventListener: () => undefined }
  vi.stubGlobal('window', page)
  vi.stubGlobal('document', { ...page, hidden: false, visibilityState: 'visible' })
  Object.assign(account, { user: { id: 'u1' } })
  await runner.start()
  const engine = runner.engine
  if (!engine) throw new Error('the window did not take the engine')
  engine.core.addSpace('s1', '/s', 'owner')
  await engine.core.commit()
  const told: string[] = []
  vi.spyOn(engine, 'created').mockImplementation((path, folder, text) => {
    told.push(`created ${path} ${String(folder)} ${String(text)}`)
    return Promise.resolve('id')
  })
  vi.spyOn(engine, 'foreign').mockImplementation((path) => Promise.resolve(void told.push(`foreign ${path}`)))
  const came: string[] = []
  vi.spyOn(workspace, 'fileCame').mockImplementation((path, kind) => Promise.resolve(void came.push(`${kind} ${path}`)))
  return { told, came, disk }
}
const written = (path: string, content: string | null) =>
  writeBy(path, content, () => Promise.resolve(void here.files.add(path)))
afterEach(async () => {
  await runner.stop()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.stubGlobal('localStorage', (await import('../../../../test/disk')).memoryStorage())
  Object.assign(account, { user: null })
  here.files.clear()
})
describe('every file the app writes in a space (#2301)', () => {
  test('reaches the engine: a new file through the workspace as made, and words no editor here shares as changed', async () => {
    const { told, came } = await engineHearing()
    await written('/s/assets/minutes.pdf', null)
    expect(came).toEqual(['file /s/assets/minutes.pdf'])
    here.files.add('/s/Plan.md')
    await written('/s/Plan.md', 'words')
    await runner.follow({ op: 'created', kind: 'file', path: '/s/assets/minutes.pdf', root: '/s' })
    await vi.waitFor(() =>
      expect(told).toEqual(['foreign /s/Plan.md', 'created /s/assets/minutes.pdf false undefined']),
    )
  })
  test('a note made that does not read is made without words, not with words it does not have', async () => {
    const { told, disk } = await engineHearing()
    const look = vi.spyOn(disk, 'look').mockResolvedValue({ kind: 'unread' } as never)
    await runner.follow({ op: 'created', kind: 'file', path: '/s/Latin.md', root: '/s' })
    look.mockRestore()
    await disk.typed('/s/Latin.md', '# Latin\n')
    await runner.follow({ op: 'created', kind: 'file', path: '/s/Latin.md', root: '/s' })
    await vi.waitFor(() =>
      expect(told).toEqual(['created /s/Latin.md false undefined', 'created /s/Latin.md false # Latin\n']),
    )
  })
  test('a note typed on in while its first save is told is made with the words of its file', async () => {
    const { told, disk } = await engineHearing()
    await disk.typed('/s/New.md', 'saved')
    const note = new NoteDoc(
      { kind: 'note', path: '/s/New.md', name: 'New.md', text: 'saved and more', dirty: true },
      () => undefined,
    )
    vi.spyOn(workspace, 'documents', 'get').mockReturnValue([note])
    await runner.follow({ op: 'created', kind: 'file', path: '/s/New.md', root: '/s', key: note.key })
    expect(told).toEqual(['created /s/New.md false saved'])
  })
  test('a file rewritten by its bytes reaches the engine as changed, to be read again and sent (#2301)', async () => {
    const { told } = await engineHearing()
    here.files.add('/s/assets/minutes.pdf')
    await written('/s/assets/minutes.pdf', null)
    expect(told).toEqual(['foreign /s/assets/minutes.pdf'])
  })
  test('a note written outside the open editor reaches the engine as changed, one outside every space is let be (#2620)', async () => {
    const { told } = await engineHearing()
    for (const path of ['/s/Tasks.md', '/settings/snippets.json']) {
      here.files.add(path)
      await written(path, null)
    }
    expect(told).toEqual(['foreign /s/Tasks.md'])
  })
})
