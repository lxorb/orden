import { flushSync } from 'svelte'
import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../machine'
import type { Layout } from '../../src/lib/session/src/api'
import { appEnds, appStarts, firstStart, nothingKept } from '../window-lives'

vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
vi.stubGlobal('requestIdleCallback', (run: () => void) => setTimeout(run, 0))
vi.mock('../../src/lib/platform/src/tauri', () => machine({ isDesktop: false }))
const PLAN = '/spaces/Work/Plan.md'
const IDEAS = '/spaces/Work/Ideas.md'
const NOTES = '/spaces/Work/Notes.md'
const FOOD = '/spaces/Home/Food.md'
const SPACES = [
  { id: 'work', name: 'Work', root: '/spaces/Work' },
  { id: 'home', name: 'Home', root: '/spaces/Home' },
]
interface Kept {
  sets: { on: string; aside: Record<string, unknown> }
}
async function run() {
  const { workspace } = await appStarts()
  const onScreen = () => workspace.panes.all.flatMap((one) => workspace.tabsIn(one.id).map((tab) => tab.name))
  return { workspace, onScreen }
}
async function firstLife(first: string, ...opened: [space: string, paths: string[]][]) {
  for (const [, paths] of opened) for (const path of paths) disk.files.set(path, '# Words\n')
  const { workspace } = await run()
  await firstStart(workspace)
  workspace.changeSpaces(() => SPACES)
  workspace.activeSpaceId = first
  await workspace.loadTree()
  for (const [space, paths] of opened) {
    if (workspace.activeSpaceId !== space) await workspace.showSpace(space)
    for (const path of paths) await workspace.openEntry(path)
  }
  workspace.persist()
  await appEnds()
  return workspace
}
async function nextLife() {
  const { workspace, onScreen } = await run()
  await workspace.restore()
  flushSync()
  const fetched = async (name: string) => {
    await vi.waitFor(() => expect(workspace.tabs.map((tab) => tab.name)).toContain(name), { timeout: 15_000 })
  }
  const shownIn = async (space: string) => {
    await workspace.showSpace(space)
    return onScreen()
  }
  return { workspace, onScreen, fetched, shownIn }
}
function sharedBefore(change: (session: Kept) => void) {
  const session = JSON.parse(localStorage.getItem('orden:workspace') ?? '{}') as Kept
  change(session)
  localStorage.setItem('orden:workspace', JSON.stringify(session))
  localStorage.setItem('orden:space-tabs', JSON.stringify({ work: 'space' }))
}
beforeEach(() => {
  disk.reset()
  nothingKept()
})
test('each space comes back with its own tabs', async () => {
  const first = await firstLife('home', ['home', [FOOD]], ['work', [PLAN]])
  const { workspace, onScreen, fetched, shownIn } = await nextLife()
  expect(workspace).not.toBe(first)
  expect(workspace.activeSpaceId).toBe('work')
  expect(onScreen()).toEqual(['Plan.md'])
  await fetched('Food.md')
  expect(onScreen()).toEqual(['Plan.md'])
  expect(await shownIn('home')).toEqual(['Food.md'])
  expect(await shownIn('work')).toEqual(['Plan.md'])
})
test('a set comes back on the tab it was left on when one before it has gone', async () => {
  await firstLife('work', ['work', [PLAN, IDEAS, NOTES]], ['home', [FOOD]])
  disk.files.delete(IDEAS)
  const { workspace, fetched, shownIn } = await nextLife()
  await fetched('Notes.md')
  expect(await shownIn('work')).toEqual(['Plan.md', 'Notes.md'])
  expect(workspace.active?.path).toBe(NOTES)
})
test('the shared set on screen becomes the space on screen’s own', async () => {
  await firstLife('work', ['work', [PLAN]], ['home', [FOOD]])
  sharedBefore((session) => (session.sets.on = 'global'))
  const { workspace, onScreen, fetched, shownIn } = await nextLife()
  expect(workspace.activeSpaceId).toBe('home')
  expect(onScreen()).toEqual(['Food.md'])
  await fetched('Plan.md')
  expect(await shownIn('work')).toEqual(['Plan.md'])
  expect(await shownIn('home')).toEqual(['Food.md'])
})
test('the set every Global space shared becomes the first such space’s own', async () => {
  await firstLife('home', ['home', [FOOD]], ['work', [PLAN]])
  sharedBefore((session) => (session.sets.aside = { global: session.sets.aside.home }))
  const { onScreen, fetched, shownIn } = await nextLife()
  expect(onScreen()).toEqual(['Plan.md'])
  await fetched('Food.md')
  expect(await shownIn('home')).toEqual(['Food.md'])
  expect(localStorage.getItem('orden:space-tabs')).toBeNull()
})
test('tabs of the space on screen outlast starts while its drive is not there, and come back with it', async () => {
  await firstLife('home', ['home', [FOOD]], ['work', [PLAN, IDEAS]])
  disk.spaces = ['/spaces/Home']
  for (let start = 0; start < 2; start += 1) {
    const { workspace, onScreen, fetched } = await nextLife()
    expect(workspace.activeSpaceId).toBe('home')
    expect(onScreen()).toEqual(['Food.md'])
    await fetched('Plan.md')
    expect(workspace.closed.stack).toEqual([])
    workspace.persist()
    await appEnds()
  }
  disk.spaces = null
  const { shownIn } = await nextLife()
  expect(await shownIn('work')).toEqual(['Plan.md', 'Ideas.md'])
})
test('a tab made while its space still loads stays there, and a space left meanwhile takes no keyboard', async () => {
  await firstLife('home', ['home', [FOOD]], ['work', [PLAN]])
  const drafted: Record<string, { layout: Layout }> = {}
  sharedBefore(({ sets }) => {
    Object.assign(drafted, sets.aside)
    sets.aside = {}
  })
  const { workspace, fetched, shownIn } = await nextLife()
  workspace.sets.drafted = { home: drafted.home!.layout }
  const takes = vi.spyOn(workspace.sets, 'takes')
  workspace.activeSpaceId = 'home'
  workspace.newTab()
  workspace.activeSpaceId = 'work'
  expect(JSON.stringify(workspace.sets.written()?.aside.home).match(/"share"/g)).toHaveLength(2)
  await fetched('Food.md')
  await workspace.sets.land('home')
  await vi.waitFor(() => expect(takes).toHaveBeenCalled())
  expect(takes).toHaveBeenCalledTimes(1)
  expect(await shownIn('home')).toHaveLength(2)
})
