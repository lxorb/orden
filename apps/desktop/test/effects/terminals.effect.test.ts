import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Said } from '../../src/lib/terminal/src/source'
import { idle, settle } from './settle'

const world = vi.hoisted(() => ({
  files: new Map<string, { text: string }>(),
  output: null as { onmessage: ((message: unknown) => void) | null } | null,
  hear: null as ((what: Said) => void) | null,
  asked: [] as string[],
  typed: [] as string[],
  carried: [] as unknown[],
  held: false,
  refuses: false,
  clipboard: null as Uint8Array | null,
}))
const { files, asked, typed, carried } = world
const HERE = '/home/me/images/here.png'
const THERE = '/home/pi/images/there.png'
vi.mock('../../src/lib/platform/src/tauri', () => ({
  isDesktop: true,
  isNative: true,
  platform: () => 'linux',
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    const at = String(args.key)
    asked.push(command)
    if (command === 'pty_held') return Promise.resolve(world.held)
    if (command === 'pty_spawn') {
      world.output = args.output as typeof world.output
      return Promise.resolve({ pid: 1, fresh: !world.held })
    }
    if (command === 'pty_busy') return Promise.resolve(false)
    if (command === 'pty_write') typed.push(String(args.data))
    if (command === 'terminal_history_read') return Promise.resolve(files.get(at) ?? null)
    if (command === 'terminal_history_write') files.set(at, args.history as { text: string })
    if (command === 'terminal_history_forget') files.delete(at)
    if (command === 'local_image' || command === 'remote_image') {
      if (world.refuses) return Promise.reject(new Error('disk full'))
      carried.push(args)
      return Promise.resolve(command === 'local_image' ? HERE : THERE)
    }
    if (command === 'remote_hosts') {
      const kept = { own: [], about: {}, order: [], groups: [] }
      return Promise.resolve({ config: [{ id: 'pi', also: [], hostname: '10.0.0.5' }], kept, file: null })
    }
    return Promise.resolve(null)
  },
}))
vi.mock('../../src/lib/crate/src/native', () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null
  },
  invoke: () => Promise.resolve(null),
}))
vi.mock('../../src/lib/terminal/src/online/source', () => ({
  cacheKey: () => Promise.resolve('online'),
  onlineSource: () => ({
    start: (_cols: number, _rows: number, said: (what: Said) => void) => {
      world.hear = said
      return Promise.resolve()
    },
    write: () => Promise.resolve(),
    resize: () => undefined,
    seen: () => undefined,
    leave: () => undefined,
  }),
}))
vi.stubGlobal('matchMedia', () => ({
  matches: false,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  addListener: () => undefined,
  removeListener: () => undefined,
}))
Object.defineProperty(document, 'fonts', { configurable: true, value: { load: () => Promise.resolve([]) } })
const picture = (bytes: Uint8Array) =>
  ({ type: 'image/png', arrayBuffer: () => Promise.resolve(bytes.slice().buffer) }) as unknown as File
Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: {
    read: () => {
      const { clipboard } = world
      return Promise.resolve(
        clipboard ? [{ types: ['image/png'], getType: () => Promise.resolve(picture(clipboard)) }] : [],
      )
    },
    readText: () => Promise.resolve(''),
  },
})
const { FitAddon } = await import('@xterm/addon-fit')
vi.spyOn(FitAddon.prototype, 'proposeDimensions').mockReturnValue({ cols: 80, rows: 24 })
const { NoteDoc, Tab } = await import('../../src/lib/documents/src/api')
const { workspace } = await import('../../src/lib/workspace/src/api')
const { openTerm } = await import('../../src/lib/terminal/src/online/open')
const { openRemote } = await import('../../src/lib/terminal/src/remote/open')
const { sessionOf } = await import('../../src/lib/terminal/src/sessions.svelte')
const { shells } = await import('../../src/lib/terminal/src/shells.svelte')
await import('../../src/lib/web-tab/src/api')
const { writeOwed, written } = await import('../../src/lib/parting/src/api')
const { menu } = await import('../../src/lib/ui-kit/src/api')
const { busy } = await import('../../src/lib/ui-kit/src/busy.svelte')
const { shortcuts } = await import('../../src/lib/shortcuts/src/api')
type Session = ReturnType<typeof sessionOf>
type Opened = InstanceType<typeof Tab>
const LINES = Array.from({ length: 200 }, (_, at) => `line ${at}`).join('\r\n')
const keep = (key: string, text = LINES) => files.set(key, { cols: 80, rows: 24, at: 1, text } as never)
const kept = (key: string) => files.get(key)?.text ?? ''
const spawned = () => asked.filter((one) => one === 'pty_spawn').length
function opened(key: string, shell = 'bash'): Opened {
  const text = JSON.stringify({ shell, folder: null, key })
  const note = new NoteDoc({ kind: 'terminal', path: null, name: 'Shell', text, dirty: false }, () => undefined)
  const tab = new Tab(note, 'pane')
  workspace.tabs = [...workspace.tabs, tab]
  return tab
}
async function attached(tab: Opened): Promise<Session> {
  const session = sessionOf(tab)
  await session.attach(document.body.appendChild(document.createElement('div')), false)
  return session
}
async function running(tab: Opened): Promise<Session> {
  const before = spawned()
  const session = await attached(tab)
  await vi.waitFor(() => expect(spawned()).toBe(before + 1))
  return session
}
async function parsed(session: Session) {
  await settle()
  await new Promise<void>((done) => session.term.write('', done))
}
async function prints(session: Session, text: string) {
  world.output?.onmessage?.(Uint8Array.from(text, (one) => one.charCodeAt(0)).buffer)
  await parsed(session)
}
const retells = (screen: string) => world.output?.onmessage?.({ screen, cols: 80, rows: 24 })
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
async function screenOf(tab: Opened): Promise<string> {
  const session = await attached(tab)
  await parsed(session)
  const buffer = session.term.buffer.normal
  return Array.from({ length: buffer.length }, (_, at) => buffer.getLine(at)?.translateToString(true)).join('\n')
}
const forgetWays = () => Object.keys(shells.ways).forEach((id) => shells.setWay(id, null))
beforeEach(() => {
  files.clear()
  for (const list of [asked, typed, carried]) list.length = 0
  Object.assign(world, { held: false, refuses: false, clipboard: null, output: null, hear: null })
  shells.setRestoring(true)
  forgetWays()
  shells.asksFirst.set(true)
  busy.troubles.only()
})
afterEach(async () => {
  workspace.tabs = []
  flushSync()
  await written()
  document.body.replaceChildren()
})
test.each(['bash', 'ssh:pi'])('a %s tab closed while its history is drawn comes back with all of it', async (shell) => {
  const key = `drawing-${shell.slice(0, 3)}`
  keep(key)
  const tab = opened(key, shell)
  await attached(tab)
  await close(tab)
  expect(kept(key)).toBe('')
  const screen = await screenOf(opened(key, shell))
  expect(screen).toContain('line 0\n')
  expect(screen).toContain('line 199')
})
test('a shell whose holder still runs, closed or quit before its screen is drawn, leaves what is kept', async () => {
  world.held = true
  for (const drawn of [false, true]) {
    const key = `held-${String(drawn)}`
    keep(key)
    const tab = opened(key)
    const session = await running(tab)
    if (drawn) retells('after')
    session.detach()
    await quit()
    expect(kept(key)).toBe(LINES)
    await close(tab)
    world.held = false
    expect(await screenOf(opened(key))).toContain('line 0\n')
    world.held = true
  }
})
test('output that came just before a tab was put behind is kept once it is drawn', async () => {
  const session = await running(opened('behind'))
  void prints(session, 'last\r\n')
  session.detach()
  await parsed(session)
  await quit()
  expect(kept('behind')).toContain('last')
})
test('a closed tab leaves no file behind', async () => {
  const tab = opened('gone')
  void prints(await running(tab), 'late')
  await close(tab)
  await idle(2300)
  expect(files.size).toBe(0)
})
test('a tab opened again keeps its history through a quit, unconnected or never shown', async () => {
  for (const [key, shell] of [
    ['waits', 'ssh:pi'],
    ['asleep', 'bash'],
  ] as const) {
    keep(key)
    const tab = opened(key, shell)
    await parsed(await attached(tab))
    await close(tab)
    expect(kept(key)).toBe('')
    const again = opened(key, shell)
    if (key === 'waits') await parsed(await attached(again))
    flushSync()
    await quit()
    expect(kept(key)).toContain('line 0\r\n')
  }
})
test('a shell ended from another window leaves its history to the tab still open', async () => {
  const session = await running(opened('shared'))
  await prints(session, 'both see this\r\n')
  await quit()
  files.clear()
  world.output?.onmessage?.({ exit: 1 })
  await parsed(session)
  await quit()
  expect(kept('shared')).toContain('both see this')
})
test('an online tab closed while its machine tells its screen again keeps the last whole one', async () => {
  const tab = openTerm('/space/Online.term')!
  const session = await attached(tab)
  await vi.waitFor(() => expect(world.hear).not.toBeNull())
  world.hear?.({ screen: LINES, cols: 80, rows: 24, restored: null })
  await parsed(session)
  await quit()
  world.hear?.({ screen: 'x', cols: 80, rows: 24, restored: null })
  await close(tab)
  expect(kept('online')).toContain('line 199')
})
test.each(['bash', 'ssh:pi'])('what Clear took off a %s screen does not come back', async (shell) => {
  const key = `clear-${shell.slice(0, 3)}`
  keep(key)
  const tab = opened(key, shell)
  const session = await attached(tab)
  await parsed(session)
  session.host.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  menu.items.find((one) => one?.label === 'Clear')?.run()
  menu.hide()
  await parsed(session)
  await close(tab)
  expect(kept(key)).not.toContain('line')
  expect(await screenOf(opened(key, shell))).not.toContain('line')
})
test('with Restore history off nothing is read or written', async () => {
  shells.setRestoring(false)
  await written()
  asked.length = 0
  const session = await running(opened('off'))
  await prints(session, 'secret')
  session.remember()
  await quit()
  expect(asked.filter((one) => /^terminal_history_(read|write)$/.test(one))).toEqual([])
})
test('a duplicate running beside its original is given a key of its own', async () => {
  await running(opened('twin'))
  const second = opened('twin')
  await running(second)
  const { key } = JSON.parse(second.doc) as { key: string }
  expect(key).toBeTruthy()
  expect(key).not.toBe('twin')
})
test('what a program left switched on is off at the next prompt, and never in a kept screen', async () => {
  const on = '\x1b[?1003h\x1b[?1004h\x1b[?1h'
  const session = await running(opened('modes'))
  await prints(session, `${on}drawing...`)
  expect(session.term.modes.mouseTrackingMode).toBe('any')
  session.remember()
  await quit()
  expect(kept('modes')).toContain('drawing')
  expect(kept('modes')).not.toContain('\x1b[?1003h')
  await prints(session, '^C\r\n\x1b]133;A\x1b\\$ ')
  const off = { mouseTrackingMode: 'none', sendFocusMode: false, applicationCursorKeysMode: false }
  expect(session.term.modes).toMatchObject(off)
  keep('older', `old output${on}\x1b[?2004h`)
  const older = await attached(opened('older'))
  await parsed(older)
  expect(older.term.modes).toMatchObject({ ...off, bracketedPasteMode: false })
})
function press(session: Session, letter: string, held: 'alt' | 'ctrl' | 'meta' = 'ctrl') {
  const code = letter.toUpperCase()
  session.term.textarea?.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: letter,
      code: `Key${code}`,
      keyCode: code.charCodeAt(0),
      altKey: held === 'alt',
      ctrlKey: held === 'ctrl',
      metaKey: held === 'meta',
      bubbles: true,
      cancelable: true,
    }),
  )
  flushSync()
}
test.each([
  ['shell', ['\x0e'], []],
  ['app', [], ['n']],
  [null, [], []],
] as const)('a key both read is asked about once, and answered %s goes only there', async (way, shell, app) => {
  const heard: string[] = []
  const hear = (event: KeyboardEvent) => void heard.push(event.key)
  window.addEventListener('keydown', hear)
  const session = await running(opened(`ask-${String(way)}`))
  press(session, 'c')
  await vi.waitFor(() => expect(typed).toEqual(['\x03']))
  typed.length = 0
  press(session, 'n')
  expect(session.acting.asking?.key).toBe('Ctrl+N')
  await idle(20)
  expect([typed, heard]).toEqual([[], []])
  session.acting.answer(way)
  await idle(20)
  await vi.waitFor(() => expect([typed, heard]).toEqual([shell, app]))
  press(session, 'n')
  expect(session.acting.asking === null).toBe(way !== null)
  window.removeEventListener('keydown', hear)
})
test('a key asked about is named as it was pressed, though menus show another for its command', async () => {
  const session = await running(opened('named'))
  press(session, ' ')
  expect(session.acting.asking?.key).toBe('Ctrl+Space')
  expect(shortcuts.hint('space.switcher')).toBe('Ctrl+Shift+S')
})
test('a key asked about on a Mac is answered with Cmd still held, by the app and by the terminal', async () => {
  const mac = vi.spyOn(shortcuts, 'platform', 'get').mockReturnValue('mac')
  const heard: string[] = []
  const hear = (event: KeyboardEvent) => void heard.push(`${event.metaKey ? 'Cmd ' : ''}${event.key}`)
  window.addEventListener('keydown', hear)
  const session = await running(opened('mac'))
  const cleared = vi.spyOn(session.term, 'clear')
  press(session, 'k', 'meta')
  session.acting.answer('app')
  forgetWays()
  press(session, 'k', 'meta')
  session.acting.answer('shell')
  await parsed(session)
  expect([heard, typed, cleared.mock.calls.length]).toEqual([['Cmd k'], [], 1])
  window.removeEventListener('keydown', hear)
  mac.mockRestore()
})
function paste(session: Session, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  const files = [picture(new Uint8Array([1, 2, 3]))]
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => text, files } })
  session.term.textarea?.dispatchEvent(event)
}
async function remote(): Promise<Session> {
  await openRemote('pi')
  const session = await attached(workspace.tabs.at(-1)!)
  await settle()
  return session
}
test.each([
  ['local', HERE, () => running(opened('pasted'))],
  ['remote', THERE, remote],
])('a picture pasted into a %s terminal is kept where its shell runs and its path pasted', async (_, path, open) => {
  const session = await open()
  paste(session, 'ls')
  await vi.waitFor(() => expect(typed.join('')).toBe('ls'))
  expect(carried).toEqual([])
  paste(session, '')
  await vi.waitFor(() => expect(typed.join('')).toBe(`ls${path}`))
  expect(carried).toMatchObject([{ kind: 'png', bytes: new Uint8Array([1, 2, 3]) }])
  world.refuses = true
  paste(session, '')
  await vi.waitFor(() => expect(busy.trouble).toBe('Could not send the image'))
  expect(typed.join('')).toBe(`ls${path}`)
})
test("an agent's paste key carries the picture over to a remote shell, and is the shell's own otherwise", async () => {
  const session = await remote()
  press(session, 'v', 'alt')
  await vi.waitFor(() => expect(typed.join('')).toBe('\x1bv'))
  world.clipboard = new Uint8Array([4])
  press(session, 'v', 'alt')
  await vi.waitFor(() => expect(typed.join('')).toBe(`\x1bv${THERE}`))
})
