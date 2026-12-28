import { dur } from '../../platform/src/api'
import { caught, drags } from '../../ui-kit/src/api'

const ENOUGH = 0.22
const LET_GO = 140
const SLOP = 10
const STIFF = 0.25
function scrollsSideways(target: EventTarget | null, node: HTMLElement, dx: number): boolean {
  for (let at = target instanceof Element ? target : null; at && at !== node;) {
    if (at instanceof HTMLElement && at.scrollWidth > at.clientWidth + 1) {
      const room = dx > 0 ? at.scrollWidth - at.clientWidth - at.scrollLeft : at.scrollLeft
      if (room > 1) return true
    }
    at = at.parentElement
  }
  return false
}
export interface Slides {
  can(step: 1 | -1): boolean
  go(step: 1 | -1): void
}
export function slides(node: HTMLElement, said: Slides) {
  let ways = said
  let offset = 0
  let came = 0
  let frame = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const place = (x: number, moving: boolean) => {
    node.style.transition = moving ? `translate ${dur(180)}ms var(--ease-out)` : 'none'
    node.style.translate = x ? `${x}px 0` : ''
  }
  const drawn = (x: number) => {
    const step = x < 0 ? 1 : -1
    return ways.can(step) ? x : x * STIFF
  }
  const take = () => {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    const { x } = caught(node, () => place(0, false))
    offset = ways.can(x < 0 ? 1 : -1) ? x : x / STIFF
    came = came && offset
    place(x, false)
  }
  const settle = () => {
    const width = node.clientWidth || 1
    const step: 1 | -1 = offset < 0 ? 1 : -1
    const far = (came - offset) * step > width * ENOUGH
    offset = 0
    if (!far || !ways.can(step)) {
      place(0, true)
      return
    }
    came = 0
    place(-step * width, true)
    timer = setTimeout(() => {
      ways.go(step)
      came = step * width
      place(came, false)
      frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => place(0, true))))
    }, dur(180))
  }
  const onWheel = (event: WheelEvent) => {
    const dx = event.deltaX
    if (!dx || Math.abs(dx) <= Math.abs(event.deltaY) || event.ctrlKey) return
    if (!offset && scrollsSideways(event.target, node, dx)) return
    event.preventDefault()
    if (!offset) take()
    offset -= dx
    place(drawn(offset), false)
    clearTimeout(timer)
    timer = setTimeout(settle, LET_GO)
  }
  const finger = drags(node, {
    slop: SLOP,
    along: 'x',
    takes: ({ pointerType }) => pointerType === 'touch',
    lift(down, _node, at) {
      if (scrollsSideways(at.target, node, down.clientX - at.clientX)) return null
      take()
      const from = offset - down.clientX
      return {
        move({ clientX }) {
          offset = from + clientX
          place(drawn(offset), false)
        },
        drop: settle,
        undone() {
          offset = 0
          place(0, true)
        },
      }
    },
  })
  node.addEventListener('wheel', onWheel, { passive: false })
  return {
    update(next: Slides) {
      ways = next
    },
    destroy() {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      finger.destroy()
      node.removeEventListener('wheel', onWheel)
    },
  }
}
