import { untrack } from 'svelte'
import { portOf, unawaited } from '@orden/contracts'
import type { Here } from '../../held-database/src/api'
import { api, BASE, fromServer, SignIn } from './client'
import type { Face, Presence } from './face'
import type { Account, Guest } from './routes'
import { arriving, Settling } from './arriving.svelte'
import {
  fetchPicturesWith,
  found,
  heardElsewhere,
  InOrder,
  isNative,
  isRecord,
  isString,
  Kept,
  recordOf,
  fetchInTime,
  forget,
  keep,
  amend,
  asRecord,
  retrying,
  stored,
  storedText,
  without,
  quietly,
} from '../../platform/src/api'
import { closeHeld, Left, prompt } from '../../ui-kit/src/api'
import { type Asked, joinInTurn, SignInForm } from './sign-in-form.svelte'
import { oweSignOut, saySignOuts } from './sign-outs-owed'
import { SpaceList } from './space-list.svelte'

const STORAGE_KEY = 'orden:session'
const LAST_KNOWN = 'orden:account-known'
const BEFORE_KNOWN = ['orden:todos-owner', 'orden:session-owner']
const CHAT_SPACES = 'orden:chat-spaces'
const OLD_KEYS = [CHAT_SPACES, ...BEFORE_KNOWN]
const BECAME = 'orden:guests-became'
const NOBODY = ''
const idsIn = (saved: unknown): Held['chats'] => (Array.isArray(saved) ? saved.filter(isString) : undefined)
interface Known {
  id: string
  name: string | null
  email: string
}
export function called({ name, email }: Pick<Known, 'name' | 'email'>): string {
  const chosen = name?.trim()
  if (chosen) return chosen
  return email.split('@')[0] ?? email
}
interface Held {
  token: string
  who: string
  known: Known | null
  chats: readonly string[] | undefined
}
interface SignedIn {
  user?: Account | null | undefined
  guest?: Guest | null | undefined
}
const GUEST = 'guest:'
const guestId = (guest: Guest): string => GUEST + guest.id
function knownIn(saved: unknown): Known | null {
  if (!isRecord(saved) || !isString(saved.id) || !isString(saved.email)) return null
  return { id: saved.id, email: saved.email, name: isString(saved.name) ? saved.name : null }
}
function heldIn(saved: unknown, token: string): Held | null {
  const last = saved ?? { token, who: BEFORE_KNOWN.map(storedText).find(isString) }
  if (!isRecord(last) || last.token !== token || !isString(last.who)) return null
  return { token, who: last.who, known: knownIn(last.known), chats: idsIn(last.chats ?? stored(CHAT_SPACES)) }
}
export type End = 'told' | 'deleted' | 'expired'
export type Ended = (how: End, user: string | null, here: boolean) => unknown
const FIRST_ASKS = { waits: { first: 400, most: 2_500 }, tries: 4 }
const LATER_ASKS = { waits: { first: 20_000, most: 120_000 } }
function rejected(error: unknown): boolean {
  return fromServer(error) && error.status === 401
}
function statusOf(error: unknown): number | null {
  return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : null
}
const LEFT_RECORD = 'orden:left-record'
declare const claimed: unique symbol
export interface Claimed {
  readonly who: string
  readonly isStoreStale: boolean
  readonly [claimed]: true
}
function claims(who: string, ownerNow: (owner: string) => string): Claimed | null {
  const { account, isStoreStale } = asRecord(stored(LEFT_RECORD))
  if (account === who) return { who, isStoreStale: isStoreStale === true } as Claimed
  const guest = isString(account) && ownerNow(account) === who ? { from: account } : {}
  if (amend(LEFT_RECORD, () => ({ account: who, mirrors: {}, isStoreStale: true, ...guest }))) {
    return { who, isStoreStale: true } as Claimed
  }
  forget(LEFT_RECORD)
  return null
}
export function storeRenewed({ who }: Claimed): void {
  const { account, ...left } = asRecord(stored(LEFT_RECORD))
  if (account === who) amend(LEFT_RECORD, () => ({ ...left, account, isStoreStale: undefined }))
}
function guestLeft(): string | null {
  const { from } = asRecord(stored(LEFT_RECORD))
  return isString(from) ? from : null
}
class Holder extends SpaceList {
  private sitting = $state.raw<{ readonly token: string | null }>({ token: null })
  get token(): string | null {
    return this.sitting.token
  }
  set token(token: string | null) {
    if (token !== this.token) this.sitting = { token }
  }
  question(): Asked {
    const { sitting } = this
    const saved = storedText(STORAGE_KEY)
    return { stands: () => this.sitting === sitting && storedText(STORAGE_KEY) === saved }
  }
  private holder = $state.raw<Account | null>(null)
  private held = $state.raw<Held | null>(null)
  private wishes = $state.raw<readonly Partial<Account>[]>([])
  private readonly shown = $derived(
    this.wishes.reduce<Account | null>((user, wish) => user && { ...user, ...wish }, this.holder),
  )
  get user(): Account | null {
    return this.shown
  }
  set user(next: Account | null) {
    this.holder = next
    this.hold()
  }
  private visitor = $state.raw<Guest | null>(null)
  get guest(): Guest | null {
    return this.visitor
  }
  heardGuest(guest: Guest) {
    if (!this.token || (this.who ?? guestId(guest)) !== guestId(guest)) return
    this.visitor = guest
    this.hold()
  }
  get guestLeft(): string | null {
    return guestLeft()
  }
  private readonly became = new Kept(BECAME, (saved) => recordOf(saved, isString))
  readonly who = $derived.by((): string | null => {
    if (this.user) return this.user.id
    if (this.guest) return guestId(this.guest)
    return this.token && this.held?.token === this.token ? this.held.who : null
  })
  readonly guestWho = $derived(this.who?.startsWith(GUEST) ? this.who : undefined)
  readonly accountId = $derived(this.who?.startsWith(GUEST) ? null : this.who)
  ownerNow(owner: string): string {
    const now = this.became.value[owner] ?? owner
    return this.became.value[now] ?? now
  }
  isGone(owner: string): boolean {
    return this.ownerNow(owner) === NOBODY
  }
  comesBack(owner: string): boolean {
    return !this.sessionLookedFor || !this.ownerNow(owner).startsWith(GUEST)
  }
  private hold() {
    const { token, holder: user } = this
    const who = user?.id ?? (this.guest && guestId(this.guest))
    const known = user && { id: user.id, email: user.email, name: user.name }
    this.keepHeld(token && who ? { token, who, known, chats: this.held?.chats } : null)
    this.claim()
  }
  claim(): Claimed | null {
    const saved = storedText(STORAGE_KEY)
    return this.who === null || (saved !== null && saved !== this.token) ? null : this.claims(this.who)
  }
  private claims(who: string): Claimed | null {
    return claims(who, (owner) => this.ownerNow(owner))
  }
  private keepHeld(held: Held | null) {
    this.held = held
    if (!this.holdsSession) return
    amend(LAST_KNOWN, () => held ?? undefined)
    for (const key of OLD_KEYS) forget(key)
  }
  private signedInAs(token: string, { user = null, guest = null }: SignedIn) {
    this.token = token
    this.holder = user
    this.visitor = guest
    this.hold()
  }
  protected get chatsKept(): Held['chats'] {
    return this.sessionLookedFor && !this.token ? [] : this.held?.chats
  }
  protected set chatsKept(chats) {
    if (this.held) this.keepHeld({ ...this.held, chats })
  }
  private presence = $state.raw<() => Presence>(() => 'active')
  get here(): Presence {
    return this.presence()
  }
  hereFrom(presence: () => Presence) {
    this.presence = presence
  }
  readonly form = new SignInForm(this)
  readonly settling = new Settling()
  restoring = $state(false)
  private lookedFor: () => void = () => undefined
  private sessionLookedFor = $state(false)
  readonly looked = new Promise<void>((done) => {
    this.lookedFor = () => {
      this.sessionLookedFor = true
      done()
    }
  })
  get noAccountForSure(): boolean {
    return this.sessionLookedFor && !this.user && (!this.token || !!this.guest)
  }
  get holdsSession(): boolean {
    return this.token === storedText(STORAGE_KEY)
  }
  whoIsIn(): string | null | undefined {
    if (!this.holdsSession) return undefined
    return this.user?.id ?? (this.noAccountForSure ? null : undefined)
  }
  readonly signedIn = $derived(!!this.token && (!!this.user || !!this.guest))
  readonly signIn = $derived(this.token ? new SignIn(this.token, () => this.token) : null)
  readonly me = $derived(this.user ? this.signIn : null)
  readonly unreached = $derived(!!this.token && !this.user && !this.guest)
  private readonly owesWhole = $derived(!!this.token && !this.guest && !this.user?.nicks)
  readonly known = $derived<Known | null>(this.user ?? (this.unreached ? (this.held?.known ?? null) : null))
  readonly name = $derived(this.known ? called(this.known) : (this.guest?.name ?? null))
  readonly syncable = $derived(this.signedIn && !this.settling.on)
  private readonly alsoForget = new Set<Ended>()
  forgetWithSession(clear: Ended) {
    this.alsoForget.add(clear)
  }
  private readonly alsoFollow = new Set<() => void>()
  followsSession(go: () => void) {
    this.alsoFollow.add(go)
  }
  private readonly unheard = new Set<() => void>()
  holdsNoAccount(clear: () => void) {
    this.unheard.add(clear)
    if (this.noAccountForSure) clear()
  }
  private heardNoAccount() {
    for (const clear of this.unheard) clear()
  }
  private leaving = (end: () => undefined): Promise<void> => {
    end()
    return Promise.resolve()
  }
  leavesThrough(leaving: (end: () => undefined) => Promise<void>) {
    this.leaving = leaving
  }
  private following = false
  private followElsewhere() {
    if (this.following) return
    this.following = true
    heardElsewhere([STORAGE_KEY], () => this.goWithDevice())
    saySignOuts()
  }
  private store(token: string | null) {
    const before = storedText(STORAGE_KEY)
    if (before && before !== token) oweSignOut(before)
    if (token) keep(STORAGE_KEY, token)
    else forget(STORAGE_KEY)
  }
  private goWithDevice() {
    const saved = storedText(STORAGE_KEY)
    if (saved === this.token) return
    this.became.reread()
    this.leaveFor(saved, saved && heldIn(stored(LAST_KNOWN), saved)?.who)
    if (!saved) return
    this.nobody()
    this.entered()
    unawaited(this.lookForSession())
    for (const go of this.alsoFollow) go()
  }
  async restore() {
    this.followElsewhere()
    this.restoring = true
    try {
      await this.lookForSession()
    } finally {
      this.restoring = false
      this.lookedFor()
      this.keepOnlyOwed()
    }
  }
  private async lookForSession() {
    const saved = storedText(STORAGE_KEY)
    if (!saved) {
      this.heardNoAccount()
      return
    }
    this.held = heldIn(stored(LAST_KNOWN), saved)
    this.token = saved
    this.claim()
    this.lookedFor()
    if (!(await found(async () => (await this.asked(saved)) || null, FIRST_ASKS))) this.askLater()
  }
  private meeting: Promise<boolean> | null = null
  async reached(): Promise<boolean> {
    if (this.token && this.unreached) await (this.meeting ?? this.met(this.token))
    return !this.unreached
  }
  private met(token: string): Promise<boolean> {
    const meeting = this.meet(token).finally(() => {
      if (this.meeting === meeting) this.meeting = null
    })
    this.meeting = meeting
    return meeting
  }
  private async asked(token: string): Promise<boolean> {
    if (!(await this.met(token))) return false
    if (this.token !== token) return true
    await this.loadSpaces().catch(quietly)
    return this.token !== token || this.signedIn
  }
  private async meet(token: string): Promise<boolean> {
    const newest = this.reading()
    try {
      const who = await api.me(token)
      if (this.token !== token) return true
      if (newest()) {
        this.signedInAs(token, who)
        if (!this.user) this.heardNoAccount()
      }
      if (this.user) this.settling.goOn(this.user.id)
    } catch (error) {
      if (!rejected(error)) return false
      await joinInTurn(() => Promise.resolve())
      if (this.token !== token) return true
      if (this.holdsSession) this.forget('expired')
      else this.goWithDevice()
    }
    return true
  }
  async recheck(): Promise<void> {
    const token = this.token
    if (token) await this.asked(token)
  }
  signedOutBy(error: unknown): boolean {
    if (error instanceof Left) return true
    if (statusOf(error) !== 401) return false
    void this.recheck()
    return true
  }
  async reread(): Promise<void> {
    const newest = this.reading()
    const who = this.me && (await api.me(this.me).catch(quietly))
    if (who?.user && newest()) this.user = who.user
  }
  private readonly answers = new InOrder()
  private lastChange: Promise<unknown> = Promise.resolve()
  private reading(): () => boolean {
    const newest = this.answers.ask()
    return () => !this.wishes.length && newest()
  }
  private async whole(token: string, user: Account): Promise<Account> {
    if (user.nicks) return user
    const who = (await api.me(token).catch(quietly))?.user
    return who?.id === user.id ? who : user
  }
  private leaveFor(token: string | null, next: string | null | undefined) {
    const { who } = this
    if (!this.token || this.token === token || (who !== null && this.ownerNow(who) === next)) return
    this.forget('expired')
  }
  private entered() {
    this.form.done()
    arriving.begin()
  }
  async arrive(
    asked: Asked,
    token: string,
    { user, guest }: SignedIn,
    { was }: { was?: string | undefined } = {},
  ): Promise<boolean> {
    if (user) user = await this.whole(token, user)
    if (!asked.stands()) {
      oweSignOut(token)
      return false
    }
    if (user) {
      const { id } = user
      this.became.change((names) => ({ ...without(names, id), ...(was ? { [was]: id } : {}) }))
    }
    const who = user?.id ?? (guest ? guestId(guest) : null)
    this.leaveFor(token, who)
    if (who !== null) this.claims(who)
    if (user) this.settling.begin(user.id)
    this.signedInAs(token, { user, guest })
    amend(LAST_KNOWN, () => this.held ?? undefined)
    this.store(token)
    this.entered()
    this.askLater()
    const listed = this.loadSpaces().catch(quietly)
    if (user) await listed
    return true
  }
  ending(): () => undefined {
    const { token } = this
    return () => void (this.token === token && this.signOut())
  }
  async signOut(how: End | 'asked' = 'told') {
    if (how === 'asked' && this.signedIn) {
      await this.leaving(this.ending())
      return
    }
    if (this.token) oweSignOut(this.token)
    this.forget(how === 'asked' ? 'told' : how)
  }
  async leave() {
    const leaving = portOf('account.signingOut')
    await (leaving.ok ? leaving.value.signOut() : this.signOut('asked'))
  }
  async change(work: () => Promise<Partial<Account>>, wish: Partial<Account> = {}) {
    this.wishes = [...this.wishes, wish]
    const changed = this.lastChange.then(work)
    this.lastChange = changed.catch(quietly)
    try {
      const facts = await changed
      if (this.holder) this.user = { ...this.holder, ...facts }
    } finally {
      this.wishes = this.wishes.filter((one) => one !== wish)
      this.answers.past()
      unawaited(this.me ? this.reread() : this.recheck())
    }
  }
  async rename(name: string) {
    const { signIn } = this
    if (!signIn) return
    await this.change(async () => {
      const who = await api.rename(signIn, name)
      if (who.guest) this.heardGuest(who.guest)
      return who.user ?? {}
    })
  }
  private readonly asking = retrying(() => void this.askAgain(), LATER_ASKS)
  private askLater() {
    if (this.owesWhole) this.asking.again()
    else this.asking.rest()
  }
  private async askAgain() {
    if (this.token && this.owesWhole) await this.asked(this.token)
    this.askLater()
  }
  private forget(ended: End) {
    const { who, accountId: user, holdsSession: here } = this
    const how = who !== null && this.isGone(who) ? 'deleted' : ended
    if (!isNative) amend('orden:left-behind', (was) => ((was() ?? user) === user ? (user ?? '') : ''))
    if (how === 'deleted' && user) this.became.change((names) => ({ ...names, [user]: NOBODY }))
    else this.became.reread()
    this.asking.rest()
    arriving.settled()
    this.settling.leave()
    this.form.forget()
    this.nobody()
    this.forgetSpaces()
    prompt.dismissAll()
    closeHeld()
    try {
      const cleared = [...this.alsoForget].map((clear) => clear(how, user, here))
      void Promise.allSettled(cleared).then(() => this.keepOnlyOwed())
    } finally {
      if (here) {
        this.store(null)
        for (const key of [LAST_KNOWN, ...OLD_KEYS]) forget(key)
      }
    }
  }
  private keepOnlyOwed() {
    if (isNative) return
    void import('../../held-database/src/api').then((held) => held.keepOnlyOwed(() => this.whoseStays())).catch(quietly)
  }
  private whoseStays(): Here | undefined {
    const account = this.whoIsIn()
    return account === undefined ? undefined : { account, owners: [this.who, this.guestLeft] }
  }
  private nobody() {
    this.settling.stop()
    this.token = null
    this.holder = null
    this.visitor = null
    this.held = null
    this.wishes = []
    this.lastChange = Promise.resolve()
  }
}
export const account = new Holder()
export function ownFace(): Face | null {
  const { name, known, user } = account
  if (!name) return null
  return { name, avatar: user?.avatar ?? null, ...(known ? { key: known.id } : {}) }
}
export function whenSignedIn(run: () => void): void {
  $effect.root(() => {
    $effect(() => {
      if (account.me) untrack(run)
    })
  })
}
fetchPicturesWith(
  async (hash) =>
    (await account.signIn?.ask(async (token) => {
      const headers = { authorization: `Bearer ${token}` }
      const response = await fetchInTime(`${BASE}/i/${hash}`, { headers })
      return response.ok ? await response.blob() : null
    })) ?? null,
  () => !!account.token,
)
