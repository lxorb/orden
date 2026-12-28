import { afterEach, describe, expect, test, vi } from 'vitest'
import { overlays } from './overlays'

function sheet() {
  const it = { open: true, closed: 0 }
  const off = overlays.show(() => {
    it.open = false
    it.closed++
  })
  return { ...it, off, state: it }
}
function keystroke() {
  const press = {
    defaultPrevented: false,
    stopped: false,
    preventDefault: () => (press.defaultPrevented = true),
    stopImmediatePropagation: () => (press.stopped = true),
  }
  return press
}
describe('escape', () => {
  test('closes nothing when nothing is open, and leaves that press alone', () => {
    const press = keystroke()
    expect(overlays.escape(press)).toBe(false)
    expect(press.defaultPrevented).toBe(false)
    expect(press.stopped).toBe(false)
  })
  test('closes the one that is open, taking the keystroke with it', () => {
    const one = sheet()
    const press = keystroke()
    expect(overlays.escape(press)).toBe(true)
    expect(one.state.open).toBe(false)
    expect(press.defaultPrevented).toBe(true)
    expect(press.stopped).toBe(true)
    one.off()
  })
  test('closes the newest first, each once, leaving the one underneath standing', () => {
    const settings = sheet()
    const dropdown = sheet()
    expect(overlays.escape()).toBe(true)
    expect(dropdown.state.open).toBe(false)
    expect(settings.state.open).toBe(true)
    expect(overlays.escape()).toBe(true)
    expect(settings.state.open).toBe(false)
    expect(overlays.escape()).toBe(false)
    expect(dropdown.state.closed).toBe(1)
    expect(settings.state.closed).toBe(1)
    settings.off()
    dropdown.off()
  })
  test('an overlay that closes itself is no longer on the stack', () => {
    const one = sheet()
    one.off()
    expect(overlays.depth).toBe(0)
    expect(overlays.escape()).toBe(false)
    expect(one.state.closed).toBe(0)
  })
  test('one taken off from under another leaves the order it was in', () => {
    const settings = sheet()
    const dropdown = sheet()
    settings.off()
    expect(overlays.escape()).toBe(true)
    expect(dropdown.state.open).toBe(false)
    expect(overlays.depth).toBe(0)
    dropdown.off()
  })
})
describe('a press past a popup', () => {
  class Box {
    readonly inside: Box[] = []
    constructor(readonly parent: Box | null = null) {
      parent?.inside.push(this)
    }
    contains(other: unknown): boolean {
      for (let at = other; at instanceof Box; at = at.parent) if (at === this) return true
      return false
    }
  }
  vi.stubGlobal('Node', Box)
  function popup(opener = new Box()) {
    const box = new Box()
    const it = { open: true, box, opener }
    const off = overlays.show(
      () => (it.open = false),
      () => [box, opener],
    )
    return { it, off }
  }
  const press = (target: unknown) => ({ target: target as EventTarget })
  afterEach(() => {
    while (overlays.escape());
  })
  test('closes on a press anywhere else', () => {
    const { it } = popup()
    overlays.pressed(press(new Box()))
    expect(it.open).toBe(false)
    expect(overlays.depth).toBe(0)
  })
  test('stays open for a press inside it, and on the button that opened it', () => {
    const { it, off } = popup()
    overlays.pressed(press(new Box(it.box)))
    overlays.pressed(press(it.opener))
    expect(it.open).toBe(true)
    off()
  })
  test('is not closed by the press that opened it', () => {
    const opener = new Box()
    overlays.pressed(press(opener))
    const { it, off } = popup(opener)
    expect(it.open).toBe(true)
    off()
  })
  test('is closed by a press however long it waited to be read', () => {
    const { it } = popup()
    const queued = { target: new Box() as unknown as EventTarget, timeStamp: 0 }
    overlays.pressed(queued)
    expect(it.open).toBe(false)
  })
  test('a press in a submenu leaves both open, and one past both closes both', () => {
    const parent = popup()
    const child = popup(new Box(parent.it.box))
    overlays.pressed(press(new Box(child.it.box)))
    expect([parent.it.open, child.it.open]).toEqual([true, true])
    overlays.pressed(press(new Box(parent.it.box)))
    expect([parent.it.open, child.it.open]).toEqual([true, false])
    overlays.pressed(press(new Box()))
    expect(parent.it.open).toBe(false)
  })
  test('a sheet is closed by its own scrim, and keeps what is under it', () => {
    const under = popup()
    const off = overlays.show(() => undefined)
    overlays.pressed(press(new Box()))
    expect(under.it.open).toBe(true)
    expect(overlays.depth).toBe(2)
    off()
  })
  describe('and the click of the press that closed it', () => {
    const click = (target: unknown) => {
      const said = { target: target as EventTarget, spent: false }
      return {
        ...said,
        get spent() {
          return said.spent
        },
        preventDefault: () => (said.spent = true),
        stopImmediatePropagation: () => (said.spent = true),
      }
    }
    test('is spent on the button that opened it, so it does not open it again', () => {
      const { it } = popup()
      overlays.pressed(press(new Box()))
      const landed = click(it.opener)
      overlays.clicked(landed)
      expect(it.open).toBe(false)
      expect(landed.spent).toBe(true)
    })
    test('is left alone anywhere else, and so is the next press s click', () => {
      const { it } = popup()
      overlays.pressed(press(new Box()))
      const elsewhere = click(new Box())
      overlays.clicked(elsewhere)
      expect(elsewhere.spent).toBe(false)
      overlays.pressed(press(it.opener))
      const again = click(it.opener)
      overlays.clicked(again)
      expect(again.spent).toBe(false)
    })
    test('a press on the button itself closes nothing and spends nothing', () => {
      const { it, off } = popup()
      overlays.pressed(press(it.opener))
      const own = click(it.opener)
      overlays.clicked(own)
      expect(it.open).toBe(true)
      expect(own.spent).toBe(false)
      off()
    })
  })
  test('the window losing the focus closes every popup on top, and no sheet', () => {
    const offSheet = overlays.show(() => undefined)
    const one = popup()
    const two = popup(new Box(one.it.box))
    overlays.away()
    expect([one.it.open, two.it.open]).toEqual([false, false])
    expect(overlays.depth).toBe(1)
    offSheet()
  })
  test('the window losing the focus leaves a popup that keeps the focus, and what is under it', () => {
    const under = popup()
    let open = true
    const off = overlays.show(
      () => (open = false),
      () => [new Box()],
      null,
      true,
    )
    overlays.away()
    expect([under.it.open, open]).toEqual([true, true])
    overlays.pressed(press(new Box()))
    expect([under.it.open, open]).toEqual([false, false])
    off()
  })
})
test('a lock closes whatever is open, layers and cards, also past one that fails to close', () => {
  const closed: string[] = []
  overlays.card(() => closed.push('card'))
  overlays.show(() => closed.push('sheet'))
  overlays.show(() => {
    throw new Error('stuck')
  })
  overlays.show(() => closed.push('menu'))
  expect(() => overlays.clear()).toThrow('stuck')
  expect(closed).toEqual(['menu', 'sheet', 'card'])
  expect(overlays.depth).toBe(0)
})
test('what comes out under a resting pointer is on the stack, and is no layer that hides a web page', () => {
  const off = overlays.peek(() => undefined)
  expect([overlays.depth, overlays.layers]).toEqual([1, 0])
  off()
})
