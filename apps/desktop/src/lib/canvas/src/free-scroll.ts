import { invoke, isDesktop, platform } from '../../platform/src/api'
import { wheelPixels } from '../../ui-kit/src/api'

const FRESH = 150
const KEPT = 0.5
const LEARNT = 1.5
const STEADY = 0.3
const SLOWING = 2
const PAUSE = 300
const NOTCHED = 50
interface Vector {
  x: number
  y: number
}
export interface Wheeled {
  deltaX: number
  deltaY: number
  deltaMode?: number
  timeStamp: number
}
const STILL: Vector = { x: 0, y: 0 }
const plus = ({ x, y }: Vector, dx: number, dy: number): Vector => ({ x: x + dx, y: y + dy })
export class FreeScroll {
  private heading = STILL
  private owed = STILL
  private raw = STILL
  private went = STILL
  private furthest = LEARNT
  private ratio = 0
  private touching = false
  private lastRaw = -Infinity
  private lastWheel = -Infinity
  private lastSize = 0
  private notchedRun = false
  private notchSize = 0
  private lastKind = -Infinity
  flipped = false
  fingers(count: number): void {
    const touching = count === 2
    if (touching && !this.touching) this.begin()
    this.touching = touching
  }
  private begin(): void {
    this.heading = this.owed = this.raw = this.went = STILL
    this.furthest = LEARNT
  }
  pan(dx: number, dy: number, now: number): void {
    this.heading = plus({ x: this.heading.x * KEPT, y: this.heading.y * KEPT }, dx, dy)
    this.owed = plus(this.owed, dx, dy)
    this.raw = plus(this.raw, dx, dy)
    this.lastRaw = now
  }
  notched(event: Wheeled): boolean {
    const now = event.timeStamp
    const fresh = now - this.lastKind > PAUSE
    this.lastKind = now
    const size = Math.abs(event.deltaY)
    const step =
      !this.touching &&
      now - this.lastRaw >= FRESH &&
      !event.deltaX &&
      (event.deltaMode === 1 || (Number.isInteger(event.deltaY) && size >= NOTCHED))
    const was = this.notchedRun
    if (fresh) this.notchSize = step ? size : 0
    const same = event.deltaMode === 1 || (this.notchSize > 0 && size % this.notchSize === 0)
    this.notchedRun = step && same && (fresh || was)
    this.flipped = was && !fresh && !this.notchedRun
    return this.notchedRun
  }
  wheel(event: Wheeled): Vector {
    const now = event.timeStamp
    const asked = wheelPixels(event)
    const size = Math.hypot(asked.x, asked.y)
    this.went = plus(this.went, asked.x, asked.y)
    if (now - this.lastWheel >= FRESH) this.begin()
    else if (now - this.lastRaw >= FRESH && size > this.lastSize * SLOWING) this.heading = STILL
    this.lastWheel = now
    this.lastSize = size
    const [held, free] = Math.abs(asked.x) >= Math.abs(asked.y) ? (['x', 'y'] as const) : (['y', 'x'] as const)
    if (Math.abs(this.raw[held]) >= this.furthest) {
      this.furthest = Math.abs(this.raw[held])
      this.ratio = this.went[held] / this.raw[held]
    }
    const { heading, owed } = this
    this.owed = STILL
    if (asked[free]) return asked
    const steady = Math.abs(heading[held]) > STEADY * Math.hypot(heading.x, heading.y)
    return { ...asked, [free]: steady ? (asked[held] * heading[free]) / heading[held] : owed[free] * this.ratio }
  }
}
export const freeScroll = new FreeScroll()
const tell = (on: boolean) => void invoke('touchpad_pan', { on }).catch(() => undefined)
function hear(): () => void {
  const heard = import('../../windows/src/api')
    .then(({ hearHere }) =>
      Promise.allSettled([
        hearHere('orden://touchpad-pan', ({ dx, dy }) => freeScroll.pan(dx, dy, performance.now())),
        hearHere('orden://touchpad', ({ fingers }) => freeScroll.fingers(fingers)),
      ]),
    )
    .catch(() => [])
  tell(true)
  return () => {
    void heard.then((all) => {
      for (const one of all) if (one.status === 'fulfilled') one.value()
    })
    tell(false)
  }
}
let holders = 0
let unhear: (() => void) | null = null
export function holdFreeScroll(): () => void {
  if (!isDesktop || platform() !== 'windows') return () => undefined
  holders += 1
  unhear ??= hear()
  return () => {
    holders -= 1
    if (holders > 0) return
    unhear?.()
    unhear = null
  }
}
