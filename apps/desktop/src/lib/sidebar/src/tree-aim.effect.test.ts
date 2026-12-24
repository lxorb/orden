import { providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Disk } from '../../../../test/disk'
import { elapse, settle } from '../../../../test/effects/settle'

const disk = new Disk()
const spaces: unknown[] = []
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => {
    if (command !== 'rename_space') return (await disk.invoke(command, args)) as T
    spaces.push(args)
    throw new Error('in use')
  },
})
const { Sidebar } = await import('./api')
const { notices, workspace } = await import('../../workspace/src/api')
const { failed } = await notices()
HTMLElement.prototype.scrollIntoView = () => undefined
document.elementsFromPoint = () => []
let drawn: ReturnType<typeof mount>
beforeEach(async () => {
  disk.reset()
  for (const folder of ['/a', '/a/Trip', '/b']) disk.folders.add(folder)
  for (const path of ['/a/Plan.md', '/a/Other.md']) disk.files.set(path, path)
  workspace.changeSpaces(() => [
    { id: 'a', name: 'Home', root: '/a' },
    { id: 'b', name: 'Work', root: '/b' },
  ])
  workspace.activeSpaceId = 'a'
  workspace.panel = 'tree'
  await workspace.loadTree()
  drawn = mount(Sidebar, { target: document.body, props: { side: 'left' } })
  await settle()
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await unmount(drawn)
})
function typed(name: string): HTMLInputElement {
  flushSync()
  const field = document.querySelector<HTMLInputElement>('input[aria-label="Name"]')
  if (!field) throw new Error('nothing is being named')
  field.value = name
  field.dispatchEvent(new Event('input', { bubbles: true }))
  return field
}
const lands = (path: string) => vi.waitFor(() => expect([...disk.files.keys()]).toContain(path))
test('a name typed for a file or a space reaches that one, and what is named next stays open', async () => {
  let go: () => void = () => undefined
  const before = new Promise<void>((done) => (go = done))
  void workspace.undone.step(() => before)
  workspace.startRenaming('/a/Plan.md')
  typed('Route').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  workspace.startRenaming('/a/Other.md')
  typed('Half')
  go()
  await lands('/a/Route.md')
  await workspace.writesSettled()
  expect(workspace.naming?.path).toBe('/a/Other.md')
  workspace.startNaming('note', '/a')
  await lands('/a/Half.md')
  typed('Idea')
  workspace.startRenaming('/a')
  await lands('/a/Idea.md')
  const field = typed('House')
  workspace.activeSpaceId = 'b'
  field.dispatchEvent(new Event('blur'))
  await vi.waitFor(() => expect(failed.now?.words).toBe('Not done'))
  expect(spaces).toEqual([{ from: '/a', name: 'House' }])
  expect([...disk.files.keys()].sort()).toEqual(['/a/Half.md', '/a/Idea.md', '/a/Route.md'])
})
test('a row lifted by a finger lands only in what is under the finger, never in what it passed', async () => {
  vi.useFakeTimers()
  const moved = vi.spyOn(workspace, 'moveMany').mockResolvedValue(true)
  const row = (path: string) => document.querySelector<HTMLElement>(`.row[data-path="${path}"]`)
  const [plan, trip] = [row('/a/Plan.md'), row('/a/Trip')]
  if (!plan || !trip) throw new Error('the rows are not drawn')
  const touch = (type: string, over: Element | null) => {
    document.elementFromPoint = () => over
    const touches = over ? [{ clientX: 0, clientY: 20 }] : []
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
