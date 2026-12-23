import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
disk.folders.add('/spaces/One').add('/spaces/Two')
disk.files.set('/spaces/One/Trip.md', '# Trip\n')
vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: '' })
vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
test('a launch never comes back on an archived space, though the window was left on it', async () => {
  localStorage.setItem(
    'orden:workspace',
    JSON.stringify({
      version: 2,
      spaces: [
        { id: 'one', name: 'One', root: '/spaces/One' },
        { id: 'two', name: 'Two', root: '/spaces/Two' },
      ],
      activeSpace: 'one',
      panel: null,
      layout: {
        frame: {
          kind: 'pane',
          pane: {
            id: 'p1',
            active: 0,
            linked: false,
            tabs: [
              {
                kind: 'note',
                path: '/spaces/One/Trip.md',
                name: 'Trip.md',
                doc: '',
                dirty: false,
                cursor: 0,
                scroll: 0,
              },
            ],
          },
        },
        focused: 'p1',
        panel: null,
      },
      closed: [],
    }),
  )
  localStorage.setItem('orden:archived-spaces', JSON.stringify(['/spaces/One']))
  const { startup } = await import('../../launch/src/api')
  const turn = startup.turn.bind(startup)
  startup.turn = (stage) => (stage === 'doors' ? new Promise(() => undefined) : turn(stage))
  const { workspace } = await import('./workspace.svelte')
  await workspace.restore()
  expect(workspace.activeSpaceId).toBe('two')
  expect(workspace.openedArchived).toBeNull()
  const here = workspace.tabs.filter((tab) => workspace.panes.at(tab.paneId)).map((tab) => tab.path)
  expect(here).not.toContain('/spaces/One/Trip.md')
  expect(workspace.tabs.map((tab) => tab.path)).toContain('/spaces/One/Trip.md')
})
