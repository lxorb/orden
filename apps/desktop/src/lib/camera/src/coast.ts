const SEEN_FOR = 100
const RESTED = 50
const LEAST = 0.2
const MOST = 6
const SLOWING = 380
const STOPPED = 0.02
const LONGEST_FRAME = 34
interface Camera {
  x: number
  y: number
  scale: number
  turn?: number
}
interface Frames {
  ask(run: (now: number) => void): number
  drop(frame: number): void
  now(): number
}
const shownFrames = (): Frames | null =>
  typeof requestAnimationFrame === 'function'
    ? {
        ask: (run) => requestAnimationFrame(run),
        drop: (frame) => cancelAnimationFrame(frame),
        now: () => performance.now(),
      }
    : null
interface Moved {
  x: number
  y: number
  at: number
}
interface Coasting {
  camera(): Camera
  pan(dx: number, dy: number): void
  still?(): boolean
  frames?(): Frames | null
}
const same = (one: Camera, other: Camera): boolean =>
  one.x === other.x && one.y === other.y && one.scale === other.scale && one.turn === other.turn
export class Coast {
  readonly #view: Coasting
  #seen: Moved[] = []
  #by = Number.NaN
  #vx = 0
  #vy = 0
  #frame = 0
  #last = 0
  #left: Camera | null = null
  #asked: Frames | null = null
  constructor(view: Coasting) {
    this.#view = view
  }
  get going(): boolean {
    return this.#frame !== 0
  }
  track(id: number, x: number, y: number, at: number) {
    if (id !== this.#by) this.#seen = []
    this.#by = id
    this.#seen.push({ x, y, at })
    while (this.#seen.length > 2 && at - (this.#seen[0]?.at ?? at) > SEEN_FOR) this.#seen.shift()
  }
  release(id: number, at: number): boolean {
    const seen = this.#seen
    const mine = id === this.#by
    this.forget()
    const last = seen[seen.length - 1]
    const first = seen.find((one) => at - one.at <= SEEN_FOR)
    if (!mine || !first || !last || last.at <= first.at || at - last.at > RESTED) return false
    const span = last.at - first.at
    const vx = (last.x - first.x) / span
    const vy = (last.y - first.y) / span
    const speed = Math.hypot(vx, vy)
    if (speed < LEAST || this.#view.still?.()) return false
    const frames = this.#view.frames ? this.#view.frames() : shownFrames()
    if (!frames) return false
    const held = Math.min(1, MOST / speed)
    this.#vx = vx * held
    this.#vy = vy * held
    this.#asked = frames
    this.#left = this.#now()
    this.#last = frames.now()
    this.#frame = frames.ask(this.#step)
    return true
  }
  forget() {
    this.#seen = []
    this.#by = Number.NaN
  }
  stop(): boolean {
    const going = this.going
    if (going) this.#asked?.drop(this.#frame)
    this.#frame = 0
    this.forget()
    return going
  }
  #now(): Camera {
    return { ...this.#view.camera() }
  }
  readonly #step = (now: number) => {
    this.#frame = 0
    const before = this.#now()
    if (!this.#left || !same(before, this.#left)) return
    const ms = Math.min(LONGEST_FRAME, Math.max(0, now - this.#last))
    this.#last = now
    const kept = Math.exp(-ms / SLOWING)
    const run = SLOWING * (1 - kept)
    this.#view.pan(this.#vx * run, this.#vy * run)
    this.#vx *= kept
    this.#vy *= kept
    this.#left = this.#now()
    if (ms > 0 && same(before, this.#left)) return
    if (Math.hypot(this.#vx, this.#vy) < STOPPED) return
    this.#frame = this.#asked?.ask(this.#step) ?? 0
  }
}
