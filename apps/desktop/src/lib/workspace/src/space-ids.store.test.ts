import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
disk.folders.add('/spaces/One').add('/spaces/Two')
disk.files.set('/spaces/One/Trip.md', '# Trip\n')
vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: '' })
vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
test('a window saved by an older build takes the ids every window shares, and keeps its tabs and its space', async () => {
  localStorage.setItem(
    'orden:spaces',
    JSON.stringify([
      { id: 'two', name: 'Two', root: '/spaces/Two' },
      { id: 'one', name: 'One', root: '/spaces/One' },
    ]),
  )
  localStorage.setItem(
    'orden:workspace',
    JSON.stringify({
      version: 2,
      spaces: [
        { id: 'mine-one', name: 'One', root: '/spaces/One' },
        { id: 'mine-two', name: 'Two', root: '/spaces/Two' },
      ],
      activeSpace: 'mine-one',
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
                path: null,
                name: 'Draft',
                doc: 'words',
                dirty: true,
                cursor: 0,
                scroll: 0,
                space: 'mine-one',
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
  const { startup } = await import('../../launch/src/api')
  const turn = startup.turn.bind(startup)
  startup.turn = (stage) => (stage === 'doors' ? new Promise(() => undefined) : turn(stage))
  const { workspace } = await import('./workspace.svelte')
  await workspace.restore()
  expect(workspace.spaces.map((one) => one.id)).toEqual(['two', 'one'])
  expect(workspace.activeSpaceId).toBe('one')
  expect(workspace.tabs.map((one) => [one.name, one.note.home])).toEqual([['Draft', 'one']])
})
