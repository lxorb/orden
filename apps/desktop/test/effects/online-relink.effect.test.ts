import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Said } from '../../src/lib/terminal/src/source'
import { withLook } from '../look'

vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  platform: () => 'linux',
  invoke: withLook(() => Promise.resolve(null)),
}))
vi.mock('../../src/lib/crate/src/native', () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null
  },
  invoke: () => Promise.resolve(null),
}))
let said: ((what: Said) => void) | null = null
const sent: string[] = []
const asked: string[] = []
vi.mock('../../src/lib/terminal/src/online/source', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/terminal/src/online/source')>()),
  onlineSource: () => ({
    remote: true,
    start: (_cols: number, _rows: number, hear: (what: Said) => void) => {
      said = hear
      return Promise.resolve()
    },
    write: (data: string) => {
      sent.push(data)
      return Promise.resolve()
    },
    resize: () => undefined,
    seen: () => undefined,
    end: () => undefined,
    again: () => asked.push('again'),
    take: () => asked.push('take'),
  }),
}))
let typing: ((data: string) => void) | null = null
const written: string[] = []
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80
    rows = 24
    options: Record<string, unknown> = {}
    unicode = { activeVersion: '' }
    modes = {
      mouseTrackingMode: 'none',
      sendFocusMode: false,
      applicationCursorKeysMode: false,
      applicationKeypadMode: false,
      bracketedPasteMode: false,
      synchronizedOutputMode: false,
    }
    buffer = {
      active: {
        type: 'normal',
        viewportY: 0,
        baseY: 0,
        cursorX: 0,
        cursorY: 0,
        getLine: () => undefined,
      },
      onBufferChange: () => ({ dispose: () => undefined }),
    }
    element = undefined
    onRender = () => ({ dispose: () => undefined })
    parser = { registerOscHandler: () => ({ dispose: () => undefined }) }
    registerLinkProvider() {
      return { dispose: () => undefined }
    }
    loadAddon(addon: { activate?: (term: unknown) => void }) {
      addon.activate?.(this)
    }
    onData(listener: (data: string) => void) {
      typing = listener
    }
    onBinary = () => undefined
    onBell = () => ({ dispose: () => undefined })
    onTitleChange = () => ({ dispose: () => undefined })
    onResize = () => ({ dispose: () => undefined })
    attachCustomKeyEventHandler = () => undefined
    open = () => undefined
    resize = () => undefined
    write(data: unknown, then?: () => void) {
      if (typeof data === 'string') written.push(data)
      if (then) setTimeout(then, 0)
    }
    focus = () => undefined
    dispose = () => undefined
    clear = () => undefined
    reset = () => undefined
  },
}))
vi.mock('@xterm/xterm/css/xterm.css', () => ({}))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    proposeDimensions = () => ({ cols: 80, rows: 24 })
    fit = () => undefined
  },
}))
vi.mock('@xterm/addon-search', () => ({
  SearchAddon: class {
    onDidChangeResults = () => undefined
  },
}))
vi.mock('@xterm/addon-serialize', () => ({
  SerializeAddon: class {
    serialize = () => ''
  },
}))
vi.mock('@xterm/addon-unicode11', () => ({
  Unicode11Addon: class {
    activate = () => undefined
  },
}))
Object.defineProperty(document, 'fonts', {
  configurable: true,
  value: { load: () => Promise.resolve([]) },
})
const { workspace } = await import('../../src/lib/workspace/src/api')
const { sessionOf } = await import('../../src/lib/terminal/src/sessions.svelte')
const { shellRunning } = await import('../../src/lib/terminal/src/api')
const { openTerm } = await import('../../src/lib/terminal/src/online/open')
const { statusLine } = await import('../../src/lib/terminal/src/online/arrival.svelte')
let place: HTMLElement
beforeEach(() => {
  said = null
  sent.length = 0
  asked.length = 0
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/home/emil' }])
  workspace.activeSpaceId = 's'
  place = document.createElement('div')
  document.body.append(place)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  workspace.tabs = []
  flushSync()
  place.remove()
})
async function live() {
  const tab = openTerm('/home/emil/Terminal.term')
  if (!tab) throw new Error('no tab')
  const session = sessionOf(tab)
  await session.attach(place, false)
  await vi.waitFor(() => expect(said).not.toBeNull())
  said?.({ connected: true })
  said?.({ machine: 'awake' })
  said?.({ screen: 'emil@machine:~$ ', cols: 80, rows: 24, restored: null })
  await vi.waitFor(() => expect(session.live).toBe(true))
  return session
}
const line = (session: Awaited<ReturnType<typeof live>>) => (session.status ? statusLine(session.status) : null)
test('a relink keeps the screen, says nothing, and sends what was typed once it is back', async () => {
  const session = await live()
  said?.({ link: false })
  flushSync()
  expect(line(session)).toBeNull()
  typing?.('ls\r')
  await new Promise((settle) => setTimeout(settle, 0))
  expect(sent).toEqual([])
  said?.({ link: true })
  await vi.waitFor(() => expect(sent).toEqual(['ls\r']))
  expect(session.live).toBe(true)
  expect(line(session)).toBeNull()
})
test('what was typed while the link was down is sent once Reconnect has brought the screen back', async () => {
  const session = await live()
  said?.({ link: false })
  typing?.('ls\r')
  const before = said
  session.reconnect()
  await vi.waitFor(() => expect(said).not.toBe(before))
  said?.({ screen: 'emil@machine:~$ ', cols: 80, rows: 24, restored: null })
  await vi.waitFor(() => expect(sent).toEqual(['ls\r']))
})
test('an older server\'s "starting" for a relink is held the same, and never shown', async () => {
  const session = await live()
  said?.({ machine: 'starting' })
  flushSync()
  expect(line(session)).toBeNull()
  typing?.('pwd\r')
  said?.({ machine: 'awake' })
  await vi.waitFor(() => expect(sent).toEqual(['pwd\r']))
  expect(session.live).toBe(true)
  expect(line(session)).toBeNull()
})
test('a relink that lasts says Connecting, not Starting machine, and the screen comes back', async () => {
  const session = await live()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  said?.({ link: false })
  vi.advanceTimersByTime(4000)
  flushSync()
  expect(line(session)).toBeNull()
  vi.advanceTimersByTime(1500)
  flushSync()
  expect(line(session)).toBe('Connecting…')
  vi.useRealTimers()
  said?.({ link: true })
  said?.({ screen: 'emil@machine:~$ ', cols: 80, rows: 24, restored: null })
  await vi.waitFor(() => expect(session.live).toBe(true))
  expect(line(session)).toBeNull()
})
test('a machine that really restarts says Starting machine once it is plain it is one', async () => {
  const session = await live()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  said?.({ link: false })
  said?.({ machine: 'starting' })
  vi.advanceTimersByTime(5500)
  flushSync()
  expect(line(session)).toBe('Starting machine…')
})
function later(by: number) {
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now + by)
}
test('a shell that ended offers Restart, until it prints again, whoever started it', async () => {
  const session = await live()
  said?.({ exit: 0 })
  expect(line(session)).toBe('Restart')
  typing?.('\r')
  expect(asked).toEqual([])
  later(1000)
  typing?.('\r')
  expect(asked).toEqual(['again'])
  expect(line(session)).toBeNull()
  said?.({ exit: 0 })
  said?.({ out: new Uint8Array([36]) })
  expect(line(session)).toBeNull()
  typing?.('ls')
  await vi.waitFor(() => expect(sent).toEqual(['ls']))
})
test('a session is ended once its shell exits or its machine says it is gone, and not while it runs', async () => {
  const session = await live()
  const { id } = session.tab
  const states = () => [shellRunning(id), session.finished]
  expect(states()).toEqual([true, false])
  said?.({ exit: 0 })
  expect(states()).toEqual([true, true])
  said?.({ out: new Uint8Array([36]) })
  expect(states()).toEqual([true, false])
  said?.({ refused: 'This terminal is gone', gone: true })
  expect(states()).toEqual([false, true])
})
test('a shell that ended offers no Restart to somebody who may only watch', async () => {
  const session = await live()
  said?.({ typing: false })
  said?.({ exit: 0 })
  expect(line(session)).toBeNull()
})
test('the Enter of a line being typed as another device takes over does not take it back', async () => {
  await live()
  typing?.('ls')
  said?.({ held: { by: 'Phone', since: 0, taken: true } })
  typing?.('\r')
  expect(asked).toEqual([])
  later(1000)
  typing?.('\r')
  expect(asked).toEqual(['take'])
})
