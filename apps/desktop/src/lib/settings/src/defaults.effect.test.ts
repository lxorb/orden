import { afterEach, describe, expect, test, vi } from 'vitest'
import '../../theme-ports'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => void held.set(key, value),
  removeItem: (key: string) => void held.delete(key),
  clear: () => held.clear(),
})
Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' })
vi.doMock('../../platform/src/tauri', async (actual) => ({
  ...(await actual<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  isMobile: false,
  platform: () => 'linux',
  invoke: () => new Promise(() => undefined),
}))
await import('../../web-tab/src/api')
const { declarations } = await import('./declarations')
const { defaultOf, resettable } = await import('./defaults')
const { menu } = await import('../../ui-kit/src/api')
type Field = Awaited<ReturnType<typeof declarations>>[number]
const fields = await declarations()
const named = (key: string) => {
  const found = fields.find((one) => one.key === key)
  if (!found) throw new Error(`no ${key}`)
  return found
}
function rowOf(field: Field) {
  const row = document.createElement('div')
  document.body.append(row)
  resettable(() => defaultOf(field))(row)
  return row
}
function rightClick(row: HTMLElement): MouseEvent {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 4, clientY: 4 })
  row.dispatchEvent(event)
  return event
}
afterEach(() => {
  menu.hide()
  document.body.replaceChildren()
})
describe('a setting without a default', () => {
  test('offers no reset', () => {
    const value: Field = {
      kind: 'value',
      label: 'Storage',
      get: () => 'Allowed',
      does: 'Try again',
      press: () => undefined,
    }
    const loose: Field = { kind: 'switch', key: 'x.loose', label: 'Loose', get: () => true, set: () => undefined }
    expect(defaultOf(value)).toBeNull()
    expect(defaultOf(loose)).toBeNull()
    expect(defaultOf(named('general.searchEngine'))).toBeNull()
  })
  test('opens no menu on a right-click', () => {
    const row = rowOf(named('general.searchEngine'))
    const event = rightClick(row)
    expect(event.defaultPrevented).toBe(false)
    expect(menu.open).toBe(false)
  })
})
describe('a setting with a default', () => {
  test('says the default in the words the row uses', () => {
    let on = false
    const lean: Field = {
      kind: 'switch',
      key: 'x.lean',
      label: 'Lean',
      initial: true,
      get: () => on,
      set: (now) => (on = now),
    }
    expect(defaultOf(lean)).toMatchObject({ said: 'On', held: false, locked: false })
    const size: Field = {
      kind: 'slider',
      key: 'x.size',
      label: 'Size',
      min: 1,
      max: 9,
      step: 1,
      unit: 'px',
      initial: 4,
      get: () => 4,
      set: () => undefined,
    }
    expect(defaultOf(size)).toMatchObject({ said: '4px', held: true })
    expect(defaultOf(named('export.orientation'))?.said).toBe('portrait')
    expect(defaultOf(named('shortcuts.format-italic'))?.said).not.toMatch(/^Mod/)
  })
  test('cannot go back to a choice the row has turned off', () => {
    const mode: Field = {
      kind: 'segmented',
      key: 'x.mode',
      label: 'Mode',
      options: [
        { value: 'system', label: 'System', disabled: true },
        { value: 'light', label: 'Light' },
      ],
      initial: 'system',
      get: () => 'light',
      set: () => undefined,
    }
    expect(defaultOf(mode)?.locked).toBe(true)
  })
  test('resets to it and keeps it', () => {
    const paper = named('export.paper')
    if (paper.kind !== 'select') throw new Error('paper is no select')
    paper.set('Letter')
    expect(defaultOf(paper)?.held).toBe(false)
    defaultOf(paper)?.reset()
    expect(paper.get()).toBe('A4')
    expect(JSON.parse(held.get('orden:page') ?? '{}')).toMatchObject({ paper: 'A4' })
    expect(defaultOf(paper)?.held).toBe(true)
  })
  test('offers the reset on a right-click, with an icon, and runs it', async () => {
    const margin = named('export.margin')
    if (margin.kind !== 'text') throw new Error('margin is no text')
    margin.set('1in')
    const row = rowOf(margin)
    const event = rightClick(row)
    expect(event.defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(menu.open).toBe(true))
    const [first] = menu.items
    if (!first) throw new Error('no row')
    expect(first).toMatchObject({ label: 'Reset to default (20mm)', disabled: false })
    expect(first.icon).toBeDefined()
    first.run()
    expect(margin.get()).toBe('20mm')
    expect(JSON.parse(held.get('orden:page') ?? '{}')).toMatchObject({ margin: '20mm' })
  })
  test('shows the reset turned off while the setting already has its default', async () => {
    const look = named('export.appearance')
    if (look.kind !== 'select') throw new Error('appearance is no select')
    look.set('light')
    rightClick(rowOf(look))
    await vi.waitFor(() => expect(menu.open).toBe(true))
    expect(menu.items[0]).toMatchObject({ disabled: true })
  })
  test('offers it on a long press as well', async () => {
    vi.useFakeTimers()
    try {
      const row = rowOf(named('export.paper'))
      const press = new Event('touchstart', { bubbles: true, cancelable: true })
      Object.assign(press, { touches: [{ clientX: 4, clientY: 4 }] })
      row.dispatchEvent(press)
      vi.advanceTimersByTime(600)
    } finally {
      vi.useRealTimers()
    }
    await vi.waitFor(() => expect(menu.open).toBe(true))
  })
})
