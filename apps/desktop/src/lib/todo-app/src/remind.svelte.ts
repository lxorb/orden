import { account, AccountOwed, type AccountSettings, api, heardSettings } from '../../accounts/src/api'
import { whenBack } from '../../platform/src/api'
import { REMIND_BEFORE } from './phone'

const OWED_KEY = 'orden:todo-remind-owed'
const OFF = -1
function beforeOf(value: unknown): number | undefined {
  return typeof value === 'number' && REMIND_BEFORE.includes(value) ? value : undefined
}
export class Reminders {
  before = $state(0)
  private readonly owed = new AccountOwed(
    OWED_KEY,
    ['remindBefore'],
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
    this.owed.send({ remindBefore: read })
  }
  async hear(): Promise<void> {
    const { me } = account
    if (!me) return
    const { sends } = this.owed
    await this.owed.settle(me)
    const answer = await api.settings(me).catch(() => null)
    if (answer) this.owed.take(answer.settings, sends)
  }
  private took(settings: AccountSettings): void {
    this.before = beforeOf(settings.remindBefore) ?? 0
  }
}
export function followReminders(reminders: Reminders): () => void {
  const hear = () => void reminders.hear()
  hear()
  return whenBack(hear)
}
