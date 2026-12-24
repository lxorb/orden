import { account } from './account.svelte'
import { api, type SignIn, turnedDown } from './client'
import type { AccountSettings } from './routes'
import { amend, forget, inTurn, isRecord, keep, stored, storedText } from '../../platform/src/api'

interface Kept {
  patch: AccountSettings
  base: AccountSettings
}
type Name = keyof AccountSettings
const SETTINGS_HEARD = 'orden:settings-heard'
const ordered = (_: string, one: unknown) =>
  isRecord(one) ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => a.localeCompare(b))) : one
export const said = (value: unknown): string | undefined => JSON.stringify(value, ordered)
const listed = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const fieldsOf = (value: unknown) => (isRecord(value) ? value : {})
function mayHold(base: unknown, was: unknown, now: unknown): unknown {
  if (said(now) === said(base)) return was
  if (Array.isArray(was) || Array.isArray(now)) {
    const lies = (list: unknown) => {
      const all = new Set(listed(list).map(said))
      return (one: unknown) => all.has(said(one))
    }
    const [inBase, inWas, inNow] = [lies(base), lies(was), lies(now)]
    return [
      ...listed(base).filter((one) => !inNow(one) || inWas(one)),
      ...listed(was).filter((one) => !inNow(one) && !inBase(one)),
    ]
  }
  if (!isRecord(was) && !isRecord(now)) return base
  const [from, past, next] = [fieldsOf(base), fieldsOf(was), fieldsOf(now)]
  return Object.fromEntries(
    Object.keys({ ...from, ...past, ...next }).map((key) => [
      key,
      said(next[key]) === said(from[key]) ? past[key] : from[key],
    ]),
  )
}
function over(owed: Kept, patch: AccountSettings, from: AccountSettings): Kept {
  const base: Record<string, unknown> = { ...owed.base }
  for (const name of Object.keys(patch) as Name[]) {
    base[name] = name in owed.patch ? mayHold(base[name], owed.patch[name], patch[name]) : from[name]
  }
  return { patch: { ...owed.patch, ...patch }, base }
}
export const only = (settings: AccountSettings, names: readonly string[]): AccountSettings =>
  Object.fromEntries(Object.entries(settings).filter(([name]) => names.includes(name)))
function apart({ patch, base }: Kept, from: AccountSettings): Kept | null {
  const names = (Object.keys(patch) as Name[]).filter((name) => said(patch[name]) !== said(from[name]))
  return names.length ? { patch: only(patch, names), base: only(base, names) } : null
}
export function heardSettings(): AccountSettings | undefined {
  const kept = stored(SETTINGS_HEARD)
  const who = account.known?.id
  return isRecord(kept) && who && kept.who === who && isRecord(kept.settings) ? kept.settings : undefined
}
export class AccountOwed<N extends Name = Name> {
  sends = 0
  constructor(
    readonly key: string,
    private readonly names: readonly N[],
    private readonly taken: (settings: Pick<AccountSettings, N>) => void,
    private readonly reset?: (owed: AccountSettings) => void,
  ) {
    account.forgetWithSession(() => {
      this.keep('', null)
      forget(SETTINGS_HEARD)
    })
    account.holdsNoAccount(() => this.keep('', null))
  }
  private owing(kept = stored(this.key)): Record<string, Kept> {
    if (!isRecord(kept)) return {}
    const all = isRecord(kept.owed) ? kept.owed : { [typeof kept.who === 'string' ? kept.who : '']: kept }
    return Object.fromEntries(
      Object.entries(all).flatMap(([who, one]) =>
        isRecord(one) && isRecord(one.patch) ? [[who, { patch: one.patch, base: fieldsOf(one.base) }]] : [],
      ),
    )
  }
  private keep(who: string, kept: Kept | null): void {
    amend(this.key, (was) => {
      const rest = Object.entries(this.owing(was())).filter(([one]) => one !== who && one !== '')
      const owed = Object.fromEntries([...rest, ...(kept ? [[who, kept] as const] : [])])
      return Object.keys(owed).length ? { owed } : undefined
    })
  }
  follows(): void {
    const who = account.user?.id
    if (!who || !this.reset) return
    const holder = storedText(`${this.key}:holder`)
    if (holder === who) return
    if (holder !== null) this.reset(this.mine?.patch ?? {})
    keep(`${this.key}:holder`, who)
  }
  private get who(): string {
    return account.known?.id ?? ''
  }
  get mine(): Kept | null {
    const { who } = this
    const { [who]: mine, '': unknown } = this.owing()
    return who && mine && unknown ? over(mine, unknown.patch, unknown.base) : (mine ?? unknown ?? null)
  }
  get standing(): boolean {
    return this.mine !== null
  }
  receive(remote: AccountSettings): boolean {
    this.follows()
    if (this.take(remote)) return true
    if (account.me) void this.settle(account.me)
    return false
  }
  take(remote: AccountSettings, asked = this.sends): boolean {
    if (this.standing || this.sends !== asked) return false
    const { who } = this
    const names: readonly string[] = this.names
    const theirs = only(remote, names)
    const rest = Object.entries(heardSettings() ?? {}).filter(([name]) => !names.includes(name))
    if (who) amend(SETTINGS_HEARD, () => ({ who, settings: { ...Object.fromEntries(rest), ...theirs } }))
    this.taken(theirs)
    return true
  }
  send(patch: Pick<AccountSettings, N>): void {
    this.sends++
    if (account.noAccountForSure) return
    const owed = over(this.mine ?? { patch: {}, base: {} }, patch, heardSettings() ?? {})
    this.keep(this.who, apart(owed, owed.base))
    if (account.me) void this.settle(account.me)
  }
  async settle(me: SignIn): Promise<void> {
    this.follows()
    if (!this.standing) return
    await inTurn(
      () => `${this.key}:${this.who}`,
      async (turn) => {
        const { who, mine: kept } = this
        if (!kept) return
        const answer = await turn.write(() => this.saved(me, kept))
        if (answer) await turn.write(() => this.answered(who, kept, answer))
      },
    )
  }
  private saved(me: SignIn, kept: Kept): Promise<AccountSettings | boolean> {
    return api.saveSettings(me, kept.patch, kept.base).then(
      (one) => one?.settings ?? true,
      async (error: unknown) => turnedDown(error) && (await import('./owed-settle')).retried(me, kept, error),
    )
  }
  private answered(who: string, kept: Kept, answer: AccountSettings | true): void {
    if (this.who !== who) return
    this.keep(who, apart(this.mine ?? kept, kept.patch))
    if (answer !== true) this.take(answer)
  }
}
