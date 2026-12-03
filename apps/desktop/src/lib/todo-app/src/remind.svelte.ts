import { portOf } from '@orden/contracts'
import { account, AccountOwed, type AccountSettings, api, heardSettings } from '../../accounts/src/api'
import { REMIND_BEFORE } from './phone'

const OWED_KEY = 'orden:todo-remind-owed'
const OLD_KEY = 'orden:todo-reminders'
const OFF = -1
function beforeOf(value: unknown): number | undefined {
  return typeof value === 'number' && REMIND_BEFORE.includes(value) ? value : undefined
}
function oldOff(): boolean {
  const storage = portOf('sync.storage')
  return storage.ok && storage.value.text(OLD_KEY) === 'off'
}
export class Reminders {
  before = $state(0)
  private readonly owed = new AccountOwed(
    OWED_KEY,
    (settings) => this.took(settings),
    (owed) => this.took(owed),
  )
  constructor() {
    this.took(this.owed.mine?.patch ?? heardSettings() ?? {})
  }
  get on(): boolean {
    return this.before !== OFF
  }
  set(minutes: number): void {
    const read = beforeOf(minutes)
    if (read === undefined) return
    this.before = read
    this.forgetOld()
    this.owed.send({ remindBefore: read })
  }
  async hear(): Promise<void> {
    const token = account.accountToken
    if (!token) return
    const { sends, session } = this.owed
    await this.owed.settle(token)
    const answer = await api.settings(token).catch(() => null)
    if (!answer || this.owed.standing || this.owed.sends !== sends || this.owed.session !== session) return
    if (beforeOf(answer.settings.remindBefore) === undefined && oldOff()) this.set(OFF)
    else {
      this.took(answer.settings)
      this.forgetOld()
    }
  }
  private took(settings: AccountSettings): void {
    this.before = beforeOf(settings.remindBefore) ?? (oldOff() ? OFF : 0)
  }
  private forgetOld(): void {
    const storage = portOf('sync.storage')
    if (storage.ok && oldOff()) storage.value.keepText(OLD_KEY, 'on')
  }
}
export function followReminders(reminders: Reminders): () => void {
  const seen = () => {
    if (document.visibilityState === 'visible') void reminders.hear()
  }
  document.addEventListener('visibilitychange', seen)
  seen()
  return () => document.removeEventListener('visibilitychange', seen)
}
