import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { NoteDoc, Tab } from '../../documents/src/api'
import { CanvasBar, CanvasStore, pens, tools } from './api'

const PANE = { left: 200, top: 100, width: 1000, height: 700 }
const NEAR = { top: [500, 6], bottom: [500, 694], left: [6, 350], right: [994, 350] } as const
describe('carrying the pen bar', () => {
  let host: HTMLElement
  let shown: ReturnType<typeof mount>
  const drawn = vi.fn()
  beforeEach(() => {
    host = document.createElement('div')
    host.addEventListener('pointerdown', drawn)
    host.addEventListener('pointermove', drawn)
    document.body.append(host)
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(host)
    host.getBoundingClientRect = () => new DOMRect(PANE.left, PANE.top, PANE.width, PANE.height)
    HTMLElement.prototype.setPointerCapture = () => undefined
    HTMLElement.prototype.hasPointerCapture = () => false
    pens.keep({ shut: false, dock: 'bottom' })
    tools.choose('draw')
    const board = { kind: 'canvas' as const, path: '/space/Board.canvas', name: 'Board.canvas', text: '', dirty: false }
    const store = new CanvasStore(new Tab(new NoteDoc(board, () => undefined), 'pane'))
    shown = mount(CanvasBar, { target: host.appendChild(document.createElement('div')), props: { store } })
    flushSync()
    part('.bar').getBoundingClientRect = () => new DOMRect(PANE.left + 300, PANE.top + 660, 400, 40)
    drawn.mockClear()
  })
  afterEach(() => {
    void unmount(shown)
    host.remove()
    vi.restoreAllMocks()
  })
  const part = (selector: string) => {
    const found = host.querySelector(selector)
    if (!found) throw new Error(`no ${selector}`)
    return found
  }
  function send(on: Element, type: string, [x, y]: readonly [number, number], more: PointerEventInit = {}) {
    on.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerId: 1,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: PANE.left + x,
        clientY: PANE.top + y,
        ...more,
      }),
    )
    flushSync()
  }
  const landing = () => host.querySelector('.landing')?.parentElement?.classList
  describe.each(['mouse', 'pen', 'touch'])('with a %s', (pointerType) => {
    test.each(['.grip', '.split'])('taken by its %s it lands on the edge shown, is kept, and draws nothing', (hold) => {
      for (const dock of ['top', 'bottom', 'left', 'right'] as const) {
        send(part(hold), 'pointerdown', [400, 400], { pointerType })
        expect(landing()).toBeUndefined()
        send(part('.grip'), 'pointermove', NEAR[dock], { pointerType })
        expect(landing()?.contains(dock)).toBe(true)
        send(part('.grip'), 'pointerup', NEAR[dock], { pointerType })
        expect(landing()).toBeUndefined()
        expect(pens.held.dock).toBe(dock)
        expect(JSON.parse(localStorage.getItem('orden:pens') ?? '{}')).toMatchObject({ dock })
      }
      expect(drawn).not.toHaveBeenCalled()
      expect(tools.which).toBe('draw')
    })
  })
  test('a tool on it is pressed, never carried', () => {
    send(part('button.pen'), 'pointerdown', [400, 690])
    send(part('button.pen'), 'pointermove', NEAR.top)
    expect(landing()).toBeUndefined()
    send(part('button.pen'), 'pointerup', NEAR.top)
    expect(pens.held.dock).toBe('bottom')
  })
  test('a carry the system takes away leaves it where it was', () => {
    send(part('.grip'), 'pointerdown', [400, 690])
    send(part('.grip'), 'pointermove', NEAR.top)
    send(part('.grip'), 'pointercancel', NEAR.top)
    expect(landing()).toBeUndefined()
    expect(pens.held.dock).toBe('bottom')
  })
  test('another finger does not move it', () => {
    send(part('.grip'), 'pointerdown', [400, 690])
    send(part('.grip'), 'pointermove', NEAR.top, { pointerId: 2 })
    expect(landing()).toBeUndefined()
  })
  test('a tap folds it by the grip and does nothing on an empty spot', () => {
    send(part('.split'), 'pointerdown', [400, 690])
    send(part('.split'), 'pointerup', [400, 690])
    send(part('.split'), 'click', [400, 690])
    expect(pens.held.shut).toBe(false)
    send(part('.grip'), 'pointerdown', [400, 690])
    send(part('.grip'), 'pointerup', [403, 690])
    send(part('.grip'), 'click', [403, 690])
    expect(pens.held.shut).toBe(true)
  })
  test('the click that ends a carry over the grip does not fold it', () => {
    send(part('.grip'), 'pointerdown', [400, 690])
    send(part('.grip'), 'pointermove', NEAR.top)
    send(part('.grip'), 'pointerup', NEAR.top)
    send(part('.grip'), 'click', NEAR.top)
    expect(pens.held).toMatchObject({ dock: 'top', shut: false })
  })
})
