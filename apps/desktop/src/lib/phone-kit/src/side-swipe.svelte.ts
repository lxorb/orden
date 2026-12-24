import { dur } from '../../platform/src/api'
import { claims, goesBack, PUSH_MS, settleMs } from './push'

type Way = 1 | -1
interface Pulled<To> {
  across: number
  beside: To | null
}
interface Moved<To> extends Pulled<To> {
  settles?: { to: To | null; ms: number | null }
}
export class SideSwipe<To> {
  at = $state.raw<Moved<To> | null>(null)
  private finger: { startX: number; startY: number; lastX: number; lastAt: number; speed: number } | null = null
  constructor(
    private readonly page: () => { wide: number; side: Way },
    private readonly pull: (across: number, begun: boolean) => Pulled<To> | null,
    private readonly landed: (to: To) => void,
  ) {
    $effect(() => {
      const ms = this.at?.settles?.ms ?? null
      if (ms === null) return
      const settled = setTimeout(() => this.land(), ms)
      return () => clearTimeout(settled)
    })
  }
  stop() {
    this.finger = null
    this.at = null
  }
  land() {
    const to = this.at?.settles?.to ?? null
    this.stop()
    if (to !== null) this.landed(to)
  }
  slide(beside: To, way: Way) {
    this.finger = null
    const from: Moved<To> = { across: 0, beside, settles: { to: beside, ms: null } }
    this.at = from
    requestAnimationFrame(() => {
      if (this.at === from) this.settle(from, way, true, PUSH_MS)
    })
  }
  readonly follows = (node: HTMLElement, takes: (node: HTMLElement, from: Element, touch: Touch) => boolean) => {
    const start = (event: TouchEvent) => {
      const { target, timeStamp } = event
      const touch = event.touches[0]
      if (event.touches.length !== 1 || !touch || !(target instanceof Element) || !takes(node, target, touch)) return
      this.stop()
      this.finger = {
        startX: touch.clientX,
        startY: touch.clientY,
        lastX: touch.clientX,
        lastAt: timeStamp,
        speed: 0,
      }
      target.addEventListener('touchend', this.end)
      target.addEventListener('touchcancel', this.end)
    }
    node.addEventListener('touchstart', start, { passive: true })
    node.addEventListener('touchmove', this.move, { passive: false })
  }
  private readonly move = (event: TouchEvent) => {
    const { finger } = this
    const touch = event.touches[0]
    if (!finger || !touch) return
    const { side } = this.page()
    const across = (touch.clientX - finger.startX) * side
    if (!this.at) {
      const said = claims(Math.abs(across), touch.clientY - finger.startY)
      if (said === 'scroll') this.finger = null
      if (said !== 'swipe') return
    }
    const pulled = this.pull(across, this.at !== null)
    if (!pulled) return
    const elapsed = event.timeStamp - finger.lastAt
    if (elapsed > 0) finger.speed = ((touch.clientX - finger.lastX) / elapsed) * side
    finger.lastX = touch.clientX
    finger.lastAt = event.timeStamp
    this.at = pulled
    event.preventDefault()
  }
  private readonly end = (event: Event) => {
    const { at, finger } = this
    this.finger = null
    if (!finger || !at) return
    const way = at.across < 0 ? -1 : 1
    const moved = Math.abs(at.across)
    const { wide } = this.page()
    const goes = event.type === 'touchend' && at.beside !== null && goesBack(moved, wide, way * finger.speed)
    this.settle(at, way, goes, settleMs(moved, wide, goes))
  }
  private settle({ beside }: Pulled<To>, way: Way, goes: boolean, ms: number) {
    this.at = {
      across: goes ? way * this.page().wide : 0,
      beside,
      settles: { to: goes ? beside : null, ms: dur(ms) },
    }
  }
}
