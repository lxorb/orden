import { KeptSwitch, KeptText } from '../../platform/src/api'
import { seen } from './seen'

export const TIDY_HOURS = 24
function hoursIn(text: string | null): number {
  const hours = Number(text)
  return text !== null && Number.isFinite(hours) && hours > 0 ? hours : TIDY_HOURS
}
class AutoTidy {
  private readonly tidies = new KeptSwitch('orden:auto-tidy', 'yes', 'no')
  private readonly after = new KeptText('orden:auto-tidy-hours', hoursIn, String)
  get on(): boolean {
    return this.tidies.on
  }
  get hours(): number {
    return this.after.value
  }
  set(on: boolean) {
    if (on === this.on) return
    if (on) seen.clear()
    this.tidies.set(on)
  }
  setHours(hours: number) {
    this.after.change(() => hoursIn(String(hours)))
  }
}
export const autoTidy = new AutoTidy()
