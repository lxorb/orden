import { flushSync } from 'svelte'
import { expect, onTestFinished, test, vi } from 'vitest'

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
const rooms = vi.spyOn(FitAddon.prototype, 'proposeDimensions').mockReturnValue({ cols: 80, rows: 24 })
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
async function boxed(key: string) {
  const tab = workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key }), key)
  const before = watchers.length
  const session = sessionOf(tab)
  const sized = watchers.slice(before).at(-1)
  if (!sized) throw new Error('the terminal watches no size')
  const { term } = session
  const room = { cols: 80, rows: 24 }
  rooms.mockImplementation(() => ({ ...room }))
  fits.mockImplementation(() => term.resize(room.cols, room.rows))
  onTestFinished(() => {
    rooms.mockReturnValue({ cols: 80, rows: 24 })
    fits.mockImplementation(() => undefined)
  })
  const started = await attached(session)
  await vi.waitFor(() => expect(session.agentBlocked()).toBeNull())
  sized([{ contentRect: { width: 800, height: 600 } }])
  asked.length = 0
  return {
    term,
    sizes: () =>
      asked.filter((one) => one.command === 'pty_resize' && one.args.id === started.id).map((one) => one.args.cols),
    box: (cols: number) => {
      room.cols = cols || Number.NaN
      sized([{ contentRect: { width: cols * 10, height: cols && 600 } }])
    },
    says: (words: string) =>
      (started.output as Output).onmessage?.(Uint8Array.from(words, (one) => one.charCodeAt(0)).buffer),
  }
}
test('while its box is dragged a terminal keeps its grid, and takes the new one once, with the answer of its program (lxorb/orden-issues#3431)', async () => {
  const { term, sizes, box, says } = await boxed('k11')
  const grids: number[] = []
  term.parser.registerCsiHandler({ final: 'J' }, () => {
    grids.push(term.cols)
    return false
  })
  const steps = async (from: number, to: number) => {
    asked.length = 0
    for (let cols = from - 1; cols >= to; cols -= 1) {
      box(cols)
      await frame()
    }
    expect(sizes()).toEqual([])
  }
  await steps(80, 70)
  expect(term.cols).toBe(80)
  await vi.waitFor(() => expect(sizes()).toEqual([70]))
  expect(term.cols).toBe(80)
  says('\x1b[2Janew')
  await vi.waitFor(() => expect(grids).toEqual([70]))
  await steps(70, 60)
  await vi.waitFor(() => expect(sizes()).toEqual([60]))
  expect(term.cols).toBe(70)
  await vi.waitFor(() => expect(term.cols).toBe(60), { timeout: 5000 })
})
const OPEN = '\x1b[?2026h'
const SHUT = '\x1b[?2026l'
async function pictured(key: string) {
  const at = await boxed(key)
  const { term, says } = at
  const drawn = (part: string) => term.element?.querySelector(`.xterm-${part}`)
  const seen = () => drawn('rows')?.textContent.trim()
  says('\x1b[H\x1b[2Jbefore')
  await vi.waitFor(() => expect(seen()).toBe('before'))
  return { ...at, seen, marked: () => drawn('selection')?.childElementCount }
}
test('while a change of a program is open the terminal shows the picture from before it, whatever else happens to it (lxorb/orden-issues#3438)', async () => {
  const { term, says, seen, marked } = await pictured('k14')
  const held = async (act: () => void) => {
    act()
    for (let at = 0; at < 2; at += 1) await frame()
    expect([seen(), marked()]).toEqual(['before', 0])
  }
  await held(() => says(`${OPEN}\x1b[?1049h\x1b[?1049l${'half\r\n'.repeat(60)}`))
  await held(() => term.focus())
  await held(() => term.blur())
  await held(() => term.scrollLines(-5))
  await held(() => term.select(0, term.buffer.active.viewportY, 4))
  await held(() => term.resize(70, 24))
  says(`\x1b[H\x1b[2J\x1b[3Jafter${SHUT}`)
  await vi.waitFor(() => expect(seen()).toBe('after'))
  expect(marked()).toBeGreaterThan(0)
})
test('one size at a time is under way, and its whole answer replaces the old picture at once (lxorb/orden-issues#3438)', async () => {
  const { term, sizes, box, says } = await boxed('k17')
  const rows = () => [...(term.element?.querySelectorAll('.xterm-rows > div') ?? [])]
  const drawn = () => rows().map((row) => row.textContent.trim())
  const old = 'a line of the old size '.repeat(3).trim()
  says(`\x1b[H\x1b[2J${old}`)
  await vi.waitFor(() => expect(drawn()[0]).toBe(old))
  const pictures: string[] = []
  const watch = new MutationObserver(() => pictures.push(drawn().join(' ').trim()))
  const screen = term.element?.querySelector('.xterm-rows')
  if (!screen) throw new Error('the terminal draws no rows')
  watch.observe(screen, { childList: true, subtree: true, characterData: true })
  onTestFinished(() => watch.disconnect())
  box(40)
  await vi.waitFor(() => expect(sizes()).toEqual([40]))
  box(30)
  says('the end of an answer before')
  says('\x1b[H\x1b[2Jhalf')
  await vi.waitFor(() => expect(term.cols).toBe(40))
  expect(sizes()).toEqual([40])
  says('\x1b[H\x1b[2Jnew')
  await vi.waitFor(() => expect(drawn()[0]).toBe('new'))
  expect(pictures.filter((one) => one !== old && one !== 'new')).toEqual([])
  await vi.waitFor(() => expect(sizes()).toEqual([40, 30]))
  expect(term.cols).toBe(40)
  says('\x1b[H\x1b[2Jlast')
  await vi.waitFor(() => expect([term.cols, drawn()[0]]).toEqual([30, 'last']))
})
test('a program whose changes follow each other without a pause is drawn after each frame (lxorb/orden-issues#3438)', async () => {
  const { says, seen } = await pictured('k15')
  says(OPEN)
  for (const word of ['one', 'two', 'three']) {
    await frame()
    await frame()
    says(`\x1b[H\x1b[2J${word}${SHUT}${OPEN}half`)
    await vi.waitFor(() => expect(seen()).toBe(word), { interval: 1 })
  }
})
test('a change a program forgets to close is shown all the same, and what follows it too (lxorb/orden-issues#3438)', async () => {
  const { says, seen } = await pictured('k16')
  says(`${OPEN}\x1b[H\x1b[2Jforgotten`)
  await vi.waitFor(() => expect(seen()).toBe('forgotten'))
  says(' and more')
  await vi.waitFor(() => expect(seen()).toBe('forgotten and more'))
})
test('a box back at its old size before the program answered leaves one size to the grid and the program (lxorb/orden-issues#3431)', async () => {
  const { term, sizes, box, says } = await boxed('k12')
  box(70)
  await vi.waitFor(() => expect(sizes()).toEqual([70]))
  box(80)
  says('one')
  await vi.waitFor(() => expect(sizes()).toEqual([70, 80]))
  says('two')
  await vi.waitFor(() => expect([sizes(), term.cols]).toEqual([[70, 80], 80]))
})
test('a box hidden before the program answered, and shown at its old size, leaves them one size too (lxorb/orden-issues#3431)', async () => {
  const { term, sizes, box, says } = await boxed('k13')
  box(70)
  await vi.waitFor(() => expect(sizes()).toEqual([70]))
  box(0)
  says('one')
  await vi.waitFor(() => expect(term.cols).toBe(70))
  box(80)
  await vi.waitFor(() => expect(sizes()).toEqual([70, 80]))
  expect(term.cols).toBe(80)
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
