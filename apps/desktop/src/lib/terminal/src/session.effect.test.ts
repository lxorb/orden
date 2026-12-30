import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'

type Seen = { contentRect: { width: number; height: number } }[]
const watchers: ((seen: Seen) => void)[] = []
const none = () => undefined
window.matchMedia = () =>
  ({
    matches: false,
    addListener: none,
    removeListener: none,
    addEventListener: none,
    removeEventListener: none,
  }) as unknown as MediaQueryList
globalThis.ResizeObserver = class {
  observe = none
  unobserve = none
  disconnect = none
  constructor(heard: (seen: Seen) => void) {
    watchers.push(heard)
  }
} as unknown as typeof ResizeObserver
Object.defineProperty(document, 'fonts', { value: { load: () => Promise.resolve([]) } })
interface Output {
  onmessage: ((message: unknown) => void) | null
}
const asked = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[])
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    asked.push({ command, args })
    return Promise.resolve(null)
  },
}))
vi.mock('../../crate/src/api', () => ({
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null
  },
}))
const spawns = () => asked.filter((one) => one.command === 'pty_spawn').map((one) => one.args)
async function attached(session: ReturnType<typeof sessionOf>): Promise<Record<string, unknown>> {
  const before = spawns().length
  const place = document.createElement('div')
  document.body.append(place)
  await session.attach(place, false)
  await vi.waitFor(() => expect(spawns()).toHaveLength(before + 1))
  return spawns()[before] ?? {}
}
const typedInto = (id: unknown) =>
  asked
    .filter((one) => one.command === 'pty_write' && one.args.id === id)
    .map((one) => String(one.args.data))
    .join('')
const { FitAddon } = await import('@xterm/addon-fit')
const fits = vi.spyOn(FitAddon.prototype, 'fit').mockImplementation(() => undefined)
vi.spyOn(FitAddon.prototype, 'proposeDimensions').mockReturnValue({ cols: 80, rows: 24 })
const { workspace } = await import('../../workspace/src/api')
const { asks } = await import('../../ui-kit/src/api')
const { sessionOf } = await import('./sessions.svelte')
const { shells } = await import('./shells.svelte')
const frame = () => new Promise((done) => requestAnimationFrame(() => done(null)))
test('a terminal brought back fits in a later frame, and only when its size changed (#2290)', async () => {
  const tab = workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'k1' }), 'Build')
  const before = watchers.length
  const session = sessionOf(tab)
  const sized = watchers.slice(before).at(-1)
  if (!sized) throw new Error('the terminal watches no size')
  const place = document.createElement('div')
  document.body.append(place)
  await session.attach(place, false)
  sized([{ contentRect: { width: 800, height: 600 } }])
  await frame()
  const xterm = session.term
  fits.mockClear()
  session.detach()
  await session.attach(place, true)
  expect(fits).not.toHaveBeenCalled()
  sized([{ contentRect: { width: 0, height: 0 } }])
  sized([{ contentRect: { width: 800, height: 600 } }])
  session.show(false, false)
  session.show(true, true)
  await frame()
  expect(fits).not.toHaveBeenCalled()
  expect(session.term).toBe(xterm)
  sized([{ contentRect: { width: 900, height: 600 } }])
  await vi.waitFor(() => expect(fits).toHaveBeenCalledTimes(1))
})
test('while its box is dragged a terminal keeps its grid, and takes the new one once, with the answer of its program (lxorb/orden-issues#3431)', async () => {
  const tab = workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'k11' }), 'Drag')
  const before = watchers.length
  const session = sessionOf(tab)
  const sized = watchers.slice(before).at(-1)
  if (!sized) throw new Error('the terminal watches no size')
  const { term } = session
  const room = { cols: 80, rows: 24 }
  const rooms = vi.spyOn(FitAddon.prototype, 'proposeDimensions').mockImplementation(() => room)
  fits.mockImplementation(() => term.resize(room.cols, room.rows))
  const grids: number[] = []
  term.parser.registerCsiHandler({ final: 'J' }, () => {
    grids.push(term.cols)
    return false
  })
  sized([{ contentRect: { width: 800, height: 600 } }])
  const started = await attached(session)
  await vi.waitFor(() => expect(session.agentBlocked()).toBeNull())
  const sizes = () => asked.filter((one) => one.command === 'pty_resize' && one.args.id === started.id)
  const steps = async (to: number) => {
    asked.length = 0
    while (room.cols > to) {
      room.cols -= 1
      sized([{ contentRect: { width: room.cols * 10, height: 600 } }])
      await frame()
    }
    expect(sizes()).toEqual([])
  }
  await steps(70)
  expect(term.cols).toBe(80)
  await vi.waitFor(() => expect(sizes().map((one) => one.args.cols)).toEqual([70]))
  expect(term.cols).toBe(80)
  const says = (words: string) =>
    (started.output as Output).onmessage?.(Uint8Array.from(words, (one) => one.charCodeAt(0)).buffer)
  says('\x1b[2Janew')
  await vi.waitFor(() => expect(grids).toEqual([70]))
  await steps(60)
  await vi.waitFor(() => expect(sizes()).toHaveLength(1))
  expect(term.cols).toBe(70)
  await vi.waitFor(() => expect(term.cols).toBe(60))
  says('\x1b[?2026hhalf')
  await steps(50)
  await vi.waitFor(() => expect(sizes()).toHaveLength(1))
  says(' of an update')
  await new Promise((done) => term.write('', () => done(null)))
  expect(term.cols).toBe(60)
  says('\x1b[?2026l')
  await vi.waitFor(() => expect(term.cols).toBe(50))
  rooms.mockReturnValue({ cols: 80, rows: 24 })
  fits.mockImplementation(() => undefined)
})
test('a terminal comes in front of a field in use without its keyboard, and takes it once chosen', async () => {
  const tab = workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'k6' }), 'Late')
  const session = sessionOf(tab)
  await attached(session)
  const field = document.body.appendChild(document.createElement('input'))
  field.focus()
  session.show(true, true)
  expect(document.activeElement).toBe(field)
  asks()
  session.show(true, true)
  expect(session.host.contains(document.activeElement)).toBe(true)
  field.remove()
})
test('a terminal turned into its file explorer keeps its session, and one asked for in a folder starts there (#2274)', async () => {
  const words = JSON.stringify({ folder: '/notes/Lab', back: [], ahead: [] })
  const tab = workspace.openUnsaved(
    'terminal',
    JSON.stringify({ shell: 'bash', folder: '/notes/Lab', key: 'k2' }),
    'Lab',
  )
  const session = sessionOf(tab)
  workspace.turn(tab.id, { words, title: 'Lab' })
  flushSync()
  expect(workspace.tucked.map((one) => one.id)).toEqual([tab.id])
  expect(sessionOf(tab)).toBe(session)
  const there = workspace.openUnsaved('terminal', JSON.stringify({ folder: '/notes/Lab' }), 'Lab')
  const started = await attached(sessionOf(there))
  expect(started).toMatchObject({ shell: shells.chosen?.id ?? '', folder: '/notes/Lab' })
})
test('a screen shown again does not answer the questions in it to the shell, and keys typed after it reach the shell whole (#2274)', async () => {
  const tab = workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'k3' }), 'Held')
  const session = sessionOf(tab)
  const started = await attached(session)
  await vi.waitFor(() => expect(session.agentBlocked()).toBeNull())
  ;(started.output as Output).onmessage?.({ screen: 'PS C:\\> \x1b[6n\x1b[c', cols: 80, rows: 24 })
  expect(session.agentTyped('\x1b[A')).toBeNull()
  await new Promise((done) => session.term.write('', () => done(null)))
  session.term.input('$env:TURNMARK\r')
  await vi.waitFor(() => expect(typedInto(started.id)).toContain('TURNMARK'))
  expect(typedInto(started.id)).toBe('\x1b[A$env:TURNMARK\r')
})
test('a terminal put behind that does not hold the keyboard is left alone, and one that does lets it go (#2290)', async () => {
  const tab = workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'k4' }), 'Behind')
  const session = sessionOf(tab)
  const started = await attached(session)
  const place = session.host
  const blurs = vi.spyOn(session.term, 'blur')
  const away = document.createElement('input')
  document.body.append(away)
  away.focus()
  session.show(false, false)
  expect(blurs).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(away)
  session.show(true, false)
  const inside = place.querySelector<HTMLElement>('textarea') ?? place.appendChild(document.createElement('textarea'))
  inside.focus()
  session.show(false, false)
  expect(inside.classList.contains('xterm-helper-textarea')).toBe(true)
  for (const type of ['keydown', 'keypress'])
    inside.dispatchEvent(new KeyboardEvent(type, { key: 'a', charCode: 97, bubbles: true, cancelable: true }))
  inside.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))
  await new Promise((done) => requestAnimationFrame(done))
  await new Promise((done) => session.term.write('', () => done(null)))
  expect(typedInto(started.id)).toBe('')
  expect(place.contains(document.activeElement)).toBe(false)
  away.remove()
})
test('Ctrl+Enter presses the button of a terminal that lost its shell, and is the shell’s while it has one', async () => {
  const tab = workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'k5' }), 'Lost')
  const session = sessionOf(tab)
  const started = await attached(session)
  const retried = vi.spyOn(session, 'retry').mockImplementation(() => undefined)
  const inside = session.host.querySelector<HTMLElement>('.xterm-helper-textarea')
  const press = () => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })
    inside?.dispatchEvent(event)
  }
  press()
  expect(retried).not.toHaveBeenCalled()
  ;(started.output as Output).onmessage?.({ exit: 3 })
  press()
  expect(retried).toHaveBeenCalledTimes(1)
})
