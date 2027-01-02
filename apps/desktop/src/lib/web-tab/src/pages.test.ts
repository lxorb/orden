import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import type { Tab } from '../../documents/src/api'

interface Call {
  command: string
  args: Record<string, unknown>
}
const calls: Call[] = []
vi.stubGlobal('window', new EventTarget())
const turn = (): Promise<void> => new Promise((go) => setTimeout(go, 0))
vi.mock('./surface', () => ({
  stand: () => undefined,
  boxOf: () => null,
  roomOf: () => ({ x: 0, y: 0, width: 800, height: 600 }),
}))
let building: (() => void) | null = null
let refuse = false
let looked: Record<string, unknown> | null = null
let pausing: Promise<void> | null = null
let holdingLooks = false
const heldLooks: (() => void)[] = []
let refusing = false
let photographing: Promise<void> | null = null
let photo: string | null = null
const lateBy = new Map<string, number>()
const onSent = new Map<string, () => void>()
let opensAtOnce = false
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
    if (command === 'web_pause') return !(refusing && args?.paused === true)
    if (command === 'web_look' && holdingLooks) await new Promise<void>((go) => heldLooks.push(go))
    if (command === 'web_look') {
      if (!looked) throw new Error('that page said nothing')
      return looked
    }
    if (command === 'look_note') return { kind: 'gone' }
    if (command === 'web_downloads') return []
    if (command !== 'web_open') return undefined
    if (!opensAtOnce) await new Promise<void>((go) => (building = go))
    if (refuse) throw new Error('no webview to be had here')
    heard.get('orden://web-tab')?.({ ...STILL, tab: args?.tab, load: DRAWN })
    return `surface ${tab}`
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
const lending = await (await import('./api')).webLending()
const { webPages } = await import('@orden/contracts')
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
const APART_NOW = 'This note keeps its own web data now'
const PATIENCE = { timeout: 10_000, interval: 1 }
function asked(): Promise<() => void> {
  return vi.waitFor(() => {
    if (!building) throw new Error('no page was ever asked for')
    return building
  }, PATIENCE)
}
async function built(tab = 'a', url = SITE): Promise<void> {
  building = null
  const shown = pages.show(tab, url)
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
  pages.keepOnly([])
  await vi.waitFor(() => expect(pages.each()).toEqual([]), PATIENCE)
  await settle()
  calls.length = 0
  building = null
  refuse = false
  looked = null
  localStorage.clear()
})
describe('while a page is being built', () => {
  test('an address given while a blank tab is being refused is built', async () => {
    refuse = true
    const shown = pages.show('a', '')
    const refusing = await asked()
    void pages.go('a', SITE)
    void pages.show('a', SITE)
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
    const shown = pages.show('a', SITE)
    const arrive = await asked()
    void pages.go('a', 'https://example.org/')
    arrive()
    await shown
    await settle()
    expect(last('web_navigate')).toMatchObject({ tab: 'a', url: 'https://example.org/' })
    expect(pages.of('a').url).toBe('https://example.org/')
  })
  test('the address the page was built with is not gone to again', async () => {
    const shown = pages.show('a', SITE)
    const arrive = await asked()
    void pages.go('a', SITE)
    arrive()
    await shown
    await settle()
    expect(commands()).not.toContain('web_navigate')
  })
  test('a tab switched away from does not have its page appear over the next one', async () => {
    const shown = pages.show('a', SITE)
    const arrive = await asked()
    pages.hide('a')
    await settle()
    expect(commands()).toEqual(['web_open'])
    arrive()
    await shown
    await settle()
    expect(pages.of('a').stance).toMatchObject({ surface: 'surface a', onScreen: false })
  })
  test('a tab that was closed takes its page with it', async () => {
    const shown = pages.show('a', SITE)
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
test('a page is photographed as it is left, and not each time it says something', async () => {
  await built()
  await settle()
  const moved = await hearing('orden://web-tab')
  calls.length = 0
  const said = { tab: 'a', url: SITE, title: '', back: false, forward: false }
  moved({ ...said, load: { at: 'waiting' } })
  moved({ ...said, load: DRAWN, title: 'Example Domain' })
  moved({ ...said, load: DRAWN })
  await settle()
  expect(commands()).not.toContain('web_shot')
  photo = 'data:image/png;base64,left'
  pages.hide('a')
  expect(pages.of('a').stance.posing).toBe(true)
  await settle()
  expect(commands().filter((one) => one === 'web_shot')).toHaveLength(1)
  expect(pages.of('a').stance.posing).toBe(false)
  expect(pages.of('a').shot).toBe(photo)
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
    void pages.show('a', SITE)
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
      const shown = pages.show(tab, SITE)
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
    })
    expect(pages.of('a').stance).toMatchObject({ surface: 'surface a', onScreen: true })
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
  test('has its picture taken as it is left, but not when its tab closes', async () => {
    await built('t0')
    await built('t1')
    calls.length = 0
    pages.hide('t0')
    pages.forget('t1')
    pages.hide('t1')
    await settle()
    expect(calls.filter((one) => one.command === 'web_shot').map((one) => one.args.tab)).toEqual(['t0'])
    expect(pages.peek('t1')?.onScreen ?? false).toBe(false)
  })
  test('the page on screen is never frozen, however long it has been looked at', async () => {
    await built('t0')
    pages.of('t0').looked = () => 60 * MINUTES
    pages.freeze('t0')
    pages.retime()
    await settle()
    expect(lulls('t0')).toEqual([])
  })
  test('comes back as it was, never built again', async () => {
    await built('t0')
    away('t0', 30)
    pages.retime()
    await vi.waitFor(() => expect(lulls('t0')).toEqual([true]))
    calls.length = 0
    await pages.show('t0', SITE)
    await settle()
    expect(commands()).toEqual(['web_pause'])
    expect(last('web_pause')).toMatchObject({ tab: 't0', paused: false })
    expect(pages.of('t0').shown).toBe(true)
  })
  test('a thaw waits for a freeze still on its way, so the page shown never stays frozen', async () => {
    await built('t0')
    let answer = (): void => undefined
    pausing = new Promise<void>((go) => (answer = go))
    away('t0', 30)
    pages.retime()
    await vi.waitFor(() => expect(lulls('t0')).toEqual([true]))
    const showing = pages.show('t0', SITE)
    await settle()
    expect(lulls('t0')).toEqual([true])
    pausing = null
    answer()
    await showing
    expect(lulls('t0')).toEqual([true, false])
    expect(pages.of('t0').shown).toBe(true)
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
    await pages.show('t0', SITE)
    await settle()
    expect(commands()).toEqual([])
  })
  test('a page switched away from while it wakes stays out of sight', async () => {
    await built('t0')
    away('t0', 30)
    pages.retime()
    await vi.waitFor(() => expect(lulls('t0')).toEqual([true]))
    await settle()
    let answer = (): void => undefined
    pausing = new Promise<void>((go) => (answer = go))
    const showing = pages.show('t0', SITE)
    await vi.waitFor(() => expect(lulls('t0')).toEqual([true, false]))
    pages.hide('t0')
    pausing = null
    answer()
    await showing
    await settle()
    expect(pages.of('t0').shown).toBe(false)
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
    await pages.show('t0', SITE)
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
    test('never a page on screen, however many there are', async () => {
      await memorySaver('maximum')
      for (const tab of TABS) await built(tab)
      for (const tab of TABS) pages.of(tab).looked = () => 600 * MINUTES
      pages.retime()
      await settle()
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
    const shown = pages.show('b', FILE)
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
    await pages.show('crashing', SITE)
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
    const shown = pages.show('reloading', SITE)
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
    const shown = pages.show('early', SITE)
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
    const shown = pages.show('offline', SITE)
    const arrive = await asked()
    lost('offline')
    arrive()
    await shown
    expect(pages.of('offline').life).toEqual({ at: 'over', load: { at: 'failed', url: SITE, why: 'offline' } })
    building = null
    const again = pages.show('moved on', SITE)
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
      const shown = pages.show('late', SITE)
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
    const shown = pages.show('chosen', SITE)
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
describe('a tab lent to an agent', () => {
  const UNSAID = { url: null, path: null, own: null }
  const stance = (tab: string) => pages.of(tab).stance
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
  test('with no page is built and lent, and is let go of once the agent is done', async () => {
    await lend('new', { ...UNSAID, url: SITE })
    expect(stance('new')).toMatchObject({ surface: 'surface new', lent: true, onScreen: false })
    unlend('new')
    expect(stance('new')).toMatchObject({ surface: 'surface new', lent: false, onScreen: false })
    calls.length = 0
    unlend('new')
    unlend('a-note')
    expect(calls).toEqual([])
    expect(pages.peek('a-note')).toBeUndefined()
  })
  test('opened by its reader and left again while it is still being built is built once, and never shown', async () => {
    opensAtOnce = false
    void pages.show('slow', SITE)
    const land = await asked()
    const lent = lend('slow', UNSAID)
    pages.hide('slow')
    land()
    await lent
    expect(stance('slow')).toMatchObject({ surface: 'surface slow', lent: true, onScreen: false })
    expect(calls.filter((one) => one.command === 'web_open')).toHaveLength(1)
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
    await pages.show('a', SITE)
    await quiet()
  }
  const turnApartAndAgain = () =>
    Promise.all([pages.rehouse('a', '3f9a0c17e2b4d685'), pages.rehouse('a', '3f9a0c17e2b4d685')]).then(() => undefined)
  const flows: [string, () => Promise<void>, { store: string | null } | null][] = [
    ['opened', opened, { store: null }],
    [
      'left and picked again while it opens',
      () => (onSent.set('web_open', () => (pages.hide('a'), void pages.show('a', SITE))), opened()),
      { store: null },
    ],
    ['closed', () => opened().then(() => pages.forget('a')), null],
    [
      'put to rest and opened again',
      () =>
        opened()
          .then(() => pages.park('a'))
          .then(opened),
      { store: null },
    ],
    [
      'opened again while it is put to rest',
      async () => {
        await opened()
        onSent.set('web_close', () => void pages.show('a', SITE))
        await pages.park('a')
      },
      { store: null },
    ],
    ['turned apart once open', () => opened().then(turnApart), { store: APART }],
    ['turned apart twice at once', () => opened().then(turnApartAndAgain), { store: APART }],
    [
      'turned apart again while it is taken down for that',
      async () => {
        await opened()
        onSent.set('web_close', () => void turnApartAndAgain())
        turnApart()
      },
      { store: APART },
    ],
    [
      'picked again while it is taken down to be turned apart',
      async () => {
        await opened()
        onSent.set('web_close', () => void pages.show('a', SITE))
        turnApart()
      },
      { store: APART },
    ],
    ['turned apart while it opens', () => (onSent.set('web_open', turnApart), opened()), { store: APART }],
  ]
  for (const late of [null, 'web_open', 'web_look', 'web_close'])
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
          expect(pages.of('a').stance).toMatchObject({ surface: 'surface a', onScreen: true })
        }
      })
})
