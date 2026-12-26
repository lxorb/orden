import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { settle } from '../../../../test/effects/settle'

const crate = vi.hoisted(() => ({
  inPage: true,
  owed: false,
  hold: null as Promise<void> | null,
  heard: new Map<string, () => void>(),
  said: [] as string[],
  told: [] as { layers: number; here: boolean }[],
  slow: null as Promise<void> | null,
}))
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  invoke: async (command: string, args?: { layers: number; here: boolean }) => {
    if (command === 'keyboard_layers' && args) {
      crate.told.push(args)
      await crate.slow
      return undefined
    }
    crate.said.push(command)
    if (command === 'keyboard_back') return crate.owed
    if (command !== 'keyboard_went') return undefined
    if (crate.hold) await crate.hold
    return crate.inPage
  },
}))
vi.mock('../../windows/src/api', () => ({
  hearHere: (name: string, then: () => void) => {
    crate.heard.set(name, then)
    return Promise.resolve(() => undefined)
  },
}))
await import('./keyboard-home')
const { IN_A_PAGE, keyboardBack } = await import('../../platform/src/api')
const { layer } = await import('../../ui-kit/src/api')
const { overlays } = await import('../../ui-kit/src/overlays')
const IN_PAGE = 'orden://keyboard-in-page'
const { POINTING } = await import('./trap')
async function pageTookIt() {
  await vi.waitFor(() => expect(crate.heard.has(IN_PAGE)).toBe(true))
  crate.heard.get(IN_PAGE)?.()
  await settle()
}
async function windowBlurred() {
  focused = false
  window.dispatchEvent(new FocusEvent('blur'))
  await settle()
}
async function windowFocused() {
  focused = true
  window.dispatchEvent(new FocusEvent('focus'))
  await settle()
}
let blurs = 0
let focused = true
const counted = () => (blurs += 1)
function control(html: string): HTMLElement {
  const holder = document.createElement('div')
  holder.innerHTML = html
  document.body.append(holder)
  const one = holder.firstElementChild
  if (!(one instanceof HTMLElement)) throw new Error('no control')
  return one
}
beforeEach(() => {
  crate.said.length = 0
  crate.inPage = true
  crate.owed = false
  crate.hold = null
  blurs = 0
  focused = true
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused)
  window.addEventListener('blur', counted)
})
afterEach(async () => {
  window.removeEventListener('blur', counted)
  window.dispatchEvent(new Event('pointerdown'))
  await windowFocused()
  ;(document.activeElement as HTMLElement | null)?.blur()
  document.body.replaceChildren()
  document.documentElement.removeAttribute(IN_A_PAGE)
  document.documentElement.removeAttribute(POINTING)
  vi.restoreAllMocks()
})
describe('a site taking the keyboard', () => {
  test('lets go of the address field, its selection with it, on the crate s word alone', async () => {
    const field = control('<input value="https://github.com/users/lxorb/projects/2">')
    field.focus()
    ;(field as HTMLInputElement).select()
    const lost = vi.fn()
    field.addEventListener('blur', lost)
    await pageTookIt()
    expect(document.activeElement).toBe(document.body)
    expect(lost).toHaveBeenCalledTimes(1)
    expect(document.documentElement.hasAttribute(IN_A_PAGE)).toBe(true)
    expect(blurs).toBe(1)
  })
  test.each([
    ['a field', '<input value="find this">'],
    ['a box of text', '<textarea>words</textarea>'],
    ['a list', '<select><option>one</option></select>'],
    ['a button', '<button>Menu</button>'],
    ['anything focusable', '<div tabindex="-1">row</div>'],
    ['an editor', '<div contenteditable="true">a note</div>'],
  ])('lets go of %s, which knows nothing of pages', async (_kind, html) => {
    const one = control(html)
    one.focus()
    expect(document.activeElement).toBe(one)
    await pageTookIt()
    expect(document.activeElement).toBe(document.body)
  })
  test('takes down a selection inside what had the keyboard', async () => {
    const editor = control('<div contenteditable="true">a note being written</div>')
    editor.focus()
    getSelection()?.selectAllChildren(editor)
    expect(getSelection()?.isCollapsed).toBe(false)
    await pageTookIt()
    expect(getSelection()?.isCollapsed ?? true).toBe(true)
  })
  test('closes the popups open over the page, as a press anywhere else would', async () => {
    const menu = control('<div role="menu"><button>Reload</button></div>')
    const closed = vi.fn()
    const off = overlays.show(closed, () => [menu])
    menu.querySelector('button')?.focus()
    await pageTookIt()
    expect(closed).toHaveBeenCalledTimes(1)
    expect(overlays.depth).toBe(0)
    off()
  })
  test('on the engine s blur alone, as on a Mac, and never plays a second one', async () => {
    const field = control('<input value="https://example.com">')
    field.focus()
    await windowBlurred()
    expect(document.activeElement).toBe(document.body)
    await pageTookIt()
    expect(blurs).toBe(1)
  })
  test('plays the window s blur once each time the keyboard goes', async () => {
    await pageTookIt()
    await pageTookIt()
    expect(blurs).toBe(1)
    window.dispatchEvent(new Event('pointerdown'))
    await pageTookIt()
    expect(blurs).toBe(2)
  })
  test('is not given back to the field as the app s page gets the keyboard again', async () => {
    const field = control('<input value="https://example.com">')
    field.focus()
    ;(field as HTMLInputElement).select()
    await pageTookIt()
    await windowFocused()
    expect(document.activeElement).toBe(document.body)
  })
})
describe('the keyboard going anywhere else', () => {
  test('to another program leaves the field where it was, for the window coming back', async () => {
    crate.inPage = false
    const field = control('<input value="half typed">')
    field.focus()
    await windowBlurred()
    expect(document.activeElement).toBe(field)
    expect(document.documentElement.hasAttribute(IN_A_PAGE)).toBe(false)
  })
  test('a word that arrives after a person pressed here again is not acted on', async () => {
    let answer: () => void = () => undefined
    crate.hold = new Promise<void>((done) => {
      answer = done
    })
    const field = control('<input value="https://example.com">')
    field.focus()
    await vi.waitFor(() => expect(crate.heard.has(IN_PAGE)).toBe(true))
    crate.heard.get(IN_PAGE)?.()
    window.dispatchEvent(new Event('pointerdown'))
    field.focus()
    answer()
    await settle()
    expect(document.activeElement).toBe(field)
  })
})
describe('words typed while the keyboard is on something else', () => {
  test('never land in an editor that kept only its caret', () => {
    const editor = control('<div contenteditable="true">words</div>')
    const button = control('<button>Over</button>')
    getSelection()?.collapse(editor.firstChild, 2)
    button.focus()
    const typed = new InputEvent('beforeinput', {
      inputType: 'insertText',
      data: 'L',
      bubbles: true,
      cancelable: true,
    })
    editor.dispatchEvent(typed)
    expect(typed.defaultPrevented).toBe(true)
    expect(getSelection()?.rangeCount).toBe(0)
  })
  test.each([
    ['typed where the keyboard is', 'insertText', true],
    ['dropped on an editor without the keyboard', 'insertFromDrop', false],
  ])('go through when %s', (_, inputType, focusing) => {
    const editor = control('<div contenteditable="true">words</div>')
    const button = control('<button>Over</button>')
    if (focusing) editor.focus()
    else button.focus()
    const typed = new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true })
    editor.dispatchEvent(typed)
    expect(typed.defaultPrevented).toBe(false)
  })
  test.each([
    ['takes back the last edit of another field', '<input>', 'historyUndo', false],
    ['brings it back', '<textarea></textarea>', 'historyRedo', false],
    ['never takes words out of a note', '<div contenteditable="true">words</div>', 'historyUndo', true],
  ])('an undo or redo in one field %s', (_, last, inputType, stopped) => {
    control('<input>').focus()
    const undone = new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true })
    control(last).dispatchEvent(undone)
    expect(undone.defaultPrevented).toBe(stopped)
  })
})
function key(name: string, trusted = true): void {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true })
  if (!trusted) {
    document.dispatchEvent(event)
    return
  }
  const inner = Object.getOwnPropertySymbols(event)
    .map((symbol) => [symbol, Reflect.get(event, symbol) as unknown] as const)
    .find(([, one]) => one !== null && typeof one === 'object' && 'isTrusted' in one)
  if (!inner) throw new Error('no event inside')
  Reflect.set(inner[1] as object, 'isTrusted', true)
  const target = Reflect.get(document, inner[0]) as { _dispatch(event: unknown): boolean }
  target._dispatch(inner[1])
  expect(event.isTrusted).toBe(true)
}
describe('a focus ring', () => {
  const pointing = () => document.documentElement.hasAttribute(POINTING)
  test('is put away by a pointer press and back by a key that moves or types', () => {
    const button = control('<button>Chip</button>')
    expect(pointing()).toBe(false)
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(pointing()).toBe(true)
    for (const alone of ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph']) {
      key(alone)
      expect(pointing()).toBe(true)
    }
    key('Tab', false)
    expect(pointing()).toBe(true)
    key('Tab')
    expect(pointing()).toBe(false)
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    key('a')
    expect(pointing()).toBe(false)
  })
  test('stays away when Escape puts something away after a press', () => {
    const button = control('<button>Todo</button>')
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    key('Escape')
    expect(pointing()).toBe(true)
    key('ArrowDown')
    expect(pointing()).toBe(false)
  })
  test('comes back on a key even with a menu open', () => {
    const menu = control('<div role="menu"><button>Reload</button></div>')
    const off = overlays.show(
      () => undefined,
      () => [menu],
    )
    menu.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    key('ArrowDown')
    expect(pointing()).toBe(false)
    off()
  })
})
describe('a layer that takes the keyboard before it says it is open', () => {
  test.each([
    ['a palette', 'orden-screen'],
    ['a menu', 'orden-layer'],
    ['a bubble', 'orden-bubble'],
  ])('%s over a page leaves the keyboard the page s, and gives it back when it closes', async (_kind, layer) => {
    await pageTookIt()
    crate.said.length = 0
    const opened = control(`<div class="${layer}"><input aria-label="Find"></div>`)
    opened.querySelector('input')?.focus()
    const off = overlays.show(
      () => undefined,
      () => [opened],
    )
    await settle()
    expect(crate.said).not.toContain('keyboard_here')
    opened.remove()
    off()
    await vi.waitFor(() => expect(crate.said).toContain('keyboard_back'))
    expect(crate.said).not.toContain('keyboard_here')
  })
  test('over the app gives the keyboard back to where it was in the app', async () => {
    const field = control('<input aria-label="Title">')
    field.focus()
    const opened = control('<div class="orden-screen"><input aria-label="Find"></div>')
    opened.querySelector('input')?.focus()
    const off = overlays.show(
      () => undefined,
      () => [opened],
    )
    await settle()
    opened.remove()
    off()
    await vi.waitFor(() => expect(document.activeElement).toBe(field))
  })
})
test('a layer shut by a press past it leaves the keyboard s home where it was, for the window coming back', async () => {
  crate.inPage = false
  const field = control('<input aria-label="Title">')
  const opener = control('<button>Colour</button>')
  const page = control('<p>Words</p>')
  const opened = control('<div class="orden-layer"><button>Red</button></div>')
  field.focus()
  const off = overlays.show(
    () => {
      opened.remove()
      opener.focus()
    },
    () => [opened],
  )
  opened.querySelector('button')?.focus()
  page.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  expect(document.activeElement).toBe(opener)
  opener.blur()
  await windowBlurred()
  await windowFocused()
  await vi.waitFor(() => expect(document.activeElement).toBe(field))
  off()
})
describe('a layer that opens and closes', () => {
  const layers = () => crate.told.map((one) => one.layers)
  test('says so to the crate, which is the one that keeps the keyboard from the pages', async () => {
    focused = false
    crate.told.length = 0
    const shut = [layer(true, () => undefined), layer(true, () => undefined)]
    await vi.waitFor(() => expect(layers()).toEqual([1, 2]))
    expect(crate.told[0]).toEqual({ layers: 1, here: false })
    for (const one of shut) one()
    await vi.waitFor(() => expect(layers().at(-1)).toBe(0))
  })
  test('is told as it is now, however long an answer took', async () => {
    let answer: () => void = () => undefined
    crate.told.length = 0
    crate.slow = new Promise<void>((done) => (answer = done))
    const first = layer(true, () => undefined)
    first()
    const second = layer(true, () => undefined)
    second()
    await settle()
    expect(layers()).toEqual([1])
    crate.slow = null
    answer()
    await vi.waitFor(() => expect(layers()).toEqual([1, 0]))
  })
  test('is no layer when it is a peek, or a popup a page draws itself', async () => {
    crate.told.length = 0
    const off = [
      overlays.peek(() => undefined),
      overlays.show(
        () => undefined,
        () => [],
        null,
        true,
      ),
    ]
    await settle()
    for (const one of off) one()
    expect(crate.told).toEqual([])
  })
  test('keeps its field through a word that a page had the keyboard, which came too late', async () => {
    const opened = control('<div class="orden-screen"><input aria-label="Find"></div>')
    const field = opened.querySelector('input')
    field?.focus()
    const shut = layer(true, () => undefined)
    await pageTookIt()
    expect(document.activeElement).toBe(field)
    shut()
  })
})
describe('a page owed the keyboard', () => {
  test('is owed it no more after the first key typed in the app, and no later key says so again', () => {
    const typing = (keys: number) => Array.from({ length: keys }, () => key('a'))
    control('<input aria-label="Title">').focus()
    crate.said.length = 0
    typing(10)
    expect(crate.said).toEqual([])
    void keyboardBack('a1')
    typing(10)
    expect(crate.said).toEqual(['keyboard_back', 'keyboard_here'])
  })
  async function overAPageOutOfSight(): Promise<HTMLElement> {
    crate.owed = true
    const field = control('<input aria-label="Title">')
    field.focus()
    const opened = control('<div class="orden-screen"><input aria-label="Find"></div>')
    opened.querySelector('input')?.focus()
    const off = overlays.show(
      () => undefined,
      () => [opened],
    )
    await settle()
    opened.remove()
    off()
    await vi.waitFor(() => expect(crate.said).toContain('keyboard_back'))
    await settle()
    expect(document.activeElement).toBe(document.body)
    return field
  }
  test('and never shown leaves it to the next key, which goes where the keyboard was', async () => {
    const field = await overAPageOutOfSight()
    crate.said.length = 0
    key('a')
    expect(document.activeElement).toBe(field)
    expect(crate.said).toEqual(['keyboard_here'])
  })
  test('and shown first keeps it', async () => {
    await overAPageOutOfSight()
    await pageTookIt()
    key('a')
    expect(document.activeElement).toBe(document.body)
  })
  test('is given up by a press, after which a key stays where the press left it', async () => {
    await overAPageOutOfSight()
    window.dispatchEvent(new Event('pointerdown'))
    key('a')
    expect(document.activeElement).toBe(document.body)
  })
})
describe('what had the keyboard being taken away', () => {
  let pane: HTMLElement
  let unbind: () => void
  beforeEach(() => {
    pane = control('<div tabindex="0">the pane shown</div>')
    const shown = () => {
      pane.focus()
      return true
    }
    unbind = providePort('shell.focus', { editor: () => false, shown })
  })
  afterEach(() => unbind())
  test.each([
    ['removed', (one: HTMLElement) => one.remove()],
    ['put out of reach', (one: HTMLElement) => one.toggleAttribute('hidden', true)],
  ])('and %s hands it to the pane shown, at the next key at the latest', (_how, taking) => {
    const field = control('<input aria-label="Find">')
    field.focus()
    taking(field)
    field.blur()
    expect(document.activeElement).toBe(document.body)
    key('a')
    expect(document.activeElement).toBe(pane)
  })
  test('hands it over with no key at all where the engine says it went', async () => {
    const field = control('<input aria-label="Find">')
    field.focus()
    field.toggleAttribute('hidden', true)
    field.blur()
    await vi.waitFor(() => expect(document.activeElement).toBe(pane))
  })
  test('and still holding it out of reach hands it over at the next key', () => {
    const field = control('<div><input aria-label="Find"></div>').querySelector('input')
    field?.focus()
    field?.parentElement?.toggleAttribute('inert', true)
    expect(document.activeElement).toBe(field)
    const told = vi.fn()
    pane.addEventListener('orden-keyboard-home', told)
    key('a')
    expect(document.activeElement).toBe(pane)
    expect(told).toHaveBeenCalledOnce()
  })
  test('is not a page handing it to the app, which keeps it for what the key opens, or until the next one typed', async () => {
    control('<input aria-label="Find">').focus()
    await pageTookIt()
    await windowFocused()
    expect(document.activeElement).toBe(document.body)
    key('F6')
    expect(document.activeElement).toBe(document.body)
    key('a')
    expect(document.activeElement).toBe(pane)
  })
  test('is not a page handing it to a field, which is its home from the first key', async () => {
    const field = control('<input aria-label="Find">')
    await pageTookIt()
    focused = false
    field.focus()
    focused = true
    crate.said.length = 0
    key('a')
    expect(document.activeElement).toBe(field)
    expect(crate.said).toContain('keyboard_here')
  })
  test('while another program had it gives it to the pane shown as the window comes back', async () => {
    crate.inPage = false
    await windowBlurred()
    await windowFocused()
    await vi.waitFor(() => expect(document.activeElement).toBe(pane))
  })
  test('leaves it nowhere when a press put it there', async () => {
    const field = control('<input aria-label="Find">')
    field.focus()
    window.dispatchEvent(new Event('pointerdown'))
    field.blur()
    await settle()
    field.remove()
    key('a')
    expect(document.activeElement).toBe(document.body)
  })
})
