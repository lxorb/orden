import { hub } from './hub.svelte'
import { Activity, listenForInput, readSystemInput } from './activity'
import { account } from '../../accounts/src/api'
import { onTuckedAway } from '../../parting/src/api'
import { invoke, isDesktop } from './ports'

let made: Activity | null = null
export function deviceActivity(): Activity {
  if (made) return made
  made = new Activity({
    now: () => Date.now(),
    system: async () => (isDesktop() ? readSystemInput(await invoke<unknown>('input_idle')) : null),
    listen: listenForInput,
    every: (ms, tick) => {
      const timer = setInterval(tick, ms)
      return () => clearInterval(timer)
    },
  })
  made.start()
  return made
}
async function keepZone(): Promise<void> {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (!account.user || !zone || account.user.zone === zone) return
  const { changeProfile } = await import('../../profiles/src/api')
  await changeProfile({ zone })
}
let started = false
export function startHere(): void {
  if (started) return
  started = true
  const activity = deviceActivity()
  const say = () => {
    if (hub.leads) hub.send({ t: activity.closed ? 'closed' : activity.active ? 'active' : 'idle' })
  }
  onTuckedAway(() => activity.close())
  activity.changed(say)
  hub.opened(() => {
    say()
    void keepZone().catch(() => undefined)
  })
}
