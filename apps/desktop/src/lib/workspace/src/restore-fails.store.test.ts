import { describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { appStarts } from '../../../../test/app-lives'

vi.mock('../../platform/src/tauri', () => machine())
disk.folders.add('/spaces/One')
disk.files.set('/spaces/One/a.md', 'a\n')
vi.stubGlobal('navigator', { userAgent: '' })
vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
vi.stubGlobal('requestIdleCallback', (run: () => void) => setTimeout(run, 0))
const SESSION = {
  version: 2,
  spaces: [{ id: 'one', name: 'One', root: '/spaces/One' }],
  activeSpace: 'one',
  panel: null,
  layout: {
    focused: 'p1',
    frame: {
      kind: 'pane',
      pane: {
        id: 'p1',
        tabs: [{ kind: 'note', path: '/spaces/One/a.md', name: 'a.md', doc: '', dirty: false }],
        active: 0,
      },
    },
  },
}
async function launch(session: object | null, failing: 'loadSpaces' | 'loadTree') {
  localStorage.clear()
  if (session) localStorage.setItem('orden:workspace', JSON.stringify(session))
  const { workspace } = await appStarts()
  const { startup } = await import('../../launch/src/api')
  vi.spyOn(workspace, failing).mockRejectedValue(new Error('the disk went'))
  await expect(workspace.restore()).rejects.toThrow('the disk went')
  let doors = false
  void startup.turn('doors').then(() => (doors = true))
  await vi.waitFor(() => expect(doors).toBe(true), { timeout: 3000 })
  expect(workspace.restored).toBe(true)
}
describe('a launch whose restore throws before the first paint', () => {
  test.each([
    ['loadSpaces', 'a kept session', SESSION],
    ['loadTree', 'a kept session', SESSION],
    ['loadSpaces', 'no session', null],
    ['loadTree', 'no session', null],
  ] as const)('where %s fails with %s still lets every later stage take its turn', (failing, _, session) =>
    launch(session, failing),
  )
})
test('a launch without the part that keeps unwritten words shows its tabs, and leaves the session as it was', async () => {
  const kept = JSON.stringify(SESSION)
  localStorage.setItem('orden:workspace', kept)
  vi.doMock('../../session/src/api', () => ({
    loadWritten: () => Promise.reject(new Error('not there')),
  }))
  const { workspace } = await appStarts()
  await workspace.restore()
  expect(workspace.tabs.map((tab) => tab.path)).toEqual(['/spaces/One/a.md'])
  workspace.persist()
  expect(localStorage.getItem('orden:workspace')).toBe(kept)
})
