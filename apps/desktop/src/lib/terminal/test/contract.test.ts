// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest'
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
}
const asked = vi.hoisted(() => ({ titles: [] as string[], stop: true }))
vi.mock('../../ui-kit/src/api', async (original) => ({
  ...(await original<object>()),
  prompt: {
    confirm: ({ title }: { title: string }) => {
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
async function pageOf(label: string): Promise<Page> {
  const page = { label } as Page
  return holder.page(async () => {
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
  page.desk.add(tab)
  return tab
}
async function shown(page: Page, key: string, folder?: string): Promise<Tab> {
  const tab = tabIn(page, key, folder)
  const place = document.createElement('div')
  document.body.append(place)
  await page.sessions.sessionOf(tab).attach(place, true)
  return tab
}
async function running(page: Page, key: string, folder?: string): Promise<Tab> {
  const before = holder.asked('pty_spawn').length
  const tab = await shown(page, key, folder)
  await vi.waitFor(() => expect(holder.asked('pty_spawn')).toHaveLength(before + 1))
  return tab
}
const screen = (page: Page, tab: Tab) => page.sessions.screenOf(tab)?.text ?? ''
const type = (page: Page, tab: Tab, data: string) => page.sessions.sessionOf(tab).term.input(data, true)
const atPrompt = '\x1b]133;A\x07$ '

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
    await running(page, 'open-1')
    const asked = holder.calls.filter((one) => one.args.key === 'open-1').map((one) => one.command)
    expect(asked).toEqual(['pty_held', 'terminal_history_read', 'pty_spawn'])
    expect(holder.asked('pty_spawn').at(-1)).toMatchObject({ key: 'open-1', shell: 'bash', folder: '/home/me' })
    expect(holder.size('open-1')).toEqual([80, 24])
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
  test('a resize of the view resizes the shell', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'size-1')
    page.sessions.sessionOf(tab).term.resize(100, 30)
    await vi.waitFor(() => expect(holder.size('size-1')).toEqual([100, 30]))
  })
  test('today: keys typed while the shell is starting are kept and sent once it has started', async () => {
    const page = await pageOf('main')
    const release = holder.stall('pty_spawn')
    const tab = await shown(page, 'early-1')
    await vi.waitFor(() => expect(holder.asked('pty_spawn').at(-1)).toMatchObject({ key: 'early-1' }))
    type(page, tab, 'ls\r')
    expect(holder.typed('early-1')).toBe('')
    release()
    await vi.waitFor(() => expect(holder.typed('early-1')).toBe('ls\r'))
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
    const acks = holder.stall('pty_seen')
    holder.print('ask-2', 'ab\x1b[6n')
    await vi.waitFor(() => expect(holder.typed('ask-2')).toBe('\x1b[1;3R'))
    expect(screen(page, tab)).toBe('ab')
    holder.reload('asking')
    const again = await pageOf('asking')
    const back = await running(again, 'ask-2')
    await vi.waitFor(() => expect(screen(again, back)).toBe('ab'))
    await vi.waitFor(() => expect(holder.typed('ask-2')).toBe('\x1b[1;3R\x1b[1;3R'))
    acks()
  })
})
describe('closing a tab ends its shell, and asks first when something runs in it', () => {
  test('a tab with nothing running closes without a question and its shell ends', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'close-1')
    expect(await page.api.mayEnd([tab])).toBe(true)
    expect(asked.titles).toEqual([])
    page.desk.close(tab.id)
    await vi.waitFor(() => expect(holder.runs('close-1')).toBe(false))
    expect(holder.asked('pty_kill', 'main').at(-1)?.id).toBe(holder.asked('pty_spawn').at(-1)?.id)
  })
  test('a tab with something running asks before it closes, and stays when the answer is no', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'close-2')
    holder.now('close-2', { busy: true })
    asked.stop = false
    expect(await page.api.mayEnd([tab])).toBe(false)
    asked.stop = true
    expect(asked.titles).toEqual(['Stop what is running in bash?'])
    expect(holder.runs('close-2')).toBe(true)
  })
  test('Detach closes the tab and leaves its shell running', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'detach-1')
    page.sessions.sessionOf(tab).detachSession()
    await vi.waitFor(() => expect(page.desk.tabs).not.toContain(tab))
    await vi.waitFor(() => expect(holder.asked('pty_detach', 'main')).toHaveLength(1))
    expect(holder.runs('detach-1')).toBe(true)
  })
})
describe('a tab comes back with what its terminal showed', () => {
  test('a tab whose shell is gone draws its stored scrollback, says when it was stored, then starts a new shell', async () => {
    const page = await pageOf('main')
    holder.histories.set('null/restore-1', { cols: 80, rows: 24, at: Date.UTC(2026, 0, 2, 3, 4), text: 'before\r\n$ ' })
    const tab = await running(page, 'restore-1')
    expect(screen(page, tab)).toMatch(/^before\n\$ ?\nRestored /)
    const order = holder.calls.filter((one) => one.args.key === 'restore-1').map((one) => one.command)
    expect(order).toEqual(['pty_held', 'terminal_history_read', 'pty_spawn'])
  })
  test('a tab whose holder still runs draws the holder screen and does not read stored scrollback', async () => {
    const page = await pageOf('main')
    const first = await running(page, 'held-1')
    holder.print('held-1', 'still here')
    await vi.waitFor(() => expect(screen(page, first)).toBe('still here'))
    page.sessions.sessionOf(first).detachSession()
    await vi.waitFor(() => expect(page.desk.tabs).not.toContain(first))
    holder.histories.set('null/held-1', { cols: 80, rows: 24, at: 1, text: 'stale' })
    const again = await running(page, 'held-1')
    await vi.waitFor(() => expect(screen(page, again)).toBe('still here'))
    expect(holder.asked('terminal_history_read').filter((one) => one.key === 'held-1')).toHaveLength(1)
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
  })
})
describe('a shell that ends is told to its tab', () => {
  test('a shell that exits with code 0 closes its tab', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'exit-0')
    holder.exit('exit-0', 0)
    await vi.waitFor(() => expect(page.desk.tabs).not.toContain(tab))
  })
  test('a shell that exits with another code keeps its tab, says the code, and Restart starts a new shell', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'exit-3')
    holder.exit('exit-3', 3)
    await vi.waitFor(() => expect(screen(page, tab)).toContain('Exited with code 3'))
    expect(page.desk.tabs).toContain(tab)
    expect(page.sessions.sessionOf(tab).status).toEqual({ press: 'Restart' })
    page.sessions.sessionOf(tab).retry()
    await vi.waitFor(() => expect(holder.runs('exit-3')).toBe(true))
    expect(holder.asked('pty_spawn').filter((one) => one.key === 'exit-3')).toHaveLength(2)
  })
  test('today: a holder that is lost is told as an exit with code -1', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'lost-1')
    holder.lose('lost-1')
    await vi.waitFor(() => expect(screen(page, tab)).toContain('Exited with code -1'))
    expect(page.desk.tabs).toContain(tab)
  })
})
describe('today: one shell can be shown in two windows, and the newer one types', () => {
  test('today: a terminal opened in a second window shows the same shell, takes the typing, and the first window types nothing', async () => {
    const first = await pageOf('first')
    const second = await pageOf('second')
    const here = await running(first, 'two-1')
    holder.print('two-1', 'shared')
    await vi.waitFor(() => expect(screen(first, here)).toBe('shared'))
    const there = await running(second, 'two-1')
    await vi.waitFor(() => expect(screen(second, there)).toBe('shared'))
    await vi.waitFor(() => expect(first.sessions.sessionOf(here).writer).toBe(false))
    type(first, here, 'a')
    type(second, there, 'b')
    await vi.waitFor(() => expect(holder.typed('two-1')).toBe('b'))
    holder.print('two-1', ' more')
    await vi.waitFor(() => expect(screen(first, here)).toBe('shared more'))
    expect(holder.asked('pty_write', 'first')).toEqual([])
  })
  test('today: closing the terminal in either window ends the shell for both', async () => {
    const first = await pageOf('first-2')
    const second = await pageOf('second-2')
    const here = await running(first, 'two-2')
    const there = await running(second, 'two-2')
    second.desk.close(there.id)
    await vi.waitFor(() => expect(holder.runs('two-2')).toBe(false))
    await vi.waitFor(() => expect(screen(first, here)).toContain('Exited with code 1'))
  })
})
describe('go to folder types a cd line into an idle shell at an empty prompt', () => {
  test('at an empty prompt of an idle shell it types the cd line', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'go-1')
    holder.print('go-1', atPrompt)
    await vi.waitFor(() => expect(screen(page, tab)).toBe('$ '))
    const goTo = await page.api.terminalGoing()
    expect(await goTo(tab.id, '/srv/work')).toBe(true)
    await vi.waitFor(() => expect(holder.typed('go-1')).toBe('cd /srv/work\r'))
  })
  test('it types nothing when the shell is already there, when a line is half typed, or when something runs', async () => {
    const page = await pageOf('main')
    const goTo = await page.api.terminalGoing()
    const there = await running(page, 'go-2', '/srv/work')
    holder.print('go-2', atPrompt)
    await vi.waitFor(() => expect(screen(page, there)).toBe('$ '))
    expect(await goTo(there.id, '/srv/work')).toBe(false)
    const typing = await running(page, 'go-3')
    holder.print('go-3', atPrompt)
    await vi.waitFor(() => expect(screen(page, typing)).toBe('$ '))
    type(page, typing, 'git st')
    expect(await goTo(typing.id, '/srv/work')).toBe(false)
    const busy = await running(page, 'go-4')
    holder.print('go-4', atPrompt)
    await vi.waitFor(() => expect(screen(page, busy)).toBe('$ '))
    holder.now('go-4', { busy: true })
    expect(await goTo(busy.id, '/srv/work')).toBe(false)
    expect(holder.typed('go-2') + holder.typed('go-4')).toBe('')
    await vi.waitFor(() => expect(holder.typed('go-3')).toBe('git st'))
  })
  test('before the shell has shown a prompt it types nothing', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'go-5')
    const goTo = await page.api.terminalGoing()
    expect(await goTo(tab.id, '/srv/work')).toBe(false)
    expect(holder.asked('pty_folder').filter((one) => one.id === holder.asked('pty_spawn').at(-1)?.id)).toEqual([])
  })
})
describe('a tab is named for what runs in it', () => {
  test('a tab is named for its shell and its folder', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'name-1', '/home/me/work')
    await vi.waitFor(() => expect(tab.running?.name).toBe('bash, work'))
  })
  test('today: after Enter the tab asks the system what runs in front and is named for it, until the next prompt', async () => {
    const page = await pageOf('main')
    const tab = await running(page, 'name-2', '/home/me/work')
    holder.print('name-2', atPrompt)
    holder.now('name-2', { program: 'vim' })
    type(page, tab, 'vim notes\r')
    await vi.waitFor(() => expect(tab.running).toMatchObject({ name: 'vim, work', program: 'vim' }))
    expect(holder.asked('pty_program').length).toBeGreaterThan(0)
    holder.now('name-2', { program: null })
    holder.print('name-2', `\r\n${atPrompt}`)
    await vi.waitFor(() => expect(tab.running).toMatchObject({ name: 'bash, work', program: null }))
  })
})
