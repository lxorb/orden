import { tick } from 'svelte'
import { dur } from '../../platform/src/api'
import { heightOf, offsetOf, type Rows } from '../../windows/src/api'

const SETTLING = 180
export function anchorShift(
  was: readonly string[],
  now: ReadonlyMap<string, number>,
  first: number,
  last: number,
): number {
  const from = Math.max(0, first)
  const to = Math.min(was.length - 1, last)
  for (let index = from; index <= to; index++) {
    const id = was[index]
    const here = id === undefined ? undefined : now.get(id)
    if (here === undefined) continue
    const shift = here - index
    if (from === to) return shift
    const next = was[index + 1]
    const there = next === undefined ? undefined : now.get(next)
    if (index < to && (there === undefined || there - (index + 1) === shift)) return shift
  }
  return 0
}
export function inSight(index: number, rows: Rows): boolean {
  const at = offsetOf(index, rows)
  return rows.room > 0 && at >= rows.top && at + heightOf(index, rows) <= rows.top + rows.room
}
export const indexed = (ids: readonly string[]) => new Map(ids.map((id, index) => [id, index]))
export interface Settling {
  list: HTMLElement
  box: HTMLElement
  held: readonly string[] | null
  row: number
  top: number
  refresh: () => void
}
const rowsIn = (list: HTMLElement) =>
  [...list.querySelectorAll<HTMLElement>('li[data-id]')].map(
    (line) => [line.dataset.id ?? '', line.querySelector<HTMLElement>('.row') ?? line] as const,
  )
export function settle(was: readonly string[], now: readonly string[], at: Settling): void {
  const { list, box, held, row } = at
  if (!was.length || row <= 0) return
  const wasAt = indexed(was)
  const first = Math.floor(Math.max(0, at.top) / row)
  const last = Math.floor((Math.max(0, at.top) + box.clientHeight) / row)
  const shift = at.top > 0 && !held ? anchorShift(was, indexed(now), first, last) : 0
  const how = { duration: dur(SETTLING), easing: 'cubic-bezier(0.215, 0.61, 0.355, 1)' }
  const moving = how.duration > 0 && typeof list.animate === 'function'
  const listTop = list.getBoundingClientRect().top
  const placed = new Map(moving ? rowsIn(list).map(([id, one]) => [id, one.getBoundingClientRect().top]) : [])
  void tick().then(async () => {
    if (shift !== 0) {
      box.scrollTop += shift * row
      at.refresh()
      await tick()
    }
    if (!moving) return
    const room = box.clientHeight
    for (const [id, one] of rowsIn(list)) {
      if (held?.includes(one.dataset.path ?? '')) continue
      const index = wasAt.get(id)
      const before = placed.get(id) ?? (index === undefined ? undefined : listTop + index * row)
      if (before === undefined) {
        one.animate([{ opacity: 0 }, { opacity: 1 }], how)
        continue
      }
      const from = Math.max(-room, Math.min(room, before - one.getBoundingClientRect().top))
      if (Math.abs(from) < 0.5) continue
      if (typeof one.getAnimations === 'function') for (const running of one.getAnimations()) running.cancel()
      one.animate([{ transform: `translateY(${String(from)}px)` }, { transform: 'none' }], how)
    }
  })
}
