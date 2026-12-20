import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Said } from '../../src/lib/terminal/src/source'
import { idle } from './settle'

const files = new Map<string, { text: string }>()
let output: { onmessage: ((message: unknown) => void) | null } | null = null
let spawned = 0
let stillHeld = false
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  platform: () => 'linux',
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    const at = `${String(args.space)}/${String(args.key)}`
    if (command === 'pty_held') return Promise.resolve(stillHeld)
    if (command === 'pty_spawn') {
      spawned += 1
      output = args.output as typeof output
      return Promise.resolve({ pid: 1, fresh: !stillHeld })
    }
    if (command === 'terminal_history_read') return Promise.resolve(files.get(at) ?? null)
    if (command === 'terminal_history_write') files.set(at, args.history as { text: string })
    if (command === 'terminal_history_forget') files.delete(at)
    return Promise.resolve(null)
  },
}))
vi.mock('../../src/lib/crate/src/native', () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null
  },
  invoke: () => Promise.resolve(null),
}))
let hear: ((what: Said) => void) | null = null
vi.mock('../../src/lib/terminal/src/online/source', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/terminal/src/online/source')>()),
  cacheKey: () => Promise.resolve('online'),
  onlineSource: () => ({
    remote: true,
    start: (_cols: number, _rows: number, said: (what: Said) => void) => {
      hear = said
      return Promise.resolve()
    },
    write: () => Promise.resolve(),
    resize: () => undefined,
    seen: () => undefined,
    end: () => undefined,
  }),
}))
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
Object.defineProperty(document, 'fonts', {
  configurable: true,
  value: { load: () => Promise.resolve([]) },
})
const { FitAddon } = await import('@xterm/addon-fit')
vi.spyOn(FitAddon.prototype, 'proposeDimensions').mockReturnValue({ cols: 80, rows: 24 })
const { NoteDoc, Tab } = await import('../../src/lib/documents/src/api')
const { workspace } = await import('../../src/lib/workspace/src/api')
const { openTerm } = await import('../../src/lib/terminal/src/online/open')
const { sessionOf } = await import('../../src/lib/terminal/src/sessions.svelte')
const { shells } = await import('../../src/lib/terminal/src/shells.svelte')
const { writeOwed, written } = await import('../../src/lib/parting/src/api')
const { menu } = await import('../../src/lib/ui-kit/src/api')
type Shown = ReturnType<typeof sessionOf>
type Opened = InstanceType<typeof Tab>
const LINES = Array.from({ length: 200 }, (_, at) => `line ${at}`).join('\r\n')
const keep = (key: string) => files.set(`null/${key}`, { cols: 80, rows: 24, at: 1, text: LINES } as never)
const kept = (key: string) => files.get(`null/${key}`)?.text ?? ''
function opened(key: string, shell = 'bash'): Opened {
  const text = JSON.stringify({ shell, folder: null, key })
  const tab = new Tab(
    new NoteDoc({ kind: 'terminal', path: null, name: 'Shell', text, dirty: false }, () => undefined),
    'pane',
  )
  workspace.tabs = [...workspace.tabs, tab]
  return tab
}
async function attached(tab: Opened): Promise<Shown> {
  const place = document.createElement('div')
  document.body.append(place)
  const session = sessionOf(tab)
  await session.attach(place, false)
  return session
}
async function parsed(session: Shown) {
  const drawn = () => new Promise<void>((settle) => session.term.write('', settle))
  await drawn()
  await drawn()
  await drawn()
}
function clear(session: Shown) {
  session.host.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  const row = menu.items.find((one) => one?.label === 'Clear')
  if (!row) throw new Error('the terminal menu offers no Clear')
  row.run()
  menu.hide()
}
async function running(tab: Opened): Promise<Shown> {
  const before = spawned
  const session = await attached(tab)
  await vi.waitFor(() => expect(spawned).toBe(before + 1))
  return session
}
const prints = (text: string) => output?.onmessage?.(Uint8Array.from(text, (one) => one.charCodeAt(0)).buffer)
const retells = (screen: string) => output?.onmessage?.({ screen, cols: 80, rows: 24 })
async function close(tab: Opened) {
  workspace.tabs = workspace.tabs.filter((one) => one !== tab)
  flushSync()
  await idle(20)
  await written()
}
async function quit() {
  writeOwed()
  await written()
}
async function screenOf(session: Shown): Promise<string> {
  await parsed(session)
  const buffer = session.term.buffer.normal
  return Array.from({ length: buffer.length }, (_, at) => buffer.getLine(at)?.translateToString(true)).join('\n')
}
beforeEach(() => {
  files.clear()
  stillHeld = false
  output = null
  hear = null
  shells.setRestoring(true)
})
afterEach(async () => {
  workspace.tabs = []
  flushSync()
  await written()
  document.body.innerHTML = ''
})
test.each(['bash', 'ssh:pi'])('a %s tab closed while its history is drawn comes back with all of it', async (shell) => {
  const key = `drawing-${shell.slice(0, 3)}`
  keep(key)
  const tab = opened(key, shell)
  await attached(tab)
  await close(tab)
  expect(kept(key)).toBe('')
  const screen = await screenOf(await attached(opened(key, shell)))
  expect(screen).toContain('line 0\n')
  expect(screen).toContain('line 199')
})
test('a tab closed, opened and closed again at once still has its history', async () => {
  keep('twice')
  for (let turn = 0; turn < 2; turn++) {
    const tab = opened('twice')
    await attached(tab)
    workspace.tabs = []
    flushSync()
  }
  expect(await screenOf(await attached(opened('twice')))).toContain('line 0\n')
})
test.each(['before', 'while'])('a held shell closed %s its screen is drawn leaves the history kept', async (when) => {
  keep(`held-${when}`)
  stillHeld = true
  const tab = opened(`held-${when}`)
  await running(tab)
  if (when === 'while') retells(LINES)
  await close(tab)
  stillHeld = false
  expect(await screenOf(await attached(opened(`held-${when}`)))).toContain('line 0\n')
})
test('quitting before a held shell has drawn its screen, or while it does, leaves what is kept', async () => {
  keep('quit')
  stillHeld = true
  const session = await running(opened('quit'))
  await quit()
  expect(kept('quit')).toBe(LINES)
  retells('after')
  session.detach()
  await quit()
  expect(kept('quit')).toBe(LINES)
  await parsed(session)
  await quit()
  expect(kept('quit')).toContain('after')
})
test('output that came just before a tab was put behind is kept once it is drawn', async () => {
  const session = await running(opened('behind'))
  prints('first\r\n')
  await parsed(session)
  prints('last\r\n')
  session.detach()
  await parsed(session)
  await quit()
  expect(kept('behind')).toContain('last')
})
test('a closed tab writes nothing more down', async () => {
  const tab = opened('gone')
  await running(tab)
  prints('late')
  await close(tab)
  await idle(2300)
  expect(files.size).toBe(0)
})
test('a remote tab opened again and not connected keeps its history over a quit', async () => {
  keep('waits')
  const tab = opened('waits', 'ssh:pi')
  await parsed(await attached(tab))
  await close(tab)
  expect(kept('waits')).toBe('')
  const again = await attached(opened('waits', 'ssh:pi'))
  await parsed(again)
  expect(again.offline).toBe(true)
  await quit()
  expect(kept('waits')).toContain('line 0\r\n')
})
test('a tab opened again and never shown keeps its history over a crash', async () => {
  keep('asleep')
  const tab = opened('asleep')
  await parsed(await attached(tab))
  await close(tab)
  opened('asleep')
  flushSync()
  await written()
  expect(kept('asleep')).toContain('line 0\r\n')
})
test('a shell ended from another window leaves its history to the tab still open', async () => {
  const session = await running(opened('shared'))
  prints('both see this\r\n')
  await parsed(session)
  await quit()
  files.clear()
  output?.onmessage?.({ exit: 1 })
  await parsed(session)
  await quit()
  expect(kept('shared')).toContain('both see this')
})
test.each(['bash', 'ssh:pi'])('what Clear took off a %s screen does not come back', async (shell) => {
  const key = `clear-${shell.slice(0, 3)}`
  keep(key)
  const tab = opened(key, shell)
  const session = await attached(tab)
  clear(session)
  await parsed(session)
  clear(session)
  await parsed(session)
  await written()
  expect(kept(key)).not.toContain('line')
  await close(tab)
  expect(await screenOf(await attached(opened(key, shell)))).not.toContain('line')
})
test('a screen the shell cleared is not brought back either', async () => {
  keep('cls')
  const session = await running(opened('cls'))
  prints('\x1b[H\x1b[2J\x1b[3J')
  await parsed(session)
  await quit()
  expect(kept('cls')).toBe('')
})
test('an online tab closed while its machine tells its screen again keeps the last whole one', async () => {
  const tab = openTerm('/space/Online.term')
  if (!tab) throw new Error('no tab')
  const session = await attached(tab)
  await vi.waitFor(() => expect(hear).not.toBeNull())
  hear?.({ screen: LINES, cols: 80, rows: 24, restored: null })
  await parsed(session)
  await quit()
  expect(kept('online')).toContain('line 199')
  hear?.({ out: new TextEncoder().encode('more') })
  hear?.({ screen: 'x', cols: 80, rows: 24, restored: null })
  await close(tab)
  expect(kept('online')).toContain('line 199')
})
