export const ZOOM_EASE = 0.08
export const ZOOM_FOLLOW = 0.035
export const notchedWheel = (turn: { deltaY: number; deltaMode?: number }): boolean =>
  (turn.deltaMode ?? 0) !== 0 || (Math.abs(turn.deltaY) >= 50 && Number.isInteger(turn.deltaY))
export const wheelEase = (turn: { deltaY: number; deltaMode?: number }): number =>
  notchedWheel(turn) ? ZOOM_EASE : ZOOM_FOLLOW
const WATCHED = 60
const RESTED = 50
const CARRIED = 100
const LEAST = 0.1
const MOST = 8
const BRAKE = 0.001
const GLIDE_EASE = 0.05
const LONGEST_FRAME = 1 / 30
const THERE = 0.5
const ZOOMED = 0.003
interface Camera {
  x: number
  y: number
  scale: number
  turn?: number
}
export interface Frames {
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
interface Speed {
  x: number
  y: number
}
interface Seen extends Speed {
  at: number
}
interface Held {
  is: 'held'
  by: number
  carried: Speed
  seen: readonly Seen[]
}
type Going<At> =
  | { is: 'coast'; speed: Speed }
  | { is: 'glide'; to: number; adds: boolean }
  | { is: 'zoom'; at: At; owed: number; ease: number }
type Resting = { is: 'rest' } | Held
type State<At> = Resting | Going<At>
type Finger = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY' | 'timeStamp'>
interface Moved<At> {
  camera(): Camera
  pan?(dx: number, dy: number): void
  zoom?(at: At, by: number): void
  limit?(scale: number): number
  still?(): boolean
  frames?(): Frames | null
}
const REST = { is: 'rest' } as const
const rests = <At>(one: State<At>): one is Resting => one.is === 'rest' || one.is === 'held'
const NONE: Speed = { x: 0, y: 0 }
const sameSpot = (one: Camera, other: Camera): boolean =>
  one.x === other.x && one.y === other.y && one.scale === other.scale && one.turn === other.turn
const times = ({ x, y }: Speed, by: number): Speed => ({ x: x * by, y: y * by })
function followed({ by, carried, seen }: Held, x: number, y: number, at: number): Held {
  const rested = at - (seen.at(-1)?.at ?? at) > CARRIED
  return {
    is: 'held',
    by,
    carried: rested ? NONE : carried,
    seen: [...seen.filter((one) => at - one.at <= WATCHED), { x, y, at }],
  }
}
function flung({ carried, seen }: Held, at: number): Speed | null {
  const [first, last] = [seen[0], seen.at(-1)]
  if (!first || !last || last.at <= first.at || at - last.at > RESTED) return null
  const span = last.at - first.at
  const own = { x: (last.x - first.x) / span, y: (last.y - first.y) / span }
  const fast = Math.hypot(own.x, own.y)
  if (fast < LEAST) return null
  const along = Math.max(0, (own.x * carried.x + own.y * carried.y) / fast)
  return times(own, (Math.min(MOST, fast) + along) / fast)
}
export function slowed(speed: Speed, ms: number): { speed: Speed; went: Speed } {
  const fast = Math.hypot(speed.x, speed.y)
  if (!fast) return { speed: NONE, went: NONE }
  const root = Math.sqrt(fast)
  const left = Math.max(0, root - BRAKE * ms)
  return { speed: times(speed, left ** 2 / fast), went: times(speed, (root ** 3 - left ** 3) / (3 * BRAKE * fast)) }
}
const eased = (gap: number, seconds: number, ease: number, there: number): number =>
  Math.abs(gap) < there ? gap : gap * (1 - Math.exp(-seconds / ease))
export class Motion<At = never> {
  readonly #view: Moved<At>
  #state: State<At> = REST
  #left: Camera = { x: 0, y: 0, scale: 0 }
  #frame = 0
  #frames: Frames | null = null
  #last = 0
  constructor(view: Moved<At>) {
    this.#view = view
  }
  hold({ pointerId: by, clientX: x, clientY: y, timeStamp: at }: Finger): boolean {
    const was = this.#now()
    this.#rest({ is: 'held', by, carried: was.is === 'coast' ? was.speed : NONE, seen: [{ x, y, at }] })
    return was.is === 'coast'
  }
  follow(by: number, moves: readonly Omit<Finger, 'pointerId'>[]) {
    const was = this.#state
    const held: Held = was.is === 'held' && was.by === by ? was : { is: 'held', by, carried: NONE, seen: [] }
    this.#rest(moves.reduce((one, { clientX, clientY, timeStamp }) => followed(one, clientX, clientY, timeStamp), held))
  }
  release({ pointerId, timeStamp }: Finger): boolean {
    const was = this.#state
    if (was.is !== 'held' || was.by !== pointerId) return false
    const speed = flung(was, timeStamp)
    this.#rest()
    return speed !== null && this.#go({ is: 'coast', speed }, was.seen.at(-1)?.at)
  }
  letGo({ pointerId }: Finger) {
    if (this.#state.is === 'held' && this.#state.by === pointerId) this.#rest()
  }
  stop() {
    this.#rest()
  }
  get goal(): number | null {
    const now = this.#now()
    return now.is === 'glide' && now.adds ? now.to : null
  }
  glide(to: number, adds = false) {
    const { y, scale } = this.#view.camera()
    if (this.#view.still?.() || !this.#go({ is: 'glide', to, adds })) {
      this.#rest()
      this.#view.pan?.(0, (y - to) * scale)
    }
  }
  get scaleGoal(): number {
    const now = this.#now()
    return this.#view.camera().scale * (now.is === 'zoom' ? Math.exp(now.owed) : 1)
  }
  zoom(at: At, by: number, ease = ZOOM_EASE) {
    const wanted = this.scaleGoal * by
    const owed = Math.log((this.#view.limit?.(wanted) ?? wanted) / this.#view.camera().scale)
    if (this.#view.still?.() || !this.#go({ is: 'zoom', at, owed, ease })) {
      this.#rest()
      this.#view.zoom?.(at, Math.exp(owed))
    }
  }
  #now(): State<At> {
    const one = this.#state
    if (rests(one)) return one
    const now = this.#view.camera()
    return (one.is === 'zoom' ? now.scale === this.#left.scale : sameSpot(now, this.#left)) ? one : REST
  }
  #rest(state: Resting = REST) {
    if (this.#frame) this.#frames?.drop(this.#frame)
    this.#frame = 0
    this.#state = state
  }
  #go(state: Going<At>, since?: number): boolean {
    this.#frames = this.#view.frames ? this.#view.frames() : shownFrames()
    if (!this.#frames) return false
    this.#left = { ...this.#view.camera() }
    this.#state = state
    if (this.#frame) return true
    this.#last = since ?? this.#frames.now()
    this.#frame = this.#frames.ask(this.#step)
    return true
  }
  readonly #step = (now: number) => {
    this.#frame = 0
    const was = this.#now()
    const ms = Math.max(0, now - this.#last)
    this.#last = Math.max(this.#last, now)
    this.#state = rests(was) || !ms ? was : this.#moved(was, ms)
    this.#left = { ...this.#view.camera() }
    if (!rests(this.#state)) this.#frame = this.#frames?.ask(this.#step) ?? 0
  }
  #moved(one: Going<At>, ms: number): State<At> {
    const view = this.#view
    const before = view.camera()
    const seconds = Math.min(LONGEST_FRAME, ms / 1000)
    switch (one.is) {
      case 'coast': {
        const { speed, went } = slowed(one.speed, ms)
        view.pan?.(went.x, went.y)
        return (speed.x || speed.y) && !sameSpot(before, view.camera()) ? { ...one, speed } : REST
      }
      case 'glide': {
        const gap = (one.to - before.y) * before.scale
        const by = eased(gap, seconds, GLIDE_EASE, THERE)
        view.pan?.(0, -by)
        return by !== gap && !sameSpot(before, view.camera()) ? one : REST
      }
      case 'zoom': {
        const by = eased(one.owed, seconds, one.ease, ZOOMED)
        view.zoom?.(one.at, Math.exp(by))
        const { scale } = view.camera()
        const owed = one.owed - Math.log(scale / before.scale)
        return by !== one.owed && scale !== before.scale ? { ...one, owed } : REST
      }
    }
  }
}
