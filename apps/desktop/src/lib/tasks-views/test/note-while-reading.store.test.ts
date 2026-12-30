import { providePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { fakeLocks } from '../../../../test/fake-locks'
import { disk, machine } from '../../../../test/machine'

let read: () => void = () => undefined
const reading = new Promise<void>((go) => (read = go))
vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: async (command: string, args?: Record<string, unknown>) => {
      if (command === 'scan_links') await reading
      return disk.invoke(command, args)
    },
  }),
)
test('a note pressed while the space in front is still being read opens once it was, and is never called missing', async () => {
  vi.stubGlobal('navigator', { userAgent: '', locks: fakeLocks() })
  disk.folders.add('/s')
  disk.files.set('/s/Plan.md', 'plan\n')
  const said: string[] = []
  providePort('shell.notice', { say: (words) => void said.push(words) })
  const { workspace } = await import('../../workspace/src/api')
  const { links } = await import('../../link-index/src/api')
  const { startup } = await import('../../launch/src/api')
  const { openNote } = await import('../src/notes')
  void startup.shown()
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  await vi.waitFor(() => expect(links.rootOf()).toBe('/s'))
  let exported = false
  void links.spaceRead('/s/Plan.md').then(() => (exported = true))
  const pressed = openNote('Plan')
  await new Promise((go) => setTimeout(go, 50))
  expect([said, workspace.active?.path ?? null, exported]).toEqual([[], null, false])
  read()
  await pressed
  expect([said, workspace.active?.path, exported]).toEqual([[], '/s/Plan.md', true])
})
