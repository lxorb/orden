import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { appCommands } from '../../src/lib/commands/src/api'
import { settled } from '../../src/lib/overview/src/later'
import Overview from '../../src/lib/overview/src/Overview.svelte'
import { places } from '../../src/lib/overview/src/places.svelte'
import { protection } from '../../src/lib/protect/src/api'
import { overlays } from '../../src/lib/ui-kit/src/overlays'
import { pages } from '../../src/lib/web-tab/src/pages.svelte'
import { tabOverview, workspace } from '../../src/lib/workspace/src/api'

window.matchMedia = ((query: string) => ({
  matches: query.includes('reduce'),
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
})) as unknown as typeof window.matchMedia
let shown: ReturnType<typeof mount>
beforeEach(() => {
  workspace.panes.collapse()
  workspace.tabs = []
  places.tidy()
  for (const name of ['One', 'Two', 'Three']) workspace.openBlank(name, `# ${name}`)
  workspace.split('row')
  shown = mount(Overview, { target: document.body })
})
afterEach(async () => {
  tabOverview.open = false
  flushSync()
  await unmount(shown, { outro: false })
  vi.restoreAllMocks()
})
const windows = () => [...document.querySelectorAll<HTMLButtonElement>('.window')]
const names = () => windows().map((one) => one.getAttribute('aria-label'))
async function drawn() {
  flushSync()
  await tick()
}
async function opened() {
  appCommands()
    .find((one) => one.id === 'tab-overview')
    ?.run()
  await drawn()
  await settled()
}
function click(one: Element | undefined, init: MouseEventInit = {}) {
  one?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
  flushSync()
}
test('every tab is a window with the keyboard on the one in front, and Escape goes nowhere', async () => {
  const before = workspace.activeTabId
  await opened()
  expect(names()).toEqual(['One', 'Two', 'Three', 'Three'])
  expect(document.activeElement).toBe(document.querySelector('.window[aria-current="page"]'))
  expect(pages.still).toBe(true)
  expect(overlays.escape()).toBe(true)
  await drawn()
  expect([tabOverview.open, workspace.activeTabId]).toEqual([false, before])
  await vi.waitFor(() => expect(pages.still).toBe(false))
  expect(windows()).toEqual([])
  expect(tabOverview.out).toEqual([])
})
test('the arrows walk the windows, and a press opens the tab', async () => {
  await opened()
  windows()[0]?.focus()
  windows()[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
  const walked = document.activeElement!
  expect(walked).not.toBe(windows()[0])
  const name = walked.getAttribute('aria-label')
  click(walked)
  expect(workspace.active?.shown).toBe(name)
  expect(tabOverview.open).toBe(false)
})
test('Ctrl and a click choose windows, and again let one go', async () => {
  await opened()
  const [first, second] = windows()
  for (const one of [first, second, first]) click(one, { ctrlKey: true })
  expect(windows().filter((one) => one.classList.contains('is-chosen'))).toEqual([second])
  expect(tabOverview.open).toBe(true)
})
test("a window's cross closes its tab the way that asks first", async () => {
  await opened()
  const closing = vi.spyOn(workspace, 'closeAsking')
  click(windows()[0]?.nextElementSibling ?? undefined)
  expect(closing).toHaveBeenCalledWith(workspace.tabs[0]?.id)
  expect(tabOverview.open).toBe(true)
})
test('a protected note that is shut shows none of its words', async () => {
  workspace.tabs = []
  workspace.openBlank('Shut', 'secret words')
  workspace.openBlank('Open', 'plain words')
  const shut = workspace.tabs[0]!
  shut.path = '/notes/Home/Shut.md'
  protection.set('/notes/Home', shut.path, 'password')
  await opened()
  await vi.waitFor(() => expect(document.body.textContent).toContain('plain words'))
  expect(document.body.textContent).not.toContain('secret words')
  protection.set('/notes/Home', '/notes/Home/Shut.md', null)
})
test('a window put by hand is found again by the next run, and Tidy up puts it back', async () => {
  const [first] = workspace.tabs
  const box = { x: 3000, y: 10, w: 300, h: 200 }
  places.keepWindows({ [first!.id]: box }, workspace.tabs)
  const again = workspace.tabs.map(({ id, kind, path, shown }) => ({ id: `${id}-again`, kind, path, shown }))
  places.recall(again)
  expect(places.windows[`${first!.id}-again`]).toEqual(box)
  await opened()
  click(document.querySelector('.tidy')!)
  await drawn()
  expect(places.windows).toEqual({})
})
