import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

const landing = { now: (): unknown => undefined }
const power: { fails: string | null } = { fails: null }
vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: (command: string, args?: Record<string, unknown>) => {
      if (command === 'copy_path') {
        landing.now()
        if (String(args?.from) === power.fails) return Promise.reject(new Error('no space left on device'))
        if (disk.files.has(String(args?.to))) return Promise.reject(new Error('something already lives there'))
        disk.files.set(String(args?.to), disk.files.get(String(args?.from)) ?? '')
      }
      return disk.invoke(command, args)
    },
  }),
)
const PLAN = '![](../assets/a.png)\n'
async function start() {
  vi.resetModules()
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
