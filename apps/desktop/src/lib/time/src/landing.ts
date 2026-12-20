import { midnightOf } from '../../platform/src/api'

const edgesOf = (one: Element) => one.getBoundingClientRect()
function scrollerOf(list: HTMLElement): HTMLElement | null {
  for (let at = list.parentElement; at; at = at.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at
  }
  return null
}
function shiftOf(list: HTMLElement, scroller: HTMLElement, day: number, now: number): number | null {
  const blocks = [...list.querySelectorAll('[data-time-block]')]
  const running = day === midnightOf(now) ? blocks.find((one) => one.classList.contains('running')) : undefined
  const aim = running ?? blocks.at(-1)
  if (!aim) return null
  const top = edgesOf(scroller).top + scroller.clientTop
  const bottom = top + scroller.clientHeight
  return Math.min(edgesOf(list).bottom - bottom, edgesOf(aim).bottom - (top + bottom) / 2)
}
export function lander(): (list: HTMLElement, day: number, now: number) => () => void {
  let landed: number | null = null
  return (list, day, now) => {
    const scroller = scrollerOf(list)
    if (!scroller || landed === day) return () => undefined
    let set = scroller.scrollTop
    const stop = () => {
      watch.disconnect()
      scroller.removeEventListener('scroll', moved)
    }
    const done = () => {
      landed = day
      stop()
    }
    const moved = () => {
      if (Math.abs(scroller.scrollTop - set) > 1) done()
    }
    const attempt = () => {
      if (!list.clientHeight || !scroller.clientHeight) return
      const by = shiftOf(list, scroller, day, now)
      const want = Math.max(0, scroller.scrollTop + (by ?? 0))
      if (by) scroller.scrollTop = want
      set = scroller.scrollTop
      if (by === null || Math.abs(set - want) <= 1) done()
    }
    const watch = new ResizeObserver(attempt)
    scroller.addEventListener('scroll', moved, { passive: true })
    for (const one of [scroller, list, ...scroller.children]) watch.observe(one)
    attempt()
    return stop
  }
}
