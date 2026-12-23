import { invoke, isDesktop, platform } from '../../platform/src/api'
import { wheelPixels } from '../../ui-kit/src/api'

const FRESH = 150
const LEARNT = 1.5
const STEADY = 0.3
const GLIDE = 400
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
const plus = (one: Vector, other: Vector): Vector => ({ x: one.x + other.x, y: one.y + other.y })
const times = (one: Vector, by: number): Vector => ({ x: one.x * by, y: one.y * by })
const axisOf = (one: Vector): 'x' | 'y' => (Math.abs(one.x) >= Math.abs(one.y) ? 'x' : 'y')
export class FreeScroll {
  private owed = STILL
  private wheelSum = STILL
  private rawSum = STILL
  private heading: Vector | null = null
  private ratio: number | null = null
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
    this.owed = this.wheelSum = this.rawSum = STILL
    this.heading = null
  }
  pan(dx: number, dy: number, now: number): void {
    this.owed = plus(this.owed, { x: dx, y: dy })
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
    const since = now - this.lastWheel
    const size = Math.hypot(asked.x, asked.y)
    const gliding = since < GLIDE && size <= this.lastSize * SLOWING
    this.lastWheel = now
    this.lastSize = size
    if (now - this.lastRaw < FRESH) {
      if (since < FRESH) return this.led(asked)
      this.begin()
      return asked
    }
    if (!gliding) this.heading = null
    if (this.touching || !this.heading) return asked
    const axis = axisOf(asked)
    const share = this.heading[axis]
    return Math.abs(share) < STEADY ? asked : times(this.heading, asked[axis] / share)
  }
  private led(asked: Vector): Vector {
    const { owed } = this
    this.owed = STILL
    this.wheelSum = plus(this.wheelSum, asked)
    this.rawSum = plus(this.rawSum, owed)
    const axis = axisOf(this.wheelSum)
    const raw = this.rawSum[axis]
    const wheel = this.wheelSum[axis]
    if (Math.abs(raw) >= LEARNT && wheel !== 0) this.ratio = wheel / raw
    if (this.ratio === null) return asked
    const out = times(owed, this.ratio)
    const length = Math.hypot(out.x, out.y)
    if (length > 0) this.heading = times(out, 1 / length)
    return out
  }
}
export const freeScroll = new FreeScroll()
const tell = (on: boolean) => void invoke('touchpad_pan', { on }).catch(() => undefined)
function hear(): () => void {
  const heard = import('../../windows/src/api')
    .then(({ hearHere }) =>
      Promise.allSettled([
        hearHere<{ dx: number; dy: number }>('orden://touchpad-pan', ({ payload }) => {
          freeScroll.pan(payload.dx, payload.dy, performance.now())
        }),
        hearHere<{ fingers: number }>('orden://touchpad', ({ payload }) => {
          freeScroll.fingers(payload.fingers)
        }),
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
