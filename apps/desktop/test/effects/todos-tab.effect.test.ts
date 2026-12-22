import 'fake-indexeddb/auto'
import { providePort, registerSurfaces } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { settle } from './settle'

Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    playState: 'finished',
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.scrollIntoView = () => undefined
providePort('sync.account', {
  token: null,
  user: null,
  spaces: [],
  signedIn: false,
  loadSpaces: async () => undefined,
  recheck: async () => undefined,
  signedOutBy: () => false,
  forgetWithSession: () => undefined,
  askBeforeLeaving: () => undefined,
})
const { workspace } = await import('../../src/lib/workspace/src/api')
const { viewport } = await import('../../src/lib/ui-kit/src/api')
const { writeViewSpec } = await import('../../src/lib/tab-kinds/src/api')
const { PaneTree } = await import('../../src/lib/pane-tree/src/api')
const { TodosBoard } = await import('../../src/lib/tasks-views/src/api')
const { addTask } = await import('../../src/lib/tasks-model/src/api')
const done: (() => void)[] = []
afterEach(() => {
  for (const stop of done.splice(0).reverse()) stop()
  document.body.replaceChildren()
  workspace.tabs = []
})
test('the Todos tab draws its board in a pane, with the columns of the todos', async () => {
  const errors: unknown[] = []
  const caught = (event: ErrorEvent) => errors.push(event.error)
  window.addEventListener('error', caught)
  done.push(() => window.removeEventListener('error', caught))
  done.push(registerSurfaces({ todos: () => Promise.resolve({ default: TodosBoard }) }))
  viewport.device = 'desktop'
  workspace.panes.collapse()
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  await addTask(`Water the plants ${String(Math.random())}`, { typed: false })
  workspace.openView(writeViewSpec({ builtin: 'todos' }), 'Todos', null)
  const target = document.createElement('div')
  document.body.append(target)
  const tree = mount(PaneTree, { target, props: { frame: workspace.panes.frame } })
  done.push(() => void unmount(tree, { outro: false }))
  await vi.waitFor(async () => {
    flushSync()
    await settle()
    expect(target.querySelector('[data-todos-board] [data-todos-column]')).not.toBeNull()
  })
  expect(errors).toEqual([])
})
