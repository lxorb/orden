import { untrack } from 'svelte'
import { portOf } from '@orden/contracts'
import { api, ApiError, BASE, fromServer, SignIn } from './client'
import type { Presence } from './face'
import type { Account, Guest, RemoteSpace } from './routes'
import { arriving } from './arriving.svelte'
import { usage } from './usage.svelte'
import {
  fetchPicturesWith,
  heardElsewhere,
  isRecord,
  isString,
  Kept,
  pollDelay,
  forget,
  keep,
  keepJson,
  parsed,
  storedText,
  waited,
} from '../../platform/src/api'
import { busy, Left, prompt } from '../../ui-kit/src/api'
import { called, type Person } from './person'

const STORAGE_KEY = 'orden:session'
const LAST_KNOWN = 'orden:account-known'
const SETTINGS_HEARD = 'orden:settings-heard'
const UNSETTLED = 'orden:unsettled'
const SETTLING = 'orden:settling'
const LEAVING = 'orden:leaving'
const CHAT_SPACES = 'orden:chat-spaces'
export const GUEST_WAS = 'orden:guest-was'
const idsIn = (saved: unknown): readonly string[] =>
  Array.isArray(saved) ? saved.filter((one): one is string => typeof one === 'string') : []
const locks = (): LockManager | null =>
  typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null
type Known = Person & { id: string }
function knownIn(saved: unknown): Known | null {
  if (!isRecord(saved) || !isString(saved.id) || !isString(saved.email)) return null
  return { id: saved.id, email: saved.email, name: isString(saved.name) ? saved.name : null }
}
export type Step = 'email' | 'code'
export type Leaving = 'asked' | 'told' | 'deleted' | 'expired'
type Ended = (kept: boolean, accountGone: boolean, user: string | null, pressed: boolean) => void
const TRIES = [400, 1200, 2500]
const ASK_BEFORE_LEAVING = 3000
function rejected(error: unknown): boolean {
  return fromServer(error) && error.status === 401
}
function statusOf(error: unknown): number | null {
  return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : null
}
class Holder {
  token = $state<string | null>(null)
  private holder = $state.raw<Account | null>(null)
  private lastKnown = $state.raw<Known | null>(null)
  get user(): Account | null {
    return this.holder
  }
  set user(next: Account | null) {
    this.holder = next
    if (next) keepJson(LAST_KNOWN, { id: next.id, email: next.email, name: next.name })
    else {
      this.lastKnown = null
      forget(LAST_KNOWN)
    }
  }
  guest = $state.raw<Guest | null>(null)
  here = $state<Presence>('active')
  spaces = $state.raw<RemoteSpace[]>([])
  listed = $state(false)
  deletedSpaces = $state<string[]>([])
  lockedSpaces = $state<string[]>([])
  private chatsKept = new Kept<readonly string[]>(CHAT_SPACES, idsIn)
  get statusShown(): boolean {
    return this.spaces.some((one) => one.chats === true && (one.people?.length ?? 0) > 0)
  }
  listOnce(): void {
    if (this.token && !this.listed) void this.loadSpaces().catch(() => undefined)
  }
  get chatSpaces(): readonly string[] {
    if (!this.listed) return this.token ? this.chatsKept.value : []
    return this.spaces.filter((one) => one.chats === true).map((one) => one.id)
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
  resendIn = $state(0)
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
  whoIsIn(): string | null | undefined {
    if (storedText(STORAGE_KEY) !== this.token) return undefined
    return this.user?.id ?? (this.noAccountForSure ? null : undefined)
  }
  readonly signedIn = $derived(!!this.token && (!!this.user || !!this.guest))
  readonly signIn = $derived(this.token ? new SignIn(this.token, () => this.token) : null)
  readonly me = $derived(this.user ? this.signIn : null)
  readonly unreached = $derived(!!this.token && !this.user && !this.guest)
  readonly known = $derived<Known | null>(this.user ?? (this.unreached ? this.lastKnown : null))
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
  private hearing: string | null = null
  private followElsewhere() {
    if (this.following) return
    this.following = true
    heardElsewhere([STORAGE_KEY], () => void this.heardSession())
    if (typeof window !== 'undefined') window.addEventListener('online', () => this.backOnline())
  }
  private backOnline() {
    if (this.unreached && !this.restoring && this.token) this.askAgain(this.token, 0)
  }
  private async heardSession() {
    const stored = storedText(STORAGE_KEY)
    if (!stored || stored === this.token || stored === this.hearing) return
    this.hearing = stored
    try {
      const who = await api.me(stored).catch(() => null)
      if (storedText(STORAGE_KEY) !== stored || this.token === stored) return
      if (who?.user || who?.guest) await this.arrive(stored, who, true)
      if (who?.user && this.token === stored) await this.follow(stored, who.user.id)
    } finally {
      if (this.hearing === stored) this.hearing = null
    }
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
    this.lastKnown = knownIn(parsed(storedText(LAST_KNOWN)))
    this.token = saved
    this.lookedFor()
    for (const pause of [0, ...TRIES]) {
      if (pause) await waited(pause)
      if (await this.asked(saved)) return
    }
    this.askLater(saved)
  }
  private async asked(token: string): Promise<boolean> {
    try {
      const who = await api.me(token)
      if (this.token !== token) return true
      this.user = who.user ?? null
      this.guest = who.guest ?? null
      if (!this.user) this.heardNoAccount()
      else if (!this.settling && storedText(UNSETTLED) === this.user.id) {
        this.settling = true
        void this.follow(token, this.user.id)
      }
    } catch (error) {
      if (!rejected(error)) return false
      if (this.token === token) this.forget()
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
    const who = this.me && (await api.me(this.me).catch(() => null))
    if (who?.user) this.user = who.user
  }
  async requestCode() {
    const address = this.email.trim()
    if (!address || this.busy) return
    this.busy = true
    this.error = null
    try {
      const { resendIn } = await api.requestCode(address)
      this.step = 'code'
      this.startResendTimer(resendIn)
    } catch (error) {
      this.error = error instanceof ApiError ? error.message : 'could not reach the server'
    } finally {
      this.busy = false
    }
  }
  async verify(code: string): Promise<boolean> {
    this.busy = true
    this.error = null
    const held = this.guest ? this.token : null
    let session
    try {
      session = await api.verifyCode(this.email.trim(), code, held ?? undefined)
    } catch (error) {
      this.error = error instanceof ApiError ? error.message : 'could not reach the server'
      return false
    } finally {
      this.busy = false
    }
    const { token, user } = session
    if (!token || !user) {
      this.error = 'that code is not right'
      return false
    }
    await this.settleIn(token, user, session.deletionCancelled)
    return true
  }
  askForCode(email: string, resendIn: number) {
    this.email = email
    this.error = null
    this.step = 'code'
    this.open = true
    this.startResendTimer(resendIn)
  }
  private async leaveFor(token: string, next: { user?: Account | null; guest?: Guest | null }) {
    const unanswered = !this.signedAs && this.token !== token ? this.token : null
    const heard = unanswered ? await this.heldBy(unanswered) : null
    const was = this.signedAs ?? heard
    const now = next.user ? next.user.id : next.guest ? `guest:${next.guest.id}` : null
    if (was && was !== now && !(this.guest && next.user)) this.forget()
    if (unanswered && !was) this.heardNoAccount()
  }
  private guestWas() {
    if (this.guest) keep(GUEST_WAS, this.guest.id)
  }
  private get signedAs(): string | null {
    return this.user ? this.user.id : this.guest ? `guest:${this.guest.id}` : null
  }
  private async heldBy(token: string): Promise<string | null> {
    const who = await Promise.race([api.me(token).catch(() => null), waited(ASK_BEFORE_LEAVING).then(() => null)])
    return who?.user ? who.user.id : who?.guest ? `guest:${who.guest.id}` : null
  }
  private async whole(token: string, user: Account): Promise<Account> {
    if (user.syncVersion !== undefined) return user
    const who = (await api.me(token).catch(() => null))?.user
    return who?.id === user.id ? who : user
  }
  private async settleIn(token: string, user: Account, staying = false): Promise<void> {
    if (staying) forget(LEAVING)
    user = await this.whole(token, user)
    await this.leaveFor(token, { user })
    this.guestWas()
    this.guest = null
    this.holdSettling(user.id)
    keep(STORAGE_KEY, token)
    this.stopResendTimer()
    this.settling = true
    this.token = token
    this.user = user
    this.staying = staying
    this.open = false
    this.step = 'email'
    this.email = ''
    arriving.begin()
    void import('../../kept-for-good/src/api').then((one) => one.keptForGood.ask())
    await this.loadSpaces().catch(() => undefined)
  }
  async arrive(token: string, who: { user?: Account; guest?: Guest }, heard = false) {
    if (who.user) who = { ...who, user: await this.whole(token, who.user) }
    await this.leaveFor(token, who)
    if (who.user) this.guestWas()
    this.stopResendTimer()
    if (who.user && !heard) this.holdSettling(who.user.id)
    keep(STORAGE_KEY, token)
    if (who.user) this.settling = true
    this.token = token
    this.user = who.user ?? null
    this.guest = who.guest ?? null
    this.open = false
    this.step = 'email'
    this.email = ''
    arriving.begin()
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
  private askingHere = false
  private holdSettling(who: string) {
    this.letGoOfSettling()
    this.askingHere = true
    keep(UNSETTLED, who)
    void locks()?.request(SETTLING, () =>
      this.askingHere ? new Promise<void>((done) => (this.letGo = done)) : Promise.resolve(),
    )
  }
  private letGoOfSettling() {
    this.askingHere = false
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
  async signOut(how: Leaving = 'told') {
    if (how === 'asked' && this.user && !(await this.mayLeave())) return
    const token = this.token
    this.forget(how === 'deleted', how === 'deleted', how !== 'expired')
    if (token) await api.signOut(token).catch(() => undefined)
  }
  async leave() {
    const leaving = portOf('account.signingOut')
    await (leaving.ok ? leaving.value.signOut() : this.signOut('asked'))
  }
  async rename(name: string) {
    if (!this.signIn) return
    const who = await api.rename(this.signIn, name)
    if (who.user) this.user = this.user?.id === who.user.id ? { ...this.user, ...who.user } : who.user
    if (who.guest) this.guest = who.guest
  }
  async loadSpaces() {
    const signIn = this.signIn
    if (!signIn) return
    const listed = await api.listSpaces(signIn)
    this.spaces = listed.spaces
    this.deletedSpaces = listed.deleted
    this.lockedSpaces = listed.locked ?? []
    this.listed = true
    const chats = this.chatSpaces
    this.chatsKept.change(() => chats)
    const sharing = portOf('sharing.spaces')
    if (sharing.ok) await sharing.value.listed(() => signIn.stands())
    if (!signIn.stands()) return
    const archived = portOf('spaces.archived')
    if (archived.ok) await archived.value.listed()
  }
  private asking?: ReturnType<typeof setTimeout>
  private askLater(token: string, tries = 0) {
    clearTimeout(this.asking)
    this.asking = setTimeout(
      () => {
        if (this.token !== token || this.user || this.guest) return
        this.askAgain(token, tries + 1)
      },
      pollDelay(tries, false),
    )
  }
  private askAgain(token: string, tries: number) {
    void this.asked(token).then((done) => done || this.askLater(token, tries))
  }
  private forget(kept = false, accountGone = false, pressed = false) {
    const user = this.known?.id ?? null
    clearTimeout(this.asking)
    arriving.reset()
    usage.reset()
    forget(STORAGE_KEY)
    forget(SETTINGS_HEARD)
    this.chatsKept.change(() => [])
    forget(CHAT_SPACES)
    if (this.askingHere) forget(UNSETTLED)
    this.letGoOfSettling()
    this.stopResendTimer()
    this.token = null
    this.user = null
    this.guest = null
    this.settling = false
    this.staying = false
    this.spaces = []
    this.deletedSpaces = []
    this.lockedSpaces = []
    this.listed = false
    prompt.dismissAll()
    for (const clear of this.alsoForget) clear(kept, accountGone, user, pressed)
  }
  private resendTimer: ReturnType<typeof setInterval> | undefined
  private startResendTimer(seconds: number) {
    this.stopResendTimer()
    this.resendIn = seconds
    this.resendTimer = setInterval(() => {
      this.resendIn -= 1
      if (this.resendIn <= 0) this.stopResendTimer()
    }, 1000)
  }
  private stopResendTimer() {
    clearInterval(this.resendTimer)
    this.resendTimer = undefined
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
