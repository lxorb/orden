import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { idle } from './settle'

const done: string[] = []
const files = new Map<string, unknown>()
let system = 'windows'
const KERNEL_FOLDER = '/Users/me/work/orden'
let typing: ((data: string) => void) | null = null
let drawing: (() => void) | null = null
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  platform: () => system,
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    const at = `${String(args.space)}/${String(args.key)}`
    done.push(command === 'pty_spawn' ? `pty_spawn ${String(args.cols)}x${String(args.rows)}` : command)
    if (command === 'terminal_history_read') return Promise.resolve(files.get(at) ?? null)
    if (command === 'terminal_history_forget') files.delete(at)
    if (command === 'terminal_history_write') files.set(at, args.history)
    if (command === 'pty_spawn') return Promise.resolve({ pid: 1 })
    if (command === 'pty_folder') return Promise.resolve(KERNEL_FOLDER)
    return Promise.resolve(null)
  },
}))
vi.mock('../../src/lib/crate/src/native', () => ({
  Channel: class {
    onmessage: unknown = null
  },
  invoke: () => Promise.resolve(null),
}))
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
    buffer = { active: { type: 'normal' } }
    parser = { registerOscHandler: () => ({ dispose: () => undefined }) }
    private sized: ((size: { cols: number; rows: number }) => void) | null = null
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
    onTitleChange = () => undefined
    onBell = () => undefined
    onResize(listener: (size: { cols: number; rows: number }) => void) {
      this.sized = listener
    }
    attachCustomKeyEventHandler = () => undefined
    open() {
      done.push('open')
    }
    resize(cols: number, rows: number) {
      this.cols = cols
      this.rows = rows
      done.push(`resize ${cols}x${rows}`)
      this.sized?.({ cols, rows })
    }
    write(data: string | Uint8Array, then?: () => void) {
      done.push(`write ${typeof data === 'string' ? data : '<bytes>'}`)
      if (then) setTimeout(then, 0)
      drawing?.()
    }
    focus = () => undefined
    dispose = () => undefined
    clear = () => undefined
  },
}))
vi.mock('@xterm/xterm/css/xterm.css', () => ({}))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    private term: { resize(cols: number, rows: number): void } | null = null
    activate(term: { resize(cols: number, rows: number): void }) {
      this.term = term
    }
    proposeDimensions = () => ({ cols: 132, rows: 40 })
    fit() {
      done.push('fit')
      this.term?.resize(132, 40)
    }
  },
}))
vi.mock('@xterm/addon-search', () => ({
  SearchAddon: class {
    onDidChangeResults = () => undefined
  },
}))
vi.mock('@xterm/addon-serialize', () => ({
  SerializeAddon: class {
    serialize() {
      return 'the screen as it stands'
    }
  },
}))
vi.mock('@xterm/addon-unicode11', () => ({
  Unicode11Addon: class {
    activate = () => undefined
  },
}))
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = () => undefined
    disconnect = () => undefined
  },
)
Object.defineProperty(document, 'fonts', {
  configurable: true,
  value: { load: () => Promise.resolve([]) },
})
const { NoteDoc, Tab } = await import('../../src/lib/documents/src/api')
const { workspace } = await import('../../src/lib/workspace/src/api')
const { sessionOf } = await import('../../src/lib/terminal/src/sessions.svelte')
const { shells } = await import('../../src/lib/terminal/src/shells.svelte')
const { flushSync } = await import('svelte')
const { written } = await import('../../src/lib/parting/src/api')
const ESC = '\x1b'
const HISTORY = {
  cols: 100,
  rows: 20,
  at: Date.UTC(2026, 8, 30, 12, 2),
  text: 'PS C:\\work> npm run build\r\nfailed: 3 errors\r\nPS C:\\work> ',
}
const { localDate } = await import('../../src/lib/platform/src/region')
const when = localDate(HISTORY.at, { dateStyle: 'medium', timeStyle: 'short' })
function restored(key: string): InstanceType<typeof Tab> {
  const words = JSON.stringify({ shell: 'pwsh', folder: 'C:\\work', key })
  const doc = new NoteDoc(
    { kind: 'terminal', path: null, name: 'PowerShell', text: words, dirty: false },
    () => undefined,
  )
  const tab = new Tab(doc, 'pane')
  workspace.tabs = [...workspace.tabs, tab]
  return tab
}
function placeFor(): HTMLElement {
  const place = document.createElement('div')
  document.body.append(place)
  return place
}
beforeEach(() => {
  system = 'windows'
  drawing = null
  done.length = 0
  files.clear()
  shells.setRestoring(true)
})
afterEach(async () => {
  workspace.tabs = []
  flushSync()
  await written()
  document.body.innerHTML = ''
})
test('a restored terminal draws its history, at its own size, before its shell starts', async () => {
  system = 'macos'
  files.set('null/k1', HISTORY)
  const tab = restored('k1')
  await sessionOf(tab).attach(placeFor(), false)
  await vi.waitFor(() => expect(done.some((one) => one.startsWith('pty_spawn'))).toBe(true))
  const writes = done.filter((one) => one.startsWith('write '))
  expect(writes).toHaveLength(2)
  expect(writes[0]).toBe(`write ${HISTORY.text}`)
  expect(writes[1]).toBe(`write ${ESC}[0m\r\n${ESC}[2mRestored ${when}${ESC}[22m\r\n`)
  expect(done).toEqual([
    'pty_held',
    'terminal_history_read',
    'open',
    'resize 100x20',
    writes[0],
    'fit',
    'resize 132x40',
    writes[1],
    'pty_spawn 132x40',
  ])
})
test('on Windows the history goes above the screen before the shell starts', async () => {
  files.set('null/k7', HISTORY)
  await sessionOf(restored('k7')).attach(placeFor(), false)
  await vi.waitFor(() => expect(done.some((one) => one.startsWith('pty_spawn'))).toBe(true))
  const writes = done.filter((one) => one.startsWith('write '))
  expect(writes).toHaveLength(2)
  expect(writes[0]).toBe(`write ${HISTORY.text}`)
  expect(writes[1]).toContain(`${'\r\n'.repeat(39)}${ESC}[H${ESC}[2mRestored `)
  expect(done).toEqual([
    'pty_held',
    'terminal_history_read',
    'open',
    'resize 100x20',
    writes[0],
    'fit',
    'resize 132x40',
    writes[1],
    'pty_spawn 132x40',
  ])
})
test('a terminal with nothing kept starts its shell at once', async () => {
  await sessionOf(restored('k2')).attach(placeFor(), false)
  await vi.waitFor(() => expect(done.some((one) => one.startsWith('pty_spawn'))).toBe(true))
  expect(done.filter((one) => one.startsWith('write '))).toEqual([])
  expect(done).toEqual(['pty_held', 'terminal_history_read', 'open', 'fit', 'resize 132x40', 'pty_spawn 132x40'])
})
test('with Restore history off nothing is read, and nothing is written', async () => {
  files.set('null/k3', HISTORY)
  shells.setRestoring(false)
  await written()
  done.length = 0
  const session = sessionOf(restored('k3'))
  await session.attach(placeFor(), false)
  await vi.waitFor(() => expect(done.some((one) => one.startsWith('pty_spawn'))).toBe(true))
  session.remember()
  expect(done).not.toContain('terminal_history_read')
  expect(done).not.toContain('terminal_history_write')
  expect(done.filter((one) => one.startsWith('write '))).toEqual([])
})
test('a duplicate running beside its original is given a key of its own', async () => {
  files.set('null/k4', HISTORY)
  const first = restored('k4')
  const second = restored('k4')
  await sessionOf(first).attach(placeFor(), false)
  await sessionOf(second).attach(placeFor(), false)
  await vi.waitFor(() => expect(done.filter((one) => one.startsWith('pty_spawn'))).toHaveLength(2))
  expect(done.filter((one) => one === 'terminal_history_read')).toHaveLength(1)
  const key = (JSON.parse(second.doc) as { key: string }).key
  expect(key).not.toBe('k4')
  expect(key).toBeTruthy()
})
test('a closed tab takes its file with it and comes back as it stood', async () => {
  files.set('null/k5', HISTORY)
  const tab = restored('k5')
  await sessionOf(tab).attach(placeFor(), false)
  await vi.waitFor(() => expect(done.some((one) => one.startsWith('pty_spawn'))).toBe(true))
  workspace.tabs = workspace.tabs.filter((one) => one !== tab)
  flushSync()
  await written()
  expect(done).toContain('terminal_history_forget')
  expect(files.has('null/k5')).toBe(false)
  done.length = 0
  const again = restored('k5')
  await sessionOf(again).attach(placeFor(), false)
  await vi.waitFor(() => expect(done.some((one) => one.startsWith('pty_spawn'))).toBe(true))
  expect(done.find((one) => one.startsWith('write '))).toContain('the screen as it stands')
})
test.each([1, 2])('a tab closed while write %i of its history is drawn starts no shell', async (nth) => {
  files.set('null/k8', HISTORY)
  const tab = restored('k8')
  let closed = false
  drawing = () => {
    if (done.filter((one) => one.startsWith('write ')).length !== nth) return
    closed = true
    workspace.tabs = workspace.tabs.filter((one) => one !== tab)
    flushSync()
  }
  await sessionOf(tab).attach(placeFor(), false)
  await vi.waitFor(() => expect(closed).toBe(true))
  await idle(30)
  expect(done.filter((one) => one.startsWith('pty_spawn'))).toEqual([])
})
test('a Mac asks the kernel where the shell went, and the tab remembers it', async () => {
  system = 'macos'
  const tab = restored('k6')
  await sessionOf(tab).attach(placeFor(), false)
  await vi.waitFor(() => expect(done.some((one) => one.startsWith('pty_spawn'))).toBe(true))
  typing?.('cd ~/work/orden\r')
  await vi.waitFor(() => expect(done).toContain('pty_folder'), { timeout: 2000 })
  await vi.waitFor(() => expect((JSON.parse(tab.doc) as { folder: string }).folder).toBe(KERNEL_FOLDER))
})
