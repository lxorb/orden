// @vitest-environment jsdom
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeHolder } from './holder'

type Api = typeof import('../src/api')
type Sessions = Awaited<ReturnType<Api['sessions']>>
type Tab = Parameters<Sessions['sessionOf']>[0]
type Desk = import('./desk.svelte').Desk<Tab>
interface Page {
  label: string
  api: Api
  sessions: Sessions
  desk: Desk
  act<T>(act: () => T): T
}
const asked = vi.hoisted(() => ({ titles: [] as string[], stop: true }))
interface Size {
  cols: number
  rows: number
}
type Boxes = (seen: { contentRect: { width: number; height: number } }[]) => void
type Fitted = Size & { element?: HTMLElement; resize(cols: number, rows: number): void }
const place = vi.hoisted(() => ({
  size: null as Size | null,
  sized: new Map<Element, Size | null>(),
  watchers: [] as Boxes[],
}))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    private term: Fitted | null = null
    activate(term: Fitted) {
      this.term = term
    }
    dispose() {
      this.term = null
    }
    private measured(): Size | undefined {
      const at = this.term?.element?.parentElement?.parentElement
      return (at && place.sized.has(at) ? place.sized.get(at) : place.size) ?? undefined
    }
    proposeDimensions() {
      return this.measured()
    }
    fit() {
      const size = this.measured()
      if (size && this.term && (size.cols !== this.term.cols || size.rows !== this.term.rows))
        this.term.resize(size.cols, size.rows)
    }
  },
}))
vi.mock('../../ui-kit/src/api', () => ({
  prompt: {
    confirm: (_: unknown, { title }: { title: string }) => {
      asked.titles.push(title)
      return Promise.resolve(asked.stop)
    },
  },
}))
const holder = new FakeHolder()
Object.defineProperty(document, 'fonts', { configurable: true, value: { load: () => Promise.resolve([]) } })
vi.stubGlobal(
  'ResizeObserver',
  class {
    constructor(heard: Boxes) {
      place.watchers.push(heard)
    }
    observe = () => undefined
    disconnect = () => undefined
  },
)
vi.stubGlobal('matchMedia', () => ({
  matches: false,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  addListener: () => undefined,
  removeListener: () => undefined,
}))
const pages: Page[] = []
beforeEach(() => {
  asked.titles = []
  asked.stop = true
  place.size = { cols: 132, rows: 40 }
  place.sized.clear()
})
afterEach(async () => {
  const strays = holder.strays.map((one) => one.command)
  vi.useRealTimers()
  for (const page of pages.splice(0)) page.act(() => page.desk.clear())
  await new Promise((left) => setTimeout(left))
  holder.reset()
  expect(strays).toEqual([])
})
async function pageOf(label: string): Promise<Page> {
  const page = { label, act: (act) => holder.as(label, act) } as Page
  pages.push(page)
  return holder.page(label, async () => {
    vi.doMock('../../workspace/src/api', async () => {
      const { Desk } = await import('./desk.svelte')
      page.desk = new Desk<Tab>()
      return { workspace: page.desk, tabAsk: () => 'plain' }
    })
    page.api = await import('../src/api')
    page.sessions = await page.api.sessions()
    return page
  })
}
function tabIn(page: Page, key: string, folder = '/home/me'): Tab {
  const note = {
    text: page.api.writeSpec({ shell: 'bash', folder, key, name: null }),
    home: null,
    replace(text: string) {
      this.text = text
    },
  }
  const tab = {
    id: holder.tabId(page.label),
    kind: 'terminal',
    path: null,
    name: 'bash',
    shown: 'bash',
    running: null,
    note,
    get doc() {
      return note.text
    },
  } as unknown as Tab
  page.act(() => page.desk.add(tab))
  return tab
}
async function shown(page: Page, key: string, folder?: string): Promise<Tab> {
  const tab = tabIn(page, key, folder)
  const place = document.createElement('div')
  document.body.append(place)
  await page.act(() => page.sessions.sessionOf(tab).attach(place, true))
  return tab
}
async function running(page: Page, key: string, folder?: string): Promise<Tab> {
  const before = holder.asked('pty_spawn').length
  const tab = await shown(page, key, folder)
  await vi.waitFor(() => expect(holder.asked('pty_spawn')).toHaveLength(before + 1))
  return tab
}
const session = (page: Page, tab: Tab) => page.sessions.sessionOf(tab)
const screen = (page: Page, tab: Tab) => page.sessions.screenOf(tab)?.text ?? ''
const type = (page: Page, tab: Tab, data: string) => page.act(() => session(page, tab).term.input(data, true))
function boxed(page: Page, tab: Tab, size: Size) {
  const at = session(page, tab).host.parentElement ?? expect.unreachable()
  place.sized.set(at, size)
  page.act(() => session(page, tab).fit())
}
const gone = (page: Page, tab: Tab) => page.act(() => page.desk.close(tab.id))
async function close(page: Page, tab: Tab): Promise<void> {
  const ended = await page.act(() => page.api.mayEnd([tab]))
  if (!ended) return
  gone(page, tab)
  page.act(ended)
}
const box = [{ contentRect: { width: 900, height: 600 } }]
function unsized(page: Page, key: string) {
  const tab = tabIn(page, key)
  const at = document.createElement('div')
  document.body.append(at)
  place.sized.set(at, null)
  const attached = page.act(() => page.sessions.sessionOf(tab).attach(at, true))
  const watching = place.watchers.at(-1)
  return { tab, at, attached, seen: () => page.act(() => watching?.(box)) }
}
let barriers = 0
async function framePassed(page: Page): Promise<void> {
  barriers += 1
  const key = `frame-${barriers}`
  const later = unsized(page, key)
  await later.attached
  place.sized.set(later.at, { cols: 90, rows: 20 })
  later.seen()
  await vi.waitFor(() => expect(holder.runs(key)).toBe(true))
}
const spawned = (key: string) => holder.asked('pty_spawn').some((one) => one.key === key)
const atPrompt = '\x1b]133;A\x07$ '
async function prompted(page: Page, key: string, folder?: string): Promise<Tab> {
  const tab = await running(page, key, folder)
  holder.print(key, atPrompt)
  await vi.waitFor(() => expect(screen(page, tab)).toBe('$ '))
  return tab
}

describe('a terminal file', () => {
  test('keeps its shell, folder, key and name through being written and read', async () => {
    const { api } = await pageOf('main')
    const spec = { shell: 'zsh', folder: '/home/me', key: 'k1', name: 'Build' }
    expect(api.readSpec(api.writeSpec(spec))).toMatchObject(spec)
    expect(api.readSpec('not json')).toBeNull()
  })
})
describe('a remote destination', () => {
  test('is read from what was typed, with or without ssh, a user and a port', async () => {
    const { api } = await pageOf('main')
    const plain = api.destinationOf('ssh box')
    expect(plain).toMatchObject({ hostname: 'box', user: null, port: null })
    const full = api.destinationOf('me@box:2222')
    expect(full && api.said(full)).toBe('me@box:2222')
    expect(api.destinationOf('two words')).toBeNull()
    expect(api.destinationOf('  ')).toBeNull()
  })
  test('finds no host when none is known', async () => {
    const { api } = await pageOf('main')
    const wanted = api.destinationOf('box')
    expect(wanted && api.hostFor([], wanted)).toBeNull()
  })
})
describe('the overview preview', () => {
  test('a terminal with no session and no history shows nothing', async () => {
    const { api } = await pageOf('main')
    expect(await api.scrollbackOf({ id: 'none', doc: '', home: null })).toBeNull()
  })
})
describe('a terminal tab runs one shell, kept by a holder under the tab key', () => {
  test('opening a tab whose key no holder keeps starts one shell under that key, at the size of the view', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'open-1')
    expect(holder.started('open-1')).toBe(1)
    const { cols, rows } = session(page, tab).term
    expect([cols, rows]).toEqual([132, 40])
    expect(holder.size('open-1')).toEqual([132, 40])
  })
  test('a tab whose file names a folder and no shell starts the chosen shell there, at the first try', async () => {
    const page = await pageOf('main')
    const tab = tabIn(page, 'no-shell')
    tab.note.replace('{"folder":"/srv"}')
    await page.act(() => session(page, tab).attach(document.body.appendChild(document.createElement('div')), true))
    await vi.waitFor(() => expect(page.api.shellRunning(tab.id)).toBe(true))
    expect(holder.asked('pty_spawn')).toMatchObject([{ shell: 'bash', folder: '/srv' }])
  })
  test('a tab whose place has no size yet starts no shell, and starts it once the place has one, at that size', async () => {
    const page = await pageOf('main')
    place.size = null
    const tab = await shown(page, 'unsized-1')
    const watching = place.watchers.at(-1)
    expect(holder.asked('pty_spawn')).toHaveLength(0)
    place.size = { cols: 101, rows: 33 }
    page.act(() => watching?.([{ contentRect: { width: 900, height: 600 } }]))
    await vi.waitFor(() => expect(holder.asked('pty_spawn')).toHaveLength(1))
    expect(holder.asked('pty_spawn').map(({ cols, rows }) => [cols, rows])).toEqual([[101, 33]])
    expect(holder.size('unsized-1')).toEqual([101, 33])
    expect([session(page, tab).term.cols, session(page, tab).term.rows]).toEqual([101, 33])
  })
  test('a tab that saw its place before it was drawn and was hidden while it was drawn starts its shell once shown again at that same place', async () => {
    const page = await pageOf('main')
    const release = holder.stall('pty_held')
    const one = unsized(page, 'unsized-2')
    one.seen()
    release()
    await one.attached
    await framePassed(page)
    expect(spawned('unsized-2')).toBe(false)
    place.sized.set(one.at, { cols: 101, rows: 33 })
    one.seen()
    await vi.waitFor(() => expect(holder.runs('unsized-2')).toBe(true))
    expect(holder.size('unsized-2')).toEqual([101, 33])
  })
  test('a tab closed while it waits for its place to have a size starts no shell, also when it is measured after', async () => {
    const page = await pageOf('main')
    place.size = null
    const one = unsized(page, 'unsized-3')
    await one.attached
    gone(page, one.tab)
    place.size = { cols: 101, rows: 33 }
    one.seen()
    await framePassed(page)
    expect(spawned('unsized-3')).toBe(false)
  })
  test('a tab closed after its place has a size and before the fit that measures it starts no shell', async () => {
    const page = await pageOf('main')
    place.size = null
    const one = unsized(page, 'unsized-4')
    await one.attached
    place.size = { cols: 101, rows: 33 }
    place.sized.set(one.at, place.size)
    one.seen()
    gone(page, one.tab)
    await framePassed(page)
    expect(spawned('unsized-4')).toBe(false)
  })
  test('keys typed while a tab waits for its place to have a size reach its shell once it starts', async () => {
    const page = await pageOf('main')
    const one = unsized(page, 'unsized-5')
    await one.attached
    type(page, one.tab, 'ls\r')
    place.sized.set(one.at, { cols: 101, rows: 33 })
    one.seen()
    await vi.waitFor(() => expect(holder.typed('unsized-5')).toBe('ls\r'))
    expect(holder.asked('pty_spawn').filter((asked) => asked.key === 'unsized-5')).toHaveLength(1)
  })
  test('what is typed reaches the shell whole and in the order it was typed', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'type-1')
    for (const one of ['e', 'c', 'h', 'o', ' ', 'hi', '\r', '\x1b[A']) type(page, tab, one)
    await vi.waitFor(() => expect(holder.typed('type-1')).toBe('echo hi\r\x1b[A'))
  })
  test('what the shell prints is drawn in the order it was printed', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'out-1')
    holder.print('out-1', 'one ')
    holder.print('out-1', 'two\r\n')
    holder.print('out-1', 'three')
    await vi.waitFor(() => expect(screen(page, tab)).toBe('one two\nthree'))
  })
  test('resizes of the view reach the shell one after the other, and the last one stays', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'size-1')
    await vi.waitFor(() => expect(session(page, tab).current).toBe(true))
    const release = holder.stall('pty_resize')
    const before = holder.asked('pty_resize').length
    for (const cols of [100, 110, 120]) boxed(page, tab, { cols, rows: 30 })
    await vi.waitFor(() => expect(holder.asked('pty_resize')).toHaveLength(before + 1))
    release()
    await vi.waitFor(() => expect(holder.size('size-1')).toEqual([120, 30]))
  })
  test('keys typed and a size given while the shell is starting reach it once it has started', async () => {
    const page = await pageOf('main')
    const release = holder.stall('pty_spawn')
    const tab = await shown(page, 'early-1')
    await vi.waitFor(() => expect(holder.asked('pty_spawn')).toHaveLength(1))
    type(page, tab, 'ls\r')
    boxed(page, tab, { cols: 90, rows: 30 })
    expect(holder.asked('pty_write')).toEqual([])
    release()
    await vi.waitFor(() => expect(holder.typed('early-1')).toBe('ls\r'))
    expect(holder.size('early-1')).toEqual([90, 30])
  })
})
describe('the page answers what the shell asks of its terminal', () => {
  test('today: the page answers a cursor question by typing the answer into the shell', async () => {
    const page = await pageOf('main')
    await running(page, 'ask-1')
    holder.print('ask-1', 'ab\x1b[6n')
    await vi.waitFor(() => expect(holder.typed('ask-1')).toBe('\x1b[1;3R'))
  })
  test('today: a question the page answered but had not acknowledged is answered again after a reload', async () => {
    const page = await pageOf('asking')
    const tab = await running(page, 'ask-2')
    holder.stall('pty_seen')
    holder.print('ask-2', 'ab\x1b[6n')
    await vi.waitFor(() => expect(holder.typed('ask-2')).toBe('\x1b[1;3R'))
    expect(screen(page, tab)).toBe('ab')
    holder.reload('asking')
    const again = await pageOf('asking')
    const back = await running(again, 'ask-2')
    await vi.waitFor(() => expect(screen(again, back)).toBe('ab'))
    await vi.waitFor(() => expect(holder.typed('ask-2')).toBe('\x1b[1;3R\x1b[1;3R'))
  })
  test('a question for the size in pixels gets no answer', async () => {
    const page = await pageOf('main')
    await running(page, 'pixels-1')
    holder.print('pixels-1', '\x1b[14t\x1b[16tab\x1b[6n')
    await vi.waitFor(() => expect(holder.typed('pixels-1')).toContain('\x1b[1;3R'))
    expect(holder.typed('pixels-1')).toBe('\x1b[1;3R')
  })
})
describe('the page acknowledges what it has drawn', () => {
  test('today: acknowledgements count bytes, so a question in acknowledged output that is not ASCII is not answered again after a reload', async () => {
    const page = await pageOf('bytes')
    const tab = await running(page, 'bytes-1')
    const said = 'grüße 日本\x1b[6n'
    holder.print('bytes-1', said)
    await vi.waitFor(() => expect(holder.typed('bytes-1')).toBe('\x1b[1;11R'))
    const acked = () => holder.asked('pty_seen', 'bytes').reduce((sum, one) => sum + Number(one.bytes), 0)
    await vi.waitFor(() => expect(acked()).toBe(new TextEncoder().encode(said).length))
    expect(screen(page, tab)).toBe('grüße 日本')
    holder.reload('bytes')
    const again = await pageOf('bytes')
    const back = await running(again, 'bytes-1')
    await vi.waitFor(() => expect(screen(again, back)).toBe('grüße 日本'))
    holder.print('bytes-1', '!\x1b[6n')
    await vi.waitFor(() => expect(holder.typed('bytes-1')).toBe('\x1b[1;11R\x1b[1;12R'))
  })
})
describe('closing a tab ends its shell, and asks first when something runs in it', () => {
  test('a tab with nothing running closes without a question and its shell ends', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'close-1')
    await close(page, tab)
    expect(asked.titles).toEqual([])
    await vi.waitFor(() => expect(holder.runs('close-1')).toBe(false))
  })
  test('a tab with something running asks before it closes, and stays when the answer is no', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'close-2')
    holder.now('close-2', { busy: true })
    asked.stop = false
    await close(page, tab)
    expect(page.desk.tabs).toContain(tab)
    expect(asked.titles).toEqual(['Stop what is running in bash?'])
    holder.now('close-2', { busy: false })
    holder.refusing.add('pty_busy')
    await close(page, tab)
    expect(asked.titles).toHaveLength(2)
    expect(holder.runs('close-2')).toBe(true)
  })
  test('Detach closes the tab and leaves its shell running', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'detach-1')
    page.act(() => session(page, tab).detachSession())
    await vi.waitFor(() => expect(page.desk.tabs).not.toContain(tab))
    await vi.waitFor(() => expect(holder.asked('pty_detach')).toHaveLength(1))
    expect(holder.runs('detach-1')).toBe(true)
  })
  test('a tab nobody closed, gone with its space, lets go of its shell and leaves it running, shown or not, also after a yes whose close never came', async () => {
    const before = await pageOf('before')
    await running(before, 'dropped-1')
    holder.reload('before')
    const page = await pageOf('main')
    const [unshown, tab] = [tabIn(page, 'dropped-1'), await running(page, 'dropped-2')]
    flushSync()
    const ended = await page.act(() => page.api.mayEnd([unshown, tab]))
    page.act(() => ended?.())
    gone(page, unshown)
    gone(page, tab)
    await vi.waitFor(() => expect(holder.asked('pty_detach')).toHaveLength(1))
    await framePassed(page)
    expect([holder.runs('dropped-1'), holder.runs('dropped-2')]).toEqual([true, true])
  })
  test('a tab closed while its shell is starting ends that shell once it has started', async () => {
    const page = await pageOf('main')
    const release = holder.stall('pty_spawn')
    const tab = await shown(page, 'orphan-1')
    const later = await shown(page, 'orphan-2')
    await vi.waitFor(() => expect(holder.asked('pty_spawn')).toHaveLength(2))
    type(page, later, 'x')
    await close(page, tab)
    await vi.waitFor(() => expect(page.desk.tabs).not.toContain(tab))
    release()
    await vi.waitFor(() => expect(holder.typed('orphan-2')).toBe('x'))
    await vi.waitFor(() => expect(holder.asked('pty_end')).toEqual([{ key: 'orphan-1' }]))
    expect(holder.runs('orphan-1')).toBe(false)
    expect(holder.runs('orphan-2')).toBe(true)
  })
  test('a line for a new terminal goes into that terminal alone, and nowhere once its tab is closed', async () => {
    const page = await pageOf('main')
    const release = holder.stall('pty_spawn')
    const made = await shown(page, 'line-1')
    const gone = await shown(page, 'line-2')
    const other = await shown(page, 'line-3')
    await vi.waitFor(() => expect(holder.asked('pty_spawn')).toHaveLength(3))
    const typed = page.act(() => page.sessions.typeInto(made, 'login\r'))
    const lost = page.act(() => page.sessions.typeInto(gone, 'login\r'))
    page.desk.activeTabId = other.id
    await close(page, gone)
    expect(await lost).toBe(false)
    release()
    expect(await typed).toBe(true)
    await vi.waitFor(() => expect(holder.typed('line-1')).toBe('login\r'))
    expect(holder.typed('line-3')).toBe('')
    expect(await page.act(() => page.sessions.typeInto(gone, 'login\r'))).toBe(false)
    holder.refusing.add('pty_write')
    expect(await page.act(() => page.sessions.typeInto(made, 'login\r'))).toBe(false)
  })
  test('a tab closed before its place has a size ends the shell kept under its key', async () => {
    const before = await pageOf('before')
    await running(before, 'kept-1')
    holder.reload('before')
    expect(holder.runs('kept-1')).toBe(true)
    const page = await pageOf('main')
    place.size = null
    const one = unsized(page, 'kept-1')
    await one.attached
    expect(page.api.shellRunning(one.tab.id)).toBe(false)
    expect(session(page, one.tab).agentBlocked()).toEqual({ why: 'its shell is not running', lasting: false })
    await close(page, one.tab)
    await vi.waitFor(() => expect(holder.runs('kept-1')).toBe(false))
    expect(holder.started('kept-1')).toBe(1)
  })
  test('a kept shell that does not answer is offered again, never replaced, and ended with its tab', async () => {
    const before = await pageOf('before')
    await running(before, 'silent-1')
    holder.reload('before')
    holder.silent.add('silent-1')
    const page = await pageOf('main')
    const tab = await shown(page, 'silent-1')
    await vi.waitFor(() => expect(session(page, tab).status).toEqual({ press: 'Reconnect' }))
    expect(screen(page, tab)).toContain('Could not connect to bash')
    expect(holder.started('silent-1')).toBe(1)
    holder.silent.clear()
    page.act(() => session(page, tab).retry())
    await vi.waitFor(() => expect(page.api.shellRunning(tab.id)).toBe(true))
    expect(holder.started('silent-1')).toBe(1)
    holder.reload('main')
    holder.silent.add('silent-1')
    const again = await pageOf('again')
    const back = await shown(again, 'silent-1')
    await vi.waitFor(() => expect(session(again, back).status).toEqual({ press: 'Reconnect' }))
    await close(again, back)
    expect(asked.titles).toEqual(['Stop what is running in bash?'])
    await vi.waitFor(() => expect(holder.runs('silent-1')).toBe(false))
  })
  test('a tab put back after a restart and never shown asks and ends its shell as a shown one does', async () => {
    const before = await pageOf('before')
    await running(before, 'unshown-1')
    holder.reload('before')
    holder.now('unshown-1', { program: 'make' })
    const page = await pageOf('main')
    const [one, twin] = [tabIn(page, 'unshown-1'), tabIn(page, 'unshown-1')]
    await vi.waitFor(() => expect(page.desk.tabs).toContain(twin))
    flushSync()
    await close(page, twin)
    flushSync()
    expect(asked.titles).toEqual([])
    asked.stop = false
    await close(page, one)
    expect(asked.titles).toEqual(['Stop what is running in bash?'])
    expect(holder.runs('unshown-1')).toBe(true)
    asked.stop = true
    await close(page, one)
    await vi.waitFor(() => expect(holder.runs('unshown-1')).toBe(false))
  })
})
describe('a tab comes back with what its terminal showed', () => {
  test('a tab whose shell is gone draws its stored scrollback, says when it was stored, then starts a new shell', async () => {
    const page = await pageOf('main')
    holder.histories.set('null/restore-1', { cols: 80, rows: 24, at: Date.UTC(2026, 0, 2, 3, 4), text: 'before\r\n$ ' })
    const tab = await running(page, 'restore-1')
    expect(screen(page, tab)).toMatch(/^before\n\$ ?\nRestored /)
    expect(holder.started('restore-1')).toBe(1)
  })
  test('a tab whose holder still runs is drawn from the holder screen, and no second shell starts', async () => {
    const page = await pageOf('main')
    const first = await running(page, 'held-1')
    holder.print('held-1', 'still here')
    await vi.waitFor(() => expect(screen(page, first)).toBe('still here'))
    page.act(() => session(page, first).detachSession())
    await vi.waitFor(() => expect(holder.asked('pty_detach')).toHaveLength(1))
    const again = await running(page, 'held-1')
    await vi.waitFor(() => expect(screen(page, again)).toBe('still here'))
    expect(holder.started('held-1')).toBe(1)
  })
  test('a reload leaves the shell running, and the reloaded tab shows it and types into it', async () => {
    const page = await pageOf('reloaded')
    const tab = await running(page, 'reload-1')
    holder.print('reload-1', 'kept')
    await vi.waitFor(() => expect(screen(page, tab)).toBe('kept'))
    holder.reload('reloaded')
    expect(holder.runs('reload-1')).toBe(true)
    const again = await pageOf('reloaded')
    const back = await running(again, 'reload-1')
    await vi.waitFor(() => expect(screen(again, back)).toBe('kept'))
    type(again, back, 'x')
    await vi.waitFor(() => expect(holder.typed('reload-1')).toBe('x'))
    expect(holder.started('reload-1')).toBe(1)
  })
  test('today: a shell that exits while no tab shows it is kept, and the tab that comes back shows its last output and its code', async () => {
    const page = await pageOf('main')
    const first = await running(page, 'away-1')
    holder.print('away-1', 'last words')
    await vi.waitFor(() => expect(screen(page, first)).toBe('last words'))
    page.act(() => session(page, first).detachSession())
    await vi.waitFor(() => expect(holder.asked('pty_detach')).toHaveLength(1))
    holder.exit('away-1', 3)
    expect(holder.keeps('away-1')).toBe(true)
    const back = await running(page, 'away-1')
    await vi.waitFor(() => expect(screen(page, back)).toMatch(/^last words\n+Exited with code 3$/))
    expect(holder.keeps('away-1')).toBe(false)
  })
})
describe('a shell that ends is told to its tab', () => {
  test('a shell that exits with code 0 closes its tab', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'exit-0')
    holder.exit('exit-0', 0)
    await vi.waitFor(() => expect(page.desk.tabs).not.toContain(tab))
  })
  test('a shell that exits with another code keeps its tab and says the code', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'exit-3')
    holder.exit('exit-3', 3)
    await vi.waitFor(() => expect(screen(page, tab)).toContain('Exited with code 3'))
    expect(page.desk.tabs).toContain(tab)
    expect(session(page, tab).status).toEqual({ press: 'Restart' })
  })
  test('Restart after an exit starts a new shell under the same key', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'restart-1')
    holder.exit('restart-1', 3)
    await vi.waitFor(() => expect(screen(page, tab)).toContain('Exited with code 3'))
    page.act(() => session(page, tab).retry())
    await vi.waitFor(() => expect(holder.runs('restart-1')).toBe(true))
    expect(holder.started('restart-1')).toBe(2)
  })
  test('today: a holder that is lost is told as an exit with code -1', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'lost-1')
    holder.lose('lost-1')
    await vi.waitFor(() => expect(screen(page, tab)).toContain('Exited with code -1'))
    expect(page.desk.tabs).toContain(tab)
  })
})
describe('a host with a command of its own runs that command as its session', () => {
  test('each connection runs it without the session Orden would keep there, and a dropped one waits for Reconnect', async () => {
    const page = await pageOf('main')
    const about = { pi: { command: 'tmux new -A -s dira' } }
    holder.hosts = { config: [{ id: 'pi', also: [] }], kept: { own: [], about, order: [], groups: [] }, file: null }
    const tab = tabIn(page, 'command-1')
    tab.note.replace(page.api.writeSpec({ shell: 'ssh:pi', folder: null, key: 'command-1', name: null }))
    const place = document.createElement('div')
    document.body.append(place)
    await page.act(() => page.sessions.sessionOf(tab).attach(place, true))
    for (const [before, code] of [1, 255].entries()) {
      await vi.waitFor(() => expect(session(page, tab).status).toEqual({ press: 'Reconnect' }))
      expect(holder.started('command-1')).toBe(before)
      page.act(() => session(page, tab).retry())
      await vi.waitFor(() => expect(holder.runs('command-1')).toBe(true))
      expect(holder.asked('pty_spawn').at(-1)).toMatchObject({ shell: 'ssh:pi', far: 'plain' })
      expect(session(page, tab).detachable).toBe(false)
      holder.exit('command-1', code)
    }
    await vi.waitFor(() => expect(session(page, tab).status).toEqual({ press: 'Reconnect' }))
    await close(page, tab)
    await vi.waitFor(() => expect(holder.asked('pty_held')).toContainEqual({ key: 'command-1' }))
    await framePassed(page)
    expect(holder.asked('remote_end')).toHaveLength(0)
  })
})
const steps = [
  'open',
  'open',
  'close',
  'detach',
  'type',
  'type',
  'print',
  'print',
  'resize',
  'take',
  'busy',
  'exit',
] as const
describe('one shell shown in two windows', () => {
  test.each([1, 2, 3])('has one of them typing, at its size, and both show all it prints (%i)', async (seed) => {
    const pages = [await pageOf('first'), await pageOf('second')]
    const open: { page: Page; tab: Tab }[] = []
    const key = `walk-${seed}`
    const soon = (check: () => void) => vi.waitFor(check, { interval: 2 })
    let [state, printed, typed, starts, busy] = [seed * 7919, 0, '', 0, false]
    const below = (many: number) => {
      state = (state * 48271) % 2147483647
      return state % many
    }
    for (let step = 0; step < 40; step += 1) {
      const kind = steps[below(steps.length)]
      const page = pages[below(2)] ?? expect.unreachable()
      const at = open.findIndex((one) => one.page === page)
      const mine = open[at]
      if (kind === 'open' && !mine) {
        if (!holder.keeps(key)) [starts, printed, typed, busy] = [starts + 1, 0, '', false]
        const tab = await running(page, key)
        await soon(() => expect(session(page, tab).current).toBe(true))
        open.push({ page, tab })
      } else if (kind === 'close' && mine && page === pages[1]) {
        asked.stop = below(2) === 0
        const before = asked.titles.length
        const last = open.length === 1
        await close(page, mine.tab)
        expect(asked.titles.length - before).toBe(last && busy ? 1 : 0)
        if (last && busy && !asked.stop) continue
        open.splice(at, 1)
        await soon(() => expect(holder.runs(key)).toBe(!last))
      } else if (kind === 'detach' && mine) {
        page.act(() => session(page, mine.tab).detachSession())
        open.splice(at, 1)
      } else if (kind === 'type' && mine) {
        type(page, mine.tab, `${step},`)
        if (mine === open.at(-1)) typed += `${step},`
      } else if (kind === 'print' && holder.runs(key)) holder.print(key, `line ${(printed += 1)}\r\n`)
      else if (kind === 'resize' && mine)
        for (let one = 0; one < 3; one += 1) boxed(page, mine.tab, { cols: 40 + below(60), rows: 10 + below(30) })
      else if (kind === 'take' && mine) {
        page.act(() => session(page, mine.tab).takeOver())
        open.push(...open.splice(at, 1))
      } else if (kind === 'busy' && holder.runs(key)) holder.now(key, { busy: (busy = !busy) })
      else if (kind === 'exit' && open.length && below(3) === 0) {
        holder.exit(key, 0)
        await soon(() => expect(pages.flatMap((one) => one.desk.tabs)).toEqual([]))
        open.length = 0
      } else continue
      await soon(() => expect(holder.views(key)).toBe(open.length))
      const writer = open.at(-1)
      for (const { page: on, tab } of open) {
        await soon(() => expect(session(on, tab).writer).toBe(tab === writer?.tab))
        if (printed) await soon(() => expect(screen(on, tab).split('\n').at(-1)).toBe(`line ${printed}`))
      }
      if (writer) {
        const { term } = session(writer.page, writer.tab)
        await soon(() => expect(holder.size(key)).toEqual([term.cols, term.rows]))
      }
      if (holder.keeps(key)) await soon(() => expect(holder.typed(key)).toBe(typed))
      expect(holder.started(key)).toBe(starts)
    }
  })
  test('a window that fell behind shows the new screen alone, also over what it had not drawn yet', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'behind')
    holder.print('behind', `${'old\r\n'.repeat(5000)}\x1b[?1049h\x1b[2;3r\x1b]133;A\x07old`)
    holder.redrawn('behind', 'one\r\ntwo\r\nthree\r\nfour')
    holder.print('behind', '!')
    await vi.waitFor(() => expect(screen(page, tab)).toBe('one\ntwo\nthree\nfour!'))
  })
  test('closing the terminal in one window leaves the shell to the other, and closing the last one ends it', async () => {
    const page = await pageOf('main')
    const here = await running(page, 'two-2')
    holder.now('two-2', { busy: true })
    const closeOther = holder.shownElsewhere('two-2')
    await close(page, here)
    await vi.waitFor(() => expect(holder.asked('pty_detach')).toHaveLength(1))
    expect(asked.titles).toEqual([])
    expect(holder.runs('two-2')).toBe(true)
    const again = await running(page, 'two-2')
    closeOther()
    await close(page, again)
    await vi.waitFor(() => expect(holder.runs('two-2')).toBe(false))
    expect(asked.titles).toHaveLength(1)
  })
})
describe('go to folder types a cd line into an idle shell at an empty prompt', () => {
  test('at an empty prompt of an idle shell it types the cd line', async () => {
    const page = await pageOf('main')
    const tab = await prompted(page, 'go-1')
    const goTo = await page.api.terminalGoing()
    expect(await page.act(() => goTo(tab.id, '/srv/work'))).toBe(true)
    await vi.waitFor(() => expect(holder.typed('go-1')).toBe('cd /srv/work\r'))
  })
  test('it types nothing when the shell is already in that folder', async () => {
    const page = await pageOf('main')
    const tab = await prompted(page, 'go-2', '/srv/work')
    const goTo = await page.api.terminalGoing()
    expect(await page.act(() => goTo(tab.id, '/srv/work'))).toBe(false)
    expect(holder.typed('go-2')).toBe('')
  })
  test('it types nothing while a line is half typed', async () => {
    const page = await pageOf('main')
    const tab = await prompted(page, 'go-3')
    type(page, tab, 'git st')
    const goTo = await page.api.terminalGoing()
    expect(await page.act(() => goTo(tab.id, '/srv/work'))).toBe(false)
    await vi.waitFor(() => expect(holder.typed('go-3')).toBe('git st'))
  })
  test('it types nothing while something runs', async () => {
    const page = await pageOf('main')
    const tab = await prompted(page, 'go-4')
    holder.now('go-4', { busy: true })
    const goTo = await page.api.terminalGoing()
    expect(await page.act(() => goTo(tab.id, '/srv/work'))).toBe(false)
    expect(holder.typed('go-4')).toBe('')
  })
  test('before the shell has shown a prompt it types nothing', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'go-5')
    const goTo = await page.api.terminalGoing()
    expect(await page.act(() => goTo(tab.id, '/srv/work'))).toBe(false)
    expect(holder.typed('go-5')).toBe('')
  })
})
describe('a tab is named for what runs in it', () => {
  test('a tab is named for its shell and its folder', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'name-1', '/home/me/work')
    await vi.waitFor(() => expect(tab.running?.name).toBe('bash, work'))
  })
  test('today: after Enter the tab asks the system what runs in front, on a timer, and is named for it until the next prompt', async () => {
    const page = await pageOf('main')
    const tab = await prompted(page, 'name-2', '/home/me/work')
    holder.now('name-2', { program: 'vim' })
    vi.useFakeTimers()
    type(page, tab, 'vim notes\r')
    expect(holder.asked('pty_program')).toEqual([])
    await page.act(() => vi.waitFor(() => expect(tab.running).toMatchObject({ name: 'vim, work', program: 'vim' })))
    holder.now('name-2', { program: null })
    holder.print('name-2', `\r\n${atPrompt}`)
    await page.act(() => vi.waitFor(() => expect(tab.running).toMatchObject({ name: 'bash, work', program: null })))
  })
  test('today: the tab card shows the CPU and memory the system reports for the shell', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'usage-1')
    holder.now('usage-1', { usage: { cpu: 12, memory: 4096 } })
    expect(await page.act(() => page.api.usageOfTab(tab))).toEqual({ cpu: 12, memory: 4096 })
  })
})
