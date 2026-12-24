import { untrack } from 'svelte'
import { portOf, unawaited } from '@orden/contracts'
import { api, BASE, fromServer, SignIn } from './client'
import type { Presence } from './face'
import type { Account, Guest } from './routes'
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
  stored,
  storedText,
  waited,
  locksHere,
  without,
} from '../../platform/src/api'
import { Left, prompt } from '../../ui-kit/src/api'
import { joinInTurn, SignInForm } from './sign-in-form.svelte'
import { oweSignOut, saySignOuts } from './sign-outs-owed'
import { SpaceList } from './space-list.svelte'

const STORAGE_KEY = 'orden:session'
const LAST_KNOWN = 'orden:account-known'
const BEFORE_KNOWN = ['orden:todos-owner', 'orden:session-owner']
const UNSETTLED = 'orden:unsettled'
const SETTLING = 'orden:settling'
const CHAT_SPACES = 'orden:chat-spaces'
const OLD_KEYS = [CHAT_SPACES, ...BEFORE_KNOWN]
export const GUEST_WAS = 'orden:guest-was'
const BECAME = 'orden:guests-became'
const NOBODY = ''
const idsIn = (saved: unknown): readonly string[] => (Array.isArray(saved) ? saved.filter(isString) : [])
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
export type End = 'told' | 'deleted' | 'expired'
export type Ended = (how: End, user: string | null) => void
const TRIES = [400, 1200, 2500]
function rejected(error: unknown): boolean {
  return fromServer(error) && error.status === 401
}
function statusOf(error: unknown): number | null {
  return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : null
}
class Holder extends SpaceList {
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
    this.keepHeld(token && who ? { token, who, known, chats: this.held?.chats ?? [] } : null)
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
  protected get chatsKept(): readonly string[] {
    return this.held?.chats ?? []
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
    this.nobody()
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
      await joinInTurn(() => Promise.resolve())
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
    this.form.done()
    arriving.begin()
  }
  async arrive(token: string, { user, guest }: SignedIn, { was }: { was?: string | undefined } = {}) {
    if (user) {
      user = await this.whole(token, user)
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
  private settlingHere: { who: string; letGo: () => void } | null = null
  private holdSettling(who: string) {
    this.letGoOfSettling()
    const over = new Promise<void>((letGo) => (this.settlingHere = { who, letGo }))
    keep(UNSETTLED, who)
    void locksHere().then((locks) => locks?.request(SETTLING, () => over))
  }
  private letGoOfSettling() {
    this.settlingHere?.letGo()
    this.settlingHere = null
  }
  private async follow(token: string, who: string) {
    const unsettled = () => storedText(UNSETTLED) === who
    const turn = async () => {
      if (this.token !== token || !this.settling) return
      if (!unsettled() || !this.settleBy) this.settled()
      else await this.settleBy()
    }
    const held = await locksHere()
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
      for (const key of [LAST_KNOWN, ...OLD_KEYS]) forget(key)
    }
    if (storedText(UNSETTLED) === this.settlingHere?.who) forget(UNSETTLED)
    this.nobody()
    this.forgetSpaces()
    prompt.dismissAll()
    for (const clear of this.alsoForget) clear(how, user)
  }
  private nobody() {
    this.letGoOfSettling()
    this.settling = false
    this.token = null
    this.holder = null
    this.visitor = null
    this.held = null
    this.wishes = []
    this.lastChange = Promise.resolve()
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
