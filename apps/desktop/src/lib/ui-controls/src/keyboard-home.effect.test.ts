import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { onceLoaded, pressLoaded, providePort } from '@orden/contracts'
import { pass, settle } from '../../../../test/effects/settle'

const crate = vi.hoisted(() => ({
  heard: new Map<string, (said: unknown) => void>(),
  later: Promise.resolve(false),
  said: [] as string[],
  told: [] as number[],
  turns: [] as number[],
}))
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  invoke: async (command: string, args?: { layers: number; said: number }) => {
    if (command === 'pressed_since') return crate.later
    if (command !== 'keyboard_wants' || !args) return undefined
    crate.told.push(args.layers)
    crate.turns.push(args.said)
    return undefined
  },
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    listen: (name: string, tell: (event: { payload: unknown }) => void) => {
      crate.heard.set(name, (said) => tell({ payload: said }))
      return Promise.resolve(() => undefined)
    },
  }),
}))
await import('./keyboard-home')
const { IN_A_PAGE, keyboardAgain } = await import('../../platform/src/api')
const { layer } = await import('../../ui-kit/src/api')
const { overlays } = await import('../../ui-kit/src/overlays')
const { POINTING, trap } = await import('./trap')
const pageWanted = () => document.documentElement.setAttribute(IN_A_PAGE, '')
async function told(name: string) {
  await vi.waitFor(() => expect(crate.heard.has(name)).toBe(true))
  crate.heard.get(name)?.({ tab: 'a', press: 1 })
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
  document.activeElement?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
  await settle()
}
const inApp = (has: boolean) => {
  if (has) crate.said.push('in app')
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
  crate.said.length = 0
  unport = providePort('shell.focus', { editor: () => false, shown: () => false, inApp })
  focused = true
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused)
})
afterEach(async () => {
  window.dispatchEvent(new Event('pointerdown'))
  await windowFocused()
  ;(document.activeElement as HTMLElement | null)?.blur()
  document.body.replaceChildren()
  document.documentElement.removeAttribute(IN_A_PAGE)
  document.documentElement.removeAttribute(POINTING)
  vi.restoreAllMocks()
  unport()
})
describe('a page having the keyboard', () => {
  test.each([
    ['a field', '<input value="find this">'],
    ['a button', '<button>Menu</button>'],
    ['anything focusable', '<div tabindex="-1">row</div>'],
    ['an editor', '<div contenteditable="true">a note</div>'],
  ])('leaves no caret or selection in %s that the app itself puts one in', async (_kind, html) => {
    pageWanted()
    focused = false
    const one = control(html)
    one.focus()
    getSelection()?.selectAllChildren(one)
    await settle()
    expect(document.activeElement).toBe(document.body)
    expect(getSelection()?.isCollapsed ?? true).toBe(true)
    expect(crate.said).toEqual([])
  })
  test('is not given back to the field one just left by a key that was on its way', () => {
    const field = control('<input aria-label="Address">')
    field.focus()
    pageWanted()
    field.blur()
    crate.said.length = 0
    key('Escape')
    expect(document.activeElement).toBe(document.body)
    expect(crate.said).toEqual([])
  })
  test('loses it to a field of a layer over the app once a key is typed there', () => {
    pageWanted()
    const field = control('<div class="orden-layer"><input aria-label="From"></div>').querySelector('input')
    field?.focus()
    expect(crate.said).toEqual([])
    key('a')
    expect(document.activeElement).toBe(field)
    expect(crate.said).toEqual(['in app'])
  })
  test('and pressed closes the popups open over it, as a press anywhere else would', async () => {
    const menu = control('<div role="menu"><button>Reload</button></div>')
    const closed = vi.fn()
    const off = overlays.show(closed, () => [menu])
    await told('orden://web-chosen')
    expect(closed).toHaveBeenCalledTimes(1)
    expect(overlays.depth).toBe(0)
    off()
  })
  test('and pressed before the key that opened a menu leaves that menu open', async () => {
    const menu = control('<div role="menu"><button>Reload</button></div>')
    const closed = vi.fn()
    const { hearHere } = await import('../../windows/src/api')
    await hearHere('orden://web-key', () => onTestFinished(overlays.show(closed, () => [menu])))
    let answer: () => void = () => undefined
    crate.later = new Promise((go) => (answer = () => go(false)))
    onTestFinished(() => {
      crate.later = Promise.resolve(false)
    })
    await told('orden://web-chosen')
    await told('orden://web-key')
    expect(overlays.depth).toBe(0)
    answer()
    await settle()
    expect(overlays.depth).toBe(1)
    expect(closed).not.toHaveBeenCalled()
  })
  test('and pressed with no word from Rust counts after half a second, and the next press still arrives', async () => {
    const { hearHere } = await import('../../windows/src/api')
    const keyed = vi.fn()
    await hearHere('orden://web-key', keyed)
    const closed = vi.fn()
    const open = () => overlays.show(closed, () => [])
    onTestFinished(() => {
      vi.useRealTimers()
      crate.later = Promise.resolve(false)
    })
    vi.useFakeTimers()
    crate.later = new Promise(() => undefined)
    open()
    const first = crate.heard.get('orden://web-chosen')
    first?.({ tab: 'a', press: 1 })
    crate.heard.get('orden://web-key')?.({})
    await pass(499)
    expect(closed).not.toHaveBeenCalled()
    expect(keyed).not.toHaveBeenCalled()
    await pass(1)
    expect(closed).toHaveBeenCalledTimes(1)
    expect(keyed).toHaveBeenCalledTimes(1)
    crate.later = Promise.resolve(false)
    open()
    first?.({ tab: 'a', press: 2 })
    await pass(0)
    expect(closed).toHaveBeenCalledTimes(2)
  })
  test('and pressed before the press that opened a menu leaves that menu open', async () => {
    const menu = control('<div role="menu"><button>Reload</button></div>')
    const closed = vi.fn()
    const off = overlays.show(closed, () => [menu])
    crate.later = Promise.resolve(true)
    onTestFinished(() => {
      crate.later = Promise.resolve(false)
    })
    await told('orden://web-chosen')
    expect(closed).not.toHaveBeenCalled()
    off()
  })
  test('lets what a key typed in it opens in the app have the keyboard, though the window is still to get it', async () => {
    pageWanted()
    focused = false
    await told('orden://keyboard-lent')
    const field = control('<input aria-label="Find">')
    field.focus()
    await settle()
    expect(document.activeElement).toBe(field)
    expect(crate.said).toEqual(['in app'])
  })
})
test('a field that lets go of the keyboard to nothing leaves it to the page in front', async () => {
  const given = vi.fn()
  onTestFinished(providePort('shell.focus', { editor: () => false, shown: () => false, inApp: given }))
  const field = control('<input aria-label="Address">')
  field.focus()
  expect(given.mock.calls).toEqual([[true]])
  field.blur()
  await vi.waitFor(() => expect(given.mock.calls).toEqual([[true], [false]]))
})
test('a window that is left and comes back writes nothing down about who has the keyboard', async () => {
  const field = control('<input value="half typed">')
  field.focus()
  crate.said.length = 0
  await windowBlurred()
  await windowFocused()
  expect(document.activeElement).toBe(field)
  expect(crate.said).toEqual([])
})
test('letting the button go says again who is to have the keyboard, which nothing takes while it is down', async () => {
  crate.told.length = 0
  document.body.dispatchEvent(new Event('pointerup', { bubbles: true }))
  await vi.waitFor(() => expect(crate.told).toEqual([0]))
})
test('a press that opens a layer never says that the page may have the keyboard', async () => {
  const button = control('<button>Site</button>')
  let off: () => void = () => undefined
  button.addEventListener('click', () => (off = layer('app', true, () => undefined)))
  crate.told.length = 0
  button.dispatchEvent(new Event('pointerup', { bubbles: true }))
  button.click()
  await vi.waitFor(() => expect(crate.told).toEqual([1, 1]))
  off()
})
test('a press on a field says so before the pane under it hears of the press', () => {
  const pane = control('<div><input aria-label="Address"></div>')
  const heard: string[][] = []
  pane.addEventListener('pointerdown', () => heard.push([...crate.said]), true)
  pane.querySelector('input')?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  expect(heard).toEqual([['in app']])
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
    pageWanted()
    const opened = control(`<div class="${layer}"><input aria-label="Find"></div>`)
    opened.querySelector('input')?.focus()
    const off = overlays.show(
      () => undefined,
      () => [opened],
    )
    await settle()
    expect(crate.said).not.toContain('in app')
    opened.remove()
    off()
    await vi.waitFor(() => expect(crate.told.at(-1)).toBe(0))
    await settle()
    expect(crate.said).not.toContain('in app')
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
describe('a layer that opens and closes', () => {
  test('says so to the crate, which is the one that keeps the keyboard from the pages', async () => {
    crate.told.length = 0
    const shut = [layer('app', true, () => undefined), layer('app', true, () => undefined)]
    await vi.waitFor(() => expect(crate.told).toEqual([1, 2]))
    for (const one of shut) one()
    await vi.waitFor(() => expect(crate.told.at(-1)).toBe(0))
  })
  test.each(['already here', 'still to come'])(
    'leaves the keyboard with the app while what a menu row opens takes the place of the menu, its code %s (lxorb/orden-issues#3335)',
    async (code) => {
      let come: (opened: string) => void = () => undefined
      const opens = onceLoaded(() => new Promise<string>((go) => (come = go)))
      const coming = opens()
      if (code === 'already here') {
        come('picker')
        await coming
      }
      const menu = layer('app', true, () => undefined)
      await settle()
      crate.told.length = 0
      menu()
      const picker = pressLoaded(opens).then(() => layer('app', true, () => undefined))
      await settle()
      come('picker')
      const shut = await picker
      await settle()
      expect(crate.told).toEqual([])
      shut()
      await vi.waitFor(() => expect(crate.told).toEqual([0]))
    },
  )
  test.each([
    ['a press in the page', () => window.dispatchEvent(new FocusEvent('blur'))],
    ['Escape', () => key('Escape')],
  ])('dismissed by %s is never counted again, so the page keeps the keyboard it has', async (_how, dismiss) => {
    layer(
      'app',
      true,
      () => undefined,
      () => [],
    )
    await settle()
    crate.told.length = 0
    dismiss()
    keyboardAgain()
    await settle()
    expect(crate.told).toEqual([0, 0])
  })
  test.each([
    ['pressed', () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
    ['left', () => window.dispatchEvent(new FocusEvent('blur'))],
  ])('that closed itself is gone at once when the window is %s before anything took its place', async (_how, act) => {
    const menu = layer('app', true, () => undefined)
    await settle()
    crate.told.length = 0
    menu()
    act()
    keyboardAgain()
    await settle()
    expect(crate.told).toEqual([0, 0])
  })
  test('is told at once each time, and numbered so that no older word undoes a newer one', async () => {
    crate.told.length = 0
    crate.turns.length = 0
    layer('app', true, () => undefined)()
    await vi.waitFor(() => expect(crate.told).toEqual([1, 0]))
    const [first = 0, second = 0] = crate.turns
    expect(second).toBeGreaterThan(first)
  })
  test('is no layer when it is a peek, or a popup a page draws itself', async () => {
    crate.told.length = 0
    const off = [
      overlays.peek('app', () => undefined),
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
    unbind = providePort('shell.focus', { editor: () => false, shown, inApp })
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
  test('is not a page handing it to the app, which keeps it for what the key opens, or until the next one typed', async () => {
    pageWanted()
    await windowFocused()
    expect(document.activeElement).toBe(document.body)
    key('F6')
    expect(document.activeElement).toBe(document.body)
    key('a')
    expect(document.activeElement).toBe(pane)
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
