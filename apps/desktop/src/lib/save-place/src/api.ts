import { onceLoaded, pressLoaded } from '@orden/contracts'
import { workspace } from '../../workspace/src/api'
import { isUnsaved } from '../../documents/src/api'

const loadSavePlace = onceLoaded(() => import('./ask'))
export function askPlace(tabId?: string | null, saved?: () => void): void {
  void pressLoaded(loadSavePlace).then((one) =>
    saved ? one.askPlace(tabId ?? null, saved) : one.askPlace(tabId ?? null),
  )
}
export function saveFront(): void {
  const tab = workspace.active
  if (tab && isUnsaved(tab.note)) askPlace(tab.id)
  else void workspace.writeNow()
}
