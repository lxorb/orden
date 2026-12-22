import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { withLook } from '../../../../test/look'

const asked = vi.hoisted(() => [] as string[])
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: withLook((command: string, args?: { path?: string }) => {
    asked.push(command)
    if (command === 'read_note') return Promise.resolve(`Words of ${args?.path ?? ''}.`)
    return Promise.resolve(undefined)
  }),
}))
vi.mock('../../surfaces/src/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../surfaces/src/api')>()
  const counted = () => import('../test/Counted.svelte').then((one) => one.default)
  return { ...real, tabSurfaces: { ...real.tabSurfaces, terminal: counted, web: counted } }
})
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.scrollIntoView = () => undefined
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
const { workspace } = await import('../../workspace/src/api')
const { cycleTab } = await import('../../tab-cycle/src/api')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
const Pane = (await import('./Pane.svelte')).default
let target: HTMLElement
let shown: ReturnType<typeof mount> | null = null
let keyboardInApp = false
const realFocus = document.hasFocus.bind(document)
beforeEach(() => {
  viewport.device = 'desktop'
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  target = document.createElement('div')
  document.body.append(target)
  keyboardInApp = false
  document.hasFocus = () => keyboardInApp
})
afterEach(() => {
  if (shown) void unmount(shown, { outro: false })
  shown = null
  target.remove()
  workspace.tabs = []
  document.hasFocus = realFocus
})
function onAPage(): { one: string; two: string; page: string } {
  workspace.openBlank('One', 'The first note.')
  const one = workspace.active?.id ?? ''
  workspace.openBlank('Two', 'The second note.')
  const two = workspace.active?.id ?? ''
  workspace.openPage('https://example.com/')
  const page = workspace.tabs.find((tab) => tab.kind === 'web')?.id ?? ''
  workspace.activate(page)
  shown = mount(Pane, { target, props: { pane: workspace.panes.focused } })
  flushSync()
  asked.length = 0
  return { one, two, page }
}
const taken = () => asked.filter((one) => one === 'keyboard_own').length
test.each([
  ['a press on its tab or a pick in the overview', ({ one }: { one: string }) => workspace.activate(one)],
  ['Ctrl+Tab', () => cycleTab(-1)],
  ['a new note', () => workspace.openBlank('Three', '')],
  [
    'a terminal',
    () => workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'k' }), 'Shell'),
  ],
])('a switch from a web page by %s takes the keyboard from the page at once', (_, go) => {
  const tabs = onAPage()
  go(tabs)
  flushSync()
  expect(taken()).toBe(1)
})
test.each([
  ['quick open', (path: string) => workspace.openEntry(path)],
  ['a click in the list', (path: string) => workspace.openEntry(path, { preview: true })],
])('a note opened from a web page by %s takes the keyboard from the page once it is shown', async (_, go) => {
  onAPage()
  await go('/space/Closed.md')
  flushSync()
  expect(workspace.active?.path).toBe('/space/Closed.md')
  expect(taken()).toBe(1)
})
test('a step back or forth in a note tab while the keyboard is in a page takes it back', async () => {
  onAPage()
  await workspace.openEntry('/space/A.md', { preview: true })
  await workspace.openEntry('/space/B.md', { preview: true })
  flushSync()
  const note = workspace.active
  expect(note?.path).toBe('/space/B.md')
  asked.length = 0
  workspace.goBack(note?.id ?? null)
  await vi.waitFor(() => expect(workspace.active?.path).toBe('/space/A.md'))
  flushSync()
  expect(taken()).toBe(1)
  workspace.goForward(note?.id ?? null)
  await vi.waitFor(() => expect(workspace.active?.path).toBe('/space/B.md'))
  flushSync()
  expect(taken()).toBe(2)
})
test('a switch with the keyboard already in the app, or to a web page, asks for nothing', () => {
  const { one, two, page } = onAPage()
  keyboardInApp = true
  workspace.activate(one)
  flushSync()
  workspace.activate(two)
  flushSync()
  keyboardInApp = false
  workspace.activate(page)
  flushSync()
  expect(taken()).toBe(0)
})
