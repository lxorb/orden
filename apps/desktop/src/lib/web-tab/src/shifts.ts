import { boxOf, same } from './covers'
import type { Rect } from './placing'

export function marginAround(box: Rect, width: number, height: number): string {
  const top = Math.floor(box.y)
  const left = Math.floor(box.x)
  const right = Math.floor(width - (box.x + box.width))
  const bottom = Math.floor(height - (box.y + box.height))
  return `${String(-top)}px ${String(-right)}px ${String(-bottom)}px ${String(-left)}px`
}
const ANY_OF_IT = 1e-7
export function watchShifts(node: Element, shifted: () => void): () => void {
  if (typeof IntersectionObserver !== 'function') return () => undefined
  let observer: IntersectionObserver | null = null
  const unarm = () => {
    observer?.disconnect()
    observer = null
  }
  const arm = (seen = 1) => {
    unarm()
    const box = boxOf(node)
    if (box.width < 1 || box.height < 1) return
    const root = document.documentElement
    let first = true
    const heard = (entries: IntersectionObserverEntry[]) => {
      const ratio = entries[0]?.intersectionRatio ?? 1
      if (ratio !== seen) {
        shifted()
        arm(first && seen > 0 ? ratio : 1)
      } else if (seen > 0 && !same(box, boxOf(node))) {
        shifted()
        arm()
      } else first = false
    }
    observer = new IntersectionObserver(heard, {
      rootMargin: seen > 0 ? marginAround(box, root.clientWidth, root.clientHeight) : '0px',
      threshold: seen || ANY_OF_IT,
    })
    observer.observe(node)
  }
  const resized = () => {
    arm()
  }
  const sizing = typeof ResizeObserver === 'function' ? new ResizeObserver(resized) : null
  sizing?.observe(node)
  window.addEventListener('resize', resized)
  arm()
  return () => {
    unarm()
    sizing?.disconnect()
    window.removeEventListener('resize', resized)
  }
}
export function watchScale(changed: () => void): () => void {
  if (typeof matchMedia !== 'function') return () => undefined
  let query: MediaQueryList | null = null
  const heard = () => {
    changed()
    arm()
  }
  const arm = () => {
    query?.removeEventListener('change', heard)
    query = matchMedia(`(resolution: ${String(devicePixelRatio)}dppx)`)
    query.addEventListener('change', heard)
  }
  arm()
  return () => query?.removeEventListener('change', heard)
}
