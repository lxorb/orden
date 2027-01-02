import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import type { Tab } from '../../src/lib/workspace/src/api'
import { kept } from './kept.svelte'
import { elapseAnswered } from './settle'

const world = vi.hoisted(() => ({
  asked: [] as { command: string; args: Record<string, unknown> }[],
  hears: new Map<string, (said: unknown) => void>(),
  owed: new Set<Promise<unknown>>(),
  building: null as Promise<void> | null,
  refuses: '',
  surfaces: 0,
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
      const id = `surface-${world.surfaces++}`
      return world.refuses === command
        ? Promise.reject(new Error('refused'))
        : (world.building ?? Promise.resolve()).then(() => id)
    }
    const answer = Promise.resolve(command === 'web_downloads' ? [] : undefined)
    if (command === 'web_shot') {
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
globalThis.ResizeObserver = class {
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
document.hasFocus = () => true
const { startup } = await import('../../src/lib/launch/src/api')
const { pages } = await import('../../src/lib/web-tab/src/pages.svelte')
const { default: WebTab } = await import('../../src/lib/web-tab/src/WebTab.svelte')
const { stepRegionFocus, workspace } = await import('../../src/lib/workspace/src/api')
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
  Object.assign(world, { building: null, refuses: '' })
  kept.shown = true
  kept.focused = true
})
afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
})
const frames = (ms = 300) => {
  flushSync()
  return elapseAnswered(ms, world.owed)
}
const soon = (holds: () => void) => vi.waitFor(holds, { timeout: 10_000, interval: 0 })
const commands = () => asked.map((one) => one.command)
const element = () => {
  const all = document.querySelectorAll<HTMLElement>('embed')
  expect(all.length).toBeLessThan(2)
  return all[0] ?? null
}
const inTab = () => element()?.parentElement?.matches('.hole') === true
const seen = () => {
  const { visibility, transform } = element()!.style
  return transform ? `${visibility} unseen` : visibility
}
const aside = () => element()?.parentElement?.matches('[aria-hidden]') === true
function draw(tab: Tab) {
  const props = {
    tab,
    get focused() {
      return kept.focused
    },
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
  onTestFinished(async () => {
    await leave()
    pages.forget(tab.id)
  })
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
test('a tab left keeps its page out of sight, and comes back to it without building one', async () => {
  const { tab, leave } = await opened()
  const before = element()
  expect(inTab()).toBe(true)
  await leave()
  await frames()
  expect(aside()).toBe(true)
  expect(seen()).toBe('hidden')
  expect(commands()).not.toContain('web_close')
  pages.of(tab.id).shot = 'data:image/jpeg;base64,AA=='
  draw(tab)
  expect(document.querySelector<HTMLImageElement>('.hole > img')?.src).toBe('data:image/jpeg;base64,AA==')
  await frames(1000)
  expect(document.querySelector('.hole > img')).toBeNull()
  await frames()
  expect(inTab()).toBe(true)
  expect(element()).toBe(before)
  expect(commands()).not.toContain('web_open')
  kept.shown = false
  await frames()
  expect(pages.of(tab.id).shown).toBe(false)
  const given: string[] = []
  before?.addEventListener('focus', () => given.push(seen()))
  kept.shown = true
  await frames()
  expect(given).toEqual(['visible'])
  expect(inTab()).toBe(true)
  expect(element()).toBe(before)
})
test('a page lent to an agent is drawn out of sight while its tab is behind', async () => {
  const { tab } = await opened()
  const { lend, unlend } = await import('../../src/lib/web-tab/src/lending')
  await lend(tab.id, { url: null, path: null, own: null })
  expect(inTab()).toBe(true)
  kept.shown = false
  await frames()
  expect([inTab(), seen()]).toEqual([true, 'visible unseen'])
  unlend(tab.id)
  await frames()
  expect([inTab(), seen()]).toEqual([true, 'hidden'])
  await lend(tab.id, { url: null, path: null, own: null })
  expect([inTab(), seen()]).toEqual([true, 'visible unseen'])
  kept.shown = true
  await frames()
  expect(inTab()).toBe(true)
})
test('a tab left is pictured out of sight before its page is hidden, and not when it is picked again meanwhile', async () => {
  const { tab } = await opened()
  kept.shown = false
  flushSync()
  expect([inTab(), seen()]).toEqual([true, 'visible unseen'])
  await frames()
  expect(commands()).toContain('web_shot')
  expect([inTab(), seen()]).toEqual([true, 'hidden'])
  kept.shown = true
  flushSync()
  kept.shown = false
  flushSync()
  kept.shown = true
  flushSync()
  expect([inTab(), seen()]).toEqual([true, 'visible'])
  await frames()
  expect([inTab(), seen()]).toEqual([true, 'visible'])
  expect(pages.of(tab.id).stance.posing).toBe(false)
})
test.each([
  ['crashed', (tab: string) => said(tab, { at: 'crashed', url: 'https://example.com/' })],
  ['did not arrive', (tab: string) => said(tab, { at: 'failed', url: 'https://example.com/', why: 'refused' })],
  ['is put away', (tab: string) => void pages.park(tab)],
  ['is closed with its tab', (tab: string) => pages.forget(tab)],
])('the element of a page that %s goes with it', async (_, end) => {
  const { tab } = await opened()
  kept.shown = false
  await frames()
  expect(element()).not.toBeNull()
  end(tab.id)
  await frames()
  await soon(() => expect(commands()).toContain('web_close'))
  expect(element()).toBeNull()
})
function said(tab: string, load: object): void {
  world.hears.get('orden://web-tab')?.({ tab, url: '', title: '', back: false, forward: false, load })
}
function beside(name: string, page: Element): HTMLElement {
  const box = document.createElement('div')
  box.dataset.region = name
  box.append(document.createElement('button'))
  page[name === 'tabs' ? 'before' : 'after'](box)
  return box
}
async function betweenRegions() {
  await opened()
  const page = document.querySelector<HTMLElement>('.web')!
  page.dataset.region = 'editor'
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([ROOM] as unknown as DOMRectList)
  onTestFinished(() => void vi.restoreAllMocks())
  beside('tabs', page).querySelector('button')!.focus()
  beside('right', page)
  const at = () => document.activeElement?.closest<HTMLElement>('[data-region]')?.dataset.region
  return { at }
}
test('F6 steps the keyboard into the page, where it was, and out of it to the part after or before it', async () => {
  const { at } = await betweenRegions()
  for (const [way, after] of [[1, 'right'] as const, [-1, 'tabs'] as const]) {
    expect(stepRegionFocus(way)).toBe(true)
    expect(document.activeElement).toBe(element())
    expect(stepRegionFocus(way)).toBe(true)
    expect(at()).toBe(after)
  }
})
test('a press on the page makes its tab the one worked in and leaves the keyboard with the page', async () => {
  const { tab, field } = await opened()
  workspace.openPage('https://example.com/other')
  expect(workspace.active?.id).not.toBe(tab.id)
  kept.focused = false
  flushSync()
  field.focus()
  element()?.focus()
  const left = vi.fn()
  element()?.addEventListener('blur', left)
  expect(workspace.active?.id).toBe(tab.id)
  kept.focused = true
  await frames()
  expect(document.activeElement).toBe(element())
  expect(left).not.toHaveBeenCalled()
})
test('the address a key asked for right after a press on the page keeps the keyboard', async () => {
  const { tab, field } = await opened()
  const { hearHere } = await import('../../src/lib/windows/src/api')
  const kept = world.hears.get('orden://web-passed')
  onTestFinished(() => {
    if (kept) world.hears.set('orden://web-passed', kept)
  })
  await hearHere('orden://web-passed', () => field.focus())
  element()?.focus()
  world.hears.get('orden://web-passed')?.({ tab: tab.id, key: 'address' })
  await frames()
  expect(document.activeElement).toBe(field)
})
test('a page that fills the screen is named with the way out for a few seconds, and again at the top edge', async () => {
  const { tab } = await opened('https://film.example/watch')
  const way = () => document.querySelector('.way')?.textContent.trim() ?? null
  const WORDS = 'film.example is full screen. Hold Esc to leave.'
  pages.of(tab.id).filling = true
  await frames()
  expect(way()).toBe(WORDS)
  await frames(6000)
  expect(way()).toBeNull()
  document.querySelector('.edge')?.dispatchEvent(new PointerEvent('pointerenter'))
  await frames()
  expect(way()).toBe(WORDS)
  pages.of(tab.id).filling = false
  await frames()
  expect(way()).toBeNull()
})
test('F6 steps through the bar of a tab whose page is not there', async () => {
  world.building = new Promise(() => undefined)
  const { at } = await betweenRegions()
  const walked = [1, 1].map((way) => (stepRegionFocus(way), at()))
  expect(walked).toEqual(['editor', 'right'])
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
  expect(aside()).toBe(true)
  expect(seen()).toBe('hidden')
  expect(pages.of(tab.id).shown).toBe(false)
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
  expect(element()).toBeNull()
})
test('what is dragged over a page is heard by its tab, and the page is pressed again when it ends', async () => {
  const { tab } = await opened()
  const covered = () => element()?.parentElement?.querySelector('.cover') != null
  expect(covered()).toBe(false)
  workspace.panes.dragging = { tabId: tab.id }
  await frames()
  expect(covered()).toBe(true)
  workspace.panes.dropped()
  await frames()
  expect(covered()).toBe(false)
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
  if (page) expect(document.activeElement).toBe(element())
  else await soon(() => expect(document.activeElement).toBe(field))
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
