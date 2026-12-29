import type { Row, Value } from '@orden/bases'
import { drags, type Grip } from '../../ui-kit/src/api'
import { rowKey } from './list-items'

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
export const SLOP = 4
export const HOLD = 350
class Dragging {
  row = $state.raw<Row | null>(null)
  label = $state('')
  x = $state(0)
  y = $state(0)
  over = $state.raw<HTMLElement | null>(null)
}
export const dragging = new Dragging()
export function carriedIn(rows: readonly Row[]): number {
  const key = dragging.row && rowKey(dragging.row)
  return key === null ? -1 : rows.findIndex((one) => rowKey(one) === key)
}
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
  const grip = (carry: Carry): Grip | null =>
    carry.disabled
      ? null
      : {
          slop: SLOP,
          hold: HOLD,
          lift(down) {
            let frame = 0
            const aim = (at: PointerEvent) => {
              dragging.x = at.clientX
              dragging.y = at.clientY
            }
            const aimOver = (target: HTMLElement | null) => {
              if (target === dragging.over) return
              dragging.over?.classList.remove('is-taking')
              target?.classList.add('is-taking')
              dragging.over = target
            }
            const done = () => {
              cancelAnimationFrame(frame)
              node.classList.remove('is-carried')
              aimOver(null)
              dragging.row = null
            }
            aim(down)
            dragging.row = carry.row
            dragging.label = carry.label
            node.classList.add('is-carried')
            return {
              move(event) {
                aim(event)
                const at = { x: event.clientX, y: event.clientY }
                aimOver(targetAt(at))
                cancelAnimationFrame(frame)
                frame = requestAnimationFrame(() => nudge(at))
              },
              drop(event) {
                const { over } = dragging
                done()
                if (over) takers.get(over)?.(carry.row, { x: event.clientX, y: event.clientY }, over, carry.from)
              },
              undone: done,
            }
          },
        }
  const held = drags(node, grip(start))
  return { update: (next: Carry) => held.update(grip(next)), destroy: held.destroy }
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
