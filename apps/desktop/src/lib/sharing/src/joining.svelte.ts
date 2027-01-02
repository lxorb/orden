import { api, type End, fromServer, type Invitation, type Joined, account, turnedDown } from '../../accounts/src/api'
import {
  forget,
  inFront,
  inTime,
  keep,
  longAgo,
  reload,
  retrying,
  shownName,
  SILENT_AT_MOST,
  sinceNow,
  storedText,
  unturned,
} from '../../platform/src/api'
import { message, reloading } from '../../ui-kit/src/api'
import { deviceName } from '../../collab/src/api'
import { settling } from '../../sync-left/src/api'

const PATH = /^\/join\/([a-f0-9]{16,128})(?:\/([\w-]{1,128}))?\/?$/
const WAITING_KEY = 'orden:waiting'
const QUICK_FOR = 120_000
const QUICK = { first: 3_000, most: 3_000 }
const LATER = { first: 20_000, most: 120_000 }
const oneFile = () => import('./one-file')
const TOO_LONG = 'That link is taking too long to open'
interface Link {
  readonly token: string
  readonly wanted: string | null
  readonly here: boolean
}
type Unopened = { readonly link: Link; readonly invitation: Invitation | null } & (
  | { readonly at: 'opening' | 'signing' | 'declined' }
  | { readonly at: 'asking' | 'waiting'; readonly aside: boolean; readonly error: string | null }
  | { readonly at: 'gone'; readonly error: string | null }
  | { readonly at: 'failed'; readonly error: string; readonly reloads: boolean }
)
type Opening =
  { readonly at: 'none' } | { readonly at: 'open'; readonly by: { token: string; root: string } } | Unopened
export type Step = Exclude<Unopened['at'], 'opening' | 'signing'>
const NONE: Opening = { at: 'none' }
const begun = (link: Link | null): Opening => (link ? { at: 'opening', link, invitation: null } : NONE)
function linkHere(): Link | null {
  const found = typeof location === 'undefined' ? null : PATH.exec(location.pathname)
  return found?.[1] ? { token: found[1], wanted: found[2] ?? null, here: true } : null
}
function said(text: string): { name: string } | { email: string } {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text) ? { email: text } : { name: text }
}
export const whoShares = (one: Invitation | null): string => one?.from ?? 'Somebody'
export const whatIsShared = (one: Invitation | null): string | null =>
  one && unturned(`${whoShares(one)} shared ${one.note ? shownName(one.note) : one.space} with you`)
class Joining {
  private state = $state.raw<Opening>(begun(linkHere()))
  private running = $state.raw<{ link: Link; done: Promise<void> } | null>(null)
  told = $state('')
  private readonly asking = retrying(() => void this.walkThrough(), { after: inFront })
  private waited = longAgo
  private pace = QUICK
  private sitting: Promise<unknown> = Promise.resolve()
  private get held(): Unopened | null {
    return 'link' in this.state ? this.state : null
  }
  private of(link: Link): Unopened | null {
    return this.held?.link === link ? this.held : null
  }
  private to(link: Link, next: (held: Unopened) => Opening): boolean {
    const held = this.of(link)
    if (held) this.state = next(held)
    return !!held
  }
  get invitation(): Invitation | null {
    return this.held?.invitation ?? null
  }
  get step(): Step | null {
    const at = this.held?.at ?? 'opening'
    return at === 'opening' || at === 'signing' ? null : at
  }
  get error(): string | null {
    return 'error' in this.state ? this.state.error : null
  }
  get busy(): boolean {
    return !!this.held && this.running?.link === this.held.link
  }
  get aside(): boolean {
    return 'aside' in this.state && this.state.aside
  }
  get shown(): boolean {
    return this.step !== null && !this.aside
  }
  get unopened(): boolean {
    return !!this.held
  }
  get covering(): boolean {
    return !!this.held?.link.here && this.held.at !== 'signing' && !this.aside
  }
  get link(): { token: string; root: string } | null {
    return this.state.at === 'open' ? this.state.by : null
  }
  async start(restored: Promise<unknown> = Promise.resolve(), sitting: Promise<unknown> = Promise.resolve()) {
    this.sitting = sitting
    this.state = begun(linkHere())
    if (!this.held) {
      await restored
      await this.resume()
    }
    await this.walkThrough()
  }
  private async resume() {
    const token = storedText(WAITING_KEY)
    if (token && PATH.test(`/join/${token}`) && account.signedIn) {
      const link = { token, wanted: null, here: false }
      this.waited = sinceNow()
      this.state = { at: 'waiting', link, invitation: null, aside: true, error: null }
    } else if (account.guest) await (await import('./one-file')).backToTheFile()
  }
  walkThrough(): Promise<void> {
    const { held } = this
    if (!held || held.at === 'gone' || held.at === 'declined') return Promise.resolve()
    if (this.running?.link === held.link) return this.running.done
    const done = this.attempt(held.link).finally(() => {
      if (this.running?.done === done) this.running = null
    })
    this.running = { link: held.link, done }
    return done
  }
  async tell() {
    if (this.told.trim()) await this.walkThrough()
  }
  async retry() {
    if (this.state.at === 'failed') await (this.state.reloads ? reload() : this.walkThrough())
  }
  private async attempt(link: Link) {
    this.to(link, (held) =>
      held.at === 'asking' || held.at === 'waiting'
        ? { ...held, error: null }
        : { at: 'opening', link, invitation: held.invitation },
    )
    let guest: string | undefined
    while (this.of(link)) {
      let asked = account.question()
      try {
        if (!(await this.goesOn(link))) return
        asked = account.question()
        const { signIn } = account
        const joined = await api.join(link.token, {
          ...(signIn ? { token: signIn } : {}),
          device: deviceName('Browser'),
          ...(this.told.trim() ? said(this.told.trim()) : {}),
          ...(this.of(link)?.at === 'waiting' ? { again: true } : {}),
          ...(guest ? { guest } : {}),
        })
        if (!this.of(link)) return
        if (!asked.stands()) {
          if (!signIn) guest = joined.token
          continue
        }
        if (joined.token && !(await account.arrive(asked, joined.token, joined))) continue
        asked = account.question()
        if (!joined.token && joined.guest) account.heardGuest(joined.guest)
        await this.settle(link, joined)
        return
      } catch (error) {
        const reloads = await reloading.lacks(error)
        if (asked.stands()) {
          this.lost(link, error, reloads)
          return
        }
      }
    }
  }
  private async goesOn(link: Link): Promise<boolean> {
    const invitation =
      this.of(link)?.invitation ??
      (await api.invitation(link.token).catch((error: unknown) => {
        if (turnedDown(error)) return null
        throw error
      }))
    if (!(await account.reached())) throw new TypeError('the account did not say who this is')
    const held = this.of(link)
    if (!held) return false
    if (!invitation && held.at !== 'waiting') {
      const root = await (await this.landing()).backTo(link.token, link.wanted)
      if (root) this.landed(link, root)
      else this.refused(link, null)
      return false
    }
    if (invitation?.signIn && !account.user) {
      this.stopAsking()
      this.to(link, () => ({ at: 'signing', link, invitation }))
      account.form.ask()
      return false
    }
    const asks = !!invitation?.asks && !account.signIn && held.at === 'opening'
    this.to(link, () =>
      asks ? { at: 'asking', link, invitation, aside: false, error: null } : { ...held, invitation },
    )
    return !asks
  }
  private async settle(link: Link, joined: Joined) {
    if (joined.code && joined.email) {
      if (this.to(link, ({ invitation }) => ({ at: 'signing', link, invitation })))
        account.form.askForCode(joined.email, joined.resendIn ?? 0)
      return
    }
    if (joined.user) await (await reloading.own(settling)).settleLocalNotes()
    if (joined.declined) {
      if (this.to(link, ({ invitation }) => ({ at: 'declined', link, invitation }))) this.stopAsking()
      return
    }
    if (joined.waiting) {
      this.waits(link, joined.from)
      return
    }
    const { landInSpace, landOn } = await this.landing()
    if (joined.item) this.landed(link, await landOn(joined.item, link.token, link.wanted))
    else if (joined.space && (await landInSpace(joined.space.id))) this.landed(link, null)
    else throw new Error(TOO_LONG)
  }
  private async landing() {
    if (!(await inTime(this.sitting, SILENT_AT_MOST))) throw new Error(TOO_LONG)
    return await reloading.own(oneFile)
  }
  private landed(link: Link, root: string | null) {
    if (!this.to(link, () => (root ? { at: 'open', by: { token: link.token, root } } : NONE))) return
    this.stopAsking()
    if (!root) this.leave()
  }
  private refused(link: Link, error: string | null) {
    if (this.to(link, ({ invitation }) => ({ at: 'gone', link, invitation, error }))) this.stopAsking()
  }
  private lost(link: Link, error: unknown, reloads: boolean) {
    if (turnedDown(error)) {
      this.refused(link, message(error, 'Ask for another one.'))
      return
    }
    account.signedOutBy(error)
    const words = message(reloads ? null : error, 'could not reach the server')
    this.to(link, (held) =>
      !reloads && (held.at === 'asking' || held.at === 'waiting')
        ? { ...held, error: words }
        : { at: 'failed', link, invitation: held.invitation, error: words, reloads },
    )
    if (this.of(link)?.at === 'waiting') this.askSoon()
  }
  private waits(link: Link, from: string | null | undefined) {
    if (this.step !== 'waiting') this.waited = sinceNow()
    const waiting = this.to(link, ({ invitation }) => ({
      at: 'waiting',
      link,
      invitation: invitation && from ? { ...invitation, from } : invitation,
      aside: this.aside,
      error: null,
    }))
    if (!waiting) return
    keep(WAITING_KEY, link.token)
    this.askSoon()
  }
  private askSoon() {
    const pace = this.waited() < QUICK_FOR ? QUICK : LATER
    if (pace !== this.pace) this.asking.rest()
    this.pace = pace
    this.asking.again(pace)
  }
  private stopAsking() {
    this.asking.rest()
    forget(WAITING_KEY)
  }
  private put(aside: boolean) {
    if ('aside' in this.state) this.state = { ...this.state, aside }
  }
  close() {
    this.put(true)
  }
  reopen() {
    this.put(false)
  }
  async cancel() {
    const { held } = this
    if (held?.at === 'waiting' && account.signIn) {
      this.asking.rest()
      try {
        await api.withdraw(held.link.token, account.signIn)
      } catch (error) {
        if (this.of(held.link)?.at === 'waiting' && !(fromServer(error) && error.status === 404)) {
          this.to(held.link, () => ({ ...held, aside: false, error: message(error, 'Try again') }))
          this.askSoon()
          return
        }
      }
      if (!this.of(held.link)) return
    }
    this.dismiss()
  }
  private leave() {
    if (linkHere()) window.history.replaceState(window.history.state, '', '/')
  }
  dismiss() {
    this.stopAsking()
    if (this.state.at !== 'none') this.leave()
    this.state = NONE
    this.told = ''
  }
  sessionCame() {
    const asked = this.state.at === 'signing' || this.state.at === 'asking'
    if (asked && !this.aside) void this.walkThrough()
  }
  sessionEnded(how: End, user: string | null, here: boolean) {
    const signedOut = how !== 'expired' || account.holdsSession
    if (!signedOut && this.held && this.held.at !== 'waiting') return
    const link = signedOut || (user && !here) ? null : linkHere()
    if (!link) {
      this.dismiss()
      return
    }
    this.stopAsking()
    this.state = begun(link)
    void this.walkThrough()
  }
}
export const joining = new Joining()
account.forgetWithSession((how, user, here) => joining.sessionEnded(how, user, here))
account.followsSession(() => joining.sessionCame())
