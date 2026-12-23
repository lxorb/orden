import { Kept, KeptSwitch } from '../../platform/src/api'
import { CRASH_REPORTS, crashAskDue, CRASHES_ASKED } from '../../surfaces/src/api'

const asked = new Kept(CRASHES_ASKED, () => false)
class CrashReports {
  private readonly kept = new KeptSwitch(CRASH_REPORTS, 'true', 'false', true)
  asking = $state(false)
  hung = $state(false)
  get on(): boolean {
    return this.kept.on
  }
  set(on: boolean): void {
    this.kept.set(on)
  }
  ask(): void {
    if (crashAskDue()) this.asking = true
  }
  askAfterHang(): void {
    this.hung = true
    this.asking = true
  }
  answer(on: boolean): void {
    if (!this.asking) return
    this.asking = false
    this.hung = false
    this.set(on)
    asked.change(() => true)
  }
}
export const crashReports = new CrashReports()
