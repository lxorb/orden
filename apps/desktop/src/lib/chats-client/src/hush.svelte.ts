import { type Hours, isHours, MUTED_FOR_GOOD } from '@orden/chats/notify'
import { account, AccountOwed, type AccountSettings, availabilityOf } from '../../accounts/src/api'
import { isBoolean, isRecord, Kept } from '../../platform/src/api'

const OWED_KEY = 'orden:chat-hush-owed'
export const WEEKDAYS = [1, 2, 3, 4, 5]
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
export const WORKING_HOURS: Hours = { days: WEEKDAYS, from: 9 * 60, to: 18 * 60 }
interface Quiet {
  hours: Hours | null
  previews: boolean
  sound: boolean
}
const FIRST: Quiet = { hours: null, previews: true, sound: false }
const over = (held: Quiet, { hours, previews, sound }: Record<string, unknown>): Quiet => ({
  hours: hours === null || isHours(hours) ? hours : held.hours,
  previews: isBoolean(previews) ? previews : held.previews,
  sound: isBoolean(sound) ? sound : held.sound,
})
class Hush {
  private readonly kept = new Kept('orden.chat-hush', (saved) => over(FIRST, isRecord(saved) ? saved : {}))
  get hours(): Hours | null {
    return this.kept.value.hours
  }
  get previews(): boolean {
    return this.kept.value.previews
  }
  get sound(): boolean {
    return this.kept.value.sound
  }
  private readonly owed = new AccountOwed(
    OWED_KEY,
    (settings) => this.taken(settings),
    (owed) => {
      this.forget()
      this.taken(owed)
    },
  )
  setHours(hours: Hours | null) {
    if (hours === null || isHours(hours)) this.changed({ chatHours: hours })
  }
  setPreviews(on: boolean) {
    this.changed({ chatPreviews: on })
  }
  setSound(on: boolean) {
    this.changed({ chatSound: on })
  }
  forget() {
    this.kept.change(() => FIRST)
  }
  receive(remote: AccountSettings) {
    this.owed.follows()
    if (this.owed.standing) {
      const token = account.accountToken
      if (token) void this.owed.settle(token)
      return
    }
    this.taken(remote)
  }
  private taken({ chatHours: hours, chatPreviews: previews, chatSound: sound }: AccountSettings) {
    this.kept.change((held) => over(held, { hours, previews, sound }))
  }
  private changed(patch: AccountSettings) {
    this.taken(patch)
    this.owed.send(patch)
  }
}
export const hush = /* @__PURE__ */ new Hush()
account.forgetWithSession(() => hush.forget())
export function dndUntil(): number | null {
  return account.user && availabilityOf(account.user) === 'dnd' ? MUTED_FOR_GOOD : null
}
