import { breathe, quietly } from '../../platform/src/api'
import { type DrawnAs, drawnAs, tabSurfaces } from '../../surfaces/src/api'
import { workspace } from '../../workspace/src/api'

export function warmSurfaces(): () => void {
  const asked: Partial<Record<DrawnAs, true>> = {}
  let going = Promise.resolve()
  const warm = (as: DrawnAs) => () => tabSurfaces[as]().catch(quietly).then(breathe)
  return $effect.root(() => {
    $effect(() => {
      for (const tab of workspace.tabs) {
        const as = drawnAs(tab)
        if (!as || asked[as]) continue
        asked[as] = true
        going = going.then(warm(as))
      }
    })
  })
}
