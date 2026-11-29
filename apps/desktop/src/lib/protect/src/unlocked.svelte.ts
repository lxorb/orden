import { movedTo, relativeTo, samePath, isDesktop } from '../../platform/src/api'
import type { Lock } from './protection.svelte'

const RELOCK = 5 * 60_000
const keyOf = (lock: Pick<Lock, 'root' | 'key'>) => `${lock.root}\u0000${lock.key}`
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
  private timer: ReturnType<typeof setTimeout> | null = null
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
    this.grace = setTimeout(() => this.unprove(), RELOCK)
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
    this.settle()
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
  away(): void {
    this.settle()
    if (!this.open.size) return
    this.timer = setTimeout(() => this.lockAll(), RELOCK)
  }
  back(): void {
    this.settle()
  }
  private settle(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
  private watch(): void {
    if (this.watching) return
    this.watching = true
    void import('../../accounts/src/api')
      .then(({ account }) => account.forgetWithSession(() => this.lockAll()))
      .catch(() => undefined)
    if (typeof document === 'undefined') return
    document.addEventListener('visibilitychange', () =>
      document.visibilityState === 'hidden' ? this.away() : this.back(),
    )
    if (!isDesktop) {
      window.addEventListener('blur', () => this.away())
      window.addEventListener('focus', () => this.back())
      return
    }
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) =>
        getCurrentWindow().onFocusChanged(({ payload }) => (payload ? this.back() : this.away())),
      )
      .catch(() => undefined)
  }
}
export const unlocks = new Unlocks()
