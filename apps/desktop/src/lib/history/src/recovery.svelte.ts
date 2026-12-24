import { AccountOwed, type AccountSettings } from '../../accounts/src/api'
import { DEFAULT_DAYS, DEFAULT_MINUTES, keepDays, SNAPSHOT_MINUTES, snapshotMinutes } from '../../snapshots/src/api'
import { invoke, isRecord, Kept, keepVersion } from '../../platform/src/api'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'

const STORAGE_KEY = 'orden:recovery'
const OWED_KEY = 'orden:recovery-owed'
const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
const recoveryIn = (saved: unknown) =>
  isRecord(saved)
    ? { every: snapshotMinutes(saved.every), days: keepDays(saved.days) }
    : { every: DEFAULT_MINUTES as number, days: DEFAULT_DAYS as number }
class Recovery {
  private readonly kept = new Kept(STORAGE_KEY, recoveryIn, { heard: () => this.heard() })
  private ticker: ReturnType<typeof setInterval> | undefined
  private sweeper: ReturnType<typeof setInterval> | undefined
  private taken: Record<string, number> = {}
  get every(): number {
    return this.kept.value.every
  }
  get days(): number {
    return this.kept.value.days
  }
  restore() {
    this.kept.reread()
  }
  private heard() {
    if (this.sweeper === undefined) return
    this.retime()
    void this.sweep()
  }
  start(): () => void {
    this.taken = {}
    this.retime()
    void this.sweep()
    this.sweeper = setInterval(() => void this.sweep(), DAY)
    return () => {
      clearInterval(this.ticker)
      clearInterval(this.sweeper)
      this.ticker = undefined
      this.sweeper = undefined
    }
  }
  setEvery(minutes: number) {
    const wanted = SNAPSHOT_MINUTES.find((one) => one === minutes)
    if (wanted === undefined || wanted === this.every) return
    this.change({ every: wanted })
    this.retime()
    this.share({ recoveryEvery: wanted })
  }
  setDays(days: number) {
    const wanted = keepDays(days)
    if (wanted === this.days) return
    this.change({ days: wanted })
    void this.sweep()
    this.share({ recoveryDays: wanted })
  }
  receive(remote: AccountSettings) {
    this.owed.receive(remote)
  }
  private take(remote: AccountSettings) {
    const every = remote.recoveryEvery
    if (typeof every === 'number' && snapshotMinutes(every) === every && every !== this.every) {
      this.change({ every })
      this.retime()
    }
    const days = remote.recoveryDays
    if (typeof days === 'number' && keepDays(days) === days && days !== this.days) {
      this.change({ days })
      void this.sweep()
    }
  }
  async keep(path: string, content: string): Promise<boolean> {
    return !content.trim() || (await keepVersion(path, content))
  }
  async putBack(text: string, tab: Tab): Promise<boolean> {
    if (tab.path === null || !(await this.keep(tab.path, tab.note.text))) return false
    await workspace.restoreVersion(text, tab)
    return true
  }
  private async snapshot() {
    const now: Record<string, number> = {}
    for (const { key, path, text, revision } of workspace.worthKeeping) {
      const kept = !revision || this.taken[key] === revision || (await this.keep(path, text))
      if (kept) now[key] = revision
    }
    this.taken = now
  }
  private async sweep() {
    await invoke<number>('purge_snapshots', { days: this.days }).catch(() => 0)
  }
  private retime() {
    clearInterval(this.ticker)
    this.ticker = undefined
    if (!this.every) return
    this.ticker = setInterval(() => void this.snapshot(), this.every * MINUTE)
  }
  private readonly owed = new AccountOwed(
    OWED_KEY,
    ['recoveryEvery', 'recoveryDays'],
    (remote) => this.take(remote),
    (owed) => this.backToDefaults(owed),
  )
  private backToDefaults(owed: AccountSettings) {
    this.change({ every: snapshotMinutes(owed.recoveryEvery), days: keepDays(owed.recoveryDays) })
    if (this.sweeper !== undefined) this.retime()
  }
  private share(patch: AccountSettings) {
    this.owed.send(patch)
  }
  private change(patch: Partial<{ every: number; days: number }>) {
    this.kept.change((now) => ({ ...now, ...patch }))
  }
}
export const recovery = new Recovery()
