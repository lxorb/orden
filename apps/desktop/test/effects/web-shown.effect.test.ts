import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import type { Tab } from '../../src/lib/workspace/src/api'
import { brokeAsMeant } from '../invariants'
import { kept } from './kept.svelte'
import { elapseAnswered } from './settle'

const world = vi.hoisted(() => ({
  asked: [] as { command: string; args: Record<string, unknown> }[],
  hears: new Map<string, (said: unknown) => void>(),
  owed: new Set<Promise<unknown>>(),
  building: null as Promise<void> | null,
  refuses: '',
  cuts: false,
}))
const { asked } = world
vi.mock('../../src/lib/platform/src/tauri', () => ({
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args: Record<string, unknown>) => {
    asked.push({ command, args })
    if (command === 'web_open') {
      world.hears.get('orden://web-tab')?.({
        tab: args.tab,
        url: '',
        title: '',
        back: false,
        forward: false,
        load: { at: 'shown', more: false },
      })
      if (world.building) return world.building
    }
    if (command === world.refuses) return Promise.reject(new Error('refused'))
    if (command === 'web_watch_drawing' && args.on === true) {
      void Promise.resolve().then(() => world.hears.get('orden://web-drew')?.({ tab: args.tab, picture: '' }))
    }
    const answer = Promise.resolve(command === 'web_place' ? world.cuts : command === 'web_downloads' ? [] : undefined)
    if (command === 'web_place') {
      world.owed.add(answer)
      void answer.finally(() => world.owed.delete(answer))
    }
    return answer
  },
}))
Object.assign(window, {
  __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
  __TAURI_INTERNALS__: {
    metadata: { currentWindow: { label: 'main' } },
    transformCallback: (tell: unknown) => tell,
    invoke: (_: string, { event, handler }: { event: string; handler: (event: { payload: unknown }) => void }) => {
      world.hears.set(event, (said) => handler({ payload: said }))
      return Promise.resolve(0)
    },
  },
})
const observers = new Set<() => void>()
globalThis.ResizeObserver = class {
  constructor(heard: ResizeObserverCallback) {
    observers.add(() => heard([], this))
  }
  observe = () => undefined
  unobserve = () => undefined
  disconnect = () => undefined
}
const ROOM = { x: 0, y: 40, width: 800, height: 560 }
Element.prototype.getBoundingClientRect = function box(this: Element) {
  const given = this.getAttribute('data-box')
  const { x, y, width, height } = given
    ? (JSON.parse(given) as typeof ROOM)
    : this.classList.contains('hole')
      ? ROOM
      : { x: 0, y: 0, width: 0, height: 0 }
  return new DOMRect(x, y, width, height)
}
Element.prototype.getAnimations = () => []
let over: Element | null = null
document.elementFromPoint = () => over ?? document.querySelector('.hole')
document.hasFocus = () => true
const { startup } = await import('../../src/lib/launch/src/api')
const { pages } = await import('../../src/lib/web-tab/src/pages.svelte')
const { OUT_OF_THE_WAY } = await import('../../src/lib/web-tab/src/placing')
const { default: WebTab } = await import('../../src/lib/web-tab/src/WebTab.svelte')
const { stepRegionFocus, workspace } = await import('../../src/lib/workspace/src/api')
const { IN_A_PAGE } = await import('../../src/lib/platform/src/api')
const { layer: open, overlays, replay } = await import('../../src/lib/ui-kit/src/api')
await Promise.all([
  import('../../src/lib/web-tab/src/visited'),
  import('../../src/lib/web-tab/src/web-data.svelte'),
  import('../../src/lib/web-tab/src/merged'),
  import('../../src/lib/web-tab/src/keys'),
  import('../../src/lib/web-tab/src/downloads.svelte'),
])
beforeEach(() => {
  const clocks = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] as const
  vi.useFakeTimers({ toFake: [...clocks, 'requestAnimationFrame', 'cancelAnimationFrame'] })
  over = null
  Object.assign(world, { building: null, refuses: '', cuts: false })
  kept.shown = true
})
afterEach(() => {
  document.body.replaceChildren()
  observers.clear()
  vi.useRealTimers()
})
const frames = (ms = 300) => {
  flushSync()
  return elapseAnswered(ms, world.owed)
}
const soon = (holds: () => void) => vi.waitFor(holds, { timeout: 10_000, interval: 0 })
const commands = () => asked.map((one) => one.command)
const placed = () => asked.filter((one) => one.command === 'web_place').at(-1)?.args
const cut = () =>
  (placed()?.cut ?? null) as { all: boolean; hollows: { x: number; y: number; width: number; height: number }[] } | null
const away = () => (placed()?.pane as { x: number } | undefined)?.x === -OUT_OF_THE_WAY
const whole = () => placed()?.visible === true && !cut() && !away()
function draw(tab: Tab) {
  const props = {
    tab,
    focused: true,
    get shown() {
      return kept.shown
    },
  }
  const app = mount(WebTab, { target: document.body, props })
  let gone = false
  const leave = async () => {
    if (!gone) await unmount(app)
    gone = true
  }
  onTestFinished(leave)
  flushSync()
  return leave
}
async function opened(address: string | null = 'https://example.com/') {
  startup.reset()
  const ready = startup.shown()
  await frames()
  await ready
  if (address) workspace.openPage(address)
  else workspace.openWebsite()
  const tab = workspace.tabs.at(-1)!
  const leave = draw(tab)
  await frames()
  if (address && !world.building) await soon(() => expect(pages.of(tab.id).shown).toBe(true))
  await frames()
  asked.length = 0
  return { tab, leave, field: document.querySelector<HTMLInputElement>('.web input')! }
}
function layer(kind: string, box = { x: 100, y: 140, width: 240, height: 200 }): HTMLElement {
  const made = document.body.appendChild(document.createElement('div'))
  made.className = kind
  made.setAttribute('data-box', JSON.stringify(box))
  return made
}
test('a tab left keeps its page out of sight, and comes back to it without building one', async () => {
  const { tab, leave } = await opened()
  await leave()
  await frames()
  expect(placed()?.visible).toBe(false)
  expect(commands()).not.toContain('web_close')
  draw(tab)
  await frames()
  expect(whole()).toBe(true)
  expect(commands()).not.toContain('web_open')
  kept.shown = false
  await frames()
  expect(placed()?.visible).toBe(false)
  kept.shown = true
  await frames()
  expect(whole()).toBe(true)
})
function beside(name: string, page: Element): HTMLElement {
  const box = document.createElement('div')
  box.dataset.region = name
  box.append(document.createElement('button'))
  page[name === 'tabs' ? 'before' : 'after'](box)
  return box
}
async function betweenRegions() {
  const { tab } = await opened()
  const page = document.querySelector<HTMLElement>('.web')!
  page.dataset.region = 'editor'
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([ROOM] as unknown as DOMRectList)
  onTestFinished(() => void vi.restoreAllMocks())
  beside('tabs', page).querySelector('button')!.focus()
  beside('right', page)
  const at = () => document.activeElement?.closest<HTMLElement>('[data-region]')?.dataset.region
  return { tab, at }
}
test('F6 steps the keyboard into the page, where it was, and out of it to the part after or before it', async () => {
  const { tab, at } = await betweenRegions()
  for (const [way, after] of [[1, 'right'] as const, [-1, 'tabs'] as const]) {
    asked.length = 0
    expect(stepRegionFocus(way)).toBe(true)
    await vi.waitFor(() =>
      expect(asked).toMatchObject([{ command: 'keyboard_wants', args: { tab: tab.id, layers: 0 } }]),
    )
    ;(document.activeElement as HTMLElement).blur()
    document.documentElement.setAttribute(IN_A_PAGE, '')
    expect(stepRegionFocus(way)).toBe(true)
    expect(at()).toBe(after)
    document.documentElement.removeAttribute(IN_A_PAGE)
  }
})
test('a press on the page takes the keyboard from the address one was writing', async () => {
  const { tab, field } = await opened()
  field.focus()
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
  world.hears.get('orden://web-chosen')?.({ tab: tab.id, press: 1 })
  await frames()
  expect(asked.filter((one) => one.command === 'keyboard_wants').at(-1)?.args).toMatchObject({ tab: tab.id })
  expect(document.activeElement).not.toBe(field)
})
test('the address a key asked for right after a press on the page keeps the keyboard', async () => {
  const { tab, field } = await opened()
  const { hearHere } = await import('../../src/lib/windows/src/api')
  const kept = world.hears.get('orden://web-passed')
  onTestFinished(() => {
    if (kept) world.hears.set('orden://web-passed', kept)
  })
  await hearHere('orden://web-passed', () => field.focus())
  world.hears.get('orden://web-chosen')?.({ tab: tab.id, press: 1 })
  world.hears.get('orden://web-passed')?.({ tab: tab.id, key: 'address' })
  await frames()
  expect(document.activeElement).toBe(field)
})
test('F6 steps through the bar of a tab whose page is not there', async () => {
  world.building = new Promise(() => undefined)
  const { at } = await betweenRegions()
  asked.length = 0
  const walked = [1, 1].map((way) => (stepRegionFocus(way), at()))
  expect(walked).toEqual(['editor', 'right'])
  expect(commands()).not.toContain('keyboard_wants')
})
test("a page's F6 goes to the address under a tab's card, and stays with a menu that is open", async () => {
  const { field } = await opened()
  const f6 = { key: 'F6', code: 'F6', ctrl: false, shift: false, alt: false, repeat: false, down: true }
  const shut = open('app', true, () => undefined)
  replay(f6)
  expect(document.activeElement).not.toBe(field)
  shut()
  onTestFinished(overlays.peek('app', () => undefined))
  replay(f6)
  expect(document.activeElement).toBe(field)
})
test('a page that arrives after its pane has gone is never shown', async () => {
  let land!: () => void
  world.building = new Promise((go) => (land = go))
  const { tab, leave } = await opened()
  await leave()
  await frames()
  land()
  await soon(() => expect(pages.of(tab.id).live).toBe(true))
  await frames()
  expect(asked.filter((one) => one.command === 'web_place' && one.args.visible)).toEqual([])
  expect(pages.of(tab.id).shown).toBe(false)
})
test('a page the window gave up on is opened and shown again, with nothing else to set it going', async () => {
  const { tab } = await opened()
  world.refuses = 'web_place'
  await pages.show(tab.id, 'https://example.com/', { ...ROOM, y: 41 })
  world.refuses = ''
  expect(pages.of(tab.id).live).toBe(false)
  await frames()
  await soon(() => expect(commands()).toContain('web_open'))
  await soon(() => expect(whole()).toBe(true))
})
test('a build that is refused leaves no page behind it', async () => {
  world.refuses = 'web_open'
  world.building = null
  workspace.openPage('https://example.com/refused')
  const tab = workspace.tabs.at(-1)!
  draw(tab)
  await frames()
  await soon(() => expect(pages.of(tab.id).life.at).toBe('over'))
  expect(pages.of(tab.id).live).toBe(false)
  expect(asked.filter((one) => one.command === 'web_close').at(-1)?.args.keep).toBe(false)
})
test.each([
  ['a menu', 'orden-layer', { hollows: [{ x: 100, y: 100, width: 240, height: 200 }] }],
  ['a dimming scrim', 'orden-scrim', { all: true }],
])('%s over a page is never under it, and the page is whole again as it goes', async (_, kind, hollow) => {
  for (const cuts of [true, false]) {
    world.cuts = cuts
    const { leave } = await opened()
    for (const stays of [0, 5_000]) {
      const shown = layer(kind)
      await frames()
      if (cuts || kind === 'orden-layer') expect(cut()).toMatchObject(hollow)
      else expect(away()).toBe(true)
      await frames(stays)
      shown.remove()
      await frames()
      expect(whole()).toBe(true)
    }
    layer(kind, { x: 820, y: 10, width: 200, height: 120 })
    await frames()
    expect(whole()).toBe(true)
    await leave()
  }
})
test('something over a page that is no layer is said as a broken rule', async () => {
  await opened()
  over = document.body.appendChild(document.createElement('div'))
  const law = 'everything over a web page that shows is a layer'
  expect(() => observers.forEach((tell) => tell())).toThrow(`invariant broken: ${law}`)
  brokeAsMeant(law)
  over = null
})
test('a page makes way for a drag over the panes and comes back when it ends', async () => {
  const { tab } = await opened()
  workspace.panes.dragging = { tabId: tab.id }
  await frames()
  expect(away()).toBe(true)
  workspace.panes.dropped()
  await frames()
  expect(whole()).toBe(true)
})
test('a half-typed address comes back with the keyboard and the caret where they were', async () => {
  window.dispatchEvent(new Event('pointerup'))
  const { field } = await opened()
  field.focus()
  field.value = 'exam'
  field.setSelectionRange(2, 2)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  kept.shown = false
  flushSync()
  field.blur()
  await frames()
  kept.shown = true
  await frames()
  expect(document.activeElement).toBe(field)
  expect([field.value, field.selectionStart]).toEqual(['exam', 2])
})
test.each([
  ['https://example.com/loaded', true],
  [null, false],
])('a tab of %s shown gives the keyboard to its page: %s, or else to its address', async (address, page) => {
  window.dispatchEvent(new Event('pointerup'))
  kept.shown = false
  startup.reset()
  const ready = startup.shown()
  await frames()
  await ready
  asked.length = 0
  if (address) workspace.openPage(address)
  else workspace.openWebsite()
  const tab = workspace.tabs.at(-1)!
  draw(tab)
  await frames()
  kept.shown = true
  await frames()
  const field = document.querySelector('.web input')
  if (page) expect(document.activeElement).not.toBe(field)
  else await soon(() => expect(document.activeElement).toBe(field))
  expect(asked.filter((one) => one.command === 'keyboard_wants').at(-1)?.args.tab ?? null).toBe(page ? tab.id : null)
})
test('a key pressed in a dialog over the page, or already taken, is not for the page', async () => {
  await opened()
  const dialog = document.body.appendChild(document.createElement('div'))
  dialog.setAttribute('role', 'dialog')
  const press = (on: EventTarget, taken = false) => {
    const event = new KeyboardEvent('keydown', { key: 'F12', bubbles: true, cancelable: true })
    if (taken) event.preventDefault()
    on.dispatchEvent(event)
  }
  press(dialog)
  press(window, true)
  await frames()
  expect(commands()).not.toContain('web_devtools')
  press(window)
  await frames()
  expect(commands()).toContain('web_devtools')
})
