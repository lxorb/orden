import { amend, every, inTurn, isString, stored } from '../../platform/src/api'
import { notify } from '../../notify/src/api'
import { counted } from './counted'
import { lasting, MINUTE } from './days'
import { timeOn } from '../../gates/src/api'
import { dueOf } from './goals'
import { time } from './time.svelte'

const TOLD = 'orden:time-told'
const KEPT = 100
const toldIn = (held: unknown): string[] => (Array.isArray(held) ? held.filter(isString) : [])
function look(): void {
  if (!time.ready || !time.reminding || !timeOn()) return
  const told = new Set(toldIn(stored(TOLD)))
  const due = dueOf(time.goals, counted(time.spans, time.rules), Date.now(), told)
  for (const one of due) {
    const name = time.activity(one.activity)?.name ?? 'No activity'
    notify(name, one.kind === 'goal' ? 'Goal reached' : `The timer has run for ${lasting(one.ms)}`, `time-${one.key}`)
  }
  if (due.length) amend(TOLD, (was) => [...toldIn(was()), ...due.map((one) => one.key)].slice(-KEPT))
}
export const remind = (): Promise<void> =>
  inTurn(
    () => TOLD,
    (turn) => turn.write(look),
    MINUTE,
  )
every(() => void remind(), MINUTE)
