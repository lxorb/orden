import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { type CanvasNode as Card, emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { emptyPages } from '@orden/markdown/pages'
import Canvas from '../../src/lib/canvas/src/Canvas.svelte'
import { pens } from '../../src/lib/canvas/src/pens.svelte'
import { CanvasStore } from '../../src/lib/canvas/src/store.svelte'
import { tools } from '../../src/lib/canvas/src/tools.svelte'
import { NoteDoc, Tab } from '../../src/lib/documents/src/api'
import Pages from '../../src/lib/pages/src/Pages.svelte'
import { elapse, pass, settle } from './settle'

const stored = vi.hoisted(() => ({ pictures: 0 }))
vi.mock('../../src/lib/workspace/src/api', () => ({
  storeImage: () => {
    stored.pictures += 1
    return Promise.resolve('/space/assets/shot.png')
  },
}))
Element.prototype.hasPointerCapture = () => false
Element.prototype.scrollTo = () => undefined
let host: HTMLElement
let store: CanvasStore
let close: () => void
let later = 0
const line = [0, 1, 2, 3, 4].map((step) => ({ x: 100 + step * 10, y: 100, pressure: 0.5, tiltX: 0, tiltY: 0, t: step }))
const text = (id: string, x: number, y: number, words: string): Card => ({
  id,
  type: 'text',
  x,
  y,
  width: 200,
  height: 100,
  text: words,
})
const plane = () => host.querySelector<HTMLElement>('.canvas, .pages')!
const drawn = () => store.canvas.ink.filter((one) => one.id !== 's')
const width = (at: number) => {
  const xs = drawn()[at]?.points.map((point) => point.x) ?? []
  return Math.max(...xs) - Math.min(...xs)
}
function open(kind: 'canvas' | 'pages') {
  later += 1000
  const ink = [{ id: 's', tool: 'pen' as const, color: '#000000', size: 4, points: line }]
  const blank = kind === 'canvas' ? emptyCanvas() : emptyPages('a4')
  const name = `Board.${kind}`
  const note = new NoteDoc(
    { kind, path: `/space/${name}`, name, text: writeCanvas({ ...blank, ink }), dirty: false },
    () => undefined,
  )
  const tab = new Tab(note, 'pane')
  host = document.body.appendChild(document.createElement('div'))
  const shown = mount(kind === 'canvas' ? Canvas : Pages, { target: host, props: { tab, focused: true } })
  close = () => void unmount(shown, { outro: false })
  flushSync()
  store = CanvasStore.drawing(note, [tab])!
}
function pointer(
  type: string,
  id: number,
  kind: string,
  x: number,
  y: number,
  buttons: number,
  on: EventTarget = plane(),
) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons })
  Object.defineProperties(event, {
    pointerType: { value: kind },
    pointerId: { value: id },
    timeStamp: { value: event.timeStamp + later },
    pressure: { value: buttons ? 0.5 : 0 },
    tiltX: { value: 0 },
    tiltY: { value: 0 },
  })
  on.dispatchEvent(event)
  flushSync()
}
function stroke(kind: string, id: number, y: number, lift: 'pointerup' | 'pointercancel' | null = 'pointerup') {
  pointer('pointerdown', id, kind, 100, y, 1)
  for (let x = 110; x <= 200; x += 10) pointer('pointermove', id, kind, x, y, 1)
  if (lift) pointer(lift, id, kind, 210, y, 0)
}
function key(type: string, one: string, ctrlKey = false) {
  plane().dispatchEvent(new KeyboardEvent(type, { key: one, ctrlKey, bubbles: true, cancelable: true }))
  flushSync()
}
beforeEach(() => {
  stored.pictures = 0
  for (const key of ['orden:pen-seen', 'orden:finger-draws']) {
    localStorage.removeItem(key)
    window.dispatchEvent(new StorageEvent('storage', { key }))
  }
  tools.choose('select')
  pens.keep({ area: true })
})
afterEach(() => {
  close()
  document.body.replaceChildren()
})
describe.each(['canvas', 'pages'] as const)('on a %s', (kind) => {
  beforeEach(() => open(kind))
  test('a stroke ends where the pen lifted, and one whose lift never comes or is cancelled is kept', () => {
    tools.choose('draw')
    stroke('pen', 1, 300)
    expect(width(0)).toBeCloseTo(110, 0)
    stroke('pen', 2, 340, null)
    stroke('pen', 3, 380, 'pointercancel')
    stroke('pen', 4, 420)
    expect(drawn()).toHaveLength(4)
    expect(width(3)).toBeCloseTo(110, 0)
  })
  test('a line the pen is drawing when its tab goes is kept', () => {
    tools.choose('draw')
    stroke('pen', 1, 300, null)
    close()
    close = () => undefined
    pointer('pointerup', 1, 'pen', 200, 300, 0, document.body)
    expect(drawn()).toHaveLength(1)
    expect(100 - width(0)).toBeLessThan(2)
  })
  test('a hand resting beside the pen neither moves the view nor breaks what the pen does', () => {
    store.camera = { x: 100, y: 200, scale: 1 }
    store.pickAll(['s'])
    flushSync()
    const before = store.camera
    pointer('pointerdown', 2, 'touch', 400, 400, 1)
    pointer('pointerdown', 3, 'touch', 440, 400, 1)
    pointer('pointermove', 3, 'touch', 480, 416, 1)
    expect(store.camera.scale).not.toBe(1)
    pointer('pointermove', 1, 'pen', 10, 10, 0)
    expect(store.camera).toEqual(before)
    expect(store.picked).toEqual(['s'])
    tools.choose('draw')
    pointer('pointerdown', 1, 'pen', 100, 200, 1)
    for (let x = 110; x <= 200; x += 10) {
      pointer('pointermove', 1, 'pen', x, 200, 1)
      pointer('pointermove', 3, 'touch', 480 + x, 416, 1)
    }
    pointer('pointerup', 3, 'touch', 600, 416, 0)
    pointer('pointerup', 1, 'pen', 200, 200, 0)
    expect(store.camera).toEqual(before)
    expect(drawn()).toHaveLength(1)
    expect(100 - width(0)).toBeLessThan(2)
  })
  test('what a finger rubbed out comes back when the system takes the touch for a palm', () => {
    tools.choose('draw')
    stroke('mouse', 1, 250)
    const before = JSON.stringify(drawn())
    tools.choose('erase')
    for (const lift of ['pointercancel', 'pointerup']) {
      pointer('pointerdown', 5, 'touch', 150, 240, 1)
      for (let y = 244; y <= 260; y += 4) pointer('pointermove', 5, 'touch', 150, y, 1)
      pointer(lift, 5, 'touch', 150, 260, 0)
      expect(JSON.stringify(drawn()) === before).toBe(lift === 'pointercancel')
    }
  })
  test('ink deleted by the key is picked no more, and an undo brings it back', () => {
    store.pickAll(['s'])
    flushSync()
    key('keydown', 'Delete')
    expect([store.canvas.ink, store.picked]).toEqual([[], []])
    store.undo()
    flushSync()
    expect(store.canvas.ink.map((one) => one.id)).toEqual(['s'])
    expect(store.picked).toEqual([])
  })
  test('a cut in the find field leaves the card it found on the plane', () => {
    store.edit((canvas) => ({ ...canvas, nodes: [...canvas.nodes, text('a', 0, 0, 'invoice')] }))
    flushSync()
    key('keydown', 'f', true)
    const field = host.querySelector<HTMLInputElement>('.find input')!
    field.value = 'invoice'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(host.querySelector('.find .tally')?.textContent).toBe('1 of 1')
    field.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true }))
    flushSync()
    expect(store.canvas.nodes.some((node) => node.id === 'a')).toBe(true)
  })
})
test('the marks of a card are there only while the pointer is over it, whichever of the two moved', async () => {
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  open('canvas')
  store.edit((canvas) => ({ ...canvas, nodes: [text('a', 0, 0, 'one'), text('b', 0, 400, 'two')] }))
  const looksAt = async (y: number) => {
    store.camera = { x: 0, y, scale: 1 }
    flushSync()
    await elapse(400)
  }
  await looksAt(0)
  const marks = () => [...host.querySelectorAll<HTMLElement>('.port')].map((one) => one.style.top)
  const [ofA, ofB] = [
    ['0px', '50px', '100px', '50px'],
    ['400px', '450px', '500px', '450px'],
  ]
  pointer('pointermove', 1, 'mouse', 100, 50, 0)
  expect(marks()).toEqual(ofA)
  await looksAt(400)
  expect(marks()).toEqual(ofB)
  await looksAt(200)
  expect(marks()).toEqual([])
  store.edit((canvas) => ({ ...canvas, nodes: [text('a', 0, 200, 'one')] }))
  flushSync()
  expect(marks()).toEqual(['200px', '250px', '300px', '250px'])
  pointer('pointerleave', 1, 'mouse', 100, 50, 0)
  expect(marks()).toEqual([])
})
describe('the words of a page', () => {
  const LETTER = 10
  const TALL = 12
  const FIELD = 'the kestrel hangs'
  const PRINTED = [
    { words: FIELD, x: 100, y: 100 },
    { words: 'above the', x: 100, y: 120 },
    { words: 'field as long as it', x: 100, y: 140 },
    { words: 'second column', x: 400, y: 107 },
  ]
  const middle = (row: number) => PRINTED[row]!.y + TALL / 2
  const turned = (line: HTMLElement, rotate: string, box: DOMRect, wide: number, tall: number) => {
    line.style.rotate = rotate
    line.getBoundingClientRect = () => box
    Object.defineProperties(line, {
      offsetWidth: { value: wide, configurable: true },
      offsetHeight: { value: tall, configurable: true },
    })
  }
  let lines: HTMLElement[]
  let placed: Map<Node, (from: number, to: number) => DOMRect>
  const lay = () => {
    open('pages')
    const layer = host.querySelector('.sheet')!.appendChild(document.createElement('div'))
    layer.className = 'words live'
    placed = new Map()
    lines = PRINTED.map(({ words, x, y }) => {
      const line = layer.appendChild(document.createElement('div'))
      turned(line, '', new DOMRect(x, y, words.length * LETTER, TALL), words.length * LETTER, TALL)
      let left = x
      for (const word of words.split(/(?<= )/)) {
        const span = line.appendChild(document.createElement('span'))
        span.dir = 'ltr'
        const start = left
        placed.set(
          span.appendChild(document.createTextNode(word)),
          (from, to) => new DOMRect(start + from * LETTER, y, (to - from) * LETTER, TALL),
        )
        left += word.length * LETTER
      }
      layer.append(document.createElement('br'))
      return line
    })
    Range.prototype.getBoundingClientRect = function () {
      return placed.get(this.startContainer)!(this.startOffset, this.endOffset)
    }
  }
  beforeEach(lay)
  afterEach(() => {
    Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
    getSelection()?.removeAllRanges()
  })
  const chosen = () => String(getSelection())
  const press = async (kind: string, row: number, x: number, how: MouseEventInit = {}) => {
    pointer('pointerdown', 1, kind, x, middle(row), 1, lines[row])
    if (kind === 'touch') await pass(500)
    const at = { bubbles: true, cancelable: true, clientX: x, clientY: middle(row), detail: 1, ...how }
    const event = new MouseEvent('mousedown', at)
    if (kind === 'mouse') lines[row]!.dispatchEvent(event)
    flushSync()
    return event.defaultPrevented
  }
  const lift = (kind: string, x: number, y: number) => pointer('pointerup', 1, kind, x, y, 0)
  const mouseup = () => {
    const event = new MouseEvent('mouseup', { bubbles: true, cancelable: true })
    plane().dispatchEvent(event)
    return event.defaultPrevented
  }
  describe.each(['mouse', 'pen', 'touch'])('chosen with a %s', (kind) => {
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())
    test.each([
      ['past the end of a line', 142, 0, 290, 'kestrel hangs'],
      ['before its start', 208, 0, 40, 'the kestrel'],
      ['past the end of a short line, over a longer one', 102, 1, 286, 'above the'],
    ])('up to the end when let go %s, with one move or none', async (_, down, row, up, words) => {
      for (const move of [null, down + 15]) {
        await press(kind, row, down)
        if (move) pointer('pointermove', 1, kind, move, middle(row), 1)
        lift(kind, up, middle(row))
        expect(chosen().trim()).toBe(words)
        getSelection()?.removeAllRanges()
      }
    })
    test('between two lines and in the margins the choice stays in its own column', async () => {
      await press(kind, 0, 142)
      const to = (x: number, y: number) => {
        pointer('pointermove', 1, kind, x, y, 1)
        return chosen().replaceAll('\n', '').trim()
      }
      expect(to(172, 113)).toBe(kind === 'touch' ? 'kestrel' : 'kes')
      expect(to(148, 118)).toBe('kestrel hangsabove')
      expect(to(20, 126)).toBe('kestrel hangs')
      expect(to(148, 900)).toBe('kestrel hangsabove thefield')
      expect(to(300, 146)).toBe('kestrel hangsabove thefield as long as it')
      lift(kind, 300, 146)
    })
  })
  test('words that run to the left or downwards are chosen along their own way', async () => {
    const alone = (at: number) => {
      const [first, ...rest] = [...lines[at]!.children]
      for (const one of rest) one.remove()
      return { span: first as HTMLElement, node: first!.firstChild! }
    }
    const left = alone(1)
    left.span.dir = 'rtl'
    placed.set(left.node, (from, to) => new DOMRect(190 - to * LETTER, 120, (to - from) * LETTER, TALL))
    await press('mouse', 1, 172)
    lift('mouse', 40, middle(1))
    expect(chosen()).toBe('ove ')
    const down = alone(2)
    turned(lines[2]!, '1.5708rad', new DOMRect(700, 300, TALL, 60), 60, TALL)
    placed.set(down.node, (from, to) => new DOMRect(700, 300 + from * LETTER, TALL, (to - from) * LETTER))
    pointer('pointerdown', 1, 'mouse', 706, 312, 1, lines[2])
    lines[2]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 706, clientY: 312, detail: 1 }))
    lift('mouse', 712, 900)
    expect(chosen()).toBe('ield ')
  })
  test('words aslant over the page are chosen only where they stand, and never by a drag along other words', async () => {
    const leaning = (words: string, on: number) => {
      const line = document.createElement('div')
      const node = line.appendChild(document.createElement('span')).appendChild(document.createTextNode(words))
      lines[0]!.before(line)
      turned(line, '-0.7854rad', new DOMRect(on - 100, on - 80, 480, 480), 600, 79)
      placed.set(node, (from) => new DOMRect(on - 90 + from * 90, on + 310 - from * 90, 80, 80))
      return line
    }
    leaning('NEVER', 70)
    const aslant = leaning('DRAFT', 0)
    for (const row of [0, 1, 2]) {
      const { words, x } = PRINTED[row]!
      await press('mouse', row, x + 1)
      pointer('pointermove', 1, 'mouse', x + 30, middle(row) + 10, 1)
      expect(chosen()).not.toMatch(/[A-Z]/)
      lift('mouse', 290, middle(row))
      expect(chosen()).toBe(words)
      getSelection()?.removeAllRanges()
    }
    pointer('pointerdown', 1, 'mouse', 40, 260, 1, aslant)
    aslant.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 40, clientY: 260, detail: 1 }))
    lift('mouse', 142, middle(0))
    expect(chosen()).toBe('RA')
  })
  test.each([
    ['a, (see) it', 0, 'a'],
    ['a, (see) it', 4, 'see'],
    ['a, (see) it', 2, ','],
    ['a, (see) it', 2.9, '('],
    ['field see it', 5.2, 'field'],
    ['field see it', 5.8, 'see'],
    ['中文 没有 空格', 0, '中文'],
  ])('two presses in %s at letter %d choose %s', async (words, at, word) => {
    const [line] = lines
    const spans = [words.slice(0, 5), words.slice(5)].map((part, second) => {
      const span = document.createElement('span')
      span.append(part)
      placed.set(
        span.firstChild!,
        (from, to) => new DOMRect(100 + (second * 5 + from) * LETTER, 100, (to - from) * LETTER, TALL),
      )
      return span
    })
    line!.replaceChildren(...spans)
    await press('mouse', 0, 100 + at * LETTER + 1, { detail: 2 })
    lift('mouse', 100 + at * LETTER + 1, middle(0))
    expect(chosen()).toBe(word)
  })
  test('a second press chooses the word and a third the line, and a drag goes on in the same steps', async () => {
    await press('mouse', 0, 155)
    lift('mouse', 155, middle(0))
    expect(chosen()).toBe('')
    await press('mouse', 0, 155, { detail: 2 })
    expect(chosen().trim()).toBe('kestrel')
    pointer('pointermove', 1, 'mouse', 115, middle(0), 1)
    lift('mouse', 115, middle(0))
    expect(chosen().trim()).toBe('the kestrel')
    expect(mouseup()).toBe(true)
    pointer('pointerdown', 1, 'mouse', 300, 300, 1)
    pointer('pointerup', 1, 'mouse', 300, 300, 0)
    expect(mouseup()).toBe(false)
    plane().blur()
    await press('mouse', 0, 155, { detail: 3 })
    expect(chosen()).toBe(FIELD)
    expect(document.activeElement).toBe(plane())
    pointer('pointermove', 1, 'mouse', 115, middle(1), 1)
    expect(chosen().replaceAll('\n', '')).toBe(`${FIELD}above the`)
    lift('mouse', 115, middle(1))
  })
  test('a page laid anew under a choice ends it, and the next press begins another', async () => {
    const broke = vi.fn()
    window.addEventListener('error', broke)
    onTestFinished(() => window.removeEventListener('error', broke))
    await press('mouse', 1, 102)
    lines[1]!.remove()
    pointer('pointermove', 1, 'mouse', 172, middle(0), 1)
    lift('mouse', 172, middle(0))
    expect([broke.mock.calls, chosen()]).toEqual([[], ''])
    await press('mouse', 0, 142)
    lift('mouse', 172, middle(0))
    expect(chosen()).toBe('kes')
  })
  test('a choice held at the lower edge goes on down the pages until it is let go', async () => {
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    for (const side of ['clientWidth', 'clientHeight'] as const) {
      const sized = vi.spyOn(Element.prototype, side, 'get').mockReturnValue(400)
      onTestFinished(() => sized.mockRestore())
    }
    close()
    lay()
    const down = async () => {
      const from = store.camera.y
      await pass(100)
      return store.camera.y - from
    }
    await press('mouse', 0, 142)
    pointer('pointermove', 1, 'mouse', 142, 300, 1)
    expect(await down()).toBe(0)
    pointer('pointermove', 1, 'mouse', 142, 398, 1)
    expect(await down()).toBeGreaterThan(20)
    lift('mouse', 142, 398)
    expect(await down()).toBe(0)
  })
  test('Shift goes on from where the choice began', async () => {
    await press('mouse', 0, 142)
    lift('mouse', 172, middle(0))
    expect(chosen()).toBe('kes')
    await press('mouse', 0, 218, { shiftKey: true })
    lift('mouse', 218, middle(0))
    expect(chosen()).toBe('kestrel ')
  })
  test('a press on chosen words leaves them to the browser, which drags them, and one beside lets go of them', async () => {
    for (const editing of [null, 'x']) {
      await press('mouse', 0, 142)
      lift('mouse', 218, middle(0))
      store.editing = editing
      expect(await press('mouse', 0, 155)).toBe(false)
      pointer('pointermove', 1, 'mouse', 300, 300, 1)
      expect(chosen()).toBe('kestrel ')
      pointer('pointercancel', 1, 'mouse', 300, 300, 0)
      expect(await press('mouse', 0, 252)).toBe(true)
      expect(chosen()).toBe('')
      lift('mouse', 290, middle(0))
      expect(chosen()).toBe('gs')
      pointer('pointerdown', 1, 'mouse', 300, 300, 1)
      expect(chosen()).toBe('')
      pointer('pointerup', 1, 'mouse', 300, 300, 0)
    }
  })
})
describe('on a canvas', () => {
  beforeEach(() => open('canvas'))
  const twice = () => {
    for (const detail of [1, 2]) {
      pointer('pointerdown', 5, 'touch', 300, 300, 1)
      pointer('pointerup', 5, 'touch', 300, 300, 0)
      plane().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }))
      flushSync()
    }
  }
  const doubleClick = () => {
    plane().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 300 }))
    flushSync()
  }
  test.each([
    ['select', false, true],
    ['select', true, false],
    ['hand', false, false],
    ['lasso', false, false],
  ] as const)('an empty canvas, %s in hand, read only %s, says two presses write: %s', (tool, readOnly, writes) => {
    for (const pressed of [doubleClick, twice]) {
      store.edit(() => emptyCanvas())
      store.editing = null
      tools.choose(tool)
      store.plane.readOnly = readOnly
      flushSync()
      const hint = host.querySelector<HTMLElement>('.hint')
      expect(hint !== null && !hint.inert).toBe(writes)
      pressed()
      expect(store.canvas.nodes.map((node) => node.type)).toEqual(writes ? ['text'] : [])
    }
  })
  test('two quick dots of a finger both stay, and two taps that draw nothing are an undo', () => {
    tools.choose('draw')
    twice()
    expect(drawn()).toHaveLength(2)
    tools.choose('select')
    twice()
    expect(drawn()).toHaveLength(1)
  })
  test('a slow pan keeps what is picked', () => {
    store.pickAll(['s'])
    flushSync()
    key('keydown', ' ')
    pointer('pointerdown', 1, 'mouse', 300, 300, 1)
    for (let x = 301; x <= 360; x++) pointer('pointermove', 1, 'mouse', x, 300, 1)
    pointer('pointerup', 1, 'mouse', 360, 300, 0)
    key('keyup', ' ')
    expect(store.picked).toEqual(['s'])
  })
  test('a held space pans until it is let go or the window loses the keyboard', () => {
    const dragged = () => {
      const was = store.camera.x
      pointer('pointerdown', 1, 'mouse', 300, 300, 1)
      for (let x = 320; x <= 500; x += 20) pointer('pointermove', 1, 'mouse', x, 300, 1)
      pointer('pointerup', 1, 'mouse', 500, 300, 0)
      return store.camera.x !== was
    }
    key('keydown', ' ')
    expect(dragged()).toBe(true)
    key('keyup', ' ')
    expect(dragged()).toBe(false)
    key('keydown', ' ')
    window.dispatchEvent(new FocusEvent('blur'))
    flushSync()
    expect(dragged()).toBe(false)
  })
  test('cells copied from a spreadsheet paste as words, and a picture alone as a picture', async () => {
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const pasted = async (said: Record<string, string>) => {
      const event = new Event('paste', { bubbles: true, cancelable: true })
      const files = [new File(['png'], 'image.png', { type: 'image/png' })]
      Object.defineProperty(event, 'clipboardData', {
        value: {
          types: [...Object.keys(said), 'Files'],
          files,
          items: [],
          getData: (type: string) => said[type] ?? '',
        },
      })
      plane().dispatchEvent(event)
      await settle()
      vi.advanceTimersByTime(2000)
    }
    await pasted({ 'text/plain': 'Name\tCount', 'text/html': '<table><tr><td>Name</td><td>Count</td></tr></table>' })
    expect([stored.pictures, store.canvas.nodes.map((node) => node.type)]).toEqual([0, ['text']])
    await pasted({ 'text/html': '<img src="x.png">' })
    expect(stored.pictures).toBe(1)
  })
})
