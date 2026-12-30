import { unawaited } from '@orden/contracts'
import { amend, every, forget, isRecord, localDate, locksHere, stored } from '../../platform/src/api'
import { busy } from '../../ui-kit/src/api'
import { api, ApiError } from './client'
import type { Account } from './routes'

const JOINING = 'orden:guest-joining'
const LEAVING = 'orden:leaving'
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
export async function joinInTurn<T>(turn: () => Promise<T>): Promise<T> {
  const locks = await locksHere()
  return locks ? await locks.request(JOINING, turn) : await turn()
}
export class Countdown {
  left = $state(0)
  private ticking: (() => void) | undefined
  get words(): string {
    return this.left > 0 ? `Resend in ${this.left}s` : 'Send a new code'
  }
  from(seconds: number) {
    this.stop()
    this.left = Math.max(0, seconds)
    if (this.left > 0)
      this.ticking = every(() => {
        this.left -= 1
        if (this.left <= 0) this.stop()
      }, 1000)
  }
  stop() {
    this.ticking?.()
  }
}
export interface Asked {
  stands(): boolean
}
interface Whose {
  readonly token: string | null
  readonly user: Account | null
  readonly guestWho: string | undefined
  readonly unreached: boolean
  question(): Asked
  arrive(asked: Asked, token: string, as: { user: Account }, was: { was: string | undefined }): Promise<boolean>
}
export class SignInForm {
  constructor(private readonly account: Whose) {}
  open = $state(false)
  sent = $state(false)
  email = $state('')
  error = $state<string | null>(null)
  busy = $state(false)
  readonly resend = new Countdown()
  get step(): 'email' | 'code' | 'waiting' | 'in' {
    if (this.account.user) return 'in'
    if (this.account.unreached) return 'waiting'
    return this.sent ? 'code' : 'email'
  }
  private stayingAs = $state<string | null>(null)
  get staying(): boolean {
    return this.stayingAs !== null && this.stayingAs === this.account.token
  }
  heardStaying() {
    this.stayingAs = null
  }
  ask() {
    if (this.account.unreached) busy.failed('Offline')
    else this.open = true
  }
  askForCode(email: string, resendIn: number) {
    this.codeSent(email, resendIn)
    this.open = true
  }
  changeEmail() {
    this.sent = false
    this.error = null
  }
  close() {
    this.open = false
    this.changeEmail()
  }
  done() {
    this.open = false
  }
  forget() {
    this.changeEmail()
    this.email = ''
  }
  async requestCode() {
    const address = this.email.trim()
    if (!address || this.busy) return
    const sent = await this.tried(() => api.requestCode(address))
    if (sent) this.codeSent(address, sent.resendIn)
  }
  private codeSent(email: string, resendIn: number) {
    this.email = email
    this.error = null
    this.sent = true
    this.resend.from(resendIn)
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
    this.busy = true
    return await joinInTurn(() => this.verified(email, code))
  }
  private async verified(email: string, code: string): Promise<boolean> {
    const { token: held, guestWho: was } = this.account
    const asked = this.account.question()
    const session = await this.tried(() => api.verifyCode(email, code, was && held ? held : undefined))
    if (!session) return false
    const { token, user } = session
    if (!token || !user) {
      this.error = 'that code is not right'
      return false
    }
    if (session.deletionCancelled) {
      forget(LEAVING)
      this.stayingAs = token
    }
    unawaited(import('../../kept-for-good/src/api').then((one) => one.keptForGood.ask()))
    return await this.account.arrive(asked, token, { user }, { was })
  }
}
