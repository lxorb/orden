import { type Hours, isHours, MUTED_FOR_GOOD } from '@orden/chats/notify'
import { account, AccountOwed, type AccountSettings, availabilityOf } from '../../accounts/src/api'
import { heardElsewhere, isBoolean, isRecord, keepJson, stored } from '../../platform/src/api'

const KEY = 'orden.chat-hush'
const OWED_KEY = 'orden:chat-hush-owed'
export const WEEKDAYS = [1, 2, 3, 4, 5]
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
export const WORKING_HOURS: Hours = { days: WEEKDAYS, from: 9 * 60, to: 18 * 60 }
class Hush {
  hours = $state.raw<Hours | null>(null)
  previews = $state(true)
  sound = $state(false)
  private readonly owed = new AccountOwed(
    OWED_KEY,
    (settings) => this.taken(settings),
    (owed) => this.backToDefaults(owed),
  )
  constructor() {
    this.heard()
  }
  heard() {
    const saved = stored(KEY)
    if (isRecord(saved)) this.took(saved)
  }
  setHours(hours: Hours | null) {
    if (hours !== null && !isHours(hours)) return
    this.hours = hours
    this.changed({ chatHours: hours })
  }
  setPreviews(on: boolean) {
    this.previews = on
    this.changed({ chatPreviews: on })
  }
  setSound(on: boolean) {
    this.sound = on
    this.changed({ chatSound: on })
  }
  forget() {
    this.defaults()
    this.persist()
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
  private taken(remote: AccountSettings) {
    this.took({
      hours: remote.chatHours,
      previews: remote.chatPreviews,
      sound: remote.chatSound,
    })
    this.persist()
  }
  private defaults() {
    this.hours = null
    this.previews = true
    this.sound = false
  }
  private backToDefaults(owed: AccountSettings) {
    this.defaults()
    this.taken(owed)
  }
  private took(value: Record<string, unknown>) {
    if (value.hours === null || isHours(value.hours)) this.hours = value.hours
    if (isBoolean(value.previews)) this.previews = value.previews
    if (isBoolean(value.sound)) this.sound = value.sound
  }
  private changed(patch: AccountSettings) {
    this.persist()
    this.owed.send(patch)
  }
  private persist() {
    keepJson(KEY, {
      hours: this.hours,
      previews: this.previews,
      sound: this.sound,
    })
  }
}
export const hush = /* @__PURE__ */ new Hush()
heardElsewhere([KEY], () => hush.heard())
account.forgetWithSession(() => hush.forget())
export function dndUntil(): number | null {
  return account.user && availabilityOf(account.user) === 'dnd' ? MUTED_FOR_GOOD : null
}
