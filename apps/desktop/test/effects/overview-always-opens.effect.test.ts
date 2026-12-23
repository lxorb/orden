import { flushSync, mount, tick, unmount } from 'svelte'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { idle } from './settle'

vi.mock('../../src/lib/surfaces/src/api', async (original) => {
  const Drawn = (await import('./Drawn.svelte')).default
  const drawn = () => Promise.resolve(Drawn)
  const real = await original<typeof import('../../src/lib/surfaces/src/api')>()
  return {
    ...real,
    askPanel: drawn,
    tabSurfaces: Object.fromEntries(Object.keys(real.tabSurfaces).map((as) => [as, drawn])),
  }
})
const disk = vi.hoisted(() => ({ current: null as import('../disk').Disk | null }))
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: false,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (command === 'list_spaces')
      return Promise.resolve([
        { name: 'Work', path: '/spaces/Work' },
        { name: 'Home', path: '/spaces/Home' },
        { name: 'Empty', path: '/spaces/Empty' },
      ])
    if (!disk.current) throw new Error('no disk')
    return disk.current.invoke(command, args)
  },
}))
window.matchMedia = ((query: string) => ({
  matches: query.includes('reduce'),
  media: query,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
})) as unknown as typeof window.matchMedia
Element.prototype.scrollIntoView = () => undefined
const { Disk } = await import('../disk')
disk.current = new Disk()
const { workspace, tabOverview, essentials } = await import('../../src/lib/workspace/src/api')
await import('../../src/lib/workspace-ports')
const { sets } = await import('../../src/lib/workspace/src/sets.svelte')
const { pane } = await import('../../src/lib/panes/src/api')
const { settled } = await import('../../src/lib/overview/src/later')
const { runTap } = await (await import('../../src/lib/shortcuts/src/api')).doubleTaps()
const { default: Overview } = await import('../../src/lib/overview/src/Overview.svelte')
const { Titlebar } = await import('../../src/lib/titlebar/src/api')
const { openEssential, keepAsTab } = await essentials()
let done: (() => void)[] = []
beforeEach(async () => {
  disk.current?.reset()
  disk.current?.files.set('/spaces/Work/Plan.md', '# Plan\n')
  disk.current?.files.set('/spaces/Work/Pinned.md', '# Pinned\n')
  disk.current?.files.set('/spaces/Home/Food.md', '# Food\n')
  workspace.changeSpaces(() => [
    { id: 'work', name: 'Work', root: '/spaces/Work' },
    { id: 'home', name: 'Home', root: '/spaces/Home' },
    { id: 'empty', name: 'Empty', root: '/spaces/Empty' },
  ])
  await workspace.showSpace('empty')
  await workspace.showSpace('work')
  for (const tab of [...workspace.tabs]) workspace.close(tab.id, false)
  const first = pane('first')
  workspace.panes.restore(first, first.id)
  await workspace.loadTree()
  workspace.bookmarks.put('/spaces/Work', [{ kind: 'note', path: 'Pinned.md', text: '' }])
  await workspace.openEntry('/spaces/Work/Plan.md')
  await workspace.showSpace('home')
  await workspace.loadTree()
  await workspace.openEntry('/spaces/Home/Food.md')
  await workspace.showSpace('work')
  flushSync()
})
afterEach(() => {
  tabOverview.open = false
  flushSync()
  for (const one of done) one()
  done = []
  document.body.replaceChildren()
  vi.restoreAllMocks()
})
const FACES_TAKEN = 2_500
afterAll(() => idle(FACES_TAKEN))
type Scope = 'this' | 'all'
type Way = 'button' | 'Alt Alt'
function shown(scope: Scope) {
  localStorage.setItem('orden:overview-spaces', scope)
  const bar = document.createElement('div')
  document.body.append(bar)
  const title = mount(Titlebar, { target: bar, props: { onpalette: () => undefined } })
  const layer = mount(Overview, { target: document.body })
  done = [() => void unmount(layer, { outro: false }), () => void unmount(title, { outro: false })]
  flushSync()
}
async function pressed(way: Way) {
  if (way === 'button') document.querySelector<HTMLButtonElement>('header .overview')?.click()
  else runTap('Alt', { palette: () => undefined, fullscreen: () => undefined })
  flushSync()
  await tick()
  await settled()
  await idle(20)
  flushSync()
}
const windows = () => [...document.querySelectorAll<HTMLButtonElement>('.canvas .window')]
const blank = () => document.querySelector<HTMLElement>('.canvas .blank')
function looksOpen() {
  expect(tabOverview.open).toBe(true)
  expect(document.documentElement.dataset.overview).toBeDefined()
  expect(document.querySelector<HTMLElement>('.canvas .top')?.style.opacity).toBe('1')
  expect(document.querySelector<HTMLElement>('.under')?.style.opacity).toBe('1')
}
function looksShut() {
  expect(tabOverview.open).toBe(false)
  expect(document.querySelector('.canvas')).toBe(null)
  expect(document.documentElement.dataset.overview).toBeUndefined()
  expect(tabOverview.out).toEqual([])
}
const cases = (['this', 'all'] as const).flatMap((scope) =>
  (['button', 'Alt Alt'] as const).map((way) => ({ scope, way })),
)
test.each(cases)(
  'a space with no tab opens it with a clean empty state, scope $scope, by $way',
  async ({ scope, way }) => {
    await workspace.showSpace('empty')
    flushSync()
    expect(workspace.tabsIn(workspace.panes.focusedId)).toEqual([])
    shown(scope)
    await pressed(way)
    looksOpen()
    if (scope === 'this') {
      expect(windows()).toEqual([])
      expect(blank()?.hidden).toBe(false)
      expect(blank()?.style.opacity).toBe('1')
      expect(blank()?.textContent.trim()).toBe('No tabs in this space')
    } else {
      await vi.waitFor(() => expect(windows().map((one) => one.getAttribute('aria-label'))).toContain('Food'))
      expect(blank()?.hidden).toBe(true)
    }
    await pressed(way)
    looksShut()
  },
)
test('a window picked before the overview was shut leaves the overview opened after it alone', async () => {
  let land: () => void = () => undefined
  const landing = new Promise<void>((done) => (land = done))
  const reveal = vi.spyOn(sets, 'reveal').mockReturnValue(landing)
  shown('all')
  await pressed('button')
  windows()
    .find((one) => one.getAttribute('aria-label') === 'Food')
    ?.click()
  await vi.waitFor(() => expect(reveal).toHaveBeenCalledOnce())
  await pressed('button')
  looksShut()
  await pressed('button')
  land()
  await idle(20)
  looksOpen()
})
const fronts: Record<string, () => unknown> = {
  note: () => workspace.openEntry('/spaces/Work/Plan.md'),
  essential: () => openEssential('/spaces/Work/Pinned.md'),
  pinned: () => keepAsTab('/spaces/Work/Pinned.md'),
  web: () => {
    const page = workspace.openPage('https://example.com/')
    if (page) workspace.activate(page)
  },
  chat: () => {
    workspace.activate(workspace.openChat())
  },
  settings: () => workspace.openUnsaved('settings', '', 'Settings'),
}
test.each(Object.keys(fronts).flatMap((kind) => cases.map((one) => ({ kind, ...one }))))(
  'a $kind tab in front opens it with that tab as a window, scope $scope, by $way',
  async ({ kind, scope, way }) => {
    await fronts[kind]?.()
    flushSync()
    const front = workspace.active
    const strip = workspace.tabsIn(workspace.panes.focusedId).map((one) => one.id)
    expect(front).toBeTruthy()
    expect(front?.essential !== null).toBe(kind === 'essential')
    shown(scope)
    await pressed(way)
    looksOpen()
    const current = document.querySelector('.canvas .window[aria-current="page"]')
    expect(current?.getAttribute('aria-label')).toBe(front?.shown)
    expect(windows().filter((one) => one.getAttribute('aria-label') === front?.shown)).toHaveLength(1)
    expect(windows().map((one) => one.getAttribute('aria-label'))).toContain('Plan')
    expect(blank()?.hidden).toBe(true)
    await pressed(way)
    looksShut()
    expect(workspace.activeTabId).toBe(front?.id)
    expect(workspace.tabsIn(workspace.panes.focusedId).map((one) => one.id)).toEqual(strip)
  },
)
