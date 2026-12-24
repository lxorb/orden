import { account } from './account.svelte'
import { api, type SignIn, turnedDown } from './client'
import type { AccountSettings } from './routes'
import { amend, asRecord, inTurn, isRecord, stored } from '../../platform/src/api'

interface Kept {
  patch: AccountSettings
  base: AccountSettings
}
interface Held {
  heard?: unknown
  holder: Record<string, unknown>
  owed: Record<string, unknown>
}
type Name = keyof AccountSettings
const KEY = 'orden:account-settings'
const ordered = (_: string, one: unknown) =>
  isRecord(one) ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => a.localeCompare(b))) : one
export const said = (value: unknown): string | undefined => JSON.stringify(value, ordered)
const partsOf = (value: unknown): Map<unknown, unknown> =>
  new Map(Array.isArray(value) ? value.map((one) => [said(one), one]) : Object.entries(asRecord(value)))
export function byPart(now: unknown, base: unknown, untouched: unknown, touched: unknown): unknown {
  if (said(now) === said(base)) return untouched
  const list = Array.isArray(now) || Array.isArray(untouched)
  if (!list && !isRecord(now) && !isRecord(untouched)) return touched
  const [here, was, kept, moved] = [partsOf(now), partsOf(base), partsOf(untouched), partsOf(touched)]
  const parts = [...new Set([...kept.keys(), ...moved.keys()])].flatMap((key) => {
    const from = said(here.get(key)) === said(was.get(key)) ? kept : moved
    return from.has(key) ? [[key, from.get(key)] as const] : []
  })
  return list ? parts.map(([, one]) => one) : Object.fromEntries(parts)
}
function over(owed: Kept, patch: AccountSettings, from: AccountSettings): Kept {
  const base: Record<string, unknown> = { ...owed.base }
  for (const name of Object.keys(patch) as Name[]) {
    base[name] = name in owed.patch ? byPart(patch[name], base[name], owed.patch[name], base[name]) : from[name]
  }
  return { patch: { ...owed.patch, ...patch }, base }
}
export const only = (settings: AccountSettings, names: readonly string[]): AccountSettings =>
  Object.fromEntries(Object.entries(settings).filter(([name]) => names.includes(name)))
function apart({ patch, base }: Kept, from: AccountSettings): Kept | null {
  const names = (Object.keys(patch) as Name[]).filter((name) => said(patch[name]) !== said(from[name]))
  return names.length ? { patch: only(patch, names), base: only(base, names) } : null
}
function heldIn(kept: unknown): Held {
  const { heard, holder, owed } = asRecord(kept)
  return { heard, holder: asRecord(holder), owed: asRecord(owed) }
}
const held = () => heldIn(stored(KEY))
function change(make: (held: Held) => Partial<Held>): void {
  amend(KEY, (was) => {
    const held = heldIn(was())
    return { ...held, ...make(held) }
  })
}
export function heardSettings({ heard } = held()): AccountSettings | undefined {
  const who = account.known?.id
  return isRecord(heard) && who && heard.who === who && isRecord(heard.settings) ? heard.settings : undefined
}
export class AccountOwed<N extends Name = Name> {
  sends = 0
  constructor(
    private readonly group: string,
    private readonly names: readonly N[],
    private readonly taken: (settings: Pick<AccountSettings, N>) => void,
    private readonly reset?: (owed: AccountSettings) => void,
  ) {
    account.forgetWithSession(() => change((held) => ({ ...this.keeping(held, '', null), heard: undefined })))
    account.holdsNoAccount(() => change((held) => this.keeping(held, '', null)))
  }
  private owing({ owed } = held()): Record<string, Kept> {
    return Object.fromEntries(
      Object.entries(asRecord(owed[this.group])).flatMap(([who, one]) =>
        isRecord(one) && isRecord(one.patch) ? [[who, { patch: one.patch, base: asRecord(one.base) }]] : [],
      ),
    )
  }
  private keeping(held: Held, who: string, kept: Kept | null): Pick<Held, 'owed'> {
    const rest = Object.entries(this.owing(held)).filter(([one]) => one !== who && one !== '')
    const all = Object.fromEntries([...rest, ...(kept ? [[who, kept] as const] : [])])
    return { owed: { ...held.owed, [this.group]: Object.keys(all).length ? all : undefined } }
  }
  get holder(): unknown {
    return held().holder[this.group]
  }
  heldBy(who: string): void {
    change(({ holder }) => ({ holder: { ...holder, [this.group]: who } }))
  }
  follows(): void {
    const who = account.user?.id
    const { holder, reset } = this
    if (!who || !reset || holder === who) return
    if (holder !== undefined) reset(this.mine?.patch ?? {})
    this.heldBy(who)
  }
  private get who(): string {
    return account.known?.id ?? ''
  }
  get unsaid(): boolean {
    const all = asRecord(held().owed[this.group])
    return [this.who, ''].some((who) => who in all && !(who in this.owing()))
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
  private hearing(held: Held, theirs: AccountSettings): Pick<Held, 'heard'> {
    const names: readonly string[] = this.names
    const rest = Object.entries(heardSettings(held) ?? {}).filter(([name]) => !names.includes(name))
    return { heard: { who: this.who, settings: { ...Object.fromEntries(rest), ...theirs } } }
  }
  take(remote: AccountSettings, asked = this.sends): boolean {
    if (this.standing || this.sends !== asked) return false
    const theirs = only(remote, this.names)
    if (this.who) change((held) => this.hearing(held, theirs))
    this.taken(theirs)
    return true
  }
  send(patch: Pick<AccountSettings, N>): void {
    this.sends++
    if (account.noAccountForSure) return
    const owed = over(this.mine ?? { patch: {}, base: {} }, patch, heardSettings() ?? {})
    change((held) => this.keeping(held, this.who, apart(owed, owed.base)))
    if (account.me) void this.settle(account.me)
  }
  async settle(me: SignIn): Promise<void> {
    this.follows()
    if (!this.standing) return
    await inTurn(
      () => `${KEY}:${this.group}:${this.who}`,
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
      async (error: unknown) => turnedDown(error) && (await import('./owed-settle')).oneByOne(me, kept),
    )
  }
  private answered(who: string, kept: Kept, answer: AccountSettings | true): void {
    if (this.who !== who) return
    const left = apart(this.mine ?? kept, kept.patch)
    const theirs = left || answer === true ? null : only(answer, this.names)
    change((held) => ({ ...this.keeping(held, who, left), ...(who && theirs && this.hearing(held, theirs)) }))
    if (theirs) this.taken(theirs)
  }
}
