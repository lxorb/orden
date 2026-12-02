import { syncLook as followAccount } from '../../../look-sync/src/api'
import { unretired } from './store.svelte'

export function syncLook(): Promise<void> {
  return followAccount({ wearable: unretired })
}
