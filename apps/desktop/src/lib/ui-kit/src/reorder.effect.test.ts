import { tick } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { Reorder } from './reorder'

const TALL = 40
const NAMES = ['A', 'B', 'C', 'D', 'E']
interface Made {
  order: string[]
  list: HTMLElement
  rows: () => HTMLElement[]
  done: () => void
}
function made(): Made {
  const order = [...NAMES]
  const list = document.createElement('ul')
  document.body.append(list)
  const reorder = new Reorder((id, to) => {
    const rest = order.filter((one) => one !== id)
    rest.splice(to, 0, id)
    order.splice(0, order.length, ...rest)
    drawn()
  })
  const gone: (() => void)[] = []
  const listed = reorder.list(list)
  function drawn() {
    const rows = order.map(
      (name) => list.querySelector<HTMLElement>(`[data-name="${name}"]`) ?? document.createElement('li'),
    )
    rows.forEach((row, at) => {
      if (!row.dataset.name) {
        row.dataset.name = order[at] ?? ''
        row.tabIndex = 0
        const action = reorder.row(row, row.dataset.name)
        gone.push(() => action.destroy())
      }
      row.getBoundingClientRect = () => new DOMRect(0, at * TALL, 200, TALL)
      list.append(row)
    })
  }
  drawn()
  return {
    order,
    list,
    rows: () => [...list.querySelectorAll<HTMLElement>('li')],
    done: () => {
      for (const one of gone) one()
      listed.destroy()
      list.remove()
    },
  }
}
function dragging(kind: string, y = 0): Event {
  const event = new Event(kind, { bubbles: true, cancelable: true })
  const kept: Record<string, string> = {}
  Object.defineProperties(event, {
    clientY: { value: y },
    dataTransfer: {
      value: {
        setData: (type: string, value: string) => (kept[type] = value),
        dropEffect: 'none',
        effectAllowed: 'all',
      },
    },
  })
  return event
}
const lineOf = (rows: readonly HTMLElement[]) => {
  const at = rows.findIndex((one) => one.dataset.drop)
  return at === -1 ? null : { at, side: rows[at]?.dataset.drop }
}
let open: Made | null = null
afterEach(() => {
  open?.done()
  open = null
  vi.useRealTimers()
})
describe('a list the person puts in their own order', () => {
  test('drops a row with the mouse exactly where its line is drawn, from every row to every place, past the last one too', () => {
    for (const from of NAMES.keys()) {
      for (let y = -10; y <= NAMES.length * TALL + 10; y += 5) {
        open = made()
        const rows = open.rows()
        const carried = rows[from]
        carried?.dispatchEvent(dragging('dragstart'))
        open.list.dispatchEvent(dragging('dragover', y))
        const line = lineOf(rows)
        const others = NAMES.filter((one) => one !== NAMES[from])
        const wanted =
          line === null
            ? [...NAMES]
            : line.side === 'after'
              ? [...others, NAMES[from]]
              : others.flatMap((one) => (one === rows[line.at]?.dataset.name ? [NAMES[from], one] : [one]))
        if (line !== null) expect(rows[line.at]).not.toBe(carried)
        open.list.dispatchEvent(dragging('drop', y))
        expect(open.order, `row ${String(from)} let go at ${String(y)}`).toEqual(wanted)
        expect(open.rows().some((one) => one.dataset.drop !== undefined || 'carried' in one.dataset)).toBe(false)
        open.done()
        open = null
      }
    }
  })
  test('a drag from somewhere else is not taken', () => {
    open = made()
    const over = dragging('dragover', 100)
    open.list.dispatchEvent(over)
    expect(over.defaultPrevented).toBe(false)
    open.list.dispatchEvent(dragging('drop', 100))
    expect(open.order).toEqual(NAMES)
  })
  test('Alt and an arrow move the focused row one place and keep the focus on it, and stop at either end', async () => {
    open = made()
    const press = async (key: string) => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, altKey: true, bubbles: true }))
      await tick()
    }
    open.rows()[0]?.focus()
    await press('ArrowUp')
    expect(open.order).toEqual(NAMES)
    await press('ArrowDown')
    await press('ArrowDown')
    expect(open.order).toEqual(['B', 'C', 'A', 'D', 'E'])
    expect((document.activeElement as HTMLElement | null)?.dataset.name).toBe('A')
    open.rows().at(-1)?.focus()
    await press('ArrowDown')
    await press('ArrowUp')
    expect(open.order).toEqual(['B', 'C', 'A', 'E', 'D'])
  })
  test('a finger held on a row lifts it, and where it lets go is where the line was', () => {
    vi.useFakeTimers()
    document.elementFromPoint = () => null
    open = made()
    const touch = (kind: string, y: number, on: EventTarget) => {
      const event = new Event(kind, { bubbles: true, cancelable: true })
      const touches = kind === 'touchend' ? [] : [{ clientX: 10, clientY: y }]
      Object.defineProperty(event, 'touches', { value: touches })
      on.dispatchEvent(event)
    }
    const row = open.rows()[0]
    if (!row) throw new Error('no row')
    touch('touchstart', 20, row)
    vi.advanceTimersByTime(300)
    touch('touchmove', 60, window)
    touch('touchmove', 125, window)
    const line = lineOf(open.rows())
    expect(line).toEqual({ at: 3, side: 'before' })
    expect('carried' in row.dataset).toBe(true)
    touch('touchend', 125, window)
    expect(open.order).toEqual(['B', 'C', 'A', 'D', 'E'])
    expect(document.querySelectorAll('.carried')).toHaveLength(0)
  })
  test('a finger that moves at once scrolls and lifts nothing', () => {
    vi.useFakeTimers()
    open = made()
    const row = open.rows()[0]
    if (!row) throw new Error('no row')
    const touchstart = new Event('touchstart', { bubbles: true })
    Object.defineProperty(touchstart, 'touches', { value: [{ clientX: 10, clientY: 20 }] })
    row.dispatchEvent(touchstart)
    const touchmove = new Event('touchmove', { bubbles: true })
    Object.defineProperty(touchmove, 'touches', { value: [{ clientX: 10, clientY: 80 }] })
    row.dispatchEvent(touchmove)
    vi.advanceTimersByTime(300)
    expect('carried' in row.dataset).toBe(false)
    expect(document.querySelectorAll('.carried')).toHaveLength(0)
  })
})
