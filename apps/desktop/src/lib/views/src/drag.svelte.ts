import type { Row, Value } from '@orden/bases'
import { carryThumb, isThumbCarrying } from '../../ui-kit/src/api'

export interface Point {
  x: number
  y: number
}
export interface Taken {
  property: string | undefined
  key: Value
  lane?: Value | undefined
}
export const takenBy = (property: string | undefined, from: Taken | undefined): Taken | null =>
  from?.property === property ? (from ?? null) : null
type Take = (row: Row, at: Point, place: HTMLElement, from: Taken | undefined) => void
const SLOP = 4
const HOLD = 350
const THUMB_SLOP = SLOP * 2
function keepThumb(event: TouchEvent) {
  if (isThumbCarrying() && event.cancelable) event.preventDefault()
}
const listening = new WeakMap<HTMLElement, number>()
export function holdsThumb(node: HTMLElement) {
  const list = node.parentElement ?? node
  const rows = listening.get(list) ?? 0
  if (rows === 0) list.addEventListener('touchmove', keepThumb, { passive: false })
  listening.set(list, rows + 1)
  node.style.setProperty('-webkit-touch-callout', 'none')
  return {
    destroy() {
      const left = (listening.get(list) ?? 1) - 1
      listening.set(list, left)
      if (left === 0) list.removeEventListener('touchmove', keepThumb)
    },
  }
}
type PullState = 'pressed' | 'lifted' | 'moved'
export interface Pull {
  id: number
  state: () => PullState
  cancel: () => void
}
let running: Pull | null = null
export function pull(
  down: PointerEvent,
  {
    slop = SLOP,
    hold = false,
    lift,
    move,
    end,
  }: {
    slop?: number
    hold?: boolean
    lift?: () => void
    move: (event: PointerEvent) => void
    end: (event: PointerEvent | null, was: PullState) => void
  },
): Pull | null {
  if (running?.id === down.pointerId) running.cancel()
  if (running) return null
  const thumb = hold && down.pointerType === 'touch'
  let state: PullState = 'pressed'
  const listening = new AbortController()
  const { signal } = listening
  const rise = () => {
    state = 'lifted'
    if (thumb) carryThumb(true)
    lift?.()
  }
  const held = thumb ? setTimeout(rise, HOLD) : undefined
  const finish = (event: PointerEvent | null, holding = false) => {
    if (signal.aborted) return
    listening.abort()
    running = null
    clearTimeout(held)
    if (state !== 'pressed') {
      if (thumb) carryThumb(false)
      const click = new AbortController()
      const over = () => setTimeout(() => click.abort(), 0)
      window.addEventListener('click', swallow, { capture: true, once: true, signal: click.signal })
      if (!holding) over()
      else
        for (const next of ['pointerup', 'pointercancel', 'pointerdown'])
          window.addEventListener(next, over, { capture: true, signal: click.signal })
    }
    end(event, state)
  }
  const own = (heard: (event: PointerEvent) => void) => (event: PointerEvent) => {
    if (event.pointerId === down.pointerId) heard(event)
  }
  const moved = own((event) => {
    const far = Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY)
    if (state === 'pressed') {
      if (thumb && far > THUMB_SLOP) finish(null)
      if (thumb || far < slop) return
      rise()
    }
    event.preventDefault()
    if (!thumb || far > THUMB_SLOP) state = 'moved'
    move(event)
  })
  const escaped = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    finish(null, true)
  }
  window.addEventListener('pointermove', moved, { passive: false, signal })
  window.addEventListener(
    'pointerup',
    own((event) => finish(event)),
    { signal },
  )
  window.addEventListener(
    'pointercancel',
    own(() => finish(null)),
    { signal },
  )
  window.addEventListener('keydown', escaped, { capture: true, signal })
  running = { id: down.pointerId, state: () => state, cancel: () => finish(null, true) }
  return running
}
function swallow(event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
}
class Dragging {
  row = $state.raw<Row | null>(null)
  label = $state('')
  x = $state(0)
  y = $state(0)
  over = $state.raw<HTMLElement | null>(null)
}
export const dragging = new Dragging()
const ghosts: symbol[] = []
let drawing = $state<symbol | null>(null)
export function ghostOwner(): { mine: () => boolean; release: () => void } {
  const me = Symbol('ghost')
  ghosts.push(me)
  drawing = ghosts[0] ?? null
  return {
    mine: () => drawing === me,
    release: () => {
      ghosts.splice(ghosts.indexOf(me), 1)
      drawing = ghosts[0] ?? null
    },
  }
}
const takers = new WeakMap<HTMLElement, Take>()
export function droppable(node: HTMLElement, take: Take) {
  takers.set(node, take)
  node.dataset.drop = ''
  return {
    update(next: Take) {
      takers.set(node, next)
    },
    destroy() {
      takers.delete(node)
    },
  }
}
function targetAt(at: Point): HTMLElement | null {
  const found = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-drop]')
  return found ?? null
}
function scrollerAt(at: Point): HTMLElement | null {
  for (let box = document.elementFromPoint(at.x, at.y); box; box = box.parentElement) {
    if (!(box instanceof HTMLElement)) continue
    const style = getComputedStyle(box)
    if (
      /(auto|scroll)/.test(style.overflowY + style.overflowX) &&
      box.scrollHeight + box.scrollWidth > box.clientHeight + box.clientWidth
    ) {
      return box
    }
  }
  return null
}
function nudge(at: Point) {
  const box = scrollerAt(at)
  if (!box) return
  const rect = box.getBoundingClientRect()
  const edge = 36
  const step = (distance: number) => Math.round(((edge - distance) / edge) * 14)
  if (at.y < rect.top + edge) box.scrollTop -= step(at.y - rect.top)
  else if (at.y > rect.bottom - edge) box.scrollTop += step(rect.bottom - at.y)
  if (at.x < rect.left + edge) box.scrollLeft -= step(at.x - rect.left)
  else if (at.x > rect.right - edge) box.scrollLeft += step(rect.right - at.x)
}
export interface Carry {
  row: Row
  label: string
  disabled?: boolean
  from?: Taken
}
export function draggable(node: HTMLElement, start: Carry) {
  let carry = start
  let pulling: Pull | null = null
  let frame = 0
  const thumb = holdsThumb(node)
  const aim = (at: Point) => {
    dragging.x = at.x
    dragging.y = at.y
  }
  const move = (event: PointerEvent) => {
    const at = { x: event.clientX, y: event.clientY }
    aim(at)
    const target = targetAt(at)
    if (target !== dragging.over) {
      dragging.over?.classList.remove('is-taking')
      target?.classList.add('is-taking')
      dragging.over = target
    }
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => nudge(at))
  }
  const down = (event: PointerEvent) => {
    if (carry.disabled || event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return
    const next = pull(event, {
      hold: true,
      move,
      lift() {
        aim({ x: event.clientX, y: event.clientY })
        dragging.row = carry.row
        dragging.label = carry.label
        node.classList.add('is-carried')
      },
      end(up, was) {
        pulling = null
        cancelAnimationFrame(frame)
        if (was === 'pressed') return
        const { over, row } = dragging
        node.classList.remove('is-carried')
        over?.classList.remove('is-taking')
        dragging.row = null
        dragging.over = null
        if (up && was === 'moved' && over && row)
          takers.get(over)?.(row, { x: up.clientX, y: up.clientY }, over, carry.from)
      },
    })
    if (next) pulling = next
  }
  const menu = (event: Event) => {
    if (pulling?.state() === 'lifted') pulling.cancel()
    if (pulling?.state() !== 'moved') return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  node.addEventListener('pointerdown', down)
  node.addEventListener('contextmenu', menu, true)
  return {
    update(next: Carry) {
      carry = next
    },
    destroy() {
      thumb.destroy()
      node.removeEventListener('pointerdown', down)
      node.removeEventListener('contextmenu', menu, true)
      pulling?.cancel()
    },
  }
}
export function placeAmong(items: readonly Element[], at: Point, across = false): number {
  for (let index = 0; index < items.length; index++) {
    const box = items[index]?.getBoundingClientRect()
    if (!box) continue
    const middle = across ? box.left + box.width / 2 : box.top + box.height / 2
    if ((across ? at.x : at.y) < middle) return index
  }
  return items.length
}
