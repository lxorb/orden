import { unawaited, untilLoaded } from '@orden/contracts'
import {
  forget,
  heardElsewhere,
  invoke,
  isDesktop,
  keep,
  type KeyFor,
  movedTo,
  relativeTo,
  samePath,
  storedKeys,
  storedText,
  whenQuiet,
  windows,
} from '../../platform/src/api'
import type { Lock } from './protection.svelte'

const MINUTE = 60_000
const RELOCK_MINUTES = 5
const keyOf = (lock: Pick<Lock, 'root' | 'key'>) => `${lock.root}\u0000${lock.key}`
const SEEN_EVERY = 20_000
const WHOLE = ''
type Name = 'orden:pass-lock' | 'orden:protect-lock'
export class Relock {
  private readonly soon = whenQuiet(
    () => this.look(this.here),
    () => this.untilLook(),
  )
  private marks = $state.raw<Readonly<Record<string, string | null>>>({})
  private here = true
  private seenAt = 0
  private watching = false
  constructor(
    private readonly name: Name,
    private readonly minutes: () => number,
    private readonly shut: (locks: readonly string[], machineLeft: boolean) => void,
    private readonly line: Pick<typeof windows, 'ring' | 'reads'> = windows,
  ) {}
  private at(lock: string): KeyFor<Name> {
    return `${this.name}:${lock}`
  }
  get open(): string[] {
    return Object.keys(this.marks).filter((lock) => this.stands(lock))
  }
  stands(lock = WHOLE): boolean {
    const mark = this.marks[lock]
    return mark !== undefined && (mark === null || mark === storedText(this.at(lock)))
  }
  opened(locks: readonly string[] = [WHOLE]): void {
    this.watch()
    const marks = { ...this.marks }
    for (const lock of locks) {
      if (this.stands(lock)) continue
      if (storedText(this.at(lock)) === null) keep(this.at(lock), crypto.randomUUID(), true)
      marks[lock] = storedText(this.at(lock))
    }
    this.marks = marks
    this.seen()
  }
  lock(locks?: readonly string[], machineLeft = false): void {
    const marks = locks?.flatMap((lock) => [this.marks[lock], storedText(this.at(lock))])
    for (const key of storedKeys()) {
      if (key.startsWith(this.at('')) && (!marks || marks.includes(storedText(key)))) forget(key)
    }
    forget(this.seenKey)
    this.seen()
    this.line.ring('locks')
    this.close(locks ?? Object.keys(this.marks), machineLeft)
  }
  renamed(to: (lock: string) => string): void {
    const all = Object.entries(this.marks)
    for (const [lock, mark] of all) {
      if (mark !== null && to(lock) !== lock && this.stands(lock)) keep(this.at(to(lock)), mark, true)
    }
    this.marks = Object.fromEntries(all.map(([lock, mark]) => [to(lock), mark]))
  }
  moved(here: boolean): void {
    const was = this.here
    this.here = here
    this.look(was || here)
  }
  private readonly rung = (): void => {
    const gone = Object.keys(this.marks).filter((lock) => this.marks[lock] === null || !this.stands(lock))
    if (gone.length) this.close(gone)
  }
  private get any(): boolean {
    return Object.keys(this.marks).length > 0
  }
  private close(locks: readonly string[], machineLeft = false): void {
    const held = locks.filter((lock) => lock in this.marks)
    this.marks = Object.fromEntries(Object.entries(this.marks).filter(([lock]) => !held.includes(lock)))
    if (!this.any) this.soon.cancel()
    this.shut(held, machineLeft)
  }
  private leave(): void {
    if (this.minutes() > 0) this.lock(undefined, true)
  }
  private look(here: boolean): void {
    if (!this.any) return
    if (this.left() <= 0) this.lock()
    else if (here) this.seen()
    else this.wait()
  }
  private get seenKey() {
    return `${this.name}-seen` as const
  }
  private left(): number {
    const minutes = this.minutes()
    const seenAt = Math.max(this.seenAt, Number(storedText(this.seenKey)))
    return minutes > 0 ? seenAt + minutes * MINUTE - Date.now() : Number.POSITIVE_INFINITY
  }
  private seen(): void {
    this.seenAt = Date.now()
    keep(this.seenKey, String(this.seenAt), true)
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
    if (this.watching) return
    this.watching = true
    this.line.reads('locks', this.rung)
    heardElsewhere([this.seenKey], this.rung)
    if (typeof document === 'undefined') return
    const seen = (here: boolean) => this.moved(here)
    if (!isDesktop) {
      document.addEventListener('visibilitychange', () => seen(document.visibilityState !== 'hidden'))
      window.addEventListener('blur', () => seen(false))
      window.addEventListener('focus', () => seen(true))
      window.addEventListener('orden-left', () => this.leave())
      return
    }
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().onFocusChanged(({ payload }) => seen(payload)))
      .catch(() => undefined)
    const heard = () => invoke('left_heard', { lock: this.name })
    void import('../../windows/src/api')
      .then(({ hearHere }) =>
        hearHere('orden://left', () => {
          this.leave()
          unawaited(heard())
        }),
      )
      .then(heard)
      .catch(() => undefined)
  }
}
const PROOF = WHOLE
class Unlocks {
  revision = $state(0)
  private agents = $state<ReadonlySet<string>>(new Set())
  private session = new AbortController()
  private readonly relock = new Relock(
    'orden:protect-lock',
    () => RELOCK_MINUTES,
    (locks) => this.shutThe(locks),
  )
  private provenUntil = 0
  private watching = false
  get held(): AbortSignal {
    return this.session.signal
  }
  get any(): boolean {
    return this.relock.open.some((one) => one !== PROOF)
  }
  has(lock: Pick<Lock, 'root' | 'key'>): boolean {
    return this.relock.stands(keyOf(lock))
  }
  shut(locks: readonly Lock[]): boolean {
    return locks.some((one) => !this.has(one))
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
  unlock(locks: readonly Lock[]): void {
    if (!locks.length) return
    this.provenUntil = Date.now() + RELOCK_MINUTES * MINUTE
    this.watch()
    this.relock.opened([PROOF, ...locks.map(keyOf)])
    this.revision++
  }
  stillProven(locks: readonly Lock[]): boolean {
    if (Date.now() >= this.provenUntil || !this.relock.stands(PROOF) || !locks.length) return false
    this.relock.opened(locks.map(keyOf))
    this.revision++
    return true
  }
  close(locks: readonly Lock[]): void {
    this.relock.lock([PROOF, ...locks.map(keyOf)])
  }
  lockAll(): void {
    this.relock.lock()
  }
  private shutThe(locks: readonly string[]): void {
    if (!locks.some((one) => one !== PROOF)) return
    this.agents = new Set([...this.agents].filter((one) => !locks.includes(one)))
    this.revision++
    this.session.abort()
    this.session = new AbortController()
  }
  private remapped(to: (root: string, key: string) => Pick<Lock, 'root' | 'key'> | null): void {
    const named = (one: string) => {
      const [root = '', key = ''] = one.split('\u0000')
      const now = to(root, key)
      return now ? keyOf(now) : one
    }
    this.relock.renamed(named)
    this.agents = new Set([...this.agents].map(named))
    this.revision++
  }
  moved(from: string, to: string, root: string | null): void {
    if (root === null || !this.any) return
    const was = relativeTo(root, from)
    const now = relativeTo(root, to)
    this.remapped((at, key) => {
      const moved = key && samePath(at, root) ? movedTo(key, was, now, root) : null
      return moved === null ? null : { root: at, key: moved }
    })
  }
  spaceMoved(from: string, to: string): void {
    if (!this.any) return
    this.remapped((at, key) => (samePath(at, from) ? { root: to, key } : null))
  }
  private watch(): void {
    if (this.watching) return
    this.watching = true
    void untilLoaded(() => import('../../accounts/src/api')).then(({ account }) =>
      account.forgetWithSession(() => this.lockAll()),
    )
  }
}
export const unlocks = new Unlocks()
