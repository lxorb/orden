import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { settle } from '../../../../test/effects/settle'

await import('./keyboard-home')
const { layer } = await import('../../ui-kit/src/api')
const { overlays } = await import('../../ui-kit/src/overlays')
const { POINTING, trap } = await import('./trap')
async function windowBlurred() {
  focused = false
  window.dispatchEvent(new FocusEvent('blur'))
  await settle()
}
async function windowFocused() {
  focused = true
  window.dispatchEvent(new FocusEvent('focus'))
  document.activeElement?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
  await settle()
}
let unport: () => void
let focused = true
function control(html: string): HTMLElement {
  const holder = document.createElement('div')
  holder.innerHTML = html
  document.body.append(holder)
  const one = holder.firstElementChild
  if (!(one instanceof HTMLElement)) throw new Error('no control')
  return one
}
beforeEach(() => {
  unport = providePort('shell.focus', { editor: () => false, shown: () => false })
  focused = true
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused)
})
afterEach(async () => {
  window.dispatchEvent(new Event('pointerdown'))
  await windowFocused()
  ;(document.activeElement as HTMLElement | null)?.blur()
  document.body.replaceChildren()
  document.documentElement.removeAttribute(POINTING)
  vi.restoreAllMocks()
  unport()
})
test('a window that is left and comes back leaves the keyboard where it was', async () => {
  const field = control('<input value="half typed">')
  field.focus()
  await windowBlurred()
  await windowFocused()
  expect(document.activeElement).toBe(field)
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
  ])('%s over a page gives the keyboard back to the page when it closes', async (_kind, layer) => {
    const page = control('<embed tabindex="-1">')
    page.focus()
    const opened = control(`<div class="${layer}"><input aria-label="Find"></div>`)
    opened.querySelector('input')?.focus()
    const off = overlays.show(
      () => undefined,
      () => [opened],
    )
    await settle()
    opened.remove()
    off()
    await vi.waitFor(() => expect(document.activeElement).toBe(page))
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
  test('hands it over under a sidebar that lies over the page and leaves the keyboard alone', async () => {
    onTestFinished(
      layer(
        'names',
        true,
        () => undefined,
        () => [],
        null,
        true,
      ),
    )
    const field = control('<input aria-label="Name">')
    field.focus()
    field.remove()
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
  test('given up with Escape goes to a page in the pane shown, and a press beside everything keeps it', async () => {
    unbind()
    const shown = vi.fn(() => true)
    unbind = providePort('shell.focus', { editor: () => false, shown })
    const field = control('<input aria-label="Address">')
    field.focus()
    field.blur()
    await vi.waitFor(() => expect(shown).toHaveBeenCalledExactlyOnceWith('page'))
    field.focus()
    window.dispatchEvent(new Event('pointerdown'))
    field.blur()
    await settle()
    expect(shown).toHaveBeenCalledOnce()
  })
  test('while another program had it gives it to the pane shown as the window comes back', async () => {
    await windowBlurred()
    await windowFocused()
    await vi.waitFor(() => expect(document.activeElement).toBe(pane))
  })
  const opens = (words: string) => {
    const layer = control(`<div><button>${words}</button></div>`)
    const held = trap(layer)
    return () => {
      layer.remove()
      held.destroy()
    }
  }
  test.each<[string, (row: Element) => void]>([
    ['under the keyboard', (row) => row.remove()],
    [
      'while the menu it was chosen in closes',
      (row) => {
        const shut = opens('Delete')
        row.remove()
        shut()
      },
    ],
    [
      'only once that menu has closed',
      (row) => {
        opens('Delete')()
        row.remove()
      },
    ],
    [
      'by the answer to a question its menu asked',
      (row) => {
        const shut = opens('Delete')
        const answered = opens('Delete it?')
        shut()
        row.remove()
        answered()
      },
    ],
  ])('a row gone %s leaves it in its list: the next row, the one before, then the list itself', (_, goes) => {
    const row = '<li><button class="chip row">Name</button><button class="chip">Take back</button></li>'
    const act = '<li><button class="chip">Send</button></li>'
    const list = control(`<ul data-rows=".row">${row.repeat(3)}${act}</ul>`)
    const names = [...list.querySelectorAll<HTMLElement>('.row')]
    list.querySelectorAll<HTMLElement>('.chip')[3]?.focus()
    for (const [gone, then] of [
      [1, names[2]],
      [2, names[0]],
      [0, list],
    ] as const) {
      goes(names[gone]!.parentElement!)
      key('a')
      expect(document.activeElement).toBe(then)
    }
    list.remove()
    key('a')
    expect(document.activeElement).toBe(pane)
  })
  test('a row gone from a list that names no rows leaves it to the list, a press on no control as well', () => {
    const list = control('<ul><li>One</li><li>Two</li></ul>')
    const [row] = list.children
    row?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    const shut = opens('Delete')
    row?.remove()
    shut()
    expect(document.activeElement).toBe(list)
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
