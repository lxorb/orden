import { account } from './account.svelte'
import { api, type SignIn } from './client'
import type { AccountSettings } from './routes'
import { amend, forget, isRecord, keep, stored, storedText } from '../../platform/src/api'

interface Kept {
  who: string | null
  patch: AccountSettings
  base: AccountSettings
}
type Name = keyof AccountSettings
export const SETTINGS_HEARD = 'orden:settings-heard'
const said = (value: unknown) => JSON.stringify(value)
export const only = (settings: AccountSettings, names: string[]): AccountSettings =>
  Object.fromEntries(Object.entries(settings).filter(([name]) => names.includes(name)))
export function heardSettings(): AccountSettings | undefined {
  const kept = stored(SETTINGS_HEARD)
  const who = account.known?.id
  return isRecord(kept) && who && kept.who === who && isRecord(kept.settings) ? kept.settings : undefined
}
export class AccountOwed {
  sends = 0
  constructor(
    readonly key: string,
    readonly landed?: (settings: AccountSettings) => void,
    private readonly reset?: (owed: AccountSettings) => void,
  ) {
    account.forgetWithSession(() => {
      this.keep(null, null)
      forget(SETTINGS_HEARD)
    })
    account.holdsNoAccount(() => this.keep(null, null))
  }
  private owing(kept = stored(this.key)): Record<string, Kept> {
    if (!isRecord(kept)) return {}
    const read = (who: string, one: unknown): Kept | null =>
      isRecord(one) && isRecord(one.patch)
        ? { who: who || null, patch: one.patch, base: isRecord(one.base) ? one.base : {} }
        : null
    const all = isRecord(kept.owed) ? kept.owed : { [typeof kept.who === 'string' ? kept.who : '']: kept }
    return Object.fromEntries(
      Object.entries(all).flatMap(([who, one]) => {
        const held = read(who, one)
        return held ? [[who, held]] : []
      }),
    )
  }
  private keep(who: string | null, kept: { patch: AccountSettings; base: AccountSettings } | null): void {
    amend(this.key, (was) => {
      const rest = Object.entries(this.owing(was())).filter(
        ([one]) => one !== (who ?? '') && (who === null || one !== ''),
      )
      const owed = Object.fromEntries([
        ...rest.map(([one, { patch, base }]) => [one, { patch, base }] as const),
        ...(kept ? [[who ?? '', kept] as const] : []),
      ])
      return Object.keys(owed).length ? { owed } : undefined
    })
  }
  follows(): void {
    const who = account.user?.id
    if (!who || !this.reset) return
    const holder = storedText(`${this.key}:holder`)
    if (holder === who) return
    if (holder !== null) this.reset(this.held()?.patch ?? {})
    keep(`${this.key}:holder`, who)
  }
  get mine(): Kept | null {
    return this.held()
  }
  private held(): Kept | null {
    const owing = this.owing()
    const who = account.known?.id
    const mine = who ? owing[who] : undefined
    const unknown = owing['']
    if (!mine || !unknown) return mine ?? unknown ?? null
    return { who: mine.who, patch: { ...mine.patch, ...unknown.patch }, base: { ...unknown.base, ...mine.base } }
  }
  get standing(): boolean {
    return this.mine !== null
  }
  send(patch: AccountSettings): void {
    this.sends++
    if (account.noAccountForSure) return
    const mine = this.mine
    const base: Record<string, unknown> = { ...mine?.base }
    const heard = heardSettings() ?? {}
    for (const name of Object.keys(patch) as (keyof AccountSettings)[]) {
      if (!mine || !(name in mine.patch)) base[name] = heard[name]
    }
    this.keep(account.known?.id ?? mine?.who ?? null, { patch: { ...mine?.patch, ...patch }, base })
    if (account.me) void this.settle(account.me)
  }
  async settle(me: SignIn): Promise<void> {
    this.follows()
    const kept = this.mine
    if (!kept || !Object.keys(kept.patch).length) return
    const answer = await api.saveSettings(me, kept.patch, kept.base).then(
      (one): AccountSettings | boolean => one.settings,
      async (error: unknown) => (await import('./owed-settle')).retried(me, kept, error),
    )
    if (!answer) return
    const mine = this.held() ?? kept
    const rest = Object.keys(mine.patch).filter(
      (name) => said(mine.patch[name as Name]) !== said(kept.patch[name as Name]),
    )
    if (rest.length) {
      this.keep(mine.who, { patch: only(mine.patch, rest), base: only(mine.base, rest) })
      return
    }
    this.keep(mine.who, null)
    if (answer !== true) this.landed?.(answer)
  }
}
