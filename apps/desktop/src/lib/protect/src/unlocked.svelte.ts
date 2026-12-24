import { untilLoaded } from '@orden/contracts'
import { isDesktop, isString, movedTo, relativeTo, samePath, whenQuiet, windows } from '../../platform/src/api'
import type { Lock } from './protection.svelte'

const MINUTE = 60_000
const RELOCK_MINUTES = 5
const keyOf = (lock: Pick<Lock, 'root' | 'key'>) => `${lock.root}\u0000${lock.key}`
const SEEN_EVERY = 20_000
const LOCKED = 'locked'
const SHUT = 'protected-shut'
export class Relock {
  private readonly soon = whenQuiet(
    () => this.look(this.here),
    () => this.untilLook(),
  )
  private open = false
  private here = true
  private seenAt = 0
  private watching = false
  private readonly others: BroadcastChannel | null
  constructor(
    name: string,
    private readonly minutes: () => number,
    private readonly shut: () => void,
  ) {
    this.others = typeof BroadcastChannel === 'function' ? new BroadcastChannel(name) : null
    this.others?.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
      if (!this.open) return
      if (data === LOCKED) this.close()
      else if (typeof data === 'number') this.saw(data)
    })
  }
  opened(): void {
    this.watch()
    this.open = true
    this.seen()
  }
  lock(): void {
    if (this.open) this.others?.postMessage(LOCKED)
    this.close()
  }
  moved(here: boolean): void {
    const was = this.here
    this.here = here
    this.look(was || here)
  }
  private close(): void {
    this.open = false
    this.soon.cancel()
    this.shut()
  }
  private look(here: boolean): void {
    if (!this.open) return
    if (this.left() <= 0) this.lock()
    else if (here) this.seen()
    else this.wait()
  }
  private left(): number {
    const minutes = this.minutes()
    return minutes > 0 ? this.seenAt + minutes * MINUTE - Date.now() : Number.POSITIVE_INFINITY
  }
  private seen(): void {
    const at = Date.now()
    this.others?.postMessage(at)
    this.saw(at)
  }
  private saw(at: number): void {
    this.seenAt = at
    this.wait()
  }
  private untilLook(): number {
    return Math.min(this.left(), this.here ? SEEN_EVERY : Number.POSITIVE_INFINITY)
  }
  private wait(): void {
    this.soon.cancel()
    if (Number.isFinite(this.untilLook())) this.soon()
  }
  watch(): void {
    if (this.watching || typeof document === 'undefined') return
    this.watching = true
    const seen = (here: boolean) => this.moved(here)
    if (!isDesktop) {
      document.addEventListener('visibilitychange', () => seen(document.visibilityState !== 'hidden'))
      window.addEventListener('blur', () => seen(false))
      window.addEventListener('focus', () => seen(true))
      return
    }
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().onFocusChanged(({ payload }) => seen(payload)))
      .catch(() => undefined)
  }
}
class Unlocks {
  private opened = $state<ReadonlySet<string>>(new Set())
  revision = $state(0)
  private get open(): ReadonlySet<string> {
    return this.opened
  }
  private set open(next: ReadonlySet<string>) {
    this.opened = next
    if ([...this.agents].some((one) => !next.has(one))) {
      this.agents = new Set([...this.agents].filter((one) => next.has(one)))
    }
    this.revision++
  }
  private agents = $state<ReadonlySet<string>>(new Set())
  private session = new AbortController()
  get held(): AbortSignal {
    return this.session.signal
  }
  private shutting(): void {
    this.session.abort()
    this.session = new AbortController()
  }
  agentsMay(locks: readonly Lock[]): boolean {
    return locks.every((one) => this.has(one) && this.agents.has(keyOf(one)))
  }
  letAgents(locks: readonly Lock[], may: boolean): void {
    const keys = locks.filter((one) => this.has(one)).map(keyOf)
    this.agents = may
      ? new Set([...this.agents, ...keys])
      : new Set([...this.agents].filter((one) => !keys.includes(one)))
    this.revision++
  }
  private readonly relock = new Relock(
    'orden:protect-lock',
    () => RELOCK_MINUTES,
    () => this.shutAll(),
  )
  private provenUntil = 0
  private watching = false
  get any(): boolean {
    return this.open.size > 0
  }
  has(lock: Pick<Lock, 'root' | 'key'>): boolean {
    return this.open.has(keyOf(lock))
  }
  shut(locks: readonly Lock[]): boolean {
    return locks.some((one) => !this.has(one))
  }
  unlock(locks: readonly Lock[]): void {
    if (!locks.length) return
    this.open = new Set([...this.open, ...locks.map(keyOf)])
    this.provenUntil = Date.now() + RELOCK_MINUTES * MINUTE
    this.watch()
    this.relock.opened()
  }
  stillProven(locks: readonly Lock[]): boolean {
    if (Date.now() >= this.provenUntil || !locks.length) return false
    this.open = new Set([...this.open, ...locks.map(keyOf)])
    return true
  }
  close(locks: readonly Lock[]): void {
    const keys = locks.map(keyOf)
    windows.say(SHUT, { keys })
    this.shutThe(new Set(keys))
  }
  private shutThe(shut: ReadonlySet<string>): void {
    this.provenUntil = 0
    if ([...shut].some((one) => this.open.has(one))) {
      this.open = new Set([...this.open].filter((one) => !shut.has(one)))
      this.shutting()
    }
  }
  lockAll(): void {
    this.relock.lock()
  }
  private shutAll(): void {
    this.provenUntil = 0
    if (!this.open.size) return
    this.open = new Set()
    this.shutting()
  }
  private remapped(to: (one: string) => string): void {
    this.agents = new Set([...this.agents].map(to))
    this.open = new Set([...this.open].map(to))
  }
  moved(from: string, to: string, root: string | null): void {
    if (root === null || !this.open.size) return
    const was = relativeTo(root, from)
    const now = relativeTo(root, to)
    this.remapped((one) => {
      const [at = '', key = ''] = one.split('\u0000')
      if (!key || !samePath(at, root)) return one
      const moved = movedTo(key, was, now, root)
      return moved === null ? one : keyOf({ root: at, key: moved })
    })
  }
  spaceMoved(from: string, to: string): void {
    if (!this.open.size) return
    this.remapped((one) => {
      const [at = '', key = ''] = one.split('\u0000')
      return samePath(at, from) ? keyOf({ root: to, key }) : one
    })
  }
  private watch(): void {
    if (this.watching) return
    this.watching = true
    windows.hear(SHUT, ({ keys }) => Array.isArray(keys) && this.shutThe(new Set(keys.filter(isString))))
    void untilLoaded(() => import('../../accounts/src/api')).then(({ account }) =>
      account.forgetWithSession(() => this.lockAll()),
    )
  }
}
export const unlocks = new Unlocks()
