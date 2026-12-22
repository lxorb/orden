import { tabKindLoaded } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

let front: string | null = null
const asked: string[] = []
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  platform: () => 'windows',
  invoke: (command: string) => {
    asked.push(command)
    if (command === 'terminal_shells') {
      return Promise.resolve([
        { id: 'pwsh', name: 'PowerShell' },
        { id: 'cmd', name: 'Command Prompt' },
      ])
    }
    if (command === 'pty_spawn') return Promise.resolve({ pid: 1 })
    if (command === 'pty_program') return Promise.resolve(front)
    return Promise.resolve(null)
  },
}))
const channels: { onmessage: ((message: unknown) => void) | null }[] = []
vi.mock('../../src/lib/crate/src/native', () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null
    constructor() {
      channels.push(this)
    }
  },
  invoke: () => Promise.resolve(null),
}))
let typing: ((data: string) => void) | null = null
let titling: ((title: string) => void) | null = null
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
    onTitleChange(listener: (title: string) => void) {
      titling = listener
    }
    onResize = () => undefined
    attachCustomKeyEventHandler = () => undefined
    open = () => undefined
    resize = () => undefined
    write(_data: unknown, then?: () => void) {
      if (then) setTimeout(then, 0)
    }
    focus = () => undefined
    dispose = () => undefined
    clear = () => undefined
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
const STRIP = 900
class Measured {
  constructor(private readonly told: ResizeObserverCallback) {}
  observe(target: Element) {
    queueMicrotask(() => this.told([{ target } as ResizeObserverEntry], this))
  }
  unobserve() {
    // Nothing is watched for long enough to need it.
  }
  disconnect() {
    // Said above.
  }
}
globalThis.ResizeObserver = Measured
Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
  configurable: true,
  get(this: HTMLElement) {
    return this.classList.contains('tabs') ? STRIP : 0
  },
})
Object.defineProperty(document, 'fonts', {
  configurable: true,
  value: { load: () => Promise.resolve([]) },
})
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    pause: () => undefined,
    play: () => undefined,
    finished: Promise.resolve(),
    currentTime: 0,
    startTime: 0,
    playState: 'finished',
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.getAnimations = () => []
Element.prototype.scrollIntoView = () => undefined
const { workspace } = await import('../../src/lib/workspace/src/api')
const { readSpec, writeSpec } = await import('../../src/lib/terminal/src/spec')
const { sessionOf } = await import('../../src/lib/terminal/src/sessions.svelte')
const { tabMenu } = await import('../../src/lib/tab-strip/src/menu')
const { renameTerminal } = await import('../../src/lib/terminal/src/rename')
const Tabs = (await import('../../src/lib/tab-strip/src/Tabs.svelte')).default
await import('../../src/lib/tab-strip/src/TabNameField.svelte')
await import('../../src/lib/terminal/src/TerminalMark.svelte')
await import('../../src/lib/tab-strip/src/ops')
await import('../../src/lib/features')
await tabKindLoaded('terminal')
let target: HTMLElement
let shown: ReturnType<typeof mount> | null = null
beforeEach(() => {
  front = null
  asked.length = 0
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: 'C:\\work' }])
  workspace.activeSpaceId = 's'
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  if (shown) void unmount(shown, { outro: false })
  shown = null
  workspace.tabs = []
  flushSync()
  target.remove()
})
function terminal() {
  const words = writeSpec({ shell: 'pwsh', folder: 'C:\\work', key: 'k', name: null })
  workspace.openUnsaved('terminal', words, 'PowerShell')
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no terminal')
  return tab
}
async function strip() {
  const tab = terminal()
  shown = mount(Tabs, { target, props: { paneId: workspace.panes.focusedId } })
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector<HTMLElement>('.tab')?.style.width).not.toBe('')
  })
  return tab
}
const pick = () => target.querySelector<HTMLElement>('.pick')
const label = () => target.querySelector('.label')?.textContent
const field = () => target.querySelector<HTMLInputElement>('input.field')
async function fieldUp(): Promise<HTMLInputElement> {
  await vi.waitFor(() => {
    flushSync()
    expect(field()).not.toBeNull()
  })
  const up = field()
  if (!up) throw new Error('no field')
  return up
}
function bytesOf(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text)
  const buffer = new ArrayBuffer(encoded.length)
  new Uint8Array(buffer).set(encoded)
  return buffer
}
function typeIn(input: HTMLInputElement, words: string, key = 'Enter') {
  input.value = words
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}
test('a double click names a terminal in the strip, and an empty name gives it back', async () => {
  const tab = await strip()
  expect(label()).toBe('PowerShell')
  pick()?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  const input = await fieldUp()
  expect(input.value).toBe('PowerShell')
  typeIn(input, 'api server')
  await vi.waitFor(() => expect(tab.shown).toBe('api server'))
  flushSync()
  expect(field()).toBeNull()
  expect(label()).toBe('api server')
  expect(readSpec(tab.doc)?.name).toBe('api server')
  pick()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))
  typeIn(await fieldUp(), '')
  await vi.waitFor(() => expect(tab.shown).toBe('PowerShell'))
  expect(readSpec(tab.doc)?.name).toBeNull()
})
test('Escape leaves the name as it was, and the menu offers the same field', async () => {
  const tab = await strip()
  const rename = tabMenu(tab, tab.paneId).find((row) => row !== null && 'label' in row && row.label === 'Rename') as
    { run: () => void } | undefined
  expect(rename).toBeDefined()
  rename?.run()
  typeIn(await fieldUp(), 'never', 'Escape')
  expect(field()).toBeNull()
  expect(tab.shown).toBe('PowerShell')
  expect(readSpec(tab.doc)?.name).toBeNull()
})
test('a name comes back with the tab', async () => {
  const tab = terminal()
  await renameTerminal(tab, 'builds')
  workspace.close(tab.id)
  expect(workspace.tabs).toHaveLength(0)
  await workspace.reopenClosed()
  const back = workspace.tabs.at(-1)
  expect(back?.shown).toBe('builds')
  expect(readSpec(back?.doc ?? '')?.name).toBe('builds')
})
test('the tab says what runs in it, the title its program set, and the shell again after', async () => {
  const tab = terminal()
  const place = document.createElement('div')
  document.body.append(place)
  await sessionOf(tab).attach(place, false)
  await vi.waitFor(() => expect(asked).toContain('pty_spawn'))
  await vi.waitFor(() => expect(tab.shown).toBe('PowerShell, work'))
  titling?.('C:\\Program Files\\PowerShell\\7\\pwsh.exe')
  flushSync()
  expect(tab.shown).toBe('PowerShell, work')
  front = 'claude'
  typing?.('claude\r')
  await vi.waitFor(() => expect(tab.shown).toBe('claude, work'))
  expect(tab.running?.program).toBe('claude')
  titling?.('⠐ Fix the parser')
  await vi.waitFor(() => expect(tab.shown).toBe('Fix the parser'))
  await renameTerminal(tab, 'mine')
  titling?.('✳ Fix the parser')
  await vi.waitFor(() => expect(tab.shown).toBe('mine'))
  await renameTerminal(tab, '')
  await vi.waitFor(() => expect(tab.shown).toBe('Fix the parser'))
  front = null
  channels.at(-1)?.onmessage?.(bytesOf('\x1b]133;A\x07PS C:\\work> '))
  await vi.waitFor(() => expect(tab.shown).toBe('PowerShell, work'))
  expect(tab.running?.program).toBeNull()
  expect(asked.filter((one) => one === 'pty_program').length).toBeLessThanOrEqual(2)
  place.remove()
})
