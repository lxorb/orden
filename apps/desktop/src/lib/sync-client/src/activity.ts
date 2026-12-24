import { heardElsewhere, keep } from '../../platform/src/api'

const INPUT_AT = 'orden:input-at'
export const IDLE_AFTER = 5 * 60_000
export const INPUT_EVERY = 30_000
export interface SystemInput {
  idleMs: number
}
export interface ActivityWorld {
  now(): number
  system(): Promise<SystemInput | null>
  listen(heard: () => void): () => void
  every(ms: number, tick: () => void): () => void
}
export function readSystemInput(value: unknown): SystemInput | null {
  if (typeof value !== 'object' || value === null) return null
  const said = value as Record<string, unknown>
  return typeof said.idleMs === 'number' ? { idleMs: said.idleMs } : null
}
export class Activity {
  active = true
  closed = false
  private last: number
  private readonly heard = new Set<() => void>()
  private stops: (() => void)[] = []
  constructor(private readonly world: ActivityWorld) {
    this.last = world.now()
  }
  start(): () => void {
    this.stops = [
      this.world.listen(() => {
        this.touched()
      }),
      this.world.every(INPUT_EVERY, () => void this.check()),
    ]
    return () => {
      for (const stop of this.stops) stop()
      this.stops = []
    }
  }
  changed(run: () => void): () => void {
    this.heard.add(run)
    return () => this.heard.delete(run)
  }
  touched(): void {
    this.last = this.world.now()
    this.become(true, false)
  }
  close(): void {
    this.become(this.active, true)
  }
  async check(): Promise<void> {
    const system = await this.world.system().catch(() => null)
    if (system) this.last = Math.max(this.last, this.world.now() - system.idleMs)
    this.become(this.world.now() - this.last < IDLE_AFTER, this.closed)
  }
  private become(active: boolean, closed: boolean): void {
    if (active === this.active && closed === this.closed) return
    this.active = active
    this.closed = closed
    for (const run of this.heard) run()
  }
}
export function listenForInput(heard: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  let at = -Infinity
  const deafen = heardElsewhere([INPUT_AT], heard)
  const input = (event: Event) => {
    if (event.type === 'focus' && event.target !== window) return
    if (event.timeStamp - at < 1000) return
    at = event.timeStamp
    keep(INPUT_AT, String(performance.timeOrigin + at), true)
    heard()
  }
  const kinds = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'focus'] as const
  for (const kind of kinds) window.addEventListener(kind, input, { capture: true, passive: true })
  return () => {
    for (const kind of kinds) window.removeEventListener(kind, input, { capture: true })
    deafen()
  }
}
