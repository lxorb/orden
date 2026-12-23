import { untrack } from 'svelte'
import { log } from '../../../platform/src/api'
import { sync } from '../../../sync-store/src/api'
import { workspace } from '../../../workspace/src/api'
import { finishLeft } from './finish'
import { onlyMine } from './home'
import { whoRecords } from './pieces'

const whatDecides = () => [sync.engineReady, sync.lastSyncedAt, ...workspace.spaces.map((space) => onlyMine(space))]
export function watchLeft(): void {
  $effect.root(() => {
    $effect(() => {
      whatDecides()
      if (whoRecords() === undefined) return
      untrack(() => {
        finishLeft().catch((error: unknown) => log('warn', `recordings left behind: ${String(error)}`))
      })
    })
  })
}
