import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import type { Tab } from '../../documents/src/api'

interface Call {
  command: string
  args: Record<string, unknown>
}
const calls: Call[] = []
vi.stubGlobal('window', new EventTarget())
const turn = (): Promise<void> => new Promise((go) => setTimeout(go, 0))
vi.stubGlobal('requestAnimationFrame', (go: () => void) => setTimeout(go, 0))
let tall = 1200
vi.stubGlobal(
  'Image',
  class {
    naturalWidth = 1600
    naturalHeight = tall
    decode = () => Promise.resolve()
  },
)
let building: (() => void) | null = null
let refuse = false
let looked: Record<string, unknown> | null = null
let pausing: Promise<void> | null = null
let holdingLooks = false
const heldLooks: (() => void)[] = []
let refusing = false
let photographing: Promise<void> | null = null
let photo: string | null = null
let pressing: Promise<boolean> | null = null
let cuts: true | 'hollows' = 'hollows'
let paints = true
const lateBy = new Map<string, number>()
const onSent = new Map<string, () => void>()
let opensAtOnce = false
let unplaced: string | null = null
let passes = false
vi.mock('../../gates/src/api', () => ({
  passOn: () => passes,
}))
const closing = new Set<string>()
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  invoke: async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args: args ?? {} })
    onSent.get(command)?.()
    onSent.delete(command)
    const tab = String(args?.tab)
    if (command === 'web_close') closing.add(tab)
    if (command === 'web_open' && closing.has(tab)) throw new Error('that tab already has a page')
    for (let left = lateBy.get(command) ?? 0; left > 0; left -= 1) await turn()
    if (command === 'web_close') closing.delete(tab)
    if (command === 'web_pause' && pausing) await pausing
    if (command === 'web_shot' && photographing) await photographing
    if (command === 'web_shot') return photo
    if (command === 'web_watch_drawing' && args?.on && photo) {
      const drawn = { tab: args.tab, picture: photo }
      void turn().then(() => heard.get('orden://web-drew')?.(drawn))
    }
    if (command === 'pressed_since') return pressing ?? false
    if (command === 'web_pause') return !(refusing && args?.paused === true)
    if (command === 'web_look' && holdingLooks) await new Promise<void>((go) => heldLooks.push(go))
    if (command === 'web_look') {
      if (!looked) throw new Error('that page said nothing')
      return looked
    }
    if (command === 'look_note') return { kind: 'gone' }
    if (command === 'web_downloads') return []
    if (command === 'web_place' && args?.tab === unplaced) throw new Error('that page is not here')
    if (command === 'web_place') return cuts
    if (command !== 'web_open') return undefined
    if (!opensAtOnce) await new Promise<void>((go) => (building = go))
    if (refuse) throw new Error('no webview to be had here')
    if (paints) heard.get('orden://web-tab')?.({ ...STILL, tab: args?.tab, load: DRAWN })
    return cuts
  },
}))
const heard = new Map<string, (said: unknown) => void>()
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    listen: (name: string, tell: (event: { payload: unknown }) => void) => {
      heard.set(name, (said) => tell({ payload: said }))
      return Promise.resolve(() => undefined)
    },
  }),
}))
const { pages } = await import('./pages.svelte')
const { ALL, awayFrom, cardCorner, inPane, meets, NOTHING, NOWHERE, OUT_OF_THE_WAY, placed, placementOf, watchOf } =
  await import('./placing')
const lending = await (await import('./api')).webLending()
const { webPages } = await import('@orden/contracts')
const { keyboardFor } = await import('../../platform/src/api')
const { grants, siteOf } = await import('./permissions.svelte')
const { saver } = await import('./saver.svelte')
await Promise.all([
  import('./web-data.svelte').then((one) => one.merged()),
  import('./keys'),
  import('./downloads.svelte'),
  import('./heard'),
])
const SITE = 'https://example.com/'
const DRAWN = { at: 'shown', more: false }
const STILL = { url: '', title: '', back: false, forward: false }
const UNTOUCHED = { url: SITE, x: 0, y: 0, trail: [SITE], at: 0, edited: false }
const PANE = { x: 0, y: 0, width: 800, height: 600 }
const MOVED = { x: 260, y: 40, width: 540, height: 600 }
const FLOATS = { all: false, hollows: [{ x: 500, y: 520, width: 280, height: 60, radius: 8 }] }
const SHADED = { all: false, hollows: [{ x: 480, y: 500, width: 320, height: 100, radius: 28 }] }
const LAYER = { ...NOTHING, cut: FLOATS, shaded: SHADED }
const SCRIM = { ...NOTHING, dimmed: true }
const APART_NOW = 'This note keeps its own web data now'
const PATIENCE = { timeout: 10_000, interval: 1 }
function asked(): Promise<() => void> {
  return vi.waitFor(() => {
    if (!building) throw new Error('no page was ever asked for')
    return building
  }, PATIENCE)
}
async function built(tab = 'a', url = SITE, pane = PANE, over = NOTHING): Promise<void> {
  building = null
  const shown = pages.show(tab, url, pane, over)
  ;(await asked())()
  await shown
}
function looks(): Promise<() => void> {
  return vi.waitFor(() => {
    const held = heldLooks.shift()
    if (!held) throw new Error('no page was ever asked where it was')
    return held
  }, PATIENCE)
}
async function hearing(name: string): Promise<(said: unknown) => void> {
  return vi.waitFor(
    () => {
      const tell = heard.get(name)
      if (!tell) throw new Error(`nothing is listening for ${name}`)
      return tell
    },
    { timeout: 10_000 },
  )
}
function commands(): string[] {
  return calls.map((one) => one.command)
}
function last(command: string): Record<string, unknown> | undefined {
  return calls.filter((one) => one.command === command).at(-1)?.args
}
beforeEach(async () => {
  holdingLooks = false
  for (const held of heldLooks.splice(0)) held()
  lateBy.clear()
  onSent.clear()
  opensAtOnce = false
  pausing = null
  photographing = null
  refusing = false
  photo = null
  pressing = null
  pages.keepOnly([])
  await vi.waitFor(() => expect(pages.each()).toEqual([]), PATIENCE)
  await settle()
  calls.length = 0
  building = null
  refuse = false
  looked = null
  paints = true
  cuts = 'hollows'
  localStorage.clear()
})
describe('while a page is being built', () => {
  test('an address given while a blank tab is being refused is built', async () => {
    refuse = true
    const shown = pages.show('a', '', PANE)
    const refusing = await asked()
    void pages.go('a', SITE)
    void pages.show('a', SITE, PANE)
    await settle()
    building = null
    refusing()
    const second = await asked()
    refuse = false
    second()
    await shown
    await settle()
    expect(commands().filter((one) => one === 'web_open')).toHaveLength(2)
    expect(last('web_open')).toMatchObject({ tab: 'a', url: SITE })
    expect(pages.of('a').live).toBe(true)
  })
  test('an address given while the page is being built is gone to once it arrives', async () => {
    const shown = pages.show('a', SITE, PANE)
    const arrive = await asked()
    void pages.go('a', 'https://example.org/')
    arrive()
    await shown
    await settle()
    expect(last('web_navigate')).toMatchObject({ tab: 'a', url: 'https://example.org/' })
    expect(pages.of('a').url).toBe('https://example.org/')
  })
  test('the address the page was built with is not gone to again', async () => {
    const shown = pages.show('a', SITE, PANE)
    const arrive = await asked()
    void pages.go('a', SITE)
    arrive()
    await shown
    await settle()
    expect(commands()).not.toContain('web_navigate')
  })
  test('a tab switched away from does not have its page appear over the next one', async () => {
    const shown = pages.show('a', SITE, PANE)
    const arrive = await asked()
    pages.hide('a')
    await settle()
    expect(commands()).toEqual(['web_open'])
    arrive()
    await shown
    await settle()
    expect(last('web_place')).toMatchObject({ tab: 'a', visible: false })
  })
  test('a tab that was closed takes its page with it', async () => {
    const shown = pages.show('a', SITE, PANE)
    const arrive = await asked()
    pages.forget('a')
    arrive()
    await shown
    await settle()
    expect(commands()).toEqual(['web_open', 'web_close', 'web_close'])
  })
})
test('a page the crate will not build leaves the pane its card', async () => {
  refuse = true
  await built()
  const page = pages.of('a')
  expect(page.life).toEqual({ at: 'over', load: { at: 'failed', url: '', why: 'other' } })
  expect(page.live).toBe(false)
})
describe('a new page before it first paints', () => {
  const placedIn = () =>
    calls.some(
      (one) =>
        one.command === 'web_place' && one.args.visible === true && (one.args.pane as { x: number }).x === PANE.x,
    )
  test('is built out of the way, drawn, and takes its pane once it paints', async () => {
    paints = false
    await built()
    expect((last('web_open')?.pane as { x: number }).x).toBe(-OUT_OF_THE_WAY)
    await settle()
    expect(placedIn()).toBe(false)
    heard.get('orden://web-tab')?.({ ...STILL, tab: 'a', load: { at: 'shown', more: true } })
    await settle()
    expect(last('web_place')).toMatchObject({ tab: 'a', pane: PANE, visible: true })
  })
  test('takes its pane and is pictured there once its load ends, when no paint is heard, and not while it still loads', async () => {
    paints = false
    await built()
    const told = await hearing('orden://web-tab')
    const loading = (on: boolean) =>
      told({ tab: 'a', url: SITE, title: '', back: false, forward: false, load: on ? { at: 'waiting' } : DRAWN })
    loading(true)
    await settle()
    expect(placedIn()).toBe(false)
    loading(false)
    await settle()
    expect(placedIn()).toBe(true)
    expect(commands().slice(commands().lastIndexOf('web_place'))).toContain('web_shot')
  })
})
describe('a page under something', () => {
  test('is built all the same, never over what covers it, and shown the moment nothing does', async () => {
    await built('a', SITE, PANE, SCRIM)
    await settle()
    expect(calls.filter((one) => one.command === 'web_place').map((one) => one.args.pane)).toEqual([
      { ...PANE, x: -OUT_OF_THE_WAY, y: -OUT_OF_THE_WAY },
    ])
    calls.length = 0
    await pages.show('a', SITE, PANE)
    expect(commands()).not.toContain('web_open')
    expect(last('web_place')).toMatchObject({ tab: 'a', pane: PANE, visible: true, cut: null })
  })
  test.each(['hollows', true] as const)(
    'is cut round a layer at once and pictured after, then cut round its shadow too once the picture lies under it (cuts %s)',
    async (engine) => {
      cuts = engine
      photo = 'data:image/jpeg;base64,AAAA'
      await built()
      await settle()
      pages.of('a').shot = null
      calls.length = 0
      await pages.show('a', SITE, PANE, LAYER)
      await vi.waitFor(() => expect(last('web_place')?.cut).toEqual(SHADED))
      expect(pages.of('a').grounded).toBe(true)
      expect(calls.map((one) => one.args.cut ?? one.command)).toEqual([FLOATS, 'web_watch_drawing', SHADED])
      expect(last('web_watch_drawing')).toEqual({ tab: 'a', on: true, width: null })
      await pages.show('a', SITE, PANE)
      expect(pages.of('a').grounded).toBe(false)
      await settle()
      expect(last('web_watch_drawing')).toMatchObject({ tab: 'a', on: false })
    },
  )
  test('has given way to a layer once it is first placed round it, not once what followed is placed as well', async () => {
    await built()
    await settle()
    lateBy.set('web_place', 5)
    const gives = pages.show('a', SITE, PANE, LAYER)
    await turn()
    void pages.show('a', SITE, PANE, { ...LAYER, cut: SHADED })
    await gives
    expect(pages.of('a').place.landed?.cut).toEqual(FLOATS)
  })
  test('has its drawing followed one ask at a time, and the last one is what the app wants now', async () => {
    await built()
    await settle()
    lateBy.set('web_watch_drawing', 5)
    await pages.show('a', SITE, PANE, LAYER)
    await pages.show('a', SITE, PANE, SCRIM)
    await pages.show('a', SITE, PANE)
    await pages.show('a', SITE, PANE, SCRIM)
    const asked = () => calls.filter((one) => one.command === 'web_watch_drawing').map((one) => one.args)
    const sharp = { tab: 'a', on: true, width: null }
    expect(asked()).toEqual([sharp])
    await vi.waitFor(() => expect(asked()).toEqual([sharp, { tab: 'a', on: true, width: PANE.width }]))
  })
  test('that goes elsewhere while a layer is over it gives up the cut round the shadow with its picture', async () => {
    photo = 'data:image/jpeg;base64,AAAA'
    await built('a', SITE, PANE, LAYER)
    await vi.waitFor(() => expect(last('web_place')?.cut).toEqual(SHADED))
    photo = null
    void pages.go('a', 'https://example.org/')
    await settle()
    expect(last('web_place')?.cut).toEqual(FLOATS)
  })
  test('whose next picture does not fill its pane is no longer cut round the shadow, which would show through', async () => {
    photo = 'data:image/jpeg;base64,AAAA'
    await built('a', SITE, PANE, LAYER)
    await vi.waitFor(() => expect(last('web_place')?.cut).toEqual(SHADED))
    tall = 900
    const drew = await hearing('orden://web-drew')
    drew({ tab: 'a', picture: 'data:image/jpeg;base64,short' })
    await settle()
    tall = 1200
    expect(last('web_place')?.cut).toEqual(FLOATS)
  })
  test('with only the shadow of a layer beside it falling on it, stays whole until its picture lies under it', async () => {
    photo = 'data:image/jpeg;base64,AAAA'
    await built()
    await settle()
    calls.length = 0
    await pages.show('a', SITE, PANE, { ...LAYER, cut: null })
    await vi.waitFor(() => expect(pages.of('a').grounded).toBe(true))
    await settle()
    expect(calls.filter((one) => one.command === 'web_place').map((one) => one.args.cut)).toEqual([SHADED])
  })
  test('takes the picture it sends each time it draws while a scrim covers it, and none once shown', async () => {
    photo = 'data:image/png;base64,AAAA'
    await built()
    await settle()
    calls.length = 0
    await pages.show('a', SITE, PANE, SCRIM)
    await settle()
    expect(last('web_place')).toMatchObject({ visible: true, cut: ALL, pane: { x: -OUT_OF_THE_WAY } })
    expect(last('web_watch_drawing')).toEqual({ tab: 'a', on: true, width: PANE.width })
    const drew = await hearing('orden://web-drew')
    drew({ tab: 'a', picture: 'data:image/jpeg;base64,drawn' })
    await settle()
    expect(pages.of('a').shot).toBe('data:image/jpeg;base64,drawn')
    await pages.show('a', SITE, PANE)
    await settle()
    expect(last('web_watch_drawing')).toMatchObject({ tab: 'a', on: false })
    drew({ tab: 'a', picture: 'data:image/jpeg;base64,late' })
    await settle()
    expect(pages.of('a').shot).toBe('data:image/jpeg;base64,drawn')
  })
  test('for half a minute stops drawing, and is back in its pane once it drew again', async () => {
    await built()
    await settle()
    const later = vi.spyOn(globalThis, 'setTimeout')
    await pages.show('a', SITE, PANE, SCRIM)
    await settle()
    const rests = later.mock.calls.filter(([, wait]) => wait === 30_000)
    later.mockRestore()
    expect(last('web_place')).toMatchObject({ visible: true, cut: ALL })
    expect(rests).toHaveLength(1)
    rests[0]?.[0]()
    await settle()
    expect(last('web_place')).toMatchObject({ tab: 'a', visible: false })
    await pages.show('a', SITE, PANE)
    expect(last('web_place')).toMatchObject({ tab: 'a', pane: awayFrom(PANE).pane, visible: true })
    heard.get('orden://web-drew')?.({ tab: 'a', picture: 'data:image/jpeg;base64,first' })
    await settle()
    expect(last('web_place')).toMatchObject({ tab: 'a', pane: PANE, visible: true, cut: null })
  })
  test('is not pictured anew while the app moves, and is with the newest once it is still', async () => {
    photo = 'data:image/png;base64,AAAA'
    let ended = (): void => undefined
    const finished = new Promise<void>((go) => (ended = go))
    const effect = { getComputedTiming: () => ({ endTime: 200 }) }
    const spinner = { playState: 'running', effect: { getComputedTiming: () => ({ endTime: Infinity }) } }
    let running: unknown[] = [spinner, { playState: 'running', finished, effect }]
    Object.assign(globalThis, {
      document: { getAnimations: () => running, querySelector: () => null, documentElement: {} },
      getComputedStyle: () => ({ getPropertyValue: () => '0px' }),
    })
    try {
      await built()
      await settle()
      await pages.show('a', SITE, PANE, SCRIM)
      await settle()
      const before = pages.of('a').shot
      const drew = await hearing('orden://web-drew')
      drew({ tab: 'a', picture: 'data:image/jpeg;base64,moving' })
      drew({ tab: 'a', picture: 'data:image/jpeg;base64,still' })
      await settle()
      expect(pages.of('a').shot).toBe(before)
      running = [spinner]
      ended()
      await settle()
      expect(pages.of('a').shot).toBe('data:image/jpeg;base64,still')
    } finally {
      Reflect.deleteProperty(globalThis, 'document')
      Reflect.deleteProperty(globalThis, 'getComputedStyle')
    }
  })
})
test('a page that lands is photographed once, not once per report', async () => {
  await built()
  await settle()
  const moved = await hearing('orden://web-tab')
  calls.length = 0
  const said = { tab: 'a', url: SITE, title: '', back: false, forward: false }
  moved({ ...said, load: { at: 'waiting' } })
  moved({ ...said, load: DRAWN, title: 'Example Domain' })
  moved({ ...said, load: DRAWN })
  await settle()
  expect(commands().filter((one) => one === 'web_shot')).toHaveLength(1)
})
describe('while the address is being typed', () => {
  async function typing() {
    await built()
    await settle()
    const moved = await hearing('orden://web-tab')
    const went = (url: string) => moved({ tab: 'a', url, title: '', back: true, forward: false, load: DRAWN })
    pages.typing('a', true)
    return went
  }
  test('a page that moves on its own is where the tab is once the typing ends', async () => {
    const went = await typing()
    went('https://example.com/b')
    expect(pages.of('a').url).toBe(SITE)
    pages.typing('a', false)
    expect(pages.of('a').url).toBe('https://example.com/b')
  })
  test('an address gone to keeps its place when the typing ends', async () => {
    const went = await typing()
    went('https://example.com/b')
    await pages.go('a', 'https://example.org/')
    pages.typing('a', false)
    expect(pages.of('a').url).toBe('https://example.org/')
  })
})
describe("a page's mark", () => {
  const PLAIN = 'data:image/png;base64,cGxhaW4='
  const BADGED = 'data:image/png;base64,YmFkZ2Vk'
  const NEW = 'data:image/png;base64,bmV3'
  async function loaded() {
    await built()
    await settle()
    const moved = await hearing('orden://web-tab')
    const iconed = await hearing('orden://web-icon')
    const load = (loading: boolean) =>
      moved({ tab: 'a', url: SITE, title: '', back: false, forward: false, load: loading ? { at: 'waiting' } : DRAWN })
    const mark = (icon: string) => iconed({ tab: 'a', icon })
    return { load, mark, page: pages.of('a') }
  }
  let now = 0
  beforeEach(() => {
    now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })
  test('the tab follows every change and the file keeps the one it arrived with', async () => {
    const { load, mark, page } = await loaded()
    load(true)
    mark(PLAIN)
    load(false)
    now += 60_000
    mark(BADGED)
    expect(page.icon).toBe(BADGED)
    expect(page.kept).toBe(PLAIN)
  })
  test('a mark set just after the load is still the one it arrived with', async () => {
    const { load, mark, page } = await loaded()
    load(true)
    mark(PLAIN)
    load(false)
    now += 1_300
    mark(NEW)
    expect(page.kept).toBe(NEW)
  })
  test('the next load brings a new mark to the file', async () => {
    const { load, mark, page } = await loaded()
    load(true)
    mark(PLAIN)
    load(false)
    now += 60_000
    load(true)
    mark(NEW)
    load(false)
    expect(page.icon).toBe(NEW)
    expect(page.kept).toBe(NEW)
  })
  test('a page with no mark leaves the tab bare and the file its own', async () => {
    const { load, mark, page } = await loaded()
    load(true)
    mark(PLAIN)
    load(false)
    now += 60_000
    load(true)
    mark('')
    expect(page.icon).toBeNull()
    expect(page.kept).toBe(PLAIN)
    mark(NEW)
    expect(page.icon).toBe(NEW)
    expect(page.kept).toBe(NEW)
  })
})
describe('a tab closed while its page is in front', () => {
  const FILE = '/space/A site.url'
  const PLACE = {
    url: 'https://example.com/read',
    x: 0,
    y: 640,
    trail: ['https://example.com/', 'https://example.com/read'],
    at: 1,
  }
  async function reading(): Promise<void> {
    await built()
    pages.of('a').path = FILE
    looked = PLACE
    calls.length = 0
  }
  test('writes down where the reading was before the page goes', async () => {
    await reading()
    pages.forget('a')
    await settle()
    const { placeOf } = await import('./place')
    expect(placeOf(FILE)).toMatchObject({ url: PLACE.url, y: 640, at: 1 })
    expect(placeOf(FILE)?.trail).toEqual(PLACE.trail)
  })
  test('asks the page where it is before it takes the page down', async () => {
    await reading()
    pages.forget('a')
    await settle()
    expect(commands()).toEqual(['web_look', 'web_close'])
    expect(last('web_close')).toMatchObject({ tab: 'a', keep: false })
  })
  test('also when its pane is empty before the page said where it is, and takes it down once', async () => {
    await reading()
    holdingLooks = true
    pages.forget('a')
    pages.hide('a')
    await settle()
    expect(commands()).not.toContain('web_close')
    holdingLooks = false
    for (const go of heldLooks.splice(0)) go()
    await settle()
    expect(commands().filter((one) => one === 'web_close')).toHaveLength(1)
  })
  test('and leaves it be when the tab is shown again meanwhile', async () => {
    await reading()
    holdingLooks = true
    pages.forget('a')
    void pages.show('a', SITE, PANE)
    holdingLooks = false
    for (const go of heldLooks.splice(0)) go()
    await settle()
    expect(commands()).not.toContain('web_close')
  })
  test('and closes the page anyway when it will not say where it is', async () => {
    await reading()
    looked = null
    pages.forget('a')
    await settle()
    expect(commands()).toContain('web_close')
  })
})
describe('a tab that has closed', () => {
  test('is not given a page again by anything that asks after it', async () => {
    await built('closed')
    pages.forget('closed')
    await settle()
    pages.of('closed').shot = 'data:image/webp;base64,'
    await pages.go('closed', 'https://example.com/later')
    expect(pages.peek('closed')).toBeUndefined()
    expect(pages.each().map(([id]) => id)).not.toContain('closed')
    expect(commands()).not.toContain('web_navigate')
  })
  test('nor when it closed before its page was ever asked for', () => {
    pages.forget('never')
    pages.of('never').title = 'late'
    expect(pages.peek('never')).toBeUndefined()
  })
})
describe('where a page keeps what the site stores', () => {
  beforeEach(() => {
    looked = UNTOUCHED
  })
  test('a private page is built private, in the store every space shares', async () => {
    const page = pages.of('private')
    page.inPrivate = true
    await built('private')
    expect(last('web_open')).toMatchObject({
      tab: 'private',
      profile: { store: null, private: true },
    })
    pages.forget('private')
  })
  test('a note turned apart builds its open page again in its own store, and says so', async () => {
    for (const tab of ['a', 'b']) {
      const shown = pages.show(tab, SITE, PANE)
      ;(await asked())()
      building = null
      await shown
    }
    calls.length = 0
    const rebuilt = pages.rehouse('a', '3f9a0c17e2b4d685')
    ;(await asked())()
    await rebuilt
    await settle()
    expect(calls.filter((one) => one.command === 'web_close').map((one) => one.args.tab)).toEqual(['a'])
    expect(last('web_open')).toMatchObject({
      tab: 'a',
      profile: { store: 'note_3f9a0c17e2b4d685' },
      pane: { x: -OUT_OF_THE_WAY, y: -OUT_OF_THE_WAY },
    })
    expect(last('web_place')).toMatchObject({ tab: 'a', pane: PANE, visible: true })
    expect(pages.of('a').notice).toBe(APART_NOW)
    pages.of('a').own = null
  })
  test('a page holding typed text stays as it is when its note is turned apart, and moves once it goes on', async () => {
    await built()
    opensAtOnce = true
    calls.length = 0
    looked = { ...UNTOUCHED, edited: true }
    await pages.rehouse('a', '3f9a0c17e2b4d685')
    expect(commands()).not.toContain('web_close')
    expect(pages.of('a')).toMatchObject({ live: true, notice: null })
    looked = UNTOUCHED
    const moved = await hearing('orden://web-tab')
    moved({ tab: 'a', url: `${SITE}next`, title: '', load: DRAWN, back: true, forward: false })
    await vi.waitFor(() => expect(last('web_open')).toMatchObject({ profile: { store: 'note_3f9a0c17e2b4d685' } }))
    await vi.waitFor(() => expect(pages.of('a').notice).toBe(APART_NOW))
    expect(commands().filter((one) => one === 'web_open' || one === 'web_close')).toEqual(['web_close', 'web_open'])
  })
  test('data given up is looked over at each page that closes', async () => {
    for (const tab of ['a', 'second']) await built(tab)
    localStorage.setItem('orden:web-data-dropped', '{"x":"/s/A.url"}')
    for (const tab of ['a', 'second']) {
      calls.length = 0
      pages.forget(tab)
      await vi.waitFor(() => expect(calls.map((one) => one.args.path)).toContain('/s/A.url'))
    }
  })
  test('what was typed to sign in on a page goes as its tab closes, and stays when only the page is built again', async () => {
    const { autofill } = await import('../../pass-sync/src/api')
    const forgets = vi.spyOn(autofill, 'forget')
    passes = true
    await built()
    opensAtOnce = true
    await pages.rehouse('a', 'x')
    opensAtOnce = false
    expect(forgets).not.toHaveBeenCalled()
    pages.forget('a')
    await vi.waitFor(() => expect(forgets).toHaveBeenCalledWith('a'))
    passes = false
  })
  test('a rehouse that leaves a page in the store it was built in loads nothing again', async () => {
    await built()
    calls.length = 0
    await pages.rehouse('a', null)
    await settle()
    expect(commands()).not.toContain('web_close')
    expect(pages.of('a').live).toBe(true)
    expect(pages.of('a').notice).toBeNull()
  })
})
describe('a page out of sight', () => {
  const TABS = ['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7']
  const MINUTES = 60_000
  afterEach(async () => {
    pausing = null
    refusing = false
    photographing = null
    photo = null
    for (const tab of TABS) pages.forget(tab)
    saver.set('off')
    await settle()
  })
  function away(tab: string, minutes: number): void {
    pages.hide(tab)
    pages.of(tab).looked = () => minutes * MINUTES
  }
  function lulls(tab: string): unknown[] {
    return calls.filter((one) => one.command === 'web_pause' && one.args.tab === tab).map((one) => one.args.paused)
  }
  async function memorySaver(mode: 'off' | 'moderate' | 'balanced' | 'maximum'): Promise<void> {
    saver.set(mode)
    looked = UNTOUCHED
  }
  test('is never parked for the old cap or the old half hour, unless Memory saver says', async () => {
    for (const tab of TABS) {
      await built(tab)
      away(tab, 600)
    }
    pages.retime()
    await vi.waitFor(() => expect(TABS.map((tab) => lulls(tab))).toEqual(TABS.map(() => [true])))
    expect(commands()).not.toContain('web_close')
    expect(TABS.every((tab) => pages.of(tab).live)).toBe(true)
  })
  test('is frozen five minutes after it went out of sight, and not before', async () => {
    await built('t0')
    away('t0', 4)
    pages.retime()
    await settle()
    expect(lulls('t0')).toEqual([])
    pages.of('t0').looked = () => 5 * MINUTES
    pages.retime()
    await vi.waitFor(() => expect(lulls('t0')).toEqual([true]))
  })
  test('is never frozen while it plays, was heard a moment ago, may be in a call or may notify', async () => {
    const CALL = 'https://call.example.com/'
    const CHAT = 'https://chat.example.com/'
    grants.remember(siteOf(CALL), 'camera', 'allow')
    grants.remember(siteOf(CHAT), 'notifications', 'allow')
    await built('t0')
    await built('t1')
    await built('t2', CALL)
    await built('t3', CHAT)
    await built('t4')
    pages.of('t0').playing = true
    pages.of('t1').heard = () => 2 * MINUTES
    for (const tab of ['t0', 't1', 't2', 't3', 't4']) away(tab, 30)
    pages.retime()
    await vi.waitFor(() => expect(lulls('t4')).toEqual([true]))
    expect(['t0', 't1', 't2', 't3'].map((tab) => lulls(tab))).toEqual([[], [], [], []])
    grants.remember(siteOf(CALL), 'camera', null)
    grants.remember(siteOf(CHAT), 'notifications', null)
  })
  test('is never frozen while an agent is acting in it', async () => {
    const { agentMarks } = await import('../../workspace/src/api')
    await built('t0')
    await built('t1')
    agentMarks.on = { t0: { agent: 'claude', colour: '#000', stopped: false } }
    away('t0', 30)
    away('t1', 30)
    pages.retime()
    await vi.waitFor(() => expect(lulls('t1')).toEqual([true]))
    expect(lulls('t0')).toEqual([])
    agentMarks.on = {}
  })
  test('the page on screen is never frozen, however long it has been looked at', async () => {
    await built('t0')
    pages.of('t0').looked = () => 60 * MINUTES
    pages.freeze('t0')
    pages.retime()
    await settle()
    expect(lulls('t0')).toEqual([])
  })
  test('comes back as it was: placed as it wakes, never built again', async () => {
    await built('t0')
    away('t0', 30)
    pages.retime()
    await vi.waitFor(() => expect(lulls('t0')).toEqual([true]))
    calls.length = 0
    await pages.show('t0', SITE, PANE)
    await settle()
    expect(commands().sort()).toEqual(['web_pause', 'web_place', 'web_watch_drawing'])
    expect(last('web_pause')).toMatchObject({ tab: 't0', paused: false })
    expect(last('web_place')).toMatchObject({ tab: 't0', visible: true })
  })
  test('a thaw waits for a freeze still on its way, so the page shown never stays frozen', async () => {
    await built('t0')
    let answer = (): void => undefined
    pausing = new Promise<void>((go) => (answer = go))
    away('t0', 30)
    pages.retime()
    await vi.waitFor(() => expect(lulls('t0')).toEqual([true]))
    const showing = pages.show('t0', SITE, PANE)
    await settle()
    expect(lulls('t0')).toEqual([true])
    pausing = null
    answer()
    await showing
    expect(lulls('t0')).toEqual([true, false])
    expect(last('web_place')?.visible).toBe(true)
  })
  test('a swipe begun over a page puts an old picture aside and takes a fresh one', async () => {
    await built('t0')
    const page = pages.of('t0')
    page.shot = 'data:image/png;base64,old'
    page.shotAt = performance.now() - 5_000
    calls.length = 0
    pages.freshen('t0')
    expect(page.shot).toBeNull()
    await vi.waitFor(() => expect(commands()).toContain('web_shot'))
    await settle()
    page.shot = 'data:image/png;base64,new'
    page.shotAt = performance.now()
    calls.length = 0
    pages.freshen('t0')
    expect(page.shot).toBe('data:image/png;base64,new')
    await settle()
    expect(commands()).not.toContain('web_shot')
  })
  test('a page left while it is being photographed is hidden at once, the picture finishing on its own', async () => {
    await built('t0')
    let landed = (): void => undefined
    photographing = new Promise<void>((go) => (landed = go))
    pages.of('t0').shot = null
    const shooting = pages.shoot('t0')
    calls.length = 0
    pages.hide('t0')
    await settle()
    expect(calls.filter((one) => one.command === 'web_place').map((one) => one.args)).toEqual([
      expect.objectContaining({ tab: 't0', pane: PANE, visible: false }),
    ])
    landed()
    await shooting
  })
  test('a picture the engine takes long over stands in once it lands', async () => {
    await built('t0')
    let landed = (): void => undefined
    photographing = new Promise<void>((go) => (landed = go))
    photo = 'data:image/png;base64,late'
    pages.of('t0').shot = null
    void pages.shoot('t0')
    await settle()
    expect(pages.of('t0').shot).toBeNull()
    landed()
    await settle()
    expect(pages.of('t0').shot).toBe('data:image/png;base64,late')
  })
  test('a late picture of a page that has gone elsewhere since is not kept', async () => {
    await built('t0')
    let landed = (): void => undefined
    photographing = new Promise<void>((go) => (landed = go))
    photo = 'data:image/png;base64,late'
    pages.of('t0').shot = null
    void pages.shoot('t0')
    await settle()
    pages.of('t0').url = 'https://example.org/'
    landed()
    await settle()
    expect(pages.of('t0').shot).toBeNull()
  })
  test('a freeze the engine refused leaves the page running, and is asked again later', async () => {
    await built('t0')
    refusing = true
    away('t0', 30)
    await vi.waitFor(() => expect(lulls('t0')).toEqual([true]))
    await settle()
    expect(pages.of('t0').frozen).toBe(false)
    expect(pages.of('t0').resting).toBeDefined()
    calls.length = 0
    await pages.show('t0', SITE, PANE)
    await settle()
    expect(commands()).toEqual(['web_place', 'web_watch_drawing'])
  })
  test('a page switched away from while it wakes stays out of sight', async () => {
    await built('t0')
    away('t0', 30)
    pages.retime()
    await vi.waitFor(() => expect(lulls('t0')).toEqual([true]))
    await settle()
    let answer = (): void => undefined
    pausing = new Promise<void>((go) => (answer = go))
    const showing = pages.show('t0', SITE, PANE)
    await vi.waitFor(() => expect(lulls('t0')).toEqual([true, false]))
    pages.hide('t0')
    pausing = null
    answer()
    await showing
    await settle()
    expect(last('web_place')).toMatchObject({ tab: 't0', visible: false })
  })
  test("Hidden tabs' Pause and the countdown are one freeze: never twice, woken once", async () => {
    await built('t0')
    away('t0', 0)
    pages.freeze('t0')
    pages.freeze('t0')
    pages.of('t0').looked = () => 30 * MINUTES
    pages.retime()
    await settle()
    await settle()
    expect(lulls('t0')).toEqual([true])
    await pages.thaw('t0')
    await pages.show('t0', SITE, PANE)
    expect(lulls('t0')).toEqual([true, false])
  })
  describe('with Memory saver on', () => {
    test('the pages out of sight beyond its count are parked, looked at longest ago first', async () => {
      await memorySaver('maximum')
      for (const [at, tab] of TABS.entries()) {
        await built(tab)
        away(tab, 20 - at)
      }
      await vi.waitFor(() =>
        expect(calls.filter((one) => one.command === 'web_close').map((one) => one.args)).toEqual([
          { tab: 't0', keep: true },
          { tab: 't1', keep: true },
        ]),
      )
    })
    test('a page out of sight for its time is parked, keeping its trail', async () => {
      await memorySaver('maximum')
      await built('t0')
      away('t0', 29)
      pages.retime()
      await vi.waitFor(() => expect(lulls('t0')).toEqual([true]))
      expect(commands()).not.toContain('web_close')
      pages.of('t0').looked = () => 31 * MINUTES
      pages.retime()
      await vi.waitFor(() => expect(last('web_close')).toEqual({ tab: 't0', keep: true }))
      expect(pages.of('t0').live).toBe(false)
    })
    test('never a page on screen, nor one under a menu, however many there are', async () => {
      await memorySaver('maximum')
      for (const tab of TABS) await built(tab)
      await pages.show('t0', SITE, PANE, SCRIM)
      for (const tab of TABS) pages.of(tab).looked = () => 600 * MINUTES
      pages.retime()
      await settle()
      expect(pages.of('t0').sent?.away).toBe(true)
      expect(commands()).not.toContain('web_close')
    })
    test.each([
      ['with something typed into it', { ...UNTOUCHED, edited: true }, [true]],
      ['that cannot tell whether something was', { ...UNTOUCHED, edited: null }, []],
      ['that does not answer', null, []],
    ])('never one %s', async (_, said, lulled) => {
      await memorySaver('maximum')
      await built('t0')
      looked = said
      away('t0', 60)
      await vi.waitFor(() => expect(pages.of('t0').resting).toBeDefined())
      pages.retime()
      await settle()
      expect(lulls('t0')).toEqual(lulled)
      expect(commands()).not.toContain('web_close')
    })
    test('one that did not answer is asked again, and goes once it says nothing was typed', async () => {
      await memorySaver('maximum')
      await built('t0')
      looked = null
      away('t0', 60)
      await vi.waitFor(() => expect(pages.of('t0').resting).toBeDefined())
      looked = UNTOUCHED
      pages.retime()
      await vi.waitFor(() => expect(last('web_close')).toEqual({ tab: 't0', keep: true }))
    })
  })
})
describe("the card's corner a page is placed with", () => {
  function frame(radius: string) {
    const panes = {}
    Object.assign(globalThis, {
      document: { querySelector: (selector: string) => (selector === 'main' ? panes : null) },
      getComputedStyle: (of: object) => ({
        getPropertyValue: (token: string) => (of === panes && token === '--card-radius' ? radius : ''),
      }),
    })
  }
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'document')
    Reflect.deleteProperty(globalThis, 'getComputedStyle')
  })
  test('is the token where the panes are, and nothing for a square card', () => {
    frame('10px')
    expect(cardCorner()).toEqual([10, 10])
    frame('0px')
    expect(cardCorner()).toEqual([0, 0])
    frame('')
    expect(cardCorner()).toEqual([0, 0])
  })
  test("is its own pane's foot, square where that card's foot is square", () => {
    const card = {}
    const hole = { closest: (selector: string) => (selector === '[data-pane]' ? card : null) }
    const foot = (left: string, right: string) =>
      Object.assign(globalThis, {
        document: { querySelector: () => null },
        getComputedStyle: (of: object) =>
          of === card
            ? { borderBottomLeftRadius: left, borderBottomRightRadius: right }
            : { getPropertyValue: () => '10px' },
      })
    foot('10px', '10px')
    expect(cardCorner(hole as unknown as Element)).toEqual([10, 10])
    foot('0px', '0px')
    expect(cardCorner(hole as unknown as Element)).toEqual([0, 0])
    foot('10px', '0px')
    expect(cardCorner(hole as unknown as Element)).toEqual([10, 0])
    foot('0px', '10px')
    expect(cardCorner(hole as unknown as Element)).toEqual([0, 10])
  })
  test("goes with the placement as its pane says it, over the window's own", async () => {
    frame('10px')
    await built('foot')
    await pages.show('foot', SITE, MOVED, { ...NOTHING, corner: [0, 10] })
    expect(last('web_place')).toMatchObject({ tab: 'foot', pane: MOVED, corner: [0, 10] })
    await pages.show('foot', SITE, PANE)
    expect(last('web_place')).toMatchObject({ tab: 'foot', pane: PANE, corner: [10, 10] })
  })
})
describe('a page a person presses in or types into', () => {
  let did: string[] = []
  let inFront = 'a'
  let fronts: Record<string, string> = {}
  beforeEach(async () => {
    did = []
    inFront = 'a'
    const { workspace } = await import('../../workspace/src/api')
    vi.spyOn(workspace, 'activeTabId', 'get').mockImplementation(() => inFront)
    vi.spyOn(workspace, 'tabs', 'get').mockReturnValue([
      { id: 'a', paneId: 'left' },
      { id: 'b', paneId: 'right' },
      { id: 'c', paneId: 'right' },
    ] as Tab[])
    fronts = { left: 'a', right: 'b' }
    vi.spyOn(workspace, 'showing').mockImplementation((pane) => ({ id: fronts[pane] }) as Tab)
    vi.spyOn(workspace, 'activate').mockImplementation((id) => {
      did.push(`activate ${id}`)
      inFront = id
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })
  test('a page behind another tab of its pane never chooses its tab back over a click that left it (#2535)', async () => {
    await built('b')
    fronts = { left: 'a', right: 'c' }
    const chosen = await hearing('orden://web-chosen')
    chosen({ tab: 'b', press: 1 })
    await settle()
    expect(did).toEqual([])
  })
  test('a page still standing after another tab of its pane was picked hands the keyboard to that one, in an answer to that press', async () => {
    keyboardFor('c')
    onTestFinished(() => keyboardFor(null))
    await built('b')
    fronts = { left: 'a', right: 'c' }
    inFront = 'c'
    const chosen = await hearing('orden://web-chosen')
    chosen({ tab: 'b', press: 7 })
    await vi.waitFor(() => expect(last('keyboard_wants')).toMatchObject({ tab: 'c', press: 7 }))
    expect(did).toEqual([])
  })
  test('makes its tab, in the other pane, the one being worked in', async () => {
    await built('b')
    const chosen = await hearing('orden://web-chosen')
    chosen({ tab: 'b', press: 1 })
    await vi.waitFor(() => expect(did).toEqual(['activate b']))
  })
  test.each(['CAND', 'CNAD', 'CNDA', 'NCAD', 'NCDA', 'NDCA'])(
    'never takes the keyboard back from a later press on the app, in the order %s (lxorb/orden-issues#3289)',
    async (order) => {
      await built('b')
      const chosen = await hearing('orden://web-chosen')
      let answer: () => void = () => undefined
      const steps: Record<string, () => unknown> = {
        N: () => (made = true),
        C: () => {
          const later = made
          pressing = new Promise((go) => (answer = () => go(later)))
          calls.length = 0
          chosen({ tab: 'b', press: 1 })
          return vi.waitFor(() => expect(commands()).toContain('pressed_since'))
        },
        A: () => answer(),
        D: () => {
          did.push('the app is pressed')
          window.dispatchEvent(new Event('pointerdown'))
        },
      }
      let made = false
      for (const step of order) {
        await steps[step]?.()
        await settle()
      }
      expect(did.at(-1)).toBe('the app is pressed')
      expect(did).toHaveLength(order === 'CAND' || order === 'CNAD' ? 2 : 1)
    },
  )
  test('is chosen before a key typed in it next is, so that the key works on its tab', async () => {
    await built('b')
    const chosen = await hearing('orden://web-chosen')
    const kept = await hearing('orden://web-key')
    onTestFinished(() => void heard.set('orden://web-key', kept))
    const { hearHere } = await import('../../windows/src/api')
    await hearHere('orden://web-key', () => did.push(`key with ${inFront} in front`))
    let answer: () => void = () => undefined
    pressing = new Promise((go) => (answer = () => go(false)))
    chosen({ tab: 'b', press: 1 })
    heard.get('orden://web-key')?.({ key: 'w' })
    await settle()
    expect(did).toEqual([])
    answer()
    await settle()
    expect(did).toEqual(['activate b', 'key with b in front'])
  })
  test('chooses no tab it does not hold', async () => {
    const chosen = await hearing('orden://web-chosen')
    chosen({ tab: 'elsewhere', press: 1 })
    await settle()
    expect(did).toEqual([])
  })
})
describe('a tab that closes itself', () => {
  const FILE = 'https://example.com/slides.pdf'
  let did: string[] = []
  let front = 'b'
  beforeEach(async () => {
    did = []
    const { workspace } = await import('../../workspace/src/api')
    front = 'b'
    vi.spyOn(workspace, 'activeTabId', 'get').mockImplementation(() => front)
    vi.spyOn(workspace, 'tabs', 'get').mockReturnValue([{ id: 'a' }, { id: 'b' }] as Tab[])
    vi.spyOn(workspace, 'openPage').mockImplementation((_url, _ask, opener) => {
      did.push(`open from ${opener ?? ''}`)
      return 'b'
    })
    vi.spyOn(workspace, 'activate').mockImplementation((id) => void did.push(`activate ${id}`))
    vi.spyOn(workspace, 'close').mockImplementation((id) => void did.push(`close ${id}`))
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })
  async function openedFromA(): Promise<void> {
    await built()
    const opening = await hearing('orden://web-open')
    opening({ tab: 'a', url: FILE })
    await settle()
    await built('b', FILE)
    await settle()
  }
  async function downloadFromB(id: number): Promise<void> {
    await openedFromA()
    const download = await hearing('orden://web-download')
    download({ id, tab: 'b', url: FILE, name: 'slides.pdf', path: '/d/slides.pdf', state: 'going' })
  }
  test('goes when its page is gone, back to the page that opened it only from the front', async () => {
    await openedFromA()
    const said = await hearing('orden://web-page')
    said({ tab: 'b', said: 'closed' })
    await vi.waitFor(() => expect(did).toEqual(['open from a', 'activate a', 'close b']))
    did.length = 0
    front = 'c'
    said({ tab: 'b', said: 'closed' })
    await vi.waitFor(() => expect(did).toEqual(['close b']))
  })
  test('goes when its page is gone before the app heard that it is open', async () => {
    building = null
    const shown = pages.show('b', FILE, PANE, NOTHING)
    const arrive = await asked()
    const said = await hearing('orden://web-page')
    said({ tab: 'b', said: 'closed' })
    await settle()
    expect(did).toEqual([])
    arrive()
    await shown
    await vi.waitFor(() => expect(did).toEqual(['close b']))
  })
  test('at the start of its download picks the page that asked and leaves the keyboard to follow it', async () => {
    await downloadFromB(1)
    await vi.waitFor(() => expect(did).toEqual(['open from a', 'activate a', 'close b']))
    expect(commands()).not.toContain('take_keyboard')
  })
})
describe('a page whose process died', () => {
  const crash = async (tab: string) => {
    const page = await hearing('orden://web-tab')
    page({ ...STILL, tab, load: { at: 'crashed' } })
    await settle()
  }
  test('goes with what it asked, keeps its trail, and is not built again on its own', async () => {
    const { asked } = await import('./asked.svelte')
    await built('crashing')
    const asks = await hearing('orden://web-dialog')
    asks({ tab: 'crashing', id: 3, kind: 'confirm', message: 'Sure?' })
    expect(asked.dialogOf('crashing')).not.toBeNull()
    calls.length = 0
    await crash('crashing')
    expect(asked.dialogOf('crashing')).toBeNull()
    const page = pages.of('crashing')
    expect(page.life.at).toBe('over')
    expect(page.live).toBe(false)
    expect(calls).toContainEqual({ command: 'web_close', args: { tab: 'crashing', keep: true } })
    calls.length = 0
    await pages.show('crashing', SITE, PANE)
    expect(commands()).not.toContain('web_open')
  })
  test('comes back with Reload', async () => {
    await built('reloading')
    await crash('reloading')
    calls.length = 0
    await pages.step('reloading', 'reload')
    expect(pages.of('reloading').life.at).toBe('none')
    calls.length = 0
    building = null
    const shown = pages.show('reloading', SITE, PANE)
    const arrive = await asked()
    expect(commands()).toContain('web_open')
    arrive()
    await shown
    expect(pages.of('reloading').live).toBe(true)
  })
  test('a page asked for by name alone goes to plain http once when nothing answers, and stays where it is for a wrong certificate', async () => {
    const page = await hearing('orden://web-tab')
    const plain = SITE.replace('https', 'http')
    const lost = (tab: string, why: string, url = SITE) => page({ ...STILL, tab, load: { at: 'failed', url, why } })
    for (const [tab, why, went] of [
      ['plain', 'refused', [plain]],
      ['certified', 'certificate', []],
    ] as const) {
      await built(tab)
      await pages.go(tab, SITE, { tried: SITE, fallback: plain })
      calls.length = 0
      lost(tab, why)
      await settle()
      expect(calls.filter((one) => one.command === 'web_navigate').map((one) => one.args.url)).toEqual(went)
      expect(pages.of(tab).life.at).toBe(went.length ? 'live' : 'over')
      lost(tab, why, plain)
      await settle()
      expect(pages.of(tab).life.at).toBe('over')
    }
  })
  test('one that takes too long is loaded again, or built anew where it was going when it answers nothing', async () => {
    const page = await hearing('orden://web-tab')
    await built('slow')
    page({ ...STILL, tab: 'slow', load: { at: 'slow', url: 'https://example.org/', over: true } })
    calls.length = 0
    building = null
    const again = pages.step('slow', 'reload')
    ;(await asked())()
    await again
    expect(commands()).toContain('web_close')
    expect(last('web_open')).toMatchObject({ tab: 'slow', url: 'https://example.org/' })
    expect(commands()).not.toContain('web_step')
    calls.length = 0
    looked = UNTOUCHED
    page({ ...STILL, tab: 'slow', load: { at: 'slow', url: 'https://example.org/', over: true } })
    await pages.step('slow', 'reload')
    expect(commands()).toContain('web_step')
    expect(commands()).not.toContain('web_close')
  })
  test('comes back with an address typed over it', async () => {
    await built('typed')
    await crash('typed')
    await pages.go('typed', 'https://example.org/')
    expect(pages.of('typed').life.at).toBe('none')
  })
  test('during its build is not lost', async () => {
    const shown = pages.show('early', SITE, PANE)
    const arrive = await asked()
    await crash('early')
    arrive()
    await shown
    await settle()
    const page = pages.of('early')
    expect(page.life.at).toBe('over')
    expect(page.live).toBe(false)
    expect(calls).toContainEqual({ command: 'web_close', args: { tab: 'early', keep: true } })
  })
  test('one that did not arrive goes the same way, says why, and comes back with Reload', async () => {
    await built('failing')
    calls.length = 0
    const page = await hearing('orden://web-tab')
    page({ ...STILL, tab: 'failing', load: { at: 'failed', url: 'https://no-such-host.invalid/', why: 'other' } })
    await settle()
    const failed = pages.of('failing')
    expect(failed.life.at).toBe('over')
    expect(failed.live).toBe(false)
    expect(failed.loading).toBe(false)
    expect(failed.url).toBe('https://no-such-host.invalid/')
    expect(failed.load).toEqual({ at: 'failed', url: 'https://no-such-host.invalid/', why: 'other' })
    expect(calls).toContainEqual({ command: 'web_close', args: { tab: 'failing', keep: true } })
    await pages.step('failing', 'reload')
    expect(failed.life.at).toBe('none')
  })
  test('one that did not arrive while it was being built says why, and an address given meanwhile is built instead', async () => {
    const page = await hearing('orden://web-tab')
    const lost = (tab: string) => page({ ...STILL, tab, load: { at: 'failed', url: SITE, why: 'offline' } })
    const shown = pages.show('offline', SITE, PANE)
    const arrive = await asked()
    lost('offline')
    arrive()
    await shown
    expect(pages.of('offline').life).toEqual({ at: 'over', load: { at: 'failed', url: SITE, why: 'offline' } })
    building = null
    const again = pages.show('moved on', SITE, PANE)
    const first = await asked()
    await pages.go('moved on', 'https://example.org/')
    lost('moved on')
    building = null
    first()
    ;(await asked())()
    await again
    expect(pages.of('moved on').live).toBe(true)
    expect(last('web_open')).toMatchObject({ tab: 'moved on', url: 'https://example.org/' })
  })
  test.each([
    ['before', false],
    ['after', true],
  ])(
    'an address given %s the one being built was lost is the one built, whatever the lost one still says',
    async (_when, lostFirst) => {
      const moved = await hearing('orden://web-tab')
      const lost = () => moved({ ...STILL, tab: 'late', load: { at: 'failed', url: SITE, why: 'offline' } })
      const shown = pages.show('late', SITE, PANE)
      const first = await asked()
      if (lostFirst) lost()
      await pages.go('late', 'https://example.org/')
      moved({
        tab: 'late',
        url: SITE,
        title: '',
        load: lostFirst ? DRAWN : { at: 'waiting' },
        back: false,
        forward: false,
      })
      if (!lostFirst) lost()
      building = null
      first()
      ;(await asked())()
      await shown
      expect(last('web_open')).toMatchObject({ tab: 'late', url: 'https://example.org/' })
      expect(pages.of('late').url).toBe('https://example.org/')
    },
  )
  test('one the engine could not say the address of keeps the tab where it was going', async () => {
    await built('nameless')
    const page = await hearing('orden://web-tab')
    page({ ...STILL, tab: 'nameless', load: { at: 'failed', url: '', why: 'other' } })
    await settle()
    const failed = pages.of('nameless')
    expect(failed.life.at).toBe('over')
    expect(failed.url).toBe(SITE)
    expect(failed.load).toMatchObject({ url: SITE })
  })
  test('a build that is refused after Reload offers Reload again', async () => {
    await built('refused')
    await crash('refused')
    await pages.step('refused', 'reload')
    refuse = true
    await built('refused')
    refuse = false
    expect(pages.of('refused').life.at).toBe('over')
  })
  test('a page on its way out says so to nobody', async () => {
    await built('parked')
    await pages.park('parked')
    await crash('parked')
    expect(pages.of('parked').life.at).toBe('none')
  })
})
describe('a page parked out of sight', () => {
  test('keeps its page when its tab is shown again while it is asked where it is', async () => {
    await built('chosen')
    pages.hide('chosen')
    await settle()
    calls.length = 0
    holdingLooks = true
    const parking = webPages().park('chosen', true)
    const answer = await looks()
    holdingLooks = false
    const shown = pages.show('chosen', SITE, PANE)
    answer()
    await Promise.all([parking, shown])
    expect(pages.of('chosen').live).toBe(true)
    expect(commands()).not.toContain('web_close')
    pages.forget('chosen')
  })
  test('says first whether something typed into it would be lost', async () => {
    await built('typed')
    pages.hide('typed')
    await settle()
    looked = { ...UNTOUCHED, edited: true }
    expect(await pages.losing('typed')).toBe(true)
    looked = UNTOUCHED
    expect(await pages.losing('typed')).toBe(false)
    looked = null
    expect(await pages.losing('typed')).toBe(true)
    expect(await pages.losing('nobody')).toBe(false)
    pages.forget('typed')
  })
})
describe('a page something comes over', () => {
  afterEach(async () => {
    photographing = null
    photo = null
    await pages.letGo()
  })
  function moved(): boolean {
    return calls.some(
      (one) =>
        one.command === 'web_place' &&
        one.args.tab === 'a' &&
        one.args.visible === true &&
        (one.args.pane as { x: number }).x === -OUT_OF_THE_WAY,
    )
  }
  async function covered(over = SCRIM): Promise<() => void> {
    await built()
    await settle()
    pages.of('a').shot = null
    let landed = (): void => undefined
    photographing = new Promise<void>((go) => (landed = go))
    photo = 'data:image/png;base64,now'
    calls.length = 0
    await pages.show('a', SITE, PANE, over)
    return landed
  }
  test('stays in front until a picture of it as it is now stands in its place, and is moved, never hidden', async () => {
    const landed = await covered()
    expect(moved()).toBe(false)
    landed()
    await vi.waitFor(() => expect(moved()).toBe(true))
    expect(pages.of('a').shot).toBe('data:image/png;base64,now')
    expect(calls.some((one) => one.command === 'web_place' && one.args.visible === false)).toBe(false)
    await pages.show('a', SITE, PANE)
    expect(last('web_place')).toMatchObject({ tab: 'a', pane: PANE, visible: true })
  })
  test('is cut round a layer at once, before its picture is there, so a sheet never waits for the page', async () => {
    const landed = await covered({ ...LAYER, dimmed: true })
    expect(calls.filter((one) => one.command === 'web_place').map((one) => [one.args.visible, one.args.cut])).toEqual([
      [true, FLOATS],
    ])
    landed()
    await vi.waitFor(() => expect(moved()).toBe(true))
  })
  test('is not moved once it was shown again while its picture was being taken', async () => {
    const landed = await covered()
    await pages.show('a', SITE, PANE)
    landed()
    await settle()
    expect(commands()).not.toContain('web_place')
  })
})
describe('a page the overview opens over (lxorb/orden-issues#2899)', () => {
  const AWAY = { tab: 'a', visible: true, pane: { x: -OUT_OF_THE_WAY } }
  let landed = (): void => undefined
  beforeEach(async () => {
    await built()
    await settle()
    photographing = new Promise<void>((go) => (landed = go))
    photo = 'data:image/jpeg;base64,now'
    pages.of('a').shot = null
    calls.length = 0
  })
  afterEach(async () => {
    landed()
    photographing = null
    photo = null
    await pages.letGo()
    await settle()
  })
  test('keeps its place until its picture stands there, and has it back as the overview closes', async () => {
    const holding = pages.holdStill()
    await settle()
    expect(last('web_shot')).toEqual({ tab: 'a', quick: true })
    expect(commands()).not.toContain('web_place')
    landed()
    await holding
    expect(pages.of('a').shot).toBe('data:image/jpeg;base64,now')
    expect(last('web_place')).toMatchObject(AWAY)
    await pages.letGo()
    expect(last('web_place')).toMatchObject({ tab: 'a', pane: PANE, visible: true })
  })
  test('gives its place up at once to a picture that stands there already, and is pictured anew behind it', async () => {
    landed()
    await pages.retake('a', pages.of('a'))
    photographing = new Promise<void>((go) => (landed = go))
    pages.of('a').shotAt = 0
    calls.length = 0
    await pages.holdStill()
    expect(last('web_place')).toMatchObject(AWAY)
    await vi.waitFor(() => expect(last('web_shot')).toEqual({ tab: 'a', quick: true }))
  })
  test('gives its place up as the overview starts to move, picture or none', async () => {
    void pages.holdStill()
    await settle()
    pages.clearWay()
    await vi.waitFor(() => expect(last('web_place')).toMatchObject(AWAY))
  })
  test('is pictured too when it was not in its place yet', async () => {
    pages.act('a', pages.of('a'), { to: 'over' })
    pages.act('a', pages.of('a'), { to: 'open' })
    pages.act('a', pages.of('a'), { to: 'drew' })
    const holding = pages.holdStill()
    landed()
    await holding
    expect(pages.of('a').shot).toBe('data:image/jpeg;base64,now')
    expect(last('web_place')).toMatchObject(AWAY)
  })
  test('gives its place up when no picture of it can be had', async () => {
    photo = null
    const holding = pages.holdStill()
    landed()
    await holding
    expect(pages.of('a').shot).toBeNull()
    expect(last('web_place')).toMatchObject(AWAY)
  })
})
test('a page glanced at before the overview opens is pictured quick', async () => {
  await built()
  await settle()
  const page = pages.of('a')
  page.shot = null
  calls.length = 0
  const { glance } = await import('./still')
  glance(pages, 'a')
  await settle()
  expect(last('web_shot')).toEqual({ tab: 'a', quick: true })
})
describe('a page its host had hidden comes back', () => {
  const drew = () => heard.get('orden://web-drew')?.({ tab: 'a', picture: 'data:image/jpeg;base64,first' })
  const seenIn = () =>
    calls
      .filter((one) => one.command === 'web_place')
      .map((one) => (!one.args.visible ? 'hidden' : (one.args.pane as typeof PANE).x === PANE.x ? 'in' : 'away'))
  beforeEach(async () => {
    await built()
    pages.hide('a')
    await settle()
    expect(seenIn().at(-1)).toBe('hidden')
    calls.length = 0
  })
  test('to a pane of another size behind its picture, which goes once it stands there (lxorb/orden-issues#2994)', async () => {
    const page = pages.of('a')
    page.shot = 'data:image/jpeg;base64,left'
    await pages.show('a', SITE, { ...PANE, height: PANE.height - 32 })
    await pages.show('a', SITE, { ...PANE, height: PANE.height - 40 })
    expect([page.coming, page.shot]).toEqual([true, 'data:image/jpeg;base64,left'])
    drew()
    await settle()
    expect([page.coming, page.shot]).toEqual([false, null])
  })
  test('to the pane it was picked for in the overview only once it drew, and not over the overview (lxorb/orden-issues#2950)', async () => {
    void pages.holdStill()
    pages.clearWay()
    pages.rouse('a')
    await settle()
    expect(seenIn()).toEqual(['away'])
    expect(last('web_watch_drawing')).toEqual({ tab: 'a', on: true, width: PANE.width })
    await pages.letGo()
    await pages.show('a', SITE, PANE)
    expect(seenIn()).toEqual(['away'])
    drew()
    await settle()
    expect(seenIn()).toEqual(['away', 'in'])
    expect(last('web_watch_drawing')).toMatchObject({ tab: 'a', on: false })
  })
  test('out of the way first even when the overview is gone before the host placed it, frozen or not', async () => {
    for (const frozen of [false, true]) {
      if (frozen) pages.of('a').become({ to: 'frozen', on: true })
      calls.length = 0
      void pages.holdStill()
      pages.clearWay()
      pages.rouse('a')
      void pages.letGo()
      await pages.show('a', SITE, PANE)
      await settle()
      expect(seenIn()).toEqual(['away'])
      drew()
      await settle()
      expect(seenIn()).toEqual(['away', 'in'])
      pages.hide('a')
      await settle()
    }
  })
  test('to a tab pressed in the strip only once it drew too (lxorb/orden-issues#2994)', async () => {
    await pages.show('a', SITE, PANE)
    expect(seenIn()).toEqual(['away'])
    drew()
    await settle()
    expect(seenIn()).toEqual(['away', 'in'])
  })
  test('and is hidden again when another tab is picked after it', async () => {
    void pages.holdStill()
    pages.rouse('a')
    await settle()
    pages.hide('a')
    await settle()
    expect(seenIn()).toEqual(['away', 'hidden'])
    await pages.letGo()
  })
})
describe('two web tabs switched in one pane', () => {
  const drew = (tab: string) => heard.get('orden://web-drew')?.({ tab, picture: '' })
  const places = () =>
    calls
      .filter((one) => one.command === 'web_place')
      .map(({ args }) => {
        const at = !args.visible ? 'hidden' : (args.pane as typeof PANE).x < 0 ? 'away' : 'in'
        return [args.tab, args.takes ? at : `${at}, taking nothing`]
      })
  const switched = async (from: string, to: string) => {
    await built(from)
    await built(to)
    pages.hide(to)
    await settle()
    calls.length = 0
    pages.hide(from)
    void pages.show(to, SITE, PANE)
    await settle()
  }
  test('the one going stands in the pane until the one coming has drawn and is placed over it (lxorb/orden-issues#2994)', async () => {
    await switched('s0', 's1')
    const going = ['s0', 'in, taking nothing']
    expect(places()).toEqual([going, ['s1', 'away']])
    expect(pages.of('s1').coming).toBe(true)
    drew('s1')
    await settle()
    expect(pages.of('s1').coming).toBe(false)
    expect(places()).toEqual([going, ['s1', 'away'], ['s1', 'in'], ['s0', 'hidden']])
  })
  test('the one going leaves at once when the one it waits for leaves too, or is closed', async () => {
    for (const [from, to, ends] of [
      ['v0', 'v1', (tab: string) => pages.hide(tab)],
      ['v2', 'v3', (tab: string) => heard.get('orden://web-tab')?.({ ...STILL, tab, load: { at: 'crashed' } })],
    ] as const) {
      await switched(from, to)
      expect(places()).toEqual([
        [from, 'in, taking nothing'],
        [to, 'away'],
      ])
      ends(to)
      await settle()
      expect(places()).toContainEqual([from, 'hidden'])
    }
  })
  test('a tab that is closed goes only once the one beside it stands in its pane', async () => {
    const closed = () => calls.filter((one) => one.command === 'web_close').map((one) => one.args.tab)
    await switched('w0', 'w1')
    pages.forget('w0')
    await settle()
    expect(closed()).toEqual([])
    drew('w1')
    await settle()
    expect(places()).toContainEqual(['w1', 'in'])
    expect(closed()).toEqual(['w0'])
  })
  test('a page going from a pane nothing comes into is hidden at once, whatever comes into another', async () => {
    const beside = { ...PANE, x: PANE.x + PANE.width + 10 }
    await built('u0', SITE, beside)
    await built('u1')
    pages.hide('u1')
    await settle()
    calls.length = 0
    void pages.show('u1', SITE, PANE)
    pages.hide('u0')
    await settle()
    expect(places().filter(([tab]) => tab === 'u0')).toEqual([['u0', 'hidden']])
    expect(places().filter(([tab]) => tab === 'u1')).toEqual([['u1', 'away']])
  })
})
test('a page out of sight that the engine will not place is put away, and built again when it is picked', async () => {
  await built('lost')
  await built('next')
  unplaced = 'lost'
  pages.hide('lost')
  await vi.waitFor(() => expect(last('web_close')).toMatchObject({ tab: 'lost', keep: true }))
  unplaced = null
  expect(pages.of('lost').life.at).toBe('none')
  pages.hide('next')
  await built('lost')
  expect(pages.of('lost').live).toBe(true)
})
test.each(['failed', 'crashed'] as const)(
  'a page that drew and then ended while it was built (%s) keeps no other page in its pane when it is picked again',
  async (said) => {
    await built('old')
    building = null
    pages.hide('old')
    const shown = pages.show('ends', SITE, PANE)
    const arrive = await asked()
    heard.get('orden://web-tab')?.({ ...STILL, tab: 'ends', load: { at: 'shown', more: true } })
    ;(await hearing('orden://web-tab'))({ ...STILL, tab: 'ends', load: { at: said, url: SITE, why: 'other' } })
    heard.get('orden://web-tab')?.({ ...STILL, tab: 'ends', load: { at: 'shown', more: true } })
    arrive()
    await shown
    pages.hide('ends')
    void pages.show('old', SITE, PANE)
    await settle()
    heard.get('orden://web-drew')?.({ tab: 'old', picture: null })
    await vi.waitFor(() =>
      expect(last('web_place')).toMatchObject({ tab: 'old', visible: true, takes: true, pane: PANE }),
    )
    pages.hide('old')
    void pages.show('ends', SITE, PANE)
    await vi.waitFor(() => expect(last('web_place')).toMatchObject({ tab: 'old', visible: false }))
    expect(pages.of('ends').place.light).toBe('none')
  },
)
describe('where pages stand, in every state and every order', () => {
  type Place = typeof NOWHERE
  type PlaceEvent = Parameters<typeof placed>[1]
  type Layering = Parameters<typeof placementOf>[2]
  const pane = { x: 40, y: 30, width: 800, height: 600 }
  const cut = { all: false, hollows: [{ x: 10, y: 10, width: 100, height: 100, radius: 8 }] }
  const shaded = { all: false, hollows: [{ x: 0, y: 0, width: 120, height: 120, radius: 18 }] }
  const both = [false, true]
  const states = [NOTHING, { ...NOTHING, shaded }, { ...NOTHING, cut, shaded }].flatMap((over) =>
    (['out', 'coming', 'in'] as const).flatMap((stand) =>
      (['dark', 'waking', 'lit'] as const).flatMap((light) =>
        (['no', 'asked', 'stands', 'dozes'] as const).flatMap((veil) =>
          both.flatMap((lent) =>
            both.map((grounded) => ({
              place: { ...NOWHERE, room: { ...over, pane }, stand, light, veil, lent },
              grounded,
            })),
          ),
        ),
      ),
    ),
  )
  test('one page alone is seen in its pane only when it is picked, has drawn and gives way to nothing', () => {
    for (const layering of ['cut', 'hollows'] as const)
      for (const one of states) {
        const { place, grounded } = one
        const { stand, light, veil, lent, room } = place
        expect(placementOf({ ...one, place: { ...place, room: null } }, [], layering)).toBeNull()
        for (const bare of ['none', 'opening'] as const)
          expect(placementOf({ ...one, place: { ...place, light: bare } }, [], layering)).toBeNull()
        const said = placementOf(one, [], layering)
        const covered = veil === 'stands' || veil === 'dozes'
        if (!lent && (stand === 'out' || (stand === 'in' && veil === 'dozes'))) expect(said?.visible).toBe(false)
        else if (stand !== 'in' || light !== 'lit' || (covered && layering === 'hollows'))
          expect(said).toEqual(awayFrom(pane))
        else {
          expect(said).toMatchObject({ pane, visible: true, takes: true, away: false })
          expect(said?.cut).toEqual(covered ? ALL : grounded ? room.shaded : room.cut)
        }
        const followed = veil !== 'no' ? 'half' : room.shaded ? 'sharp' : 'none'
        expect(watchOf(place, false)).toBe(light === 'waking' ? 'first' : stand === 'in' ? followed : 'none')
        expect(watchOf(place, true)).toBe(light === 'waking' ? 'first' : 'none')
      }
  })

  interface World {
    places: Place[]
    order: number[]
    flying: boolean[]
    still: boolean
    full: boolean
  }
  const at = <T>(all: readonly T[], i: number, one: T): T[] => all.map((was, j) => (j === i ? one : was))
  const same = (one: Place['sent'], other: Place['sent']): boolean =>
    one?.visible === other?.visible &&
    one?.away === other?.away &&
    one?.takes === other?.takes &&
    one?.pane.x === other?.pane.x &&
    one?.pane.width === other?.pane.width &&
    one?.cut === other?.cut
  const left = { ...pane, width: 400 }
  const right = { ...left, x: 440 }
  function walk(count: number, all: boolean, layering: Layering, split = false): number {
    const parts = split ? [left, right] : [pane]
    const codes = new Map<string, number>()
    const known = new WeakMap<Place, number>()
    const code = (text: string) => codes.get(text) ?? (codes.set(text, codes.size), codes.size - 1)
    const codeOf = (place: Place) => {
      const found = known.get(place) ?? code(JSON.stringify(place))
      known.set(place, found)
      return found
    }
    const seen = new Set<string>()
    const todo: World[] = []
    const reach = (one: World) => {
      const key = [...one.places.map(codeOf), one.order, one.flying, one.still, one.full].join()
      if (seen.has(key)) return
      seen.add(key)
      todo.push(one)
    }
    const no = Array.from({ length: count }, () => false)
    reach({ places: no.map(() => NOWHERE), order: [], flying: no, still: false, full: false })
    for (let world = todo.pop(); world; world = todo.pop()) {
      const { places, order, flying, still, full } = world
      const on = (i: number, event: PlaceEvent, from = places) =>
        from.map((one, j) => (j === i ? placed(one, event) : one))
      const picked = places.filter(({ stand }) => stand === 'in')
      const inside = places.filter(({ landed }) => inPane(landed))
      const front = places.findIndex(({ stand }) => stand === 'in')
      const wrong = (what: string) => expect.fail(`${what}: ${JSON.stringify(world)}`)
      const next: World[] = []
      let rests = true
      for (const [i, place] of places.entries()) {
        const { light, stand, veil, sent, lent, room } = place
        const later = order.slice(order.indexOf(i) + 1).map((j) => ({ place: places[j] ?? NOWHERE, grounded: false }))
        const as = placementOf({ place, grounded: false }, later, layering)
        const sends = as && !same(as, sent)
        if (flying[i] || sends) rests = false
        if (flying[i]) next.push({ ...world, places: on(i, { to: 'landed' }), flying: at(flying, i, false) })
        else if (sends) {
          if (inPane(as) && as.takes && !(stand === 'in' && light === 'lit'))
            wrong('a page not picked or not drawn comes')
          if (inPane(as) && !as.takes && !inPane(sent)) wrong('a page that left comes back')
          next.push({ ...world, places: on(i, { to: 'send', as }), flying: at(flying, i, true) })
        }
        if (room && (light === 'opening' || light === 'waking')) next.push({ ...world, places: on(i, { to: 'drew' }) })
        if (light === 'none') next.push({ ...world, places: on(i, { to: 'open' }) })
        else next.push({ ...world, places: on(i, { to: 'over' }), flying: at(flying, i, false) })
        if (picked.length !== 1 || i !== front) {
          const from = places.map((one) => (one.stand === 'in' ? placed(one, { to: 'hide' }) : one))
          const shown = on(i, { to: 'show', room: { ...NOTHING, pane }, still }, from)
          next.push({ ...world, places: shown, order: [...order.filter((j) => j !== i), i] })
        }
        if (!all) continue
        if (room && stand === 'out') next.push({ ...world, places: on(i, { to: 'rouse' }) })
        if (veil === 'asked') next.push({ ...world, places: on(i, { to: 'pictured' }) })
        if (veil === 'stands' && light === 'lit') next.push({ ...world, places: on(i, { to: 'late' }) })
        if (layering === 'cut') continue
        const lend: PlaceEvent = lent ? { to: 'unlend' } : { to: 'lend', room: { ...NOTHING, pane } }
        next.push({ ...world, places: on(i, lend) })
      }
      if (rests) {
        if (inside.some(({ stand }) => stand !== 'in') && !picked.some(({ light }) => light === 'waking'))
          wrong('a page stays that nobody picked')
        if (picked.some((one) => one.light === 'lit' && one.veil === 'no' && !inside.includes(one)))
          wrong('the picked page is not there')
      }
      if (full && !parts.every((part) => inside.some(({ landed }) => landed && meets(landed.pane, part))))
        wrong('the pane is empty between two pages')
      if (split && picked.length === 1) {
        const halves = places.map((one, i) =>
          placed(one, { to: 'show', room: { ...NOTHING, pane: i ? right : left }, still }),
        )
        next.push({ ...world, places: halves, order: [0, 1], full: false })
      }
      if (front >= 0) next.push({ ...world, places: on(front, { to: 'hide' }) })
      if (all)
        next.push({ ...world, still: !still, places: places.map((one) => placed(one, { to: 'still', on: !still })) })
      for (const one of next) {
        const shown = one.places.filter(({ stand }) => stand === 'in')
        const over = (part: typeof pane, put: { pane: typeof pane } | null) => !!put && meets(put.pane, part)
        const asked = parts.every((part) => shown.some(({ room }) => over(part, room)))
        const there = parts.every((part) =>
          shown.some(
            ({ room, sent, landed }) =>
              [room, sent, landed].every((put) => over(part, put)) && inPane(sent) && inPane(landed),
          ),
        )
        const drawn = one.places.every(({ light, room }) => !room || (light !== 'none' && light !== 'opening'))
        const plain = drawn && one.places.every(({ veil }) => veil === 'no')
        reach({ ...one, full: plain && !one.still && asked && (one.full || there) })
      }
    }
    return seen.size
  }
  test('three pages in one pane, in every order of picks, drawings and answers: it is never empty and never holds a stray', () => {
    expect(walk(3, false, 'cut')).toBeGreaterThan(10_000)
  })
  test('two pages side by side of which one takes the whole room, and back: no part of it is empty meanwhile', () => {
    expect(walk(2, false, 'cut', true)).toBeGreaterThan(1_000)
  })
  test.each(['cut', 'hollows'] as const)(
    'two pages, also roused, covered, under the overview and, where the engine cuts hollows, lent: %s',
    (layering) => {
      expect(walk(2, true, layering)).toBeGreaterThan(10_000)
    },
  )
})
describe('a tab lent to an agent', () => {
  const UNSAID = { url: null, path: null, own: null }
  const AWAY = { x: -OUT_OF_THE_WAY, y: -OUT_OF_THE_WAY }
  const placed = () => last('web_place')
  const seen = () => calls.filter((one) => one.args.visible && (one.args.pane as typeof PANE).x === PANE.x)
  const { lend, unlend } = lending
  beforeEach(() => {
    opensAtOnce = true
  })
  test('takes what its pane would tell its page: the address and space only where it has none', async () => {
    const page = pages.of('told')
    page.url = 'https://kept.example/'
    const as = { url: SITE, path: '/s/Work/A.url', own: 'apart' }
    await lend('told', as)
    expect(page).toMatchObject({ url: 'https://kept.example/', path: '/s/Work/A.url', own: 'apart' })
    page.own = null
    await lend('told', as)
    expect(page).toMatchObject({ own: null })
  })
  test('with no page is built and drawn outside the window, and is hidden once the agent is done', async () => {
    await lend('new', { ...UNSAID, url: SITE })
    expect(placed()).toMatchObject({ tab: 'new', visible: true, pane: { ...AWAY, width: 1280 } })
    expect(pages.of('new').shown).toBe(false)
    unlend('new')
    await vi.waitFor(() => expect(placed()).toMatchObject({ tab: 'new', visible: false }))
    calls.length = 0
    unlend('new')
    unlend('a-note')
    expect(calls).toEqual([])
    expect(pages.peek('a-note')).toBeUndefined()
  })
  test('left by its reader stays drawn, and never over the tab that took its place', async () => {
    await pages.show('left', SITE, PANE)
    await lend('left', UNSAID)
    expect(placed()).toMatchObject({ tab: 'left', visible: true, pane: PANE })
    calls.length = 0
    pages.hide('left')
    await vi.waitFor(() => expect(placed()).toMatchObject({ tab: 'left', visible: true, pane: AWAY }))
    expect(seen()).toEqual([])
    await pages.show('left', SITE, PANE)
    expect(placed()).toMatchObject({ tab: 'left', visible: true, pane: PANE })
  })
  test('opened by its reader and left again while it is still being built is built once, and never shown', async () => {
    opensAtOnce = false
    void pages.show('slow', SITE, PANE)
    const land = await asked()
    const lent = lend('slow', UNSAID)
    pages.hide('slow')
    land()
    await lent
    await vi.waitFor(() => expect(placed()).toMatchObject({ tab: 'slow', visible: true, pane: AWAY }))
    expect(calls.filter((one) => one.command === 'web_open')).toHaveLength(1)
    expect(seen()).toEqual([])
  })
})
describe('each command answering late', () => {
  beforeEach(() => {
    looked = UNTOUCHED
  })
  const APART = 'note_3f9a0c17e2b4d685'
  const turnApart = () => pages.keepsOwn('a', '3f9a0c17e2b4d685')
  async function quiet(): Promise<void> {
    let seen
    do {
      seen = calls.length
      await settle()
    } while (seen !== calls.length)
  }
  async function opened(): Promise<void> {
    await pages.show('a', SITE, PANE)
    await quiet()
  }
  const turnApartAndAgain = () =>
    Promise.all([pages.rehouse('a', '3f9a0c17e2b4d685'), pages.rehouse('a', '3f9a0c17e2b4d685')]).then(() => undefined)
  const flows: [string, () => Promise<void>, { pane: typeof PANE | null; store: string | null } | null][] = [
    ['opened', opened, { pane: PANE, store: null }],
    ['moved', () => opened().then(() => pages.show('a', SITE, MOVED)), { pane: MOVED, store: null }],
    [
      'moved while it opens',
      () => (onSent.set('web_open', () => void pages.show('a', SITE, MOVED)), opened()),
      { pane: MOVED, store: null },
    ],
    ['closed', () => opened().then(() => pages.forget('a')), null],
    [
      'put to rest and opened again',
      () =>
        opened()
          .then(() => pages.park('a'))
          .then(opened),
      { pane: PANE, store: null },
    ],
    [
      'opened again while it is put to rest',
      async () => {
        await opened()
        onSent.set('web_close', () => void pages.show('a', SITE, PANE))
        await pages.park('a')
      },
      { pane: PANE, store: null },
    ],
    ['turned apart once open', () => opened().then(turnApart), { pane: PANE, store: APART }],
    ['turned apart twice at once', () => opened().then(turnApartAndAgain), { pane: PANE, store: APART }],
    [
      'turned apart again while it is taken down for that',
      async () => {
        await opened()
        onSent.set('web_close', () => void turnApartAndAgain())
        turnApart()
      },
      { pane: PANE, store: APART },
    ],
    [
      'moved while it is taken down to be turned apart',
      async () => {
        await opened()
        onSent.set('web_close', () => void pages.show('a', SITE, MOVED))
        turnApart()
      },
      { pane: MOVED, store: APART },
    ],
    ['turned apart while it opens', () => (onSent.set('web_open', turnApart), opened()), { pane: PANE, store: APART }],
    [
      'turned apart while it is placed',
      () => (onSent.set('web_place', turnApart), opened()),
      { pane: PANE, store: APART },
    ],
    [
      'turned apart before it paints',
      async () => {
        paints = false
        await opened()
        turnApart()
        heard.get('orden://web-tab')?.({ ...STILL, tab: 'a', load: DRAWN })
      },
      { pane: null, store: APART },
    ],
  ]
  for (const late of [null, 'web_open', 'web_place', 'web_look', 'web_close'])
    for (const [flow, run, ends] of flows)
      test(`a page ${flow}, ${late ?? 'no command'} answering late, ends with one page or none as asked`, async () => {
        opensAtOnce = true
        if (late) lateBy.set(late, 3)
        await run()
        await quiet()
        const mine = calls.filter((one) => one.args.tab === 'a')
        const views = mine.map((one) => one.command).filter((one) => one === 'web_open' || one === 'web_close')
        expect(views.filter((one, at) => one === (at % 2 ? 'web_close' : 'web_open'))).toEqual(views)
        expect(views.length % 2).toBe(ends ? 1 : 0)
        if (!ends) {
          expect(pages.peek('a')).toBeUndefined()
        } else {
          expect(pages.of('a').live).toBe(true)
          expect(last('web_open')).toMatchObject({ profile: { store: ends.store, private: false } })
          if (flow.startsWith('turned apart twice')) expect(views).toHaveLength(3)
          const said = mine.map((one) => one.command)
          if (ends.pane) expect(said.lastIndexOf('web_place')).toBeGreaterThan(said.lastIndexOf('web_open'))
          if (ends.pane) expect(last('web_place')).toMatchObject({ pane: ends.pane, visible: true })
        }
      })
})
