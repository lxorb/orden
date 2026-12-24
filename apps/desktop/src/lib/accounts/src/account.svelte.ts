import { untrack } from 'svelte'
import { portOf, unawaited } from '@orden/contracts'
import { api, ApiError, BASE, fromServer, SignIn } from './client'
import type { Presence } from './face'
import type { Account, Guest, RemoteSpace } from './routes'
import { arriving } from './arriving.svelte'
import {
  fetchPicturesWith,
  heardElsewhere,
  InOrder,
  isRecord,
  isString,
  Kept,
  pollDelay,
  forget,
  keep,
  amend,
  localDate,
  stored,
  storedText,
  waited,
  locksWork,
  without,
} from '../../platform/src/api'
import { busy, Left, prompt } from '../../ui-kit/src/api'
import { called, type Person } from './person'
import { oweSignOut, saySignOuts } from './sign-outs-owed'

const STORAGE_KEY = 'orden:session'
const LEAVING = 'orden:leaving'
const LAST_KNOWN = 'orden:account-known'
const BEFORE_KNOWN = ['orden:todos-owner', 'orden:session-owner']
const UNSETTLED = 'orden:unsettled'
const SETTLING = 'orden:settling'
const CHAT_SPACES = 'orden:chat-spaces'
export const GUEST_WAS = 'orden:guest-was'
const BECAME = 'orden:guests-became'
const JOINING = 'orden:guest-joining'
const NOBODY = ''
const idsIn = (saved: unknown): readonly string[] =>
  Array.isArray(saved) ? saved.filter((one): one is string => typeof one === 'string') : []
const locks = (): LockManager | null =>
  typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null
type Known = Person & { id: string }
interface Held {
  token: string
  who: string
  known: Known | null
  chats: readonly string[]
}
interface SignedIn {
  user?: Account | null | undefined
  guest?: Guest | null | undefined
}
const GUEST = 'guest:'
const guestId = (guest: Guest): string => GUEST + guest.id
const namesIn = (saved: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(isRecord(saved) ? saved : {}).filter((one): one is [string, string] => isString(one[1])),
  )
function knownIn(saved: unknown): Known | null {
  if (!isRecord(saved) || !isString(saved.id) || !isString(saved.email)) return null
  return { id: saved.id, email: saved.email, name: isString(saved.name) ? saved.name : null }
}
function heldIn(saved: unknown, token: string): Held | null {
  const before = saved === null ? BEFORE_KNOWN.map(storedText).find(isString) : null
  if (before) return { token, who: before, known: null, chats: [] }
  if (!isRecord(saved) || saved.token !== token || !isString(saved.who)) return null
  return { token, who: saved.who, known: knownIn(saved.known), chats: idsIn(saved.chats ?? stored(CHAT_SPACES)) }
}
export type Step = 'email' | 'code'
export type End = 'told' | 'deleted' | 'expired'
export type Ended = (how: End, user: string | null) => void
const TRIES = [400, 1200, 2500]
function rejected(error: unknown): boolean {
  return fromServer(error) && error.status === 401
}
function statusOf(error: unknown): number | null {
  return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : null
}
interface Leaving {
  email: string
  on: number
}
export function markLeaving(email: string, on: unknown): void {
  if (typeof on === 'number' && on > Date.now()) amend(LEAVING, () => ({ email, on }))
}
export function leavingNow(at = Date.now()): Leaving | null {
  const saved = stored(LEAVING)
  if (!isRecord(saved) || typeof saved.email !== 'string' || typeof saved.on !== 'number') return null
  if (saved.on > at) return { email: saved.email, on: saved.on }
  forget(LEAVING)
  return null
}
export function leavingDay(on: number): string {
  return localDate(on, { dateStyle: 'long' })
}
export class Countdown {
  left = $state(0)
  private timer: ReturnType<typeof setInterval> | undefined
  from(seconds: number) {
    this.stop()
    this.left = seconds
    this.timer = setInterval(() => {
      this.left -= 1
      if (this.left <= 0) this.stop()
    }, 1000)
  }
  stop() {
    clearInterval(this.timer)
  }
}
class Holder {
  token = $state<string | null>(null)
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
    if (this.token && (this.who ?? guestId(guest)) === guestId(guest)) this.visitor = guest
  }
  private readonly became = new Kept(BECAME, namesIn)
  readonly who = $derived.by((): string | null => {
    if (this.user) return this.user.id
    if (this.guest) return guestId(this.guest)
    return this.token && this.held?.token === this.token ? this.held.who : null
  })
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
    this.keepHeld(token && who ? { token, who, known, chats: this.held?.chats ?? [] } : null)
  }
  private keepHeld(held: Held | null) {
    this.held = held
    if (!this.holdsSession) return
    amend(LAST_KNOWN, () => held ?? undefined)
    for (const key of [CHAT_SPACES, ...BEFORE_KNOWN]) forget(key)
  }
  private signedInAs(token: string, { user = null, guest = null }: SignedIn) {
    this.token = token
    this.holder = user
    this.visitor = guest
    this.hold()
  }
  private presence = $state.raw<() => Presence>(() => 'active')
  get here(): Presence {
    return this.presence()
  }
  hereFrom(presence: () => Presence) {
    this.presence = presence
  }
  spaces = $state.raw<RemoteSpace[]>([])
  listed = $state(false)
  private readonly listings = new InOrder()
  private chatsWished = $state.raw<Record<string, { on: boolean; stored: boolean }>>({})
  deletedSpaces = $state<string[]>([])
  lockedSpaces = $state<string[]>([])
  private chats(one: RemoteSpace): boolean {
    return this.chatsWished[one.id]?.on ?? one.chats === true
  }
  get statusShown(): boolean {
    return this.spaces.some((one) => this.chats(one) && (one.people?.length ?? 0) > 0)
  }
  listOnce(): void {
    if (this.token && !this.listed) void this.loadSpaces().catch(() => undefined)
  }
  get chatSpaces(): readonly string[] {
    if (!this.listed) return this.held?.chats ?? []
    return this.spaces.filter((one) => this.chats(one)).map((one) => one.id)
  }
  async turnChats(space: string, on: boolean): Promise<void> {
    const { me } = this
    if (!me) return
    const wish = { on, stored: false }
    this.chatsWished = { ...this.chatsWished, [space]: wish }
    try {
      await api.setSpaceChats(me, space, on)
    } catch (error) {
      if (this.chatsWished[space] === wish) this.chatsWished = without(this.chatsWished, space)
      throw error
    }
    wish.stored = true
    this.listings.past()
    await this.loadSpaces().catch(() => undefined)
  }
  open = $state(false)
  staying = $state(false)
  ask() {
    if (this.unreached) busy.failed('Offline')
    else this.open = true
  }
  step = $state<Step>('email')
  email = $state('')
  error = $state<string | null>(null)
  busy = $state(false)
  private readonly resend = new Countdown()
  get resendIn(): number {
    return this.resend.left
  }
  settling = $state(false)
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
  private readonly owesEngine = $derived(!!this.token && !this.guest && this.user?.syncVersion === undefined)
  readonly known = $derived<Known | null>(this.user ?? (this.unreached ? (this.held?.known ?? null) : null))
  readonly name = $derived(this.known ? called(this.known) : (this.guest?.name ?? null))
  readonly syncable = $derived(this.signedIn && !this.settling)
  private readonly alsoForget = new Set<Ended>()
  forgetWithSession(clear: Ended) {
    this.alsoForget.add(clear)
  }
  private readonly unheard = new Set<() => void>()
  holdsNoAccount(clear: () => void) {
    this.unheard.add(clear)
  }
  private heardNoAccount() {
    for (const clear of this.unheard) clear()
  }
  private mayLeave: () => Promise<boolean> = () => Promise.resolve(true)
  askBeforeLeaving(ask: () => Promise<boolean>) {
    this.mayLeave = ask
  }
  private following = false
  private followElsewhere() {
    if (this.following) return
    this.following = true
    heardElsewhere([STORAGE_KEY], () => this.goWithDevice())
    if (typeof window !== 'undefined') window.addEventListener('online', () => this.backOnline())
    unawaited(saySignOuts())
  }
  private backOnline() {
    unawaited(saySignOuts())
    if (this.owesEngine && !this.restoring && this.token) this.askAgain(this.token, 0)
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
    this.holder = null
    this.visitor = null
    this.wishes = []
    this.lastChange = Promise.resolve()
    this.letGoOfSettling()
    this.settling = false
    this.entered()
    unawaited(this.lookForSession())
  }
  async restore() {
    this.followElsewhere()
    this.restoring = true
    try {
      await this.lookForSession()
    } finally {
      this.restoring = false
      this.lookedFor()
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
    this.lookedFor()
    for (const pause of [0, ...TRIES]) {
      if (pause) await waited(pause)
      if (await this.asked(saved)) return
    }
    this.askLater(saved)
  }
  private async asked(token: string): Promise<boolean> {
    const newest = this.reading()
    try {
      const who = await api.me(token)
      if (this.token !== token) return true
      if (newest()) {
        this.signedInAs(token, who)
        if (!this.user) this.heardNoAccount()
      }
      if (this.user && !this.settling && storedText(UNSETTLED) === this.user.id) {
        this.settling = true
        unawaited(this.follow(token, this.user.id))
      }
    } catch (error) {
      if (!rejected(error)) return false
      if (await locksWork()) await locks()?.request(JOINING, () => undefined)
      if (this.token !== token) return true
      if (this.holdsSession) this.forget('expired')
      else this.goWithDevice()
      return true
    }
    await this.loadSpaces().catch(() => undefined)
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
    const who = this.me && (await api.me(this.me).catch(() => null))
    if (who?.user && newest()) this.user = who.user
  }
  private readonly answers = new InOrder()
  private lastChange: Promise<unknown> = Promise.resolve()
  private reading(): () => boolean {
    const newest = this.answers.ask()
    return () => !this.wishes.length && newest()
  }
  async requestCode() {
    const address = this.email.trim()
    if (!address || this.busy) return
    const sent = await this.tried(() => api.requestCode(address))
    if (sent) this.codeSent(address, sent.resendIn)
  }
  private async tried<T>(work: () => Promise<T>): Promise<T | null> {
    this.busy = true
    this.error = null
    try {
      return await work()
    } catch (error) {
      this.error = error instanceof ApiError ? error.message : 'could not reach the server'
      return null
    } finally {
      this.busy = false
    }
  }
  async verify(code: string): Promise<boolean> {
    const email = this.email.trim()
    const turn = () => this.verified(email, code)
    this.busy = true
    const joining = (await locksWork()) ? locks() : null
    return joining ? await joining.request(JOINING, turn) : await turn()
  }
  private async verified(email: string, code: string): Promise<boolean> {
    const { token: held, who } = this
    const was = who?.startsWith(GUEST) ? who : undefined
    const session = await this.tried(() => api.verifyCode(email, code, was && held ? held : undefined))
    if (!session) return false
    const { token, user } = session
    if (!token || !user) {
      this.error = 'that code is not right'
      return false
    }
    const staying = !!session.deletionCancelled
    if (staying) forget(LEAVING)
    unawaited(import('../../kept-for-good/src/api').then((one) => one.keptForGood.ask()))
    await this.arrive(token, { user }, { staying, was })
    return true
  }
  askForCode(email: string, resendIn: number) {
    this.codeSent(email, resendIn)
    this.open = true
  }
  private codeSent(email: string, resendIn: number) {
    this.email = email
    this.error = null
    this.step = 'code'
    this.resend.from(resendIn)
  }
  changeEmail() {
    this.step = 'email'
    this.error = null
  }
  private async whole(token: string, user: Account): Promise<Account> {
    if (user.syncVersion !== undefined) return user
    const who = (await api.me(token).catch(() => null))?.user
    return who?.id === user.id ? who : user
  }
  private leaveFor(token: string | null, next: string | null | undefined) {
    const { who } = this
    if (!this.token || this.token === token || (who !== null && this.ownerNow(who) === next)) return
    this.forget(who !== null && this.isGone(who) ? 'deleted' : 'expired')
  }
  private entered() {
    this.resend.stop()
    this.open = false
    this.step = 'email'
    this.email = ''
    arriving.begin()
  }
  async arrive(
    token: string,
    { user, guest }: SignedIn,
    { staying = false, was }: { staying?: boolean; was?: string | undefined } = {},
  ) {
    if (user) user = await this.whole(token, user)
    if (user) {
      const { id } = user
      this.became.change((names) => ({ ...without(names, id), ...(was ? { [was]: id } : {}) }))
      if (was) keep(GUEST_WAS, was.slice(GUEST.length))
    }
    this.leaveFor(token, user?.id ?? (guest ? guestId(guest) : null))
    if (user) this.holdSettling(user.id)
    if (user) this.settling = true
    this.signedInAs(token, { user, guest })
    amend(LAST_KNOWN, () => this.held ?? undefined)
    this.store(token)
    this.staying = staying
    this.entered()
    this.askLater(token)
    await this.loadSpaces().catch(() => undefined)
  }
  settled() {
    this.settling = false
    if (storedText(UNSETTLED) === this.user?.id) forget(UNSETTLED)
    this.letGoOfSettling()
  }
  private settleBy: (() => Promise<void>) | null = null
  settleWith(work: () => Promise<void>) {
    this.settleBy = work
  }
  private letGo: (() => void) | null = null
  private settlingHere: string | null = null
  private holdSettling(who: string) {
    this.letGoOfSettling()
    this.settlingHere = who
    keep(UNSETTLED, who)
    void locks()?.request(SETTLING, () =>
      this.settlingHere ? new Promise<void>((done) => (this.letGo = done)) : Promise.resolve(),
    )
  }
  private letGoOfSettling() {
    this.settlingHere = null
    this.letGo?.()
    this.letGo = null
  }
  private async follow(token: string, who: string) {
    const unsettled = () => storedText(UNSETTLED) === who
    const turn = async () => {
      if (this.token !== token || !this.settling) return
      if (!unsettled() || !this.settleBy) this.settled()
      else await this.settleBy()
    }
    const held = locks()
    if (held && unsettled()) await held.request(SETTLING, turn)
    else await turn()
  }
  async signOut(how: End | 'asked' = 'told') {
    if (how === 'asked' && this.signedIn && !(await this.mayLeave())) return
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
    this.lastChange = changed.catch(() => undefined)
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
  spaceEnded(id: string) {
    this.listings.past()
    this.spaces = this.spaces.filter((one) => one.id !== id)
  }
  async loadSpaces() {
    const signIn = this.signIn
    if (!signIn) return
    const newest = this.listings.ask()
    const listed = await api.listSpaces(signIn)
    if (!newest()) return
    this.chatsWished = Object.fromEntries(Object.entries(this.chatsWished).filter(([, { stored }]) => !stored))
    this.spaces = listed.spaces
    this.deletedSpaces = listed.deleted
    this.lockedSpaces = listed.locked ?? []
    this.listed = true
    const chats = listed.spaces.filter((one) => one.chats === true).map((one) => one.id)
    if (this.held) this.keepHeld({ ...this.held, chats })
    const sharing = portOf('sharing.spaces')
    if (sharing.ok) await sharing.value.listed(() => signIn.stands())
    if (!signIn.stands()) return
    const archived = portOf('spaces.archived')
    if (archived.ok) await archived.value.listed()
  }
  private asking?: ReturnType<typeof setTimeout>
  private askLater(token: string, tries = 0) {
    if (this.token !== token) return
    clearTimeout(this.asking)
    if (!this.owesEngine) return
    this.asking = setTimeout(
      () => {
        if (this.token === token && this.owesEngine) this.askAgain(token, tries + 1)
      },
      pollDelay(tries, false),
    )
  }
  private askAgain(token: string, tries: number) {
    void this.asked(token).then(() => this.askLater(token, tries))
  }
  private forget(how: End) {
    const user = this.known?.id ?? null
    if (how === 'deleted' && user) this.became.change((names) => ({ ...names, [user]: NOBODY }))
    else this.became.reread()
    clearTimeout(this.asking)
    arriving.reset()
    if (this.holdsSession) {
      this.store(null)
      for (const key of [LAST_KNOWN, CHAT_SPACES, ...BEFORE_KNOWN]) forget(key)
    }
    if (storedText(UNSETTLED) === this.settlingHere) forget(UNSETTLED)
    this.letGoOfSettling()
    this.resend.stop()
    this.token = null
    this.holder = null
    this.held = null
    this.wishes = []
    this.lastChange = Promise.resolve()
    this.visitor = null
    this.settling = false
    this.staying = false
    this.spaces = []
    this.chatsWished = {}
    this.deletedSpaces = []
    this.lockedSpaces = []
    this.listed = false
    prompt.dismissAll()
    for (const clear of this.alsoForget) clear(how, user)
  }
}
export const account = new Holder()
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
      const response = await fetch(`${BASE}/i/${hash}`, { headers: { authorization: `Bearer ${token}` } })
      return response.ok ? await response.blob() : null
    })) ?? null,
  () => !!account.token,
)
