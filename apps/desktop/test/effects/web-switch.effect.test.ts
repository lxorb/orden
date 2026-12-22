import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import type { Cut } from '../../src/lib/web-tab/src/covers'
import { brokeAsMeant } from '../invariants'
import { elapseAnswered, settle as turns } from './settle'

const asked: { command: string; args: Record<string, unknown> }[] = []
const hears = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => void>())
const owed = new Set<Promise<unknown>>()
function owe<T>(said: T): Promise<T> {
  const answer = Promise.resolve(said)
  owed.add(answer)
  void answer.finally(() => owed.delete(answer))
  return answer
}
const elapse = (ms: number) => elapseAnswered(ms, owed)
async function settle(): Promise<void> {
  await turns()
  await elapse(0)
}
let holding: Promise<void> | null = null
let refuses: string | null = null
let cuts = false
let answersLooks: number | null = null
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args: Record<string, unknown>) => {
    asked.push({ command, args })
    if (command === 'web_open') hears.get('orden://web-painted')?.({ payload: { tab: args.tab, url: args.url } })
    if (command === refuses) return Promise.reject(new Error(`${command} was refused`))
    if (command === 'web_open' && holding) return holding
    if (command === 'web_look' && answersLooks !== null && answersLooks-- <= 0) return new Promise(() => undefined)
    if (command === 'web_place') return owe(cuts)
    return Promise.resolve(undefined)
  },
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => undefined) }))
vi.mock('../../src/lib/windows/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/windows/src/api')>()),
  hearHere: (name: string, tell: (event: { payload: unknown }) => void) => {
    hears.set(name, tell)
    return Promise.resolve(() => undefined)
  },
}))
class NoLayout {
  static readonly all: NoLayout[] = []
  readonly watched = new Set<Element>()
  constructor(readonly heard: ResizeObserverCallback) {
    NoLayout.all.push(this)
  }
  observe(node: Element) {
    this.watched.add(node)
  }
  unobserve(node: Element) {
    this.watched.delete(node)
  }
  disconnect() {
    this.watched.clear()
  }
}
function resized(node: Element) {
  for (const one of NoLayout.all) {
    if (one.watched.has(node)) one.heard([], one)
  }
}
globalThis.ResizeObserver = NoLayout
Element.prototype.getBoundingClientRect = function box(this: Element): DOMRect {
  const gone = { x: 0, y: 0, width: 0, height: 0 }
  if (!this.isConnected) {
    return {
      ...gone,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      toJSON: () => gone,
    }
  }
  const given = this.getAttribute('data-box')
  if (given !== null) {
    const rect = JSON.parse(given) as { x: number; y: number; width: number; height: number }
    return {
      ...rect,
      top: rect.y,
      left: rect.x,
      right: rect.x + rect.width,
      bottom: rect.y + rect.height,
      toJSON: () => rect,
    }
  }
  const placed = this.classList.contains('card')
    ? /translate:\s*(-?[\d.]+)px\s+(-?[\d.]+)px/.exec(this.getAttribute('style') ?? '')
    : null
  if (placed) {
    const rect = { x: Number(placed[1]), y: Number(placed[2]), width: 256, height: 216 }
    return {
      ...rect,
      top: rect.y,
      left: rect.x,
      right: rect.x + rect.width,
      bottom: rect.y + rect.height,
      toJSON: () => rect,
    }
  }
  const hole = this.classList.contains('hole')
  const rect = { x: 0, y: hole ? 40 : 0, width: 800, height: hole ? 560 : 600 }
  return {
    ...rect,
    top: rect.y,
    left: rect.x,
    right: 800,
    bottom: 600,
    toJSON: () => rect,
  }
}
Element.prototype.getAnimations = () => []
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    set onfinish(done: (() => void) | null) {
      queueMicrotask(() => done?.())
    },
  }) as unknown as Animation
Object.defineProperty(globalThis, 'CSS', { value: { escape: (text: string) => text } })
let over: Element | null = null
document.elementFromPoint = () => over ?? document.querySelector('.hole')
document.hasFocus = () => true
const { overlays } = await import('../../src/lib/ui-kit/src/overlays')
const { workspace } = await import('../../src/lib/workspace/src/api')
const { OUT_OF_THE_WAY, pages } = await import('../../src/lib/web-tab/src/pages.svelte')
const { startup } = await import('../../src/lib/launch/src/api')
const { hovering } = await import('../../src/lib/tab-strip/src/hover-card.svelte')
const WebTab = (await import('../../src/lib/web-tab/src/WebTab.svelte')).default
await Promise.all([
  import('../../src/lib/web-tab/src/visited'),
  import('../../src/lib/web-tab/src/web-data.svelte'),
  import('../../src/lib/web-tab/src/merged'),
  import('../../src/lib/web-tab/src/keys'),
  import('../../src/lib/web-tab/src/downloads.svelte'),
])
let target: HTMLElement
beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'Date',
    ],
  })
  asked.length = 0
  over = null
  holding = null
  refuses = null
  cuts = false
  answersLooks = null
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  hovering.hush()
  for (const pane of document.querySelectorAll('body > [data-pane]')) pane.remove()
  target.remove()
  vi.useRealTimers()
})
async function frames(): Promise<void> {
  await elapse(300)
}
async function launched(): Promise<void> {
  startup.reset()
  const shown = startup.shown()
  await frames()
  await shown
}
test('switching away from a web tab keeps the page and switching back does not build one', async () => {
  await launched()
  const tab = workspace.tabs.find((one) => one.kind === 'web') ?? null
  workspace.openWebsite()
  const made = workspace.tabs.at(-1)
  expect(made?.kind).toBe('web')
  if (!made || tab) return
  pages.of(made.id).url = 'https://example.com/a'
  const first = mount(WebTab, { target, props: { tab: made, focused: true } })
  flushSync()
  await onScreen(made)
  expect(asked.map((one) => one.command)).toContain('web_open')
  asked.length = 0
  void unmount(first)
  flushSync()
  await frames()
  expect(asked.map((one) => one.command)).not.toContain('web_close')
  expect(pages.of(made.id).live).toBe(true)
  asked.length = 0
  const second = mount(WebTab, { target, props: { tab: made, focused: true } })
  flushSync()
  await frames()
  expect(asked.map((one) => one.command)).not.toContain('web_open')
  expect(asked.map((one) => one.command)).toContain('web_place')
  void unmount(second)
})
function layer(kind: string, box = { x: 100, y: 100, width: 240, height: 200 }): HTMLElement {
  const made = document.createElement('div')
  made.className = kind
  made.setAttribute('data-box', JSON.stringify(box))
  document.body.append(made)
  onTestFinished(() => made.remove())
  return made
}
function overlay(): () => void {
  let off: (() => void) | null = overlays.show(() => undefined)
  const shut = () => {
    off?.()
    off = null
  }
  onTestFinished(shut)
  return shut
}
function away(one: { args: Record<string, unknown> } | undefined): boolean {
  const pane = one?.args.pane as { x: number } | undefined
  return one?.args.visible === true && pane?.x === -OUT_OF_THE_WAY
}
test('the page goes out of the way, still drawn, while a layer of the app is over it, and comes back when it goes', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/over'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  flushSync()
  await onScreen(tab)
  asked.length = 0
  const menu = layer('orden-layer')
  const off = overlay()
  await frames()
  const placed = asked.filter((one) => one.command === 'web_place')
  expect(away(placed.at(-1))).toBe(true)
  expect(placed.some((one) => one.args.visible === false)).toBe(false)
  const said = asked.map((one) => one.command)
  expect(said).toContain('web_shot')
  expect(said.indexOf('web_shot')).toBeLessThan(asked.findIndex((one) => away(one)))
  asked.length = 0
  off()
  menu.remove()
  await frames()
  const shown = asked.filter((one) => one.command === 'web_place').at(-1)
  expect(shown?.args.visible).toBe(true)
  expect(away(shown)).toBe(false)
  void unmount(app)
})
test('a layer that is not over the page leaves it alone', async () => {
  const { app } = await opened('https://example.com/beside')
  asked.length = 0
  const card = layer('orden-bubble', { x: 820, y: 10, width: 200, height: 120 })
  const off = overlay()
  await frames()
  expect(asked.filter((one) => one.command === 'web_place' && one.args.visible === false)).toEqual([])
  expect(asked.map((one) => one.command)).not.toContain('web_shot')
  off()
  card.remove()
  void unmount(app)
})
test('a menu over the page is cut out of it, and the page stays', async () => {
  cuts = true
  const { app } = await opened('https://example.com/cut')
  asked.length = 0
  const menu = layer('orden-layer', { x: 100, y: 140, width: 240, height: 200 })
  const off = overlay()
  await frames()
  const placed = asked.filter((one) => one.command === 'web_place')
  expect(placed.every((one) => one.args.visible === true)).toBe(true)
  expect(placed.at(-1)?.args.cut).toEqual({
    all: false,
    hollows: [{ x: 100, y: 100, width: 240, height: 200, radius: 0 }],
  })
  asked.length = 0
  off()
  menu.remove()
  await frames()
  const back = asked.filter((one) => one.command === 'web_place').at(-1)
  expect(back?.args).toMatchObject({ visible: true, cut: null })
  void unmount(app)
})
async function hoverOver(tab: import('../../src/lib/workspace/src/api').Tab) {
  const pane = document.createElement('div')
  pane.setAttribute('data-pane', tab.paneId)
  pane.setAttribute('data-box', JSON.stringify({ x: 0, y: 0, width: 800, height: 600 }))
  document.body.append(pane)
  hovering.enter({ tab, box: { left: 100, right: 300, bottom: 38 }, focused: true })
  await frames()
  return () => hovering.hush()
}
test('a tab’s hover card over the page is cut out of it, and the page never blanks', async () => {
  cuts = true
  const { tab, app } = await opened('https://example.com/hovered')
  pages.of(tab.id).shot = null
  asked.length = 0
  const done = await hoverOver(tab)
  expect(document.querySelector('.card')).not.toBeNull()
  const placed = asked.filter((one) => one.command === 'web_place')
  expect(placed.length).toBeGreaterThan(0)
  expect(placed.every((one) => one.args.visible === true)).toBe(true)
  expect(placed.some((one) => (one.args.cut as { all: boolean } | null)?.all === true)).toBe(false)
  expect(placed.at(-1)?.args.cut).toMatchObject({ all: false })
  asked.length = 0
  done()
  await frames()
  expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args).toMatchObject({
    visible: true,
    cut: null,
  })
  void unmount(app)
})
test('a hover card sliding on to the next tab takes its cut with it', async () => {
  cuts = true
  const { tab, app } = await opened('https://example.com/slid')
  const hollow = () =>
    (
      asked.filter((one) => one.command === 'web_place').at(-1)?.args.cut as {
        hollows: { x: number; y: number }[]
      } | null
    )?.hollows[0]
  const done = await hoverOver(tab)
  expect(hollow()).toMatchObject({ x: 100 })
  hovering.enter({ tab, box: { left: 420, right: 620, bottom: 38 }, focused: true })
  await frames()
  expect(hovering.card?.sliding).toBe(true)
  expect(hollow()).toMatchObject({ x: 420 })
  done()
  await frames()
  void unmount(app)
})
test('a layer that grows while it is open is cut out of the page at its new size', async () => {
  cuts = true
  const { app } = await opened('https://example.com/grown')
  const hollow = () =>
    (
      asked.filter((one) => one.command === 'web_place').at(-1)?.args.cut as {
        hollows: { height: number }[]
      } | null
    )?.hollows[0]
  const suggest = layer('orden-layer', { x: 100, y: 60, width: 400, height: 40 })
  const off = overlay()
  await frames()
  expect(hollow()).toMatchObject({ height: 40 })
  suggest.setAttribute('data-box', JSON.stringify({ x: 100, y: 60, width: 400, height: 240 }))
  resized(suggest)
  await frames()
  expect(hollow()).toMatchObject({ height: 240 })
  off()
  suggest.remove()
  await frames()
  void unmount(app)
})
test('a hover card never hides a page there is no picture of', async () => {
  const { tab, app } = await opened('https://example.com/unpictured')
  pages.of(tab.id).shot = null
  asked.length = 0
  const done = await hoverOver(tab)
  expect(asked.map((one) => one.command)).toContain('web_shot')
  expect(asked.filter((one) => one.command === 'web_place' && one.args.visible === false)).toEqual([])
  expect(hovering.card).toBeNull()
  done()
  await frames()
  void unmount(app)
})
test('a sheet on a clear scrim over the page is a hollow of its own box, and the page stays live round it', async () => {
  cuts = true
  const { tab, app } = await opened('https://example.com/sheet')
  pages.of(tab.id).shot = null
  asked.length = 0
  const scrim = layer('orden-scrim is-clear', { x: 0, y: 0, width: 800, height: 600 })
  const sheet = layer('orden-screen', { x: 200, y: 100, width: 400, height: 300 })
  try {
    await settle()
    const placed = asked.filter((one) => one.command === 'web_place')
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.every((one) => one.args.visible === true && !away(one))).toBe(true)
    expect(placed.at(-1)?.args.cut).toEqual({
      all: false,
      hollows: [{ x: 200, y: 60, width: 400, height: 300, radius: 0 }],
    })
  } finally {
    scrim.remove()
    sheet.remove()
    await frames()
    void unmount(app)
  }
})
test('a sheet on a dimming scrim over the page dims the page too: the whole page is covered, still placed', async () => {
  cuts = true
  const { tab, app } = await opened('https://example.com/sheet')
  pages.of(tab.id).shot = null
  asked.length = 0
  const scrim = layer('orden-scrim', { x: 0, y: 0, width: 800, height: 600 })
  const sheet = layer('orden-screen', { x: 200, y: 100, width: 400, height: 300 })
  try {
    await settle()
    const placed = asked.filter((one) => one.command === 'web_place')
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.every((one) => one.args.visible === true && !away(one))).toBe(true)
    expect(placed.at(-1)?.args.cut).toEqual({ all: true, hollows: [] })
  } finally {
    scrim.remove()
    sheet.remove()
    await frames()
    void unmount(app)
  }
})
describe('a layer is answered in the frame it is first drawn in, however it came', () => {
  interface Kind {
    name: string
    all: boolean
    ready: () => HTMLElement | null
    show: (ready: HTMLElement | null) => HTMLElement
    take: (shown: HTMLElement) => void
  }
  const box = { x: 100, y: 140, width: 240, height: 200 }
  const whole = { x: 0, y: 0, width: 800, height: 600 }
  const kinds: Kind[] = [
    {
      name: 'put in, in a shape of the theme',
      all: false,
      ready: () => null,
      show: () => layer('orden-layer', box),
      take: (shown) => shown.remove(),
    },
    {
      name: 'put in, marked',
      all: false,
      ready: () => null,
      show: () => {
        const made = layer('ghost', box)
        made.dataset.covers = ''
        return made
      },
      take: (shown) => shown.remove(),
    },
    {
      name: 'a screen over the whole window, marked all, as the lightbox is',
      all: false,
      ready: () => null,
      show: () => {
        const made = layer('ghost', whole)
        made.dataset.covers = 'all'
        return made
      },
      take: (shown) => shown.remove(),
    },
    {
      name: 'shown and hidden in place, as the bar over a filling tab is',
      all: false,
      ready: () => {
        const made = layer('bar', box)
        made.dataset.covers = ''
        made.hidden = true
        return made
      },
      show: (ready) => {
        if (!ready) throw new Error('nothing made ready')
        ready.hidden = false
        return ready
      },
      take: (shown) => {
        shown.hidden = true
      },
    },
    {
      name: 'shown and hidden by its style',
      all: false,
      ready: () => {
        const made = layer('orden-layer', box)
        made.style.visibility = 'hidden'
        return made
      },
      show: (ready) => {
        if (!ready) throw new Error('nothing made ready')
        ready.style.visibility = ''
        return ready
      },
      take: (shown) => {
        shown.style.visibility = 'hidden'
      },
    },
  ]
  const visible = Object.getOwnPropertyDescriptor(Element.prototype, 'checkVisibility')
  beforeEach(() => {
    Element.prototype.checkVisibility = function seen(this: Element) {
      const one = this as HTMLElement
      return !one.hidden && one.style.visibility !== 'hidden'
    }
  })
  afterEach(() => {
    if (visible) Object.defineProperty(Element.prototype, 'checkVisibility', visible)
    else delete (Element.prototype as Partial<Element>).checkVisibility
    for (const one of document.querySelectorAll('body > [data-box]')) one.remove()
  })
  const cut = () => asked.filter((one) => one.command === 'web_place').at(-1)?.args.cut as Cut | null | undefined
  for (const kind of kinds) {
    test(kind.name, async () => {
      cuts = true
      const { tab, app } = await opened('https://example.com/kinds')
      pages.of(tab.id).shot = null
      const ready = kind.ready()
      await frames()
      asked.length = 0
      const shown = kind.show(ready)
      await settle()
      expect(cut()?.all).toBe(kind.all)
      if (!kind.all) expect(cut()?.hollows).toHaveLength(1)
      asked.length = 0
      kind.take(shown)
      await settle()
      expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args).toMatchObject({
        visible: true,
        cut: null,
      })
      await frames()
      void unmount(app)
    })
  }
})
test('a clear scrim asks nothing of the page, and a dimming one dims it whenever it is put in or shown by its style, and gives it back as it goes (lxorb/orden-issues#2295)', async () => {
  cuts = true
  const { app } = await opened('https://example.com/scrims')
  asked.length = 0
  layer('orden-scrim is-clear', { x: 0, y: 0, width: 800, height: 600 })
  await settle()
  expect(asked.filter((one) => one.command === 'web_place')).toEqual([])
  const dim = layer('orden-scrim', { x: 0, y: 0, width: 800, height: 600 })
  await placedAs({ visible: true, cut: { all: true, hollows: [] } })
  dim.style.visibility = 'hidden'
  await placedAs({ visible: true, cut: null })
  dim.style.visibility = ''
  await placedAs({ visible: true, cut: { all: true, hollows: [] } })
  dim.remove()
  await placedAs({ visible: true, cut: null })
  void unmount(app)
})
for (const cutting of [true, false]) {
  test(`a dimming scrim that leaves after the layer it came with gives the page back whole, ${cutting ? 'cut' : 'put away'} while it stood (lxorb/orden-issues#2295)`, async () => {
    cuts = cutting
    const { tab, app } = await opened('https://example.com/scrim-last')
    const scrim = layer('orden-scrim', { x: 0, y: 0, width: 800, height: 600 })
    const sheet = layer('orden-screen', { x: 200, y: 100, width: 400, height: 300 })
    const last = () => asked.filter((one) => one.command === 'web_place').at(-1)
    await vi.waitFor(() => expect(placedWhole() && !away(last())).toBe(false), { timeout: 2000, interval: 0 })
    sheet.remove()
    await elapse(150)
    scrim.remove()
    await elapse(10_000)
    await placedAs({ visible: true, cut: null })
    expect(away(last())).toBe(false)
    await vi.waitFor(() => expect(pages.of(tab.id).shown).toBe(true), { timeout: 2000, interval: 0 })
    void unmount(app)
  })
}
test('a page the window gave up on is opened and shown again, with nothing else to set it going (lxorb/orden-issues#2295)', async () => {
  const { tab, app } = await opened('https://example.com/opened-again')
  refuses = 'web_place'
  await pages.place(tab.id, { x: 0, y: 40, width: 800, height: 560 }, true)
  refuses = null
  expect(pages.of(tab.id).live).toBe(false)
  asked.length = 0
  await frames()
  await vi.waitFor(() => expect(pages.of(tab.id).live).toBe(true), { timeout: 2000, interval: 0 })
  await placedAs({ visible: true, cut: null })
  expect(asked.map((one) => one.command)).toContain('web_open')
  void unmount(app)
})
async function placedAs(like: Record<string, unknown>): Promise<void> {
  await vi.waitFor(() => expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args).toMatchObject(like), {
    timeout: 2000,
    interval: 0,
  })
}
test('the page goes out of the way, still drawn, while a drag is over the panes, and comes back when it ends', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/carried'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  flushSync()
  await onScreen(tab)
  asked.length = 0
  workspace.panes.dragging = { tabId: tab.id }
  onTestFinished(() => workspace.panes.dropped())
  flushSync()
  await frames()
  expect(away(asked.filter((one) => one.command === 'web_place').at(-1))).toBe(true)
  expect(asked.map((one) => one.command)).toContain('web_shot')
  asked.length = 0
  workspace.panes.dropped()
  flushSync()
  await frames()
  const back = asked.filter((one) => one.command === 'web_place').at(-1)
  expect(back?.args.visible).toBe(true)
  expect(away(back)).toBe(false)
  void unmount(app)
})
test('a pane that goes away puts its page out of sight', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/away'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  flushSync()
  await onScreen(tab)
  asked.length = 0
  void unmount(app)
  flushSync()
  await frames()
  expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args.visible).toBe(false)
  expect(pages.of(tab.id).shown).toBe(false)
})
test('a page that arrives after its pane has gone is never shown', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/late'
  let land: () => void = () => undefined
  holding = new Promise<void>((go) => {
    land = go
  })
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  flushSync()
  await frames()
  await vi.waitFor(() => expect(asked.map((one) => one.command)).toContain('web_open'), {
    timeout: 10_000,
    interval: 0,
  })
  asked.length = 0
  void unmount(app)
  flushSync()
  await frames()
  land()
  holding = null
  await vi.waitFor(() => expect(pages.of(tab.id).live).toBe(true), { timeout: 10_000, interval: 0 })
  await frames()
  expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args.visible).toBe(false)
  expect(pages.of(tab.id).shown).toBe(false)
})
test('a web tab that mounts under a layer on its way out still asks for its page', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/under'
  const leaving = document.createElement('div')
  leaving.dataset.covers = ''
  document.body.append(leaving)
  onTestFinished(() => leaving.remove())
  asked.length = 0
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  flushSync()
  await frames()
  await vi.waitFor(() => expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args.visible).toBe(false), {
    timeout: 10_000,
    interval: 0,
  })
  expect(asked.filter((one) => one.command === 'web_open')).toHaveLength(1)
  asked.length = 0
  leaving.remove()
  await frames()
  expect(asked.filter((one) => one.command === 'web_open')).toHaveLength(0)
  expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args.visible).toBe(true)
  void unmount(app)
})
test('a web page under a layer shows again as soon as the layer goes, however long it stayed (lxorb/orden-issues#2193)', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/covered'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  onTestFinished(() => void unmount(app))
  flushSync()
  await onScreen(tab)
  expect(placedWhole()).toBe(true)
  for (const stays of [0, 400, 5_000]) {
    const cover = document.createElement('div')
    cover.dataset.covers = ''
    document.body.append(cover)
    onTestFinished(() => cover.remove())
    await frames()
    expect(placedWhole(), `covered, staying ${String(stays)} ms`).toBe(false)
    await elapse(stays)
    cover.remove()
    await frames()
    expect(placedWhole(), `uncovered after ${String(stays)} ms`).toBe(true)
  }
})
test('a web page shows again when the layer over it hides itself in place, and a layer hidden by what holds it is said as a broken rule (lxorb/orden-issues#2193)', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/hidden'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  onTestFinished(() => void unmount(app))
  flushSync()
  await onScreen(tab)
  const covering = async () => {
    const holder = document.createElement('div')
    const layer = document.createElement('div')
    layer.dataset.covers = ''
    holder.append(layer)
    document.body.append(holder)
    onTestFinished(() => holder.remove())
    await frames()
    expect(placedWhole()).toBe(false)
    return { holder, layer }
  }
  const hides: Record<string, (layer: HTMLElement) => void> = {
    hidden: (layer) => (layer.hidden = true),
    'display: none': (layer) => (layer.style.display = 'none'),
  }
  for (const [how, hide] of Object.entries(hides)) {
    const { holder, layer } = await covering()
    hide(layer)
    await frames()
    expect(placedWhole(), how).toBe(true)
    holder.remove()
    await frames()
  }
  const { holder } = await covering()
  holder.style.display = 'none'
  expect(() => resized(target.querySelector('.hole') ?? target)).toThrow(
    'invariant broken: a layer is hidden only by itself or by leaving',
  )
  brokeAsMeant('a layer is hidden only by itself or by leaving')
  holder.remove()
  await frames()
})
test('a layer over a web page is cut round even while something unmarked is over it too (lxorb/orden-issues#2193)', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/both'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  onTestFinished(() => void unmount(app))
  flushSync()
  await onScreen(tab)
  const said: string[] = []
  const heard = (event: ErrorEvent) => {
    said.push(event.message)
    event.preventDefault()
  }
  window.addEventListener('error', heard)
  onTestFinished(() => window.removeEventListener('error', heard))
  const stranger = document.createElement('div')
  document.body.append(stranger)
  onTestFinished(() => stranger.remove())
  over = stranger
  onTestFinished(() => {
    over = null
  })
  asked.length = 0
  const menu = document.createElement('div')
  menu.dataset.covers = ''
  document.body.append(menu)
  onTestFinished(() => menu.remove())
  await vi.waitFor(() => expect(said.join()).toContain('everything over a web page that shows is a layer'), {
    timeout: 1000,
    interval: 0,
  })
  await vi.waitFor(() => expect(asked.some((one) => one.command === 'web_place')).toBe(true), {
    timeout: 1000,
    interval: 0,
  })
  expect(placedWhole()).toBe(false)
  brokeAsMeant('everything over a web page that shows is a layer')
})
test('something over a web page that is no layer is said as a broken rule, and leaves the page as it was (lxorb/orden-issues#2193)', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/stranger'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  onTestFinished(() => void unmount(app))
  flushSync()
  await onScreen(tab)
  const placings = asked.filter((one) => one.command === 'web_place').length
  const stranger = document.createElement('div')
  document.body.append(stranger)
  onTestFinished(() => stranger.remove())
  over = stranger
  expect(() => resized(target.querySelector('.hole') ?? target)).toThrow(
    'invariant broken: everything over a web page that shows is a layer',
  )
  brokeAsMeant('everything over a web page that shows is a layer')
  over = null
  expect(asked.filter((one) => one.command === 'web_place')).toHaveLength(placings)
  expect(placedWhole()).toBe(true)
})
test('a tab carried over a web page that has made way for the drag breaks no rule, though the chip is no layer (lxorb/orden-issues#2193)', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/dragged'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  onTestFinished(() => void unmount(app))
  flushSync()
  await onScreen(tab)
  const chip = Object.assign(document.createElement('div'), { className: 'chip' })
  document.body.append(chip)
  onTestFinished(() => chip.remove())
  workspace.panes.dragging = { tabId: tab.id }
  onTestFinished(() => {
    workspace.panes.dragging = null
  })
  over = chip
  onTestFinished(() => {
    over = null
  })
  expect(() => resized(target.querySelector('.hole') ?? target)).not.toThrow()
})
test('a downloaded file flying over a web page is a layer the page makes room for (lxorb/orden-issues#2193)', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/flown'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  onTestFinished(() => void unmount(app))
  flushSync()
  await onScreen(tab)
  expect(placedWhole()).toBe(true)
  const { downloadStarted } = await import('../../src/lib/downloads/src/api')
  const playing: Animation[] = []
  const flying = vi.spyOn(Element.prototype, 'animate').mockImplementation(function played(this: Element) {
    const one = {
      cancel: () => undefined,
      finish: () => undefined,
      finished: new Promise(() => undefined),
      playState: 'running',
      effect: { target: this, getComputedTiming: () => ({ endTime: 1000 }), getKeyframes: () => [] },
    } as unknown as Animation
    playing.push(one)
    return one
  })
  document.getAnimations = () => playing
  onTestFinished(() => {
    flying.mockRestore()
    Reflect.deleteProperty(document, 'getAnimations')
    for (const card of document.querySelectorAll('[data-flight]')) card.remove()
  })
  downloadStarted('report.pdf')
  await frames()
  expect(placedWhole()).toBe(false)
})
function placedWhole(): boolean {
  const last = asked.filter((one) => one.command === 'web_place').at(-1)?.args
  return last?.visible === true && !(last.cut as Cut | null | undefined)
}
async function opened(url: string) {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no web tab was opened')
  pages.of(tab.id).url = url
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  flushSync()
  await onScreen(tab)
  return { tab, app }
}
async function onScreen(tab: import('../../src/lib/workspace/src/api').Tab): Promise<void> {
  await frames()
  await vi.waitFor(() => expect(pages.of(tab.id).shown).toBe(true), { timeout: 10_000, interval: 0 })
  await frames()
}
test('a page is pictured only when the overview is about to open, and again only once it may have changed', async () => {
  const { tab, app } = await opened('https://example.com/glanced')
  const page = pages.of(tab.id)
  const button = Object.assign(document.createElement('button'), { className: 'orden-glyph overview' })
  document.body.append(button)
  onTestFinished(() => button.remove())
  const shots = () => asked.filter((one) => one.command === 'web_shot').length
  asked.length = 0
  button.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  await vi.waitFor(() => expect(shots()).toBe(1))
  await frames()
  page.shot = 'data:image/png;base64,iVBORw0KGgo='
  const key = (type: string, key: string) => window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }))
  key('keydown', 'Alt')
  key('keyup', 'Alt')
  await turns()
  expect(shots()).toBe(1)
  page.stirred = true
  key('keydown', 'Alt')
  key('keydown', 'Tab')
  key('keyup', 'Alt')
  await turns()
  expect(shots()).toBe(1)
  key('keydown', 'Alt')
  key('keyup', 'Alt')
  await vi.waitFor(() => expect(shots()).toBe(2))
  void unmount(app)
})
test('a kept web tab gives its half-typed address back with the keyboard and the caret where they were', async () => {
  window.dispatchEvent(new Event('pointerup'))
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no web tab was opened')
  pages.of(tab.id).url = 'https://example.com/half'
  const { kept } = await import('./kept.svelte')
  kept.shown = true
  const app = mount(WebTab, {
    target,
    props: {
      tab,
      focused: true,
      get shown() {
        return kept.shown
      },
    },
  })
  flushSync()
  await frames()
  const field = target.querySelector<HTMLInputElement>('.web input')
  if (!field) throw new Error('no address field')
  field.focus()
  field.value = 'exam'
  field.setSelectionRange(2, 2)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  kept.shown = false
  flushSync()
  field.blur()
  await frames()
  expect(document.activeElement).not.toBe(field)
  kept.shown = true
  flushSync()
  await frames()
  expect(document.activeElement).toBe(field)
  expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(['exam', 2, 2])
  void unmount(app)
})
test('a loaded web tab gives the keyboard to its page when it is shown, even where the app never heard the page take it, and a new empty one to its address, over its sun', async () => {
  window.dispatchEvent(new Event('pointerup'))
  await launched()
  const { kept } = await import('./kept.svelte')
  for (const [address, back] of [
    ['https://example.com/loaded', true],
    [null, false],
  ] as const) {
    if (address) workspace.openPage(address)
    else workspace.openWebsite()
    const tab = workspace.tabs.at(-1)
    if (!tab) throw new Error('no web tab was opened')
    kept.shown = false
    const app = mount(WebTab, {
      target,
      props: {
        tab,
        focused: true,
        get shown() {
          return kept.shown
        },
      },
    })
    flushSync()
    await frames()
    asked.length = 0
    kept.shown = true
    flushSync()
    await frames()
    const field = target.querySelector<HTMLInputElement>('.web input')
    if (address) expect(document.activeElement === field, address).toBe(false)
    else await vi.waitFor(() => expect(document.activeElement).toBe(field), { timeout: 3000, interval: 0 })
    expect(
      asked.filter((one) => one.command === 'keyboard_back').map((one) => one.args),
      address ?? 'a new tab',
    ).toEqual(back ? [{ tab: tab.id }] : [])
    if (!address) {
      await elapse(1200)
      expect(document.activeElement, 'the sun leaves the address the keyboard').toBe(field)
    }
    void unmount(app)
    workspace.close(tab.id)
  }
})
test('a web tab left with its page holding the keyboard gives it back to the page, not the address it was typed in before', async () => {
  window.dispatchEvent(new Event('pointerup'))
  await launched()
  workspace.openPage('https://example.com/typed-then-clicked')
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no web tab was opened')
  const { kept } = await import('./kept.svelte')
  kept.shown = true
  const app = mount(WebTab, {
    target,
    props: {
      tab,
      focused: true,
      get shown() {
        return kept.shown
      },
    },
  })
  flushSync()
  await frames()
  const field = target.querySelector<HTMLInputElement>('.web input')
  if (!field) throw new Error('no address field')
  field.focus()
  const away = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  field.blur()
  document.documentElement.setAttribute('data-keyboard-in-page', '')
  await frames()
  away.mockRestore()
  document.documentElement.removeAttribute('data-keyboard-in-page')
  kept.shown = false
  flushSync()
  await frames()
  kept.shown = true
  flushSync()
  await frames()
  expect(document.activeElement).not.toBe(field)
  void unmount(app)
  workspace.close(tab.id)
})
test('a web tab kept while another of its pane is in front hides its page and comes back in place, mounted all along', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no web tab was opened')
  pages.of(tab.id).url = 'https://example.com/kept'
  const { kept } = await import('./kept.svelte')
  kept.shown = true
  const app = mount(WebTab, {
    target,
    props: {
      tab,
      focused: true,
      get shown() {
        return kept.shown
      },
    },
  })
  flushSync()
  await onScreen(tab)
  const hole = document.querySelector('.hole')
  const pane = asked.filter((one) => one.command === 'web_place').at(-1)?.args.pane
  asked.length = 0
  kept.shown = false
  flushSync()
  await frames()
  expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args).toMatchObject({ visible: false })
  asked.length = 0
  window.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }))
  await frames()
  expect(
    asked.filter((one) => (one.command === 'web_place' || one.command === 'web_shot') && one.args.tab === tab.id),
  ).toEqual([])
  kept.shown = true
  flushSync()
  await frames()
  expect(document.querySelector('.hole')).toBe(hole)
  expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args).toMatchObject({ visible: true, pane })
  void unmount(app)
})
test('no press takes a picture of a page: words typed beside it, a chord, a switch of tabs or a click', async () => {
  const { app } = await opened('https://example.com/typed-beside')
  const field = document.createElement('textarea')
  document.body.append(field)
  onTestFinished(() => field.remove())
  asked.length = 0
  for (const key of ['h', 'e', 'y', 'Backspace', 'Enter']) {
    field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await frames()
  }
  expect(asked.map((one) => one.command)).not.toContain('web_shot')
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }))
  window.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  await frames()
  expect(asked.map((one) => one.command)).not.toContain('web_shot')
  void unmount(app)
})
test('a refused address is not a page that has gone', async () => {
  const { tab, app } = await opened('https://example.com/refused')
  refuses = 'web_navigate'
  await pages.go(tab.id, 'https://example.com/elsewhere')
  refuses = null
  expect(pages.of(tab.id).live).toBe(true)
  refuses = 'web_step'
  await pages.step(tab.id, 'back')
  refuses = null
  expect(pages.of(tab.id).live).toBe(true)
  void unmount(app)
})
test('a page the window has given up on is still put out of sight', async () => {
  const { tab, app } = await opened('https://example.com/given-up')
  refuses = 'web_place'
  await pages.place(tab.id, { x: 0, y: 40, width: 800, height: 560 }, true)
  refuses = null
  expect(pages.of(tab.id).live).toBe(false)
  asked.length = 0
  void unmount(app)
  flushSync()
  await frames()
  expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args.visible).toBe(false)
  expect(pages.of(tab.id).shown).toBe(false)
})
test('a build the crate refuses leaves no page behind it', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/refused-build'
  refuses = 'web_open'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  flushSync()
  await frames()
  await vi.waitFor(() => expect(pages.of(tab.id).openable).toBe(false), { timeout: 10_000, interval: 0 })
  refuses = null
  expect(pages.of(tab.id).live).toBe(false)
  const closed = asked.filter((one) => one.command === 'web_close').at(-1)
  expect(closed?.args.keep).toBe(false)
  void unmount(app)
})
test('the still picture goes with the pane it was taken for', async () => {
  const { tab, app } = await opened('https://example.com/still')
  const shot = 'data:image/png;base64,iVBORw0KGgo='
  pages.of(tab.id).shot = shot
  flushSync()
  const hole = target.querySelector('.hole')
  expect(hole?.getAttribute('style')).toContain(shot)
  void unmount(app)
  flushSync()
  await frames()
  expect(document.querySelector('.hole')).toBe(null)
  expect(document.body.innerHTML).not.toContain(shot)
})
test('a picture of the page goes when the page is shown at another size', async () => {
  const { tab, app } = await opened('https://example.com/resized')
  const shot = 'data:image/png;base64,iVBORw0KGgo='
  const pane = pages.of(tab.id).pane
  if (!pane) throw new Error('the page was never placed')
  pages.of(tab.id).shot = shot
  await pages.place(tab.id, pane, true)
  expect(pages.of(tab.id).shot).toBe(shot)
  await pages.place(tab.id, { ...pane, height: pane.height - 78 }, true)
  expect(pages.of(tab.id).shot).toBeNull()
  void unmount(app)
})
describe('a page held still while its hole moves, and let go', () => {
  for (const cutting of [true, false] as const) {
    test(cutting ? 'cut' : 'out of the way', async () => {
      cuts = cutting
      const { tab, app } = await opened(`https://example.com/still-${String(cutting)}`)
      const page = pages.of(tab.id)
      page.shot = 'data:image/png;base64,iVBORw0KGgo='
      page.shotAt = Date.now()
      await settle()
      await frames()
      const hole = document.querySelector('.hole')
      if (!hole) throw new Error('no hole')
      onTestFinished(async () => {
        hole.removeAttribute('data-box')
        await pages.letGo()
        void unmount(app)
      })
      const shown = asked.filter((one) => one.command === 'web_place').at(-1)?.args.pane
      asked.length = 0
      await pages.holdStill()
      await settle()
      const held = asked.filter((one) => one.command === 'web_place')
      expect(held.at(-1)?.args).toMatchObject(
        cutting
          ? { visible: true, cut: { all: true } }
          : { visible: true, cut: { all: true }, pane: { x: -OUT_OF_THE_WAY } },
      )
      expect(hole.classList.contains('still')).toBe(true)
      asked.length = 0
      for (const [step, scale] of [0.9, 0.7, 0.5].entries()) {
        hole.setAttribute(
          'data-box',
          JSON.stringify({
            x: 30 * (step + 1),
            y: 40 + 20 * (step + 1),
            width: 800 * scale,
            height: 560 * scale,
          }),
        )
        await settle()
        await frames()
      }
      expect(asked.filter((one) => one.command === 'web_place')).toEqual([])
      hole.removeAttribute('data-box')
      await pages.letGo()
      await settle()
      await frames()
      expect(asked.filter((one) => one.command === 'web_place').at(-1)?.args).toMatchObject({
        visible: true,
        cut: null,
        pane: shown,
      })
      expect(page.heldAt).toBe(null)
    })
  }
})
describe('a page held still whose tab another takes the place of meanwhile is not put back when let go', () => {
  for (const cutting of [true, false] as const) {
    test(cutting ? 'cut' : 'out of the way', async () => {
      cuts = cutting
      const { tab, app } = await opened(`https://example.com/taken-${String(cutting)}`)
      const page = pages.of(tab.id)
      page.shot = 'data:image/png;base64,iVBORw0KGgo='
      page.shotAt = Date.now()
      await settle()
      await frames()
      await pages.holdStill()
      await settle()
      void unmount(app)
      flushSync()
      await frames()
      asked.length = 0
      await pages.letGo()
      await settle()
      await frames()
      const shown = asked.filter(
        (one) =>
          one.command === 'web_place' &&
          one.args.tab === tab.id &&
          one.args.visible === true &&
          !(one.args.cut as { all?: boolean } | null)?.all,
      )
      expect(shown).toEqual([])
      expect(page.heldAt).toBe(null)
    })
  }
})
test('a hole with no room puts its page out of sight, and the room back brings it back', async () => {
  const { tab, app } = await opened('https://example.com/no-room')
  const hole = target.querySelector('.hole')
  if (!hole) throw new Error('no hole')
  asked.length = 0
  hole.setAttribute('data-box', JSON.stringify({ x: 0, y: 40, width: 800, height: 0 }))
  resized(hole)
  await frames()
  const hidden = asked.filter((one) => one.command === 'web_place')
  expect(hidden.at(-1)?.args.visible).toBe(false)
  expect(pages.of(tab.id).onScreen).toBe(true)
  asked.length = 0
  hole.setAttribute('data-box', JSON.stringify({ x: 0, y: 40, width: 800, height: 560 }))
  resized(hole)
  await frames()
  const shown = asked.filter((one) => one.command === 'web_place')
  expect(shown.at(-1)?.args.visible).toBe(true)
  expect(shown.at(-1)?.args.pane).toEqual({ x: 0, y: 40, width: 800, height: 560 })
  void unmount(app)
})
test('a screen of another scale places the page again', async () => {
  const { app } = await opened('https://example.com/scale')
  const scale = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')
  asked.length = 0
  window.dispatchEvent(new Event('resize'))
  await frames()
  expect(asked.filter((one) => one.command === 'web_place')).toHaveLength(0)
  Object.defineProperty(window, 'devicePixelRatio', { value: 1.5, configurable: true })
  try {
    window.dispatchEvent(new Event('resize'))
    await frames()
    expect(asked.filter((one) => one.command === 'web_place')).toHaveLength(1)
  } finally {
    if (scale) Object.defineProperty(window, 'devicePixelRatio', scale)
    else Reflect.deleteProperty(window, 'devicePixelRatio')
  }
  void unmount(app)
})
test('a tab turned Separate is built again once, in its own store, and stays', async () => {
  await launched()
  workspace.openWebsite()
  const tab = workspace.tabs.at(-1)
  if (!tab) return
  pages.of(tab.id).url = 'https://example.com/apart'
  const app = mount(WebTab, { target, props: { tab, focused: true } })
  flushSync()
  await onScreen(tab)
  asked.length = 0
  let built: () => void = () => undefined
  holding = new Promise<void>((go) => (built = go))
  answersLooks = 1
  const own = '3f9a0c17e2b4d685'
  tab.apart = own
  flushSync()
  const fromMenu = pages.rehouse(tab.id, own, 'kept apart')
  await elapse(1000)
  built()
  holding = null
  await frames()
  await fromMenu
  await frames()
  const said = asked.map((one) => one.command)
  expect(said.filter((one) => one === 'web_open')).toHaveLength(1)
  expect(said.lastIndexOf('web_close')).toBeLessThan(said.lastIndexOf('web_open'))
  expect(asked.filter((one) => one.command === 'web_open').at(-1)?.args).toMatchObject({
    profile: { store: `note_${own}` },
  })
  expect(pages.of(tab.id).live).toBe(true)
  void unmount(app)
  pages.forget(tab.id)
})
test('a key pressed in a dialog over the page, or already taken, is not the page’s', async () => {
  const { app } = await opened('https://example.com/under-a-dialog')
  const dialog = document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  const field = document.createElement('input')
  dialog.append(field)
  document.body.append(dialog)
  onTestFinished(() => dialog.remove())
  asked.length = 0
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'F12', bubbles: true }))
  const taken = new KeyboardEvent('keydown', { key: 'F12', cancelable: true })
  taken.preventDefault()
  window.dispatchEvent(taken)
  await frames()
  expect(asked.map((one) => one.command)).not.toContain('web_devtools')
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F12', cancelable: true }))
  await frames()
  expect(asked.map((one) => one.command)).toContain('web_devtools')
  void unmount(app)
})
