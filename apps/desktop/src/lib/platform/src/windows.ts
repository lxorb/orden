import { underWay } from '../../parting/src/api'
import { inTurn, lockManager, locksHere, TURN_HUNG_AFTER, type Turn } from './locks'
import { log } from './log'
import { pathKey } from './space-paths'
import { oneAtATime, whenReached } from './timing'

export interface Said {
  kind: string
  [field: string]: unknown
}
export type Bell = 'pass' | 'todos' | 'time' | 'rows' | 'locks' | 'input' | `internal:${string}`
export type Ask = 'quick-add' | 'reader-answer' | 'thread-fields' | 'web-page'
type Done = boolean | null
const ANSWERED_WITHIN = 10_000
type Look = () => Promise<void>
export interface Following {
  look: Look
  stop: () => void
}
export function followed(version: () => Promise<unknown>, read: () => Promise<unknown>): Look {
  let known: unknown = followed
  return oneAtATime(async () => {
    const now = await version()
    if (now !== undefined && now === known) return
    await read()
    known = now
  })
}
type Hearing = (said: Said) => void
const alive = (id: string) => `orden:window:${id}`
export interface Line {
  postMessage(message: unknown): void
  onmessage: ((event: MessageEvent<unknown>) => void) | null
}
export class Windows {
  readonly me = crypto.randomUUID()
  private readonly hearing = new Map<string, Set<Hearing>>()
  private readonly looks = new Set<() => void>()
  private readonly here = new Set<string>()
  private line: Line | null = null
  private opened = false
  private early: Said[] | null = []
  constructor(
    private readonly open: () => Line | null,
    private readonly locks: () => LockManager | undefined = lockManager,
  ) {}
  private opening(): Line | null {
    if (this.opened) return this.line
    this.opened = true
    whenReached(() => this.lookAgain())
    try {
      this.line = this.open()
    } catch {
      this.line = null
    }
    if (!this.line) return null
    this.line.onmessage = (event) => this.heard(event.data)
    this.living()
    this.post({ kind: 'hello' })
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.post({ kind: 'bye' }))
      window.addEventListener('pageshow', (event) => {
        if (!event.persisted) return
        this.post({ kind: 'hello' })
        this.lookAgain()
      })
    }
    return this.line
  }
  ring(bell: Bell): void {
    this.post({ kind: bell })
  }
  reads(bell: Bell, read: () => unknown): () => void {
    const look = () =>
      void Promise.resolve()
        .then(read)
        .catch((error: unknown) => log('warn', `${bell} was not read again: ${String(error)}`))
    const unheard = this.hear(bell, look)
    this.looks.add(look)
    return () => {
      unheard()
      this.looks.delete(look)
    }
  }
  follow(bell: Bell, version: () => Promise<unknown>, read: () => Promise<unknown>): Following {
    const look = followed(version, read)
    return { look, stop: this.reads(bell, look) }
  }
  ask(ask: Ask, what: unknown, id: string = crypto.randomUUID()): Promise<boolean> {
    return new Promise((resolve) => {
      const over = (done: boolean) => {
        clearTimeout(limit)
        unheard()
        resolve(done)
      }
      const unheard = this.hear('answered', (said) => {
        if (said.id === id) over(said.done === true)
      })
      const limit = setTimeout(() => over(false), ANSWERED_WITHIN)
      this.post({ kind: ask, id, what })
    })
  }
  answers(ask: Ask, run: (what: never, id: string) => Done | Promise<Done>): () => void {
    const runs = new Map<string, Promise<Done>>()
    const running = async (what: unknown, id: string): Promise<Done> => {
      try {
        return await run(what as never, id)
      } catch (error) {
        log('warn', `${ask} was not done: ${String(error)}`)
        return false
      }
    }
    return this.hear(ask, (said) => {
      const { id, what } = said as Said & { id: string }
      const one = runs.get(id) ?? running(what, id)
      runs.set(id, one)
      void one.then((done) => {
        if (!done) runs.delete(id)
        if (done !== null) this.post({ kind: 'answered', id, done })
      })
    })
  }
  private lookAgain(): void {
    for (const look of [...this.looks]) look()
  }
  get alone(): boolean {
    this.opening()
    return this.here.size === 0
  }
  say(kind: string, what: Record<string, unknown> = {}): void {
    this.post({ ...what, kind })
  }
  hear(kind: string, listener: (said: Said) => void): () => void {
    this.opening()
    const listeners = this.hearing.get(kind) ?? new Set<Hearing>()
    this.hearing.set(kind, listeners)
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  closed(listener: () => void): () => void {
    return this.hear('bye', ({ from }) => void this.gone(String(from)).then(listener, listener))
  }
  private post(message: Said): void {
    try {
      const line = this.opening()
      if (line && this.early) this.early.push(message)
      else line?.postMessage({ ...message, from: this.me })
    } catch {
      // A channel gone with the page says nothing, and a window alone has nobody to tell.
    }
  }
  private living(): void {
    const speak = () => {
      const early = this.early ?? []
      this.early = null
      for (const one of early) this.post(one)
    }
    const held = () => {
      speak()
      return new Promise<never>(() => undefined)
    }
    const locks = this.locks()
    if (locks) void (async () => locks.request(alive(this.me), held))().catch(speak)
    else speak()
  }
  private async gone(peer: string): Promise<boolean> {
    const locks = await locksHere(this.locks())
    await locks?.request(alive(peer), { mode: 'shared' }, () => undefined)
    return !!locks
  }
  private async watch(peer: string): Promise<void> {
    const gone = await this.gone(peer).catch(() => false)
    if (gone && this.here.has(peer)) this.heard({ kind: 'bye', from: peer })
  }
  private heard(data: unknown): void {
    if (typeof data !== 'object' || data === null) return
    const said = data as Said & { from?: unknown }
    if (typeof said.kind !== 'string' || typeof said.from !== 'string') return
    if (said.from === this.me) return
    if (said.kind === 'bye') {
      if (!this.here.delete(said.from)) return
      this.lookAgain()
    } else if (!this.here.has(said.from)) {
      this.here.add(said.from)
      void this.watch(said.from)
    }
    if (said.kind === 'hello') this.post({ kind: 'here' })
    for (const listener of [...(this.hearing.get(said.kind) ?? [])]) listener(said)
  }
}
export const windows = /* @__PURE__ */ new Windows(() =>
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('orden:windows') : null,
)
const FILE_TURN_AT_MOST = 3_000
const turnAt =
  (kind: string) =>
  <T>(path: string, run: (turn: Turn) => Promise<T>): Promise<T> =>
    underWay(inTurn(() => `orden:${kind}:${pathKey(path)}`, run, FILE_TURN_AT_MOST, TURN_HUNG_AFTER))
export const oneWriteAt = turnAt('file')
export const oneLandingAt = turnAt('landing')
export function turnsAt<T>(paths: readonly string[], run: (turn: Turn) => Promise<T>): Promise<T> {
  const [first, ...rest] = [...new Map(paths.map((path) => [pathKey(path), path])).entries()]
    .sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0))
    .map(([, path]) => path)
  if (first === undefined) return run({ write: async (work) => work() })
  return oneWriteAt(first, (outer) =>
    turnsAt(rest, (inner) => run({ write: (work) => outer.write(() => inner.write(work)) })),
  )
}
