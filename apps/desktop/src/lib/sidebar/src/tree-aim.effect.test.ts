import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { elapse, settle } from '../../../../test/effects/settle'

const Tree = (await import('./Tree.svelte')).default
const SpaceSwitcher = (await import('./SpaceSwitcher.svelte')).default
const { workspace } = await import('../../workspace/src/api')
await import('./tree-lift')
HTMLElement.prototype.scrollIntoView = () => undefined
document.elementsFromPoint = () => []

const file = (path: string, is_dir = false) => ({
  name: path.split('/').pop() ?? path,
  path,
  is_dir,
  modified: 0,
  created: 0,
  children: [],
})
const drawn: ReturnType<typeof mount>[] = []
beforeEach(async () => {
  workspace.changeSpaces(() => [
    { id: 'a', name: 'Home', root: '/a' },
    { id: 'b', name: 'Work', root: '/b' },
  ])
  workspace.activeSpaceId = 'a'
  const tree = { ...file('/a', true), children: [file('/a/Plan.md'), file('/a/Trip', true)] }
  workspace.tree = tree
  drawn.push(mount(Tree, { target: document.body, props: { tree } }))
  drawn.push(mount(SpaceSwitcher, { target: document.body }))
  await settle()
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  workspace.naming = null
  await Promise.all(drawn.splice(0).map((one) => unmount(one)))
})
function typed(name: string): HTMLInputElement {
  flushSync()
  const field = document.querySelector<HTMLInputElement>('input')
  if (!field) throw new Error('nothing is being named')
  field.value = name
  field.dispatchEvent(new Event('input', { bubbles: true }))
  return field
}
test('a name typed for one space or file never reaches the one named or shown next', () => {
  const space = vi.spyOn(workspace, 'renameSpace').mockResolvedValue()
  const row = vi.spyOn(workspace, 'renameRow').mockResolvedValue()
  const made = vi.spyOn(workspace, 'makeNamed').mockResolvedValue()
  workspace.naming = { path: '/a', appending: false, making: null }
  const spaceName = typed('House')
  workspace.activeSpaceId = 'b'
  spaceName.dispatchEvent(new Event('blur'))
  expect(space).toHaveBeenCalledExactlyOnceWith('a', 'House')
  workspace.naming = { path: '/a/Plan.md', appending: false, making: null }
  const rowName = typed('Route')
  const next = { path: '/a/Untitled.md', appending: false, making: 'note' as const }
  workspace.naming = next
  rowName.dispatchEvent(new Event('blur'))
  expect(row).toHaveBeenCalledExactlyOnceWith('/a/Plan.md', 'Route.md')
  expect(made).not.toHaveBeenCalled()
  expect(workspace.naming).toBe(next)
})
test('a row lifted by a finger lands only in what is under the finger, never in what it passed', async () => {
  vi.useFakeTimers()
  const moved = vi.spyOn(workspace, 'moveMany').mockResolvedValue(true)
  const row = (path: string) => document.querySelector<HTMLElement>(`.row[data-path="${path}"]`)
  const [plan, trip] = [row('/a/Plan.md'), row('/a/Trip')]
  if (!plan || !trip) throw new Error('the rows are not drawn')
  const touch = (type: string, over: Element | null) => {
    document.elementFromPoint = () => over
    const touches = over ? [{ clientX: 0, clientY: 0 }] : []
    window.dispatchEvent(Object.assign(new Event(type), { touches }))
  }
  const carriedOver = async (...rows: Element[]) => {
    const down = new Event('touchstart', { bubbles: true })
    plan.dispatchEvent(Object.assign(down, { touches: [{ clientX: 0, clientY: 0 }] }))
    await elapse(300)
    for (const over of rows) touch('touchmove', over)
    touch('touchend', null)
  }
  await carriedOver(trip, plan)
  expect(moved).not.toHaveBeenCalled()
  await carriedOver(trip)
  expect(moved).toHaveBeenCalledExactlyOnceWith(['/a/Plan.md'], '/a/Trip')
})
