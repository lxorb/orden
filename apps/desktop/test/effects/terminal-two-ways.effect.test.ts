import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { idle } from './settle'

const typed: string[] = []
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  platform: () => 'windows',
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    if (command === 'pty_write') typed.push(String(args.data))
    if (command === 'pty_spawn') return Promise.resolve({ pid: 1 })
    if (command === 'pty_busy') return Promise.resolve(false)
    return Promise.resolve(null)
  },
}))
vi.mock('../../src/lib/crate/src/native', () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null
  },
  invoke: () => Promise.resolve(null),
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
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
const { FitAddon } = await import('@xterm/addon-fit')
vi.spyOn(FitAddon.prototype, 'proposeDimensions').mockReturnValue({ cols: 80, rows: 24 })
const { NoteDoc, Tab } = await import('../../src/lib/documents/src/api')
const { workspace } = await import('../../src/lib/workspace/src/api')
const { sessionOf } = await import('../../src/lib/terminal/src/sessions.svelte')
const { shells } = await import('../../src/lib/terminal/src/shells.svelte')
const { shortcuts } = await import('../../src/lib/shortcuts/src/api')
const KeyAsk = (await import('../../src/lib/terminal/src/KeyAsk.svelte')).default
const { flushSync, mount, unmount } = await import('svelte')
const { written } = await import('../../src/lib/parting/src/api')
await import('../../src/lib/web-tab/src/api')
type Opened = ReturnType<typeof sessionOf>
const heard: string[] = []
const hear = (event: KeyboardEvent) => {
  heard.push(`${event.ctrlKey ? 'Ctrl+' : ''}${event.key}`)
}
async function opened(key: string): Promise<Opened> {
  const words = JSON.stringify({ shell: 'pwsh', folder: null, key })
  const doc = new NoteDoc(
    { kind: 'terminal', path: null, name: 'PowerShell', text: words, dirty: false },
    () => undefined,
  )
  const tab = new Tab(doc, 'pane')
  workspace.tabs = [...workspace.tabs, tab]
  const place = document.createElement('div')
  document.body.append(place)
  const session = sessionOf(tab)
  await session.attach(place, false)
  await vi.waitFor(() => expect(session.term.textarea).toBeDefined())
  return session
}
function press(session: Opened, key: string, ctrlKey = true) {
  const space = key === ' '
  const letter = key.length === 1
  session.term.textarea?.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      code: space ? 'Space' : letter ? `Key${key.toUpperCase()}` : key,
      keyCode: space ? 32 : letter ? key.toUpperCase().charCodeAt(0) : 120,
      ctrlKey,
      bubbles: true,
      cancelable: true,
    }),
  )
  flushSync()
}
beforeEach(() => {
  typed.length = 0
  heard.length = 0
  shells.forgetWays()
  shells.setAsksFirst(true)
  window.addEventListener('keydown', hear)
})
afterEach(async () => {
  window.removeEventListener('keydown', hear)
  workspace.tabs = []
  flushSync()
  await written()
  document.body.innerHTML = ''
})
test('the first Ctrl+N asks once, and gives neither the shell nor the app the press meanwhile', async () => {
  const session = await opened('w1')
  press(session, 'n')
  expect(session.keyAsk).toMatchObject({ id: 'app.scratchpad', key: 'Ctrl+N', label: 'Scratchpad', initial: 'shell' })
  expect(session.keyAsk?.says).toBe('next command in history')
  await idle(20)
  expect(typed).toEqual([])
  expect(heard).toEqual([])
})
test('the shell, chosen, is given the character, and keeps it from then on', async () => {
  const session = await opened('w2')
  press(session, 'n')
  session.answer('shell')
  await vi.waitFor(() => expect(typed).toEqual(['\x0e']))
  expect(shells.ways['app.scratchpad']).toBe('shell')
  expect(heard).toEqual([])
  press(session, 'n')
  await vi.waitFor(() => expect(typed).toEqual(['\x0e', '\x0e']))
  expect(session.keyAsk).toBe(null)
})
test('the app, chosen, is the press played on the window, as the key it was', async () => {
  const session = await opened('w3')
  press(session, 't')
  session.answer('app')
  await vi.waitFor(() => expect(heard).toEqual(['Ctrl+t']))
  expect(typed).toEqual([])
  expect(shells.ways['app.new-kind']).toBe('app')
  press(session, 't')
  expect(heard).toEqual(['Ctrl+t', 'Ctrl+t'])
  expect(session.keyAsk).toBe(null)
})
test('put away, the question gives the press to nobody and keeps nothing', async () => {
  const session = await opened('w4')
  press(session, 'n')
  session.answer(null)
  await idle(20)
  expect(typed).toEqual([])
  expect(heard).toEqual([])
  expect(shells.ways['app.scratchpad']).toBeUndefined()
  press(session, 'n')
  expect(session.keyAsk?.id).toBe('app.scratchpad')
})
test('with Ask the first time off, the key goes where the list says at once', async () => {
  shells.setAsksFirst(false)
  const session = await opened('w5')
  press(session, 'n')
  expect(session.keyAsk).toBe(null)
  await vi.waitFor(() => expect(typed).toEqual(['\x0e']))
  press(session, 'f')
  expect(session.finding).toBe(true)
  expect(shells.ways['app.scratchpad']).toBeUndefined()
})
test('Ctrl+Space asks too, and the shell chosen is given NUL', async () => {
  const session = await opened('w6')
  press(session, ' ')
  expect(session.keyAsk?.key).toBe('Ctrl+Space')
  session.answer('shell')
  await vi.waitFor(() => expect(typed).toEqual(['\x00']))
  expect(shells.ways['space.switcher']).toBe('shell')
})
test('Ctrl+W asks too, and Ctrl+C never does', async () => {
  const session = await opened('w7')
  press(session, 'c')
  expect(session.keyAsk).toBe(null)
  press(session, 'w')
  expect(session.keyAsk?.key).toBe('Ctrl+W')
})
test('a command the reader put on a key is asked about by that key', async () => {
  shortcuts.set('app.random-note', 'Alt-t')
  try {
    const session = await opened('w8')
    session.term.textarea?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 't',
        code: 'KeyT',
        keyCode: 84,
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    )
    flushSync()
    expect(session.keyAsk).toMatchObject({ id: 'app.random-note', key: 'Alt+T', initial: 'shell' })
    session.answer('shell')
    await vi.waitFor(() => expect(typed).toEqual(['\x1bt']))
    expect(shells.ways['app.random-note']).toBe('shell')
  } finally {
    shortcuts.reset('app.random-note')
  }
})
test('the card in the terminal offers the first owner first, and Esc puts it away', () => {
  const answers: unknown[] = []
  const card = mount(KeyAsk, {
    target: document.body,
    props: {
      asking: {
        id: 'app.close',
        key: 'Ctrl+W',
        label: 'Close note',
        says: 'deletes the word behind',
        initial: 'shell',
        locked: false,
        rank: 0,
        pressed: { key: 'w', code: 'KeyW', ctrl: true, shift: false, alt: false, repeat: false, down: true },
      },
      onanswer: (way: unknown) => answers.push(way),
    },
  })
  flushSync()
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.ask button')]
  expect([...document.querySelectorAll('.ask > *')].map((one) => one.textContent)).toEqual([
    'Ctrl+W',
    'Terminal',
    'Orden',
  ])
  expect(buttons.map((one) => one.title)).toEqual(['deletes the word behind', 'Close note'])
  expect(document.activeElement).toBe(buttons[0])
  buttons[1]?.click()
  document.querySelector('.ask')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(answers).toEqual(['app', null])
  void unmount(card)
})
