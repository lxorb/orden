import type { Tab } from '../../documents/src/api'
import { breathe } from '../../platform/src/api'
import { type DrawnAs, drawnAs, tabSurfaces } from '../../surfaces/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'
import { workspace } from '../../workspace/src/api'

function reachable(tab: Tab): (DrawnAs | null)[] {
  const turns = TAB_KINDS[tab.kind].turns
  return [drawnAs(tab), turns && drawnAs({ kind: turns, path: null, reading: false })]
}
export function warmSurfaces(): () => void {
  const asked: Partial<Record<DrawnAs, true>> = {}
  let going = Promise.resolve()
  const warm = (as: DrawnAs) => () =>
    tabSurfaces[as]()
      .catch(() => undefined)
      .then(breathe)
  return $effect.root(() => {
    $effect(() => {
      for (const tab of workspace.tabs)
        for (const as of reachable(tab)) {
          if (!as || asked[as]) continue
          asked[as] = true
          going = going.then(warm(as))
        }
    })
  })
}
