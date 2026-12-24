import { beforeEach, expect, test, vi } from 'vitest'
import { fakeLocks } from '../../../../test/fake-locks'
import { disk, machine } from '../../../../test/machine'

const landing = { now: (): unknown => undefined }
const power = { fails: null as string | null, cut: null as string | null, rehomed: [] as unknown[] }
beforeEach(() => Object.assign(power, { fails: null, cut: null, rehomed: [] }))
vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: (command: string, args?: Record<string, unknown>) => {
      if (command === 'copy_path') {
        landing.now()
        if (String(args?.from) === power.fails) return Promise.reject(new Error('no space left on device'))
      }
      if (String(args?.path).startsWith('/former')) return Promise.reject(new Error('is outside the notes folder'))
      if (command === power.cut) return new Promise(() => undefined)
      if (command === power.fails) return Promise.reject(new Error('no space left on device'))
      if (command === 'rehome_snapshots') return Promise.resolve(power.rehomed.push(args))
      return disk.invoke(command, args)
    },
  }),
)
const PLAN = '![](../assets/a.png)\n'
async function start() {
  vi.resetModules()
  vi.stubGlobal('navigator', { userAgent: '', locks: fakeLocks() })
  const { workspace } = await import('./workspace.svelte')
  const { startup } = await import('../../launch/src/api')
  void startup.shown()
  workspace.changeSpaces(() => [
    { id: 'S', name: 's', root: '/s' },
    { id: 'T', name: 't', root: '/t' },
  ])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  return workspace
}
async function linksRead(note: string, target: string) {
  const { links } = await import('../../link-index/src/api')
  await vi.waitFor(() => expect(links.reachedOf(note, { kind: 'markdown', target } as never)).not.toBeNull())
}
test('a note moved to another space takes the pictures it shows along, and one undo puts its words back', async () => {
  disk.folders.add('/s').add('/s/Work').add('/s/assets').add('/t')
  disk.files.set('/s/Work/Plan.md', PLAN)
  disk.files.set('/s/assets/a.png', 'PNG')
  const workspace = await start()
  await linksRead('/s/Work/Plan.md', '../assets/a.png')
  await workspace.move('/s/Work/Plan.md', '/t')
  expect(disk.files.get('/t/assets/a.png')).toBe('PNG')
  expect(disk.files.get('/s/assets/a.png')).toBe('PNG')
  expect(disk.files.get('/t/Plan.md')).toBe('![](assets/a.png)\n')
  await workspace.undoFileAction()
  expect(disk.files.get('/s/Work/Plan.md')).toBe(PLAN)
  expect(disk.files.has('/t/Plan.md')).toBe(false)
  disk.files.delete('/t/assets/a.png')
  landing.now = () => disk.files.set('/t/assets/a.png', 'THEIRS')
  await workspace.move('/s/Work/Plan.md', '/t')
  expect(disk.files.get('/t/assets/a.png')).toBe('THEIRS')
  expect(disk.files.get('/s/assets/a.png')).toBe('PNG')
  expect(disk.files.get('/t/Plan.md')).toBe('![](assets/a.png)\n')
})
test('a note whose picture cannot come along stays where it is, and nothing of it is left in the other space', async () => {
  disk.folders.add('/s').add('/s/Work').add('/s/assets').add('/t')
  disk.files.set('/s/Work/Two.md', '![](../assets/b.png) ![](../assets/c.png)\n')
  disk.files.set('/s/assets/b.png', 'PNG').set('/s/assets/c.png', 'PNG')
  const workspace = await start()
  await linksRead('/s/Work/Two.md', '../assets/c.png')
  power.fails = '/s/assets/c.png'
  await expect(workspace.move('/s/Work/Two.md', '/t')).rejects.toThrow('no space left')
  power.fails = null
  expect(disk.files.get('/s/Work/Two.md')).toBe('![](../assets/b.png) ![](../assets/c.png)\n')
  expect([...disk.files.keys()].filter((path) => path.startsWith('/t/') && /[bc]\.png|Two/.test(path))).toEqual([])
})
test('a move the power went out on, or whose versions were refused, is finished by the next start', async () => {
  disk.folders.add('/s').add('/s/Work').add('/s/assets').add('/t')
  disk.files.set('/s/Work/Three.md', '![](../assets/b.png)\n').set('/s/assets/b.png', 'PNG')
  const before = await start()
  await linksRead('/s/Work/Three.md', '../assets/b.png')
  power.cut = 'rename_note'
  disk.files.set('/t/Three.md', '![](../assets/b.png)\n')
  void before.move('/s/Work/Three.md', '/t')
  await vi.waitFor(() => expect(localStorage.getItem('orden:moving')).toContain('Three'))
  disk.files.delete('/s/Work/Three.md')
  power.cut = null
  power.fails = 'rehome_snapshots'
  await (await start()).finishHalves()
  expect(disk.files.get('/t/Three.md')).toBe('![](assets/b.png)\n')
  power.fails = null
  await (await start()).finishHalves()
  expect(power.rehomed).toEqual([{ from: '/s/Work/Three.md', to: '/t/Three.md' }])
  await (await start()).finishHalves()
  expect(power.rehomed).toHaveLength(1)
})
const A = '/s/a.md'
const B = '/s/b.md'
const C = '/s/c.md'
test('versions refused over two moves in a row go to where the note is in the end', async () => {
  disk.folders.add('/s')
  disk.files.set(C, 'words')
  const workspace = await start()
  power.fails = 'rehome_snapshots'
  await workspace.fileMoved(A, B, 'file')
  await workspace.fileMoved(B, C, 'file')
  await workspace.finishHalves()
  power.fails = null
  await workspace.finishHalves()
  expect(power.rehomed).toContainEqual({ from: A, to: C })
})
test('a move that was taken back is owed no more', async () => {
  disk.folders.add('/s')
  disk.files.set(A, 'words')
  const workspace = await start()
  power.fails = 'rehome_snapshots'
  await workspace.fileMoved(A, B, 'file')
  power.fails = null
  await workspace.fileMoved(B, A, 'file')
  await workspace.finishHalves()
  expect(power.rehomed).toEqual([{ from: B, to: A }])
})
test('a window that opens while another renames waits before it judges that move', async () => {
  disk.folders.add('/s')
  disk.files.set(A, 'words')
  const workspace = await start()
  let renamed: () => void = () => undefined
  workspace.fileOps.doneBy(async (_op, run) => {
    await new Promise<void>((done) => (renamed = done))
    await run()
  })
  const moving = workspace.renameOnDisk(A, B, 'file')
  await vi.waitFor(() => expect(localStorage.getItem('orden:moving')).toContain(A))
  const opened = workspace.finishHalves()
  await workspace.loadTree()
  renamed()
  await Promise.all([moving, opened])
  expect(power.rehomed).toEqual([{ from: A, to: B }])
})
test('a rename by another program takes the versions along', async () => {
  disk.folders.add('/s')
  disk.files.set(B, 'words')
  await start()
  const { outsideHearing } = await import('./api')
  await (await outsideHearing()).heardChange({ kind: 'renamed', from: A, path: B, dir: false } as never)
  expect(power.rehomed).toEqual([{ from: A, to: B }])
})
test('a rename begins only once the move it owes is on the disk', async () => {
  disk.folders.add('/s')
  disk.files.set(A, 'words')
  disk.files.delete(B)
  const workspace = await start()
  const table = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new Error('no table')
  })
  await expect(workspace.renameOnDisk(A, B, 'file')).rejects.toThrow('no table')
  table.mockRestore()
  expect([disk.files.has(A), disk.files.has(B)]).toEqual([true, false])
  await workspace.finishHalves()
  expect(power.rehomed).toEqual([])
})
test('the move of a spaces folder is finished by the next start, though the former folder cannot be asked', async () => {
  localStorage.setItem('orden:moving', JSON.stringify([{ from: '/former', to: '/s', kind: 'space' }]))
  await (await start()).finishHalves()
  expect(power.rehomed).toEqual([{ from: '/former', to: '/s' }])
  expect(localStorage.getItem('orden:moving')).toBeNull()
})
