import { api, type Asked, fromServer, type Invitation, type Joined, account, turnedDown } from '../../accounts/src/api'
import {
  forget,
  inFront,
  keep,
  longAgo,
  quietly,
  retrying,
  shownName,
  sinceNow,
  storedText,
  unturned,
} from '../../platform/src/api'
import { message } from '../../ui-kit/src/api'
import { deviceName } from '../../collab/src/api'
import { settling } from '../../sync-left/src/api'

const PATH = /^\/join\/([a-f0-9]{16,128})(?:\/([\w-]{1,128}))?\/?$/
const WAITING_KEY = 'orden:waiting'
const QUICK_FOR = 120_000
const QUICK = { first: 3_000, most: 3_000 }
const LATER = { first: 20_000, most: 120_000 }
const COVER_AT_MOST = 30_000
const TOO_LONG = 'That link is taking too long to open'
export type Step = 'asking' | 'waiting' | 'declined' | 'gone' | 'unreached'
function said(text: string): { name: string } | { email: string } {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text) ? { email: text } : { name: text }
}
export const whoShares = (one: Invitation | null): string => one?.from ?? 'Somebody'
export const whatIsShared = (one: Invitation | null): string | null =>
  one && unturned(`${whoShares(one)} shared ${one.note ? shownName(one.note) : one.space} with you`)
class Joining {
  invitation = $state.raw<Invitation | null>(null)
  step = $state<Step | null>(null)
  told = $state('')
  busy = $state(false)
  error = $state<string | null>(null)
  closed = $state(false)
  arriving = $state(typeof location !== 'undefined' && PATH.test(location.pathname))
  link = $state.raw<{ token: string; root: string } | null>(null)
  private opened = $state(false)
  get covering(): boolean {
    return this.arriving && !this.closed && (!this.opened || this.busy || this.step !== null)
  }
  get aside(): boolean {
    return this.closed && (this.step === 'asking' || this.step === 'waiting')
  }
  get shown(): boolean {
    return this.step !== null && !this.aside
  }
  private token: string | null = null
  private wanted: string | null = null
  private readonly asking = retrying(() => this.askNow(), { after: inFront })
  private waited = longAgo
  private pace = QUICK
  private stall: ReturnType<typeof setTimeout> | undefined
  watch() {
    clearTimeout(this.stall)
    this.stall = this.arriving ? setTimeout(() => this.stalled(), COVER_AT_MOST) : undefined
  }
  private stalled() {
    this.stall = undefined
    if (!this.covering || this.step !== null) return
    this.error = TOO_LONG
    this.step = 'unreached'
  }
  private async walk(steps: () => Promise<void>) {
    if (this.busy) return
    this.busy = true
    try {
      await steps()
    } finally {
      this.busy = false
    }
  }
  start() {
    return this.walk(() => this.begin())
  }
  private async begin() {
    const found = PATH.exec(window.location.pathname)
    if (!found?.[1]) {
      this.arriving = false
      return this.resume()
    }
    this.watch()
    this.opened = true
    this.token = found[1]
    this.wanted = found[2] ?? null
    await this.open(this.token)
  }
  async retry() {
    if (this.step !== 'unreached') return
    await this.walk(async () => {
      this.error = null
      if (!this.token) {
        this.step = null
        await this.begin()
      } else if (this.invitation) await this.join()
      else await this.open(this.token)
    })
  }
  private async heard<T>(
    token: string,
    ask: () => Promise<T>,
    refused: (error: unknown) => Promise<void> | void,
  ): Promise<T | null> {
    try {
      const said = await ask()
      return this.token === token ? said : null
    } catch (error) {
      if (this.token !== token) return null
      if (turnedDown(error)) await refused(error)
      else {
        this.error = message(error, 'could not reach the server')
        if (this.step === 'waiting') this.askSoon()
        else if (this.step !== 'asking') this.step = 'unreached'
      }
      return null
    }
  }
  private async open(token: string) {
    const invitation = await this.heard(
      token,
      () => api.invitation(token),
      async () => {
        if (await (await import('./one-file')).backTo(token, this.wanted)) return
        this.token = null
        this.step = 'gone'
      },
    )
    if (!invitation) return
    this.invitation = invitation
    if (invitation.asks && !account.signedIn) this.step = 'asking'
    else await this.join()
  }
  private async resume() {
    const held = storedText(WAITING_KEY)
    if (!held || !PATH.test(`/join/${held}`) || !account.signedIn) {
      if (account.guest) await (await import('./one-file')).backToTheFile()
      return
    }
    this.token = held
    this.closed = true
    this.nowWaiting()
    this.invitation = await api.invitation(held).catch((error: unknown) => {
      quietly(error)
      return null
    })
    await this.join()
  }
  async tell() {
    if (!this.told.trim()) return
    await this.walkThrough()
  }
  walkThrough() {
    return this.walk(() => this.join())
  }
  private async join(guest?: string) {
    const { token } = this
    if (!token) return
    const again = this.step === 'waiting'
    if (this.invitation?.signIn && !account.user) {
      this.over(null)
      account.form.ask()
      return
    }
    this.error = null
    this.watch()
    const { signIn } = account
    const asked = account.question()
    const joined = await this.heard(
      token,
      () =>
        api.join(token, {
          ...(signIn ? { token: signIn } : {}),
          device: deviceName('Browser'),
          ...(this.told.trim() ? said(this.told.trim()) : {}),
          ...(again ? { again } : {}),
          ...(guest ? { guest } : {}),
        }),
      (error) => {
        this.error = message(error, 'Ask for another one.')
        this.over('gone')
      },
    )
    if (!joined) return
    if (!signIn && account.signIn) await this.join(joined.token)
    else await this.settle(joined, asked)
  }
  private over(step: 'gone' | 'declined' | null) {
    this.stopAsking()
    this.step = step
    this.closed = false
  }
  private async settle(joined: Joined, asked: Asked) {
    if (joined.code && joined.email) {
      account.form.askForCode(joined.email, joined.resendIn ?? 0)
      return
    }
    if (joined.token && !(await account.arrive(asked, joined.token, joined))) {
      await this.join()
      return
    }
    if (!joined.token && joined.guest) account.heardGuest(joined.guest)
    if (joined.user) await (await settling()).settleLocalNotes()
    if (joined.waiting || joined.declined) {
      if (this.token) this.notYet(joined, this.token)
      return
    }
    if (joined.item) {
      this.stopAsking()
      await (await import('./one-file')).landOn(joined.item, this.token, this.wanted)
      this.arrived()
      return
    }
    const space = joined.space
    if (!space) return
    this.leave()
    await (await import('./one-file')).landInSpace(space.id)
    this.arrived()
  }
  private arrived() {
    this.arriving = false
    clearTimeout(this.stall)
    this.over(null)
    this.error = null
    this.token = null
    this.invitation = null
  }
  private nowWaiting() {
    if (this.step !== 'waiting') this.waited = sinceNow()
    this.step = 'waiting'
  }
  private notYet({ declined, from }: Joined, token: string) {
    if (declined) {
      this.over('declined')
      return
    }
    if (from && this.invitation) this.invitation = { ...this.invitation, from }
    this.nowWaiting()
    keep(WAITING_KEY, token)
    this.askSoon()
  }
  private askSoon() {
    const pace = this.waited() < QUICK_FOR ? QUICK : LATER
    if (pace !== this.pace) this.asking.rest()
    this.pace = pace
    this.asking.again(pace)
  }
  private askNow() {
    void this.walkThrough().finally(() => {
      if (this.step === 'waiting') this.askSoon()
    })
  }
  private stopAsking() {
    this.asking.rest()
    forget(WAITING_KEY)
  }
  close() {
    this.closed = true
  }
  reopen() {
    this.closed = false
  }
  async cancel() {
    const token = this.token
    if (this.step === 'waiting' && token && account.signIn) {
      this.asking.rest()
      try {
        await api.withdraw(token, account.signIn)
      } catch (error) {
        if (this.token !== token) return
        if (!(fromServer(error) && error.status === 404)) {
          this.error = message(error, 'Try again')
          this.closed = false
          this.askSoon()
          return
        }
      }
      if (this.token !== token) return
    }
    this.dismiss()
  }
  leave() {
    if (PATH.test(window.location.pathname)) window.history.replaceState(window.history.state, '', '/')
  }
  dismiss() {
    if (this.link || this.arriving) this.leave()
    this.link = null
    this.arrived()
    this.told = ''
  }
}
export const joining = new Joining()
account.forgetWithSession(() => joining.dismiss())
