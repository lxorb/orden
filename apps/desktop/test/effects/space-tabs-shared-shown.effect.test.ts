import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { endLife, firstStart } from '../window-lives'

vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
vi.stubGlobal('requestIdleCallback', (run: () => void) => setTimeout(run, 0))
const disk = vi.hoisted(() => ({ current: null as import('../disk').Disk | null }))
const SPACES = [
  { name: 'Work', path: '/spaces/Work' },
  { name: 'Home', path: '/spaces/Home' },
]
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: false,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (command === 'list_spaces') return Promise.resolve(SPACES)
    if (!disk.current) throw new Error('no disk')
    return disk.current.invoke(command, args)
  },
}))
const PLAN = '/spaces/Work/Plan.md'
const FOOD = '/spaces/Home/Food.md'
async function run() {
  const { workspace } = await import('../../src/lib/workspace/src/api')
  const onScreen = () => workspace.panes.all.flatMap((one) => workspace.tabsIn(one.id).map((tab) => tab.name))
  return { workspace, onScreen }
}
test('the shared set on screen becomes the space on screen’s own', async () => {
  const { Disk } = await import('../disk')
  disk.current = new Disk()
  disk.current.files.set(PLAN, '# Plan\n')
  disk.current.files.set(FOOD, '# Food\n')
  localStorage.clear()
  {
    const { workspace } = await run()
    await firstStart(workspace)
    workspace.changeSpaces(() => [
      { id: 'work', name: 'Work', root: '/spaces/Work' },
      { id: 'home', name: 'Home', root: '/spaces/Home' },
    ])
    workspace.activeSpaceId = 'work'
    await workspace.loadTree()
    await workspace.openEntry(PLAN)
    await workspace.showSpace('home')
    await workspace.openEntry(FOOD)
    workspace.persist()
    await endLife(workspace)
  }
  const session = JSON.parse(localStorage.getItem('orden:workspace') ?? '{}') as {
    sets: { on: string }
  }
  session.sets.on = 'global'
  localStorage.setItem('orden:workspace', JSON.stringify(session))
  localStorage.setItem('orden:space-tabs', JSON.stringify({ work: 'space' }))
  await vi.dynamicImportSettled()
  vi.resetModules()
  const { workspace, onScreen } = await run()
  await workspace.restore()
  flushSync()
  expect(workspace.activeSpaceId).toBe('home')
  expect(onScreen()).toEqual(['Food.md'])
  const { tabSets } = await import('../../src/lib/workspace/src/spaces')
  await vi.waitFor(() => expect(tabSets.fetched).toBe(true), { timeout: 15_000 })
  await vi.waitFor(() => expect(workspace.tabs.map((tab) => tab.name)).toContain('Plan.md'), {
    timeout: 15_000,
  })
  await workspace.showSpace('work')
  expect(onScreen()).toEqual(['Plan.md'])
  await workspace.showSpace('home')
  expect(onScreen()).toEqual(['Food.md'])
})
