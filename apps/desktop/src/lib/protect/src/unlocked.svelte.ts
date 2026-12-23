import { isDesktop, movedTo, relativeTo, samePath } from '../../platform/src/api'
import type { Lock } from './protection.svelte'

const MINUTE = 60_000
const RELOCK_MINUTES = 5
const keyOf = (lock: Pick<Lock, 'root' | 'key'>) => `${lock.root}\u0000${lock.key}`
export class Relock {
  private timer: ReturnType<typeof setTimeout> | null = null
  private gone = false
  private watching = false
  constructor(
    private readonly minutes: () => number,
    private readonly lock: () => void,
  ) {}
  away(): void {
    this.back()
    this.gone = true
    const minutes = this.minutes()
    if (minutes > 0) this.timer = setTimeout(() => this.lock(), minutes * MINUTE)
  }
  back(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.gone = false
  }
  rearm(): void {
    if (this.gone) this.away()
  }
  watch(): void {
    if (this.watching || typeof document === 'undefined') return
    this.watching = true
    const seen = (here: boolean) => (here ? this.back() : this.away())
    document.addEventListener('visibilitychange', () => seen(document.visibilityState !== 'hidden'))
    if (!isDesktop) {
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
    () => RELOCK_MINUTES,
    () => this.lockAll(),
  )
  private proven = false
  private grace: ReturnType<typeof setTimeout> | null = null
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
    this.prove()
    this.watch()
  }
  stillProven(locks: readonly Lock[]): boolean {
    if (!this.proven || !locks.length) return false
    this.open = new Set([...this.open, ...locks.map(keyOf)])
    return true
  }
  private prove(): void {
    this.unprove()
    this.proven = true
    this.grace = setTimeout(() => this.unprove(), RELOCK_MINUTES * MINUTE)
  }
  private unprove(): void {
    if (this.grace !== null) clearTimeout(this.grace)
    this.grace = null
    this.proven = false
  }
  close(locks: readonly Lock[]): void {
    this.unprove()
    const shut = new Set(locks.map(keyOf))
    if ([...shut].some((one) => this.open.has(one))) {
      this.open = new Set([...this.open].filter((one) => !shut.has(one)))
      this.shutting()
    }
  }
  lockAll(): void {
    this.relock.back()
    this.unprove()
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
    void import('../../accounts/src/api')
      .then(({ account }) => account.forgetWithSession(() => this.lockAll()))
      .catch(() => undefined)
    this.relock.watch()
  }
}
export const unlocks = new Unlocks()
