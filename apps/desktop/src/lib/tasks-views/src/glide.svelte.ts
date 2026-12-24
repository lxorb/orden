import { cubicOut } from 'svelte/easing'
import { dur, slide } from '../../platform/src/api'

const GLIDE = 180
const EASE = 'cubic-bezier(0.215, 0.61, 0.355, 1)'
interface Point {
  x: number
  y: number
}
interface Place {
  seen: Point
  laid: Point
}
const going = new WeakMap<Element, Animation>()
export function shifted(one: HTMLElement): Point {
  const parts = /^matrix\((.+)\)$/.exec(getComputedStyle(one).transform)?.[1]?.split(',').map(Number) ?? []
  return { x: parts[4] ?? 0, y: parts[5] ?? 0 }
}
function placesIn(root: HTMLElement, pick: string): Map<HTMLElement, Place> {
  const placed = [...root.querySelectorAll<HTMLElement>(pick)].flatMap((one): [HTMLElement, Place][] => {
    const around = one.parentElement?.getBoundingClientRect()
    if (!around) return []
    const box = one.getBoundingClientRect()
    const by = shifted(one)
    const [x, y] = [box.left - around.left, box.top - around.top]
    return [[one, { seen: { x, y }, laid: { x: x - by.x, y: y - by.y } }]]
  })
  return new Map(placed)
}
const near = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5
export function glides(root: () => HTMLElement | null, picks: readonly string[], laid: () => string): void {
  let was: Map<HTMLElement, Place>[] = []
  $effect.pre(() => {
    const node = laid() ? root() : null
    was = node && dur(GLIDE) > 0 ? picks.map((pick) => placesIn(node, pick)) : []
  })
  $effect(() => {
    const node = laid() ? root() : null
    if (!node) return
    picks.forEach((pick, at) => {
      for (const [one, now] of placesIn(node, pick)) {
        const before = was[at]?.get(one)
        if (!before || near(before.laid, now.laid)) continue
        going.get(one)?.cancel()
        const from = `translate(${String(before.seen.x - now.laid.x)}px, ${String(before.seen.y - now.laid.y)}px)`
        going.set(
          one,
          one.animate([{ transform: from }, { transform: 'none' }], { duration: dur(GLIDE), easing: EASE }),
        )
      }
    })
  })
}
export function away(node: Element) {
  const going = slide(node, { duration: dur(200), easing: cubicOut })
  const css = going.css
  return css ? { ...going, css: (t: number, u: number) => `${css(t, u)}; opacity: ${String(t)}` } : going
}
