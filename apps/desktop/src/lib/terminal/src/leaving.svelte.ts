import { untrack } from 'svelte'
import type { Tab } from '../../documents/src/api'
import { isOnlineTab } from '../../online-terms/src/api'
import { workspace } from '../../workspace/src/api'
import { keepReopened, type Place, shelveHistory } from './history'
import { allowance, sessions } from './running'
import { readSpec } from './spec'

export function placeOf(tab: Tab): Place {
  const home = (tab.note as { home?: string | null }).home ?? null
  return { space: home, key: readSpec(tab.doc)?.key ?? '' }
}
export const shellTabs = (): Tab[] =>
  [...workspace.tabs, ...workspace.tucked].filter((tab) => tab.kind === 'terminal' && !isOnlineTab(tab))
export const named = (key: string): boolean => shellTabs().some((tab) => placeOf(tab).key === key)
function leftUnshown(tab: Tab): void {
  const may = allowance(tab.id)
  const spec = readSpec(tab.doc)
  if (!spec?.key || named(spec.key)) return
  shelveHistory(placeOf(tab))
  if (may) void import('./ending').then((one) => one.endLeft(spec, may))
}
let before: readonly Tab[] = []
$effect.root(() => {
  $effect(() => {
    const open = new Set([...workspace.tabs, ...workspace.tucked].map((tab) => tab.id))
    untrack(() => {
      for (const tab of before) if (!open.has(tab.id) && !sessions.has(tab.id)) leftUnshown(tab)
      for (const [id, one] of sessions) {
        if (open.has(id)) continue
        sessions.delete(id)
        one.end(allowance(id))
      }
      before = shellTabs()
      keepReopened(() => before.map(placeOf))
    })
  })
})
