import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import type { Cut } from '../../src/lib/web-tab/src/covers'
import { elapseAnswered } from './settle'

interface Drawn {
  width: number
  height: number
  alpha?: number
}
const FITS: Drawn = { width: 1600, height: 1120 }
const HALF: Drawn = { width: 1600, height: 560 }
const CLEAR: Drawn = { ...FITS, alpha: 0 }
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
const pictures = new Map<string, Drawn | null>()
let engine: Drawn | null | 'refuses' = FITS
let count = 0
function pictured(drawn: Drawn | null, kind = 'png'): string {
  const made = `data:image/${kind};base64,P${String(++count)}`
  pictures.set(made, drawn)
  return made
}
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args: Record<string, unknown>) => {
    asked.push({ command, args })
    if (command === 'web_open') hears.get('orden://web-painted')?.({ payload: { tab: args.tab, url: args.url } })
    if (command === 'web_shot') return Promise.resolve(engine === 'refuses' ? null : pictured(engine))
    if (command === 'web_place') return owe('hollows')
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
class Picture {
  src = ''
  naturalWidth = 0
  naturalHeight = 0
  decode(): Promise<void> {
    const drawn = pictures.get(this.src)
    if (!drawn) return Promise.reject(new Error('The source image cannot be decoded.'))
    this.naturalWidth = drawn.width
    this.naturalHeight = drawn.height
    return Promise.resolve()
  }
}
vi.stubGlobal('Image', Picture)
HTMLCanvasElement.prototype.getContext = (() => {
  let alpha = 255
  return {
    drawImage: (one: Picture) => (alpha = pictures.get(one.src)?.alpha ?? 255),
    getImageData: () => ({ data: [255, 255, 255, alpha] }),
  }
}) as unknown as typeof HTMLCanvasElement.prototype.getContext
const resizes = new Set<() => void>()
globalThis.ResizeObserver = class {
  constructor(heard: ResizeObserverCallback) {
    resizes.add(() => heard([], this))
  }
  observe = () => undefined
  unobserve = () => undefined
  disconnect = () => undefined
}
const ROOM = { x: 0, y: 40, width: 800, height: 560 }
let room = ROOM
Element.prototype.getBoundingClientRect = function box(this: Element): DOMRect {
  const given = this.getAttribute('data-box')
  const rect = given
    ? (JSON.parse(given) as typeof ROOM)
    : this.classList.contains('hole')
      ? room
      : { x: 0, y: 0, width: 0, height: 0 }
  return { ...rect, left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height } as DOMRect
}
Element.prototype.getAnimations = () => []
document.elementFromPoint = () => document.querySelector('.hole')
const { workspace } = await import('../../src/lib/workspace/src/api')
const { pages } = await import('../../src/lib/web-tab/src/pages.svelte')
const { startup } = await import('../../src/lib/launch/src/api')
const WebTab = (await import('../../src/lib/web-tab/src/WebTab.svelte')).default
await Promise.all([
  import('../../src/lib/web-tab/src/still'),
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
  engine = FITS
  room = ROOM
  vi.stubGlobal('devicePixelRatio', 2)
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  target.remove()
  resizes.clear()
  vi.useRealTimers()
})
const URL = 'https://example.com/game'
const REACH = 76
const CARD = { x: 480, y: 500, width: 300, height: 60 }
const TIP = { x: 100, y: 10, width: 120, height: 24 }
function noticed(box = CARD): void {
  const card = document.createElement('div')
  card.className = 'orden-bubble'
  card.setAttribute('data-box', JSON.stringify(box))
  card.style.boxShadow = '0px 24px 64px -12px rgb(0, 0, 0)'
  document.body.append(card)
  onTestFinished(() => card.remove())
}
async function opened() {
  startup.reset()
  const ready = startup.shown()
  await elapse(300)
  await ready
  const id = workspace.openPage(URL)
  const tab = workspace.tabs.find((one) => one.id === id)
  if (!tab) throw new Error('no tab')
  const put = () => mount(WebTab, { target, props: { tab, focused: true } })
  let app = put()
  const leave = () => void unmount(app)
  const comeBack = () => {
    app = put()
  }
  onTestFinished(async () => {
    vi.useRealTimers()
    await unmount(app)
    workspace.close(tab.id)
  })
  flushSync()
  await elapse(600)
  await vi.waitFor(() => expect(pages.of(tab.id).shown).toBe(true), { timeout: 10_000, interval: 0 })
  const said = (news: Record<string, unknown>) =>
    hears.get('orden://web-tab')?.({
      payload: { tab: tab.id, url: URL, title: 'Game', back: false, forward: false, loading: false, ...news },
    })
  said({})
  await elapse(600)
  return { tab, page: pages.of(tab.id), leave, comeBack, said }
}
function cut(): Cut | null {
  return asked.filter((one) => one.command === 'web_place').at(-1)?.args.cut as Cut | null
}
function reach(box = CARD): number | null {
  const hollow = cut()?.hollows[0]
  return hollow ? (hollow.width - box.width) / 2 : null
}
const shown = () => target.querySelector<HTMLElement>('.hole')?.style.backgroundImage ?? ''
async function grounded() {
  const it = await opened()
  noticed()
  await elapse(700)
  expect(reach()).toBe(REACH)
  expect(shown()).toContain(it.page.shot)
  return it
}
async function soon() {
  flushSync()
  await elapse(0)
}

test('a layer is cut at its own box first, and its shadow is taken in once the picture of the page is drawn', async () => {
  await opened()
  asked.length = 0
  noticed()
  await elapse(700)
  const widths = asked
    .filter((one) => one.command === 'web_place')
    .map((one) => (one.args.cut as Cut | null)?.hollows[0]?.width)
  expect(widths[0]).toBe(CARD.width)
  expect(widths.at(-1)).toBe(CARD.width + 2 * REACH)
})
test.each([
  ['the engine takes none', 'refuses'],
  ['the engine hands over a broken one', null],
  ['it is empty', CLEAR],
  ['it is of another shape than the page', HALF],
] as const)('no picture to draw on, as %s, leaves the cut at the layer itself', async (_, takes) => {
  engine = takes
  await opened()
  noticed()
  await elapse(25_000)
  expect(reach()).toBe(0)
  engine = FITS
  window.dispatchEvent(new Event('resize'))
  await elapse(700)
  expect(reach()).toBe(REACH)
})
test('a tip beside the page whose shadow alone falls on it leaves the page whole with no picture', async () => {
  engine = 'refuses'
  await opened()
  noticed(TIP)
  await elapse(25_000)
  expect(cut()).toBeNull()
  engine = FITS
  window.dispatchEvent(new Event('resize'))
  await elapse(700)
  expect(reach(TIP)).toBe(REACH)
})
test.each([
  ['another address is opened', ({ tab }) => void pages.go(tab.id, 'https://example.com/next')],
  ['the page goes to another address', ({ said }) => said({ url: 'https://example.com/next', loading: true })],
  [
    'the page lands again after a reload',
    ({ said }) => {
      said({ loading: true })
      said({ loading: false })
    },
  ],
  [
    'its picture is put aside for a fresh one',
    ({ tab, page }) => {
      page.shotAt = 0
      pages.freshen(tab.id)
    },
  ],
  [
    'the pane changes size',
    () => {
      room = { ...ROOM, width: 700 }
      for (const one of resizes) one()
    },
  ],
  [
    'the screen scale changes',
    () => {
      vi.stubGlobal('devicePixelRatio', 1.5)
      window.dispatchEvent(new Event('resize'))
    },
  ],
] as [string, (it: Awaited<ReturnType<typeof opened>>) => void][])(
  'the cut falls back to the layer itself at once when %s, and takes in the shadow again with a picture of the page as it now is',
  async (_, happens) => {
    const it = await grounded()
    const was = it.page.shot
    engine = 'refuses'
    happens(it)
    await soon()
    await elapse(40)
    expect(reach()).toBe(0)
    await elapse(3_000)
    expect(reach()).toBe(0)
    engine = { width: room.width * 2, height: room.height * 2 }
    await elapse(9_000)
    expect(reach()).toBe(REACH)
    expect(it.page.shot).not.toBe(was)
    expect(shown()).toContain(it.page.shot)
  },
)
test('a picture that is taken away stays drawn until the cut is back at the layer itself', async () => {
  const it = await grounded()
  const was = it.page.shot
  it.page.shot = null
  const at = asked.length
  flushSync()
  expect(shown()).toContain(was)
  engine = 'refuses'
  await elapse(40)
  expect(asked.slice(at).some((one) => one.command === 'web_place')).toBe(true)
  expect(reach()).toBe(0)
  expect(shown()).toBe('none')
})
test('a page left for another tab and come back to under a standing notice is cut at the notice until it is pictured anew', async () => {
  const it = await grounded()
  it.leave()
  flushSync()
  await elapse(300)
  engine = 'refuses'
  it.comeBack()
  flushSync()
  await elapse(300)
  expect(reach()).toBe(0)
  engine = FITS
  await elapse(9_000)
  expect(reach()).toBe(REACH)
})
test('a page held still and let go comes back cut at the layer itself', async () => {
  await grounded()
  await pages.holdStill()
  await elapse(50)
  expect(cut()?.all).toBe(true)
  engine = 'refuses'
  asked.length = 0
  await pages.letGo()
  await elapse(300)
  const back = asked.filter((one) => one.command === 'web_place').map((one) => one.args.cut as Cut | null)
  expect(back.length).toBeGreaterThan(0)
  for (const one of back) expect(one?.hollows[0]?.width).toBe(CARD.width)
})
test('a window that draws no frames, as a minimised one, keeps the cut at the layer, and takes in the shadow once it is back', async () => {
  await opened()
  const frame = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = () => 0
  noticed()
  onTestFinished(() => {
    globalThis.requestAnimationFrame = frame
  })
  await elapse(20_000)
  expect(reach()).toBe(0)
  globalThis.requestAnimationFrame = frame
  window.dispatchEvent(new Event('resize'))
  await elapse(700)
  expect(reach()).toBe(REACH)
})
test('under a standing notice every picture the page draws takes the place of the last with the shadow kept, the newest one too when it comes early', async () => {
  const it = await grounded()
  await elapse(60_000)
  expect(reach()).toBe(REACH)
  asked.length = 0
  const drew = (picture: string) => hears.get('orden://web-drew')?.({ payload: { tab: it.tab.id, picture } })
  const first = pictured(FITS, 'jpeg')
  const newest = pictured(FITS, 'jpeg')
  drew(first)
  await elapse(20)
  expect(shown()).toContain(first)
  drew(newest)
  await elapse(400)
  expect(shown()).toContain(newest)
  expect(asked.filter((one) => one.command === 'web_place')).toEqual([])
  drew(pictured(HALF, 'jpeg'))
  engine = 'refuses'
  await elapse(400)
  expect(reach()).toBe(0)
})
