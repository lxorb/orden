import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { disk, machine } from '../machine'
import { endLife, firstStart } from '../window-lives'

vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
vi.stubGlobal('requestIdleCallback', (run: () => void) => setTimeout(run, 0))
vi.mock('../../src/lib/platform/src/tauri', (original) => machine(original, { isDesktop: false }))
const PLAN = '/spaces/Work/Plan.md'
const FOOD = '/spaces/Home/Food.md'
async function run() {
  const { workspace } = await import('../../src/lib/workspace/src/api')
  const onScreen = () => workspace.panes.all.flatMap((one) => workspace.tabsIn(one.id).map((tab) => tab.name))
  return { workspace, onScreen }
}
test('the set every Global space shared becomes the first such space’s own', async () => {
  disk.files.set(PLAN, '# Plan\n')
  disk.files.set(FOOD, '# Food\n')
  localStorage.clear()
  {
    const { workspace } = await run()
    await firstStart(workspace)
    workspace.changeSpaces(() => [
      { id: 'work', name: 'Work', root: '/spaces/Work' },
      { id: 'home', name: 'Home', root: '/spaces/Home' },
    ])
    workspace.activeSpaceId = 'home'
    await workspace.loadTree()
    await workspace.openEntry(FOOD)
    await workspace.showSpace('work')
    await workspace.openEntry(PLAN)
    workspace.persist()
    await endLife(workspace)
  }
  const session = JSON.parse(localStorage.getItem('orden:workspace') ?? '{}') as {
    sets: { on: string; aside: Record<string, unknown> }
  }
  session.sets.aside = { global: session.sets.aside.home }
  localStorage.setItem('orden:workspace', JSON.stringify(session))
  localStorage.setItem('orden:space-tabs', JSON.stringify({ work: 'space' }))
  await vi.dynamicImportSettled()
  vi.resetModules()
  const { workspace, onScreen } = await run()
  await workspace.restore()
  flushSync()
  expect(onScreen()).toEqual(['Plan.md'])
  const { tabSets } = await import('../../src/lib/workspace/src/spaces')
  await vi.waitFor(() => expect(tabSets.fetched).toBe(true), { timeout: 15_000 })
  await vi.waitFor(() => expect(workspace.tabs.map((tab) => tab.name)).toContain('Food.md'), {
    timeout: 15_000,
  })
  await workspace.showSpace('home')
  expect(onScreen()).toEqual(['Food.md'])
  expect(localStorage.getItem('orden:space-tabs')).toBeNull()
})
