import { account } from '../../accounts/src/api'
import { deviceActivity, startHere } from './here'
import { hub } from './hub.svelte'

const LOST_AFTER = 5_000
let connected = false
function follow(): () => void {
  const activity = deviceActivity()
  const open = $derived(hub.state === 'open')
  const tell = () => {
    if (open) account.here = activity.active ? 'active' : 'away'
  }
  $effect(() => {
    tell()
    if (open) return
    const lost = setTimeout(() => (account.here = 'offline'), LOST_AFTER)
    return () => clearTimeout(lost)
  })
  return activity.changed(tell)
}
export function connect(): void {
  if (connected) return
  connected = true
  hub.start()
  startHere()
  $effect.root(follow)
}
