import { stillness } from '../../platform/src/api'
import { type Feel, land, PIXELS, SHARE, spring, step } from '../../springs/src/api'

const OPENING: Feel = { response: 0.43, damping: 0.72 }
const CLOSING: Feel = { response: 0.34, damping: 1 }
const FOLLOWING: Feel = { response: 0.21, damping: 0.87 }

class Spring {
  value = $state(0)
  private from = 0
  private readonly one: ReturnType<typeof spring>
  constructor(
    private readonly rising: Feel,
    private readonly falling: Feel,
    rest: number,
  ) {
    this.one = spring(0, rest)
  }
  aim(target: number, after = 0) {
    if (target === this.one.to) return
    this.one.to = target
    this.from = performance.now() + after
  }
  step(seconds: number, now: number): boolean {
    const { one } = this
    if (now < this.from) return true
    if (stillness()) land(one)
    else if (one.at !== one.to || one.speed !== 0) step(one, seconds, one.to > one.at ? this.rising : this.falling)
    this.value = one.at
    return one.at !== one.to || one.speed !== 0
  }
}
const opening = () => new Spring(OPENING, CLOSING, SHARE)
export class Motion<Kind extends string> {
  readonly lifts: readonly Spring[]
  readonly of: Readonly<Record<Kind, { grow: Spring; pull: Spring }>>
  private readonly pulls: readonly Spring[]
  private readonly all: readonly Spring[]
  private frame = 0
  private last = 0
  constructor(slots: number, kinds: readonly Kind[]) {
    const options = kinds.map((kind) => ({ kind, grow: opening(), pull: new Spring(FOLLOWING, FOLLOWING, PIXELS) }))
    this.lifts = Array.from({ length: slots }, opening)
    this.of = Object.fromEntries(options.map((one) => [one.kind, one])) as Record<Kind, (typeof options)[number]>
    this.pulls = options.map((one) => one.pull)
    this.all = [...this.lifts, ...options.map((one) => one.grow), ...this.pulls]
  }
  get pulled(): number {
    return this.pulls.reduce((most, one) => Math.max(most, one.value), 0)
  }
  wake() {
    if (this.frame) return
    this.last = performance.now()
    this.frame = requestAnimationFrame(this.tick)
  }
  stop() {
    cancelAnimationFrame(this.frame)
  }
  private readonly tick = (now: number) => {
    const seconds = Math.max(0, (now - this.last) / 1000)
    this.last = now
    const moving = this.all.filter((one) => one.step(seconds, now)).length > 0
    this.frame = moving ? requestAnimationFrame(this.tick) : 0
  }
}
