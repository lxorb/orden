import { unawaited } from '@orden/contracts'
import { type MachineState, near } from '@orden/online'
import { type Online, online, refusedOf, type Refused, startStop } from './calls'

class OnlineMachine {
  known = $state.raw<Online | null>(null)
  refused = $state<Refused | null>(null)
  busy = $state(false)
  private asked = 0
  get near(): boolean {
    return this.known !== null && near(this.known.used, this.known.limit)
  }
  async refresh(): Promise<void> {
    const turn = ++this.asked
    try {
      const known = await online()
      if (turn !== this.asked) return
      this.known = known
      this.refused = null
    } catch (error) {
      if (turn === this.asked) this.refused = refusedOf(error)
    }
  }
  heard(state: MachineState) {
    const { known } = this
    if (known?.machine) this.known = { ...known, machine: { ...known.machine, state } }
  }
  async startStop(start: boolean): Promise<Refused | null> {
    this.busy = true
    const refused = await startStop(start).then(() => null, refusedOf)
    this.busy = false
    unawaited(this.refresh())
    return refused
  }
}
export const machine = new OnlineMachine()
