import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { Disk } from '../../../../test/disk'
import type { Session } from '../../session/src/api'

const disk = new Disk()
Object.assign(window, {
  __TAURI_INTERNALS__: { invoke: (command: string, args?: Record<string, unknown>) => disk.invoke(command, args) },
  __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'linux' },
})
vi.stubGlobal('BroadcastChannel', undefined)
const { acrossStarting, workspace } = await import('./api')
const { loadWritten } = await import('../../session/src/api')
const ROOT = '/spaces/One'
const PATH = `${ROOT}/a.md`

test('words of a closed tab go to their file under the name the last session has for them', async () => {
  const { leftSession } = await loadWritten()
  await (await acrossStarting()).startAcross()
  disk.folders.add(ROOT)
  disk.files.set(PATH, 'base\n')
  const words = { doc: 'base\ntyped\n', base: 'base\n', dirty: true, cursor: 0, scroll: 0 }
  const draft = { kind: 'note', path: PATH, name: 'a.md', share: 'k1', seenIn: 'disk', ...words }
  const spaces = [{ id: 'one', name: 'One', root: ROOT }]
  const layout = { panel: null, focused: 'p1', frame: { kind: 'pane', pane: { id: 'p1', active: 0, tabs: [] } } }
  const last = { version: 2, spaces, activeSpace: 'one', panel: null, layout, closed: [{ draft, paneId: 'p1', at: 0 }] }
  localStorage.setItem('orden:workspace', JSON.stringify(last))
  workspace.persist = () => undefined
  await workspace.restore()
  await vi.waitFor(() => expect(disk.files.get(PATH)).toBe('base\ntyped\n'), { timeout: 5_000 })
  const { session, lost } = await leftSession('orden:workspace')
  expect(lost).toEqual([])
  expect((session as Session).closed?.map((one) => one.draft)).toMatchObject([
    { share: 'k1', doc: 'base\ntyped\n', next: ['base\ntyped\n'] },
  ])
})
