import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
disk.folders.add('/spaces/One').add('/spaces/Two')
vi.stubGlobal('localStorage', memoryStorage())
function fakeLocks(): LockManager {
  return {
    request(name: string, ...rest: unknown[]) {
      const run = rest.at(-1) as (lock: unknown) => unknown
      return Promise.resolve(run({ name }))
    },
  } as unknown as LockManager
}
vi.stubGlobal('navigator', { userAgent: '', locks: fakeLocks() })
vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
const pane = (id: string, tabs: object[]) => ({
  frame: { kind: 'pane', pane: { id, active: 0, linked: false, tabs } },
  focused: id,
  panel: null,
})
const draft = (name: string, doc: string, space?: string) => ({
  kind: 'note',
  path: null,
  name,
  doc,
  dirty: true,
  cursor: 0,
  scroll: 0,
  ...(space ? { space } : {}),
})
const spaces = [
  { id: 'one', name: 'One', root: '/spaces/One' },
  { id: 'two', name: 'Two', root: '/spaces/Two' },
]
const left = JSON.stringify({
  version: 2,
  spaces,
  activeSpace: 'two',
  panel: null,
  layout: pane('q1', [draft('Away', 'WRITTEN IN TWO', 'two'), draft('Nowhere', 'WRITTEN IN NO SPACE')]),
  closed: [],
})
async function start() {
  vi.resetModules()
  const { startup } = await import('../../launch/src/api')
  const turn = startup.turn.bind(startup)
  startup.turn = (stage) => (stage === 'doors' ? new Promise(() => undefined) : turn(stage))
  const { workspace } = await import('./workspace.svelte')
  await workspace.restore()
  await vi.waitFor(() => expect(localStorage.getItem('orden:workspace:1')).toBeNull(), { timeout: 15_000 })
  const { sets } = await import('./sets.svelte')
  const here = workspace.tabs.filter((one) => workspace.panes.at(one.paneId))
  return [here, sets.tabsOf('two')].map((tabs) => tabs.map((one) => one.doc))
}
const apart = [['WRITTEN IN NO SPACE'], ['WRITTEN IN TWO']]
test("a closed window's leftover draft goes to its own space's set, one of no space to the set on screen, and neither comes twice where the window that took them ended before it could say so", async () => {
  localStorage.setItem('orden:spaces', JSON.stringify(spaces))
  localStorage.setItem(
    'orden:workspace',
    JSON.stringify({ version: 2, spaces, activeSpace: 'one', panel: null, layout: pane('p1', []), closed: [] }),
  )
  localStorage.setItem('orden:workspace:1', left)
  expect(await start()).toEqual(apart)
  localStorage.setItem('orden:workspace:1', left)
  expect(await start()).toEqual(apart)
})
test('a changed file another window left comes back though a draft of another name says the same', async () => {
  localStorage.clear()
  disk.files.set('/spaces/One/Plan.md', 'before')
  const plan = { ...draft('Plan', 'TODO'), path: '/spaces/One/Plan.md', base: 'before' }
  const session = (tabs: object[]) =>
    JSON.stringify({ version: 2, spaces, activeSpace: 'one', panel: null, layout: pane('p1', tabs), closed: [] })
  localStorage.setItem('orden:workspace', session([draft('Bar', 'TODO')]))
  localStorage.setItem('orden:workspace:1', session([plan]))
  expect(await start()).toEqual([['TODO', 'TODO'], []])
  localStorage.setItem('orden:workspace:1', session([plan]))
  expect(await start()).toEqual([['TODO', 'TODO'], []])
})
