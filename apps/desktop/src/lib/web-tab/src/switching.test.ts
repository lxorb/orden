import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.stubGlobal('window', {})
vi.stubGlobal('requestAnimationFrame', (go: () => void) => setTimeout(go, 0))

interface Call {
  command: string
  args: Record<string, unknown>
  at: number
}
interface Frame {
  at: number
  shown: string[]
}
const COSTS: Record<string, number> = { web_place: 30, web_open: 60, web_look: 5, web_shot: 40 }
const calls: Call[] = []
const frames: Frame[] = []
const shown = new Set<string>()
let thawing = 160
let held: Promise<void> | null = null
let draws = true
let queue = Promise.resolve()
const heard = new Map<string, (said: unknown) => void>()

function later(ms: number): Promise<void> {
  return new Promise((go) => setTimeout(go, ms))
}
function drawn(tab: string, on: boolean): void {
  if (on) shown.add(tab)
  else shown.delete(tab)
  frames.push({ at: Date.now(), shown: [...shown].sort() })
}
function onScreen(args: Record<string, unknown>): boolean {
  const pane = args.pane as { x: number } | undefined
  return args.visible === true && (pane?.x ?? 0) > -1000
}
async function crate(command: string, args: Record<string, unknown>): Promise<unknown> {
  if (command === 'web_pause') {
    await later(args.paused === true ? 20 : thawing)
    return true
  }
  if (command === 'web_look') throw new Error('that page said nothing')
  if (command === 'web_downloads') return []
  const turn = queue.then(async () => {
    if (command === 'web_place' && held) await held
    await later(COSTS[command] ?? 0)
    if (command === 'web_place') drawn(String(args.tab), onScreen(args))
  })
  queue = turn.catch(() => undefined)
  await turn
  if (command === 'web_watch_drawing' && args.on === true && draws) {
    void later(20).then(() => heard.get('orden://web-drew')?.({ tab: args.tab, picture: '' }))
  }
  if (command === 'web_open')
    heard.get('orden://web-tab')?.({
      tab: args.tab,
      url: '',
      title: '',
      back: false,
      forward: false,
      load: { at: 'shown', more: false },
    })
  return undefined
}
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  invoke: async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args: args ?? {}, at: Date.now() })
    return crate(command, args ?? {})
  },
}))
vi.mock('../../windows/src/api', () => ({
  hearHere: (name: string, tell: (said: unknown) => void) => {
    heard.set(name, tell)
    return Promise.resolve(() => undefined)
  },
  hearPresses: () => Promise.resolve(),
}))
const { pages } = await import('./pages.svelte')
await Promise.all([
  import('./web-data.svelte').then((one) => one.merged()),
  import('./permissions.svelte'),
  import('./still'),
  import('./sleeping'),
  import('./lending'),
  import('./visited'),
  import('./self-close'),
  import('./keys'),
  import('./downloads.svelte'),
  import('./heard'),
  import('../../gates/src/api'),
  import('../../windows/src/api'),
])

const SITE = 'https://example.com/'
const PANE = { x: 0, y: 0, width: 800, height: 600 }
const MOVED = { x: 260, y: 40, width: 540, height: 600 }
const TABS = ['wa', 'dc', 'pm']

async function run(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
}
async function opened(): Promise<void> {
  let front: string | null = null
  for (const tab of TABS) {
    if (front) pages.hide(front)
    void pages.show(tab, SITE + tab, PANE)
    front = tab
    await vi.waitFor(() => expect(shown).toEqual(new Set([tab])), { timeout: 10_000 })
  }
  vi.useFakeTimers()
  frames.length = 0
}
function switched(from: string, order: string[]): Promise<void> {
  return order.reduce(async (before, tab, at) => {
    await before
    if (at > 0) await run(100)
    pages.hide(at === 0 ? from : (order[at - 1] ?? from))
    void pages.show(tab, SITE + tab, PANE)
  }, Promise.resolve())
}
function membership(after: Frame[], tab: string): boolean[] {
  return after.map((frame) => frame.shown.includes(tab)).filter((on, at, all) => at === 0 || on !== all[at - 1])
}
async function burst(from: string, frozen: boolean): Promise<void> {
  if (frozen) for (const tab of TABS) if (tab !== from) pages.freeze(tab)
  await run(500)
  const order = Array.from({ length: 10 }, (_, at) => TABS[(TABS.indexOf(from) + 1 + at) % TABS.length] ?? from)
  const last = order.at(-1) ?? from
  const before = order.at(-2) ?? from
  await switched(from, order)
  const stopped = Date.now()
  const stood = [last, before, ...shown]
  await run(3000)
  const after = frames.filter((frame) => frame.at >= stopped)
  const strays = after.filter((frame) => !frame.shown.every((tab) => stood.includes(tab)))
  expect(strays, 'a page switched away from earlier was shown after the last switch').toEqual([])
  for (const tab of TABS.filter((one) => one !== last))
    expect(membership(after, tab).slice(1), 'a page left came back').not.toContain(true)
  expect(membership(after, last).slice(1), 'the last page went away again').not.toContain(false)
  expect(frames.at(-1)?.shown).toEqual([last])
}

beforeEach(() => {
  calls.length = 0
  frames.length = 0
  shown.clear()
  thawing = 160
  held = null
  draws = true
  queue = Promise.resolve()
})
afterEach(async () => {
  for (const tab of TABS) pages.forget(tab)
  await run(1000)
  vi.useRealTimers()
})

describe('ten switches between web tabs in a second', () => {
  test('end on the last tab, with no earlier one shown again, while the pages run', async () => {
    await opened()
    await burst('pm', false)
  })
  test('end on the last tab, with no earlier one shown again, while each page wakes slower than a switch', async () => {
    await opened()
    await burst('pm', true)
  })
})

describe('a switch that lands late', () => {
  test('does not show a page switched away from while its placement waited behind another', async () => {
    await opened()
    let release = (): void => undefined
    held = new Promise<void>((go) => (release = go))
    void pages.show('pm', SITE + 'pm', MOVED)
    await run(0)
    void pages.show('pm', SITE + 'pm', PANE)
    await run(0)
    pages.hide('pm')
    void pages.show('wa', SITE + 'wa', PANE)
    const left = calls.length
    held = null
    release()
    await run(1000)
    const shownAgain = calls
      .slice(left)
      .filter(
        (one) => one.command === 'web_place' && one.args.tab === 'pm' && one.args.visible === true && one.args.takes,
      )
    expect(shownAgain).toEqual([])
    expect(frames.at(-1)?.shown).toEqual(['wa'])
  })
  test('places a page shown, left and shown again while it wakes once, where it was asked last', async () => {
    await opened()
    pages.hide('pm')
    void pages.show('wa', SITE + 'wa', PANE)
    await run(500)
    pages.freeze('pm')
    await run(500)
    const left = calls.length
    void pages.show('pm', SITE + 'pm', MOVED)
    await run(20)
    pages.hide('pm')
    void pages.show('pm', SITE + 'pm', PANE)
    await run(1000)
    const placed = calls
      .slice(left)
      .filter((one) => one.command === 'web_place' && one.args.tab === 'pm' && onScreen(one.args))
      .map((one) => one.args.pane)
    expect(placed).toEqual([PANE])
  })
})
describe('a pane that three pages pass through', () => {
  test('holds the page picked last but one alone, and not the one before it, while the third has not drawn', async () => {
    await opened()
    pages.hide('pm')
    void pages.show('wa', SITE + 'wa', PANE)
    const sent = () => calls.some(({ args }) => args.tab === 'wa' && onScreen(args))
    calls.length = 0
    await vi.waitFor(() => expect(sent()).toBe(true), { interval: 1 })
    draws = false
    pages.hide('wa')
    void pages.show('dc', SITE + 'dc', PANE)
    await run(500)
    expect([...shown]).toEqual(['wa'])
  })
  test('is never empty when a page is left and picked again before it was put away', async () => {
    await opened()
    pages.hide('pm')
    void pages.show('wa', SITE + 'wa', PANE)
    const put = () => calls.some(({ command, args }) => command === 'web_place' && args.tab === 'pm' && !args.visible)
    calls.length = 0
    await vi.waitFor(() => expect(put()).toBe(true), { interval: 1 })
    pages.hide('wa')
    void pages.show('pm', SITE + 'pm', PANE)
    await run(1000)
    expect(frames.filter((frame) => frame.shown.length === 0)).toEqual([])
    expect(frames.at(-1)?.shown).toEqual(['pm'])
  })
  test.each([
    ['wa', 'dc'],
    ['dc', 'wa'],
  ] as const)('keeps %s beside it until %s has taken the room of both', async (closed, stays) => {
    await opened()
    pages.hide('pm')
    void pages.show(stays, SITE + stays, { ...PANE, x: 400, width: 400 })
    void pages.show(closed, SITE + closed, { ...PANE, width: 400 })
    await run(1000)
    calls.length = 0
    pages.hide(closed)
    void pages.show(stays, SITE + stays, PANE)
    const put = () => calls.find(({ command, args }) => command === 'web_place' && args.tab === closed && !args.visible)
    await vi.waitFor(() => expect(put()).toBeDefined(), { interval: 1 })
    expect(pages.of(stays).place.landed?.pane).toEqual(PANE)
  })
})
describe('a page that never says it drew', () => {
  test('comes into its pane after three seconds, and only then is the tab closed before it let go of', async () => {
    await opened()
    draws = false
    calls.length = 0
    const closed = () => calls.filter((one) => one.command === 'web_close').map((one) => one.args.tab)
    pages.hide('pm')
    void pages.show('wa', SITE + 'wa', PANE)
    pages.forget('pm')
    await run(2900)
    expect([...shown]).toEqual(['pm'])
    expect(closed()).toEqual([])
    await run(300)
    expect(shown.has('wa')).toBe(true)
    expect(closed()).toEqual(['pm'])
  })
})
