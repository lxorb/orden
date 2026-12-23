import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

const landing = { now: (): unknown => undefined }
vi.mock('../../platform/src/tauri', (original) =>
  machine(original, {
    invoke: (command: string, args?: Record<string, unknown>) => {
      if (command === 'copy_path') {
        landing.now()
        if (disk.files.has(String(args?.to))) return Promise.reject(new Error('something already lives there'))
        disk.files.set(String(args?.to), disk.files.get(String(args?.from)) ?? '')
      }
      return disk.invoke(command, args)
    },
  }),
)
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./workspace.svelte')
const { startup } = await import('../../launch/src/api')
void startup.shown()
const PLAN = '![](../assets/a.png)\n'
test('a note moved to another space takes the pictures it shows along, and one undo puts its words back', async () => {
  disk.folders.add('/s').add('/s/Work').add('/s/assets').add('/t')
  disk.files.set('/s/Work/Plan.md', PLAN)
  disk.files.set('/s/assets/a.png', 'PNG')
  workspace.changeSpaces(() => [
    { id: 'S', name: 's', root: '/s' },
    { id: 'T', name: 't', root: '/t' },
  ])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  const { links } = await import('../../link-index/src/api')
  await vi.waitFor(() =>
    expect(links.reachedOf('/s/Work/Plan.md', { kind: 'markdown', target: '../assets/a.png' } as never)).not.toBeNull(),
  )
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
