import { untilLoaded } from '@orden/contracts'
import { untrack } from 'svelte'
import type { Tab } from '../../documents/src/api'
import { isOnlineTab } from '../../online-terms/src/api'
import { workspace } from '../../workspace/src/api'
import { keepReopened, type Place, shelveHistory } from './history'
import { type Allowed, sessions } from './running'
import { readSpec } from './spec'

export function placeOf(tab: Tab): Place {
  const home = (tab.note as { home?: string | null }).home ?? null
  return { space: home, key: readSpec(tab.doc)?.key ?? '' }
}
const everyTab = (): Tab[] => [...workspace.tabs, ...workspace.tucked]
export const shellTabs = (): Tab[] => everyTab().filter((tab) => tab.kind === 'terminal' && !isOnlineTab(tab))
export const named = (key: string): boolean => shellTabs().some((tab) => placeOf(tab).key === key)
export function gone(tabs: readonly Tab[]): Tab[] {
  const open = everyTab().map((tab) => tab.id)
  return tabs.filter((tab) => !open.includes(tab.id))
}
let before: readonly Tab[] = []
export function left(tab: Tab, may: Allowed | null): void {
  before = before.filter((one) => one.id !== tab.id)
  const session = sessions.get(tab.id)
  if (session) {
    sessions.delete(tab.id)
    session.end(may)
    return
  }
  const spec = readSpec(tab.doc)
  if (!spec?.key || named(spec.key)) return
  shelveHistory(placeOf(tab))
  if (may) void untilLoaded(() => import('./ending')).then((one) => one.endLeft(spec, may))
}
$effect.root(() => {
  $effect(() => {
    everyTab()
    untrack(() => {
      const drawn = [...sessions.values()].map((one) => one.tab)
      for (const tab of new Set(gone([...before, ...drawn]))) left(tab, null)
      before = shellTabs()
      keepReopened(() => before.map(placeOf))
    })
  })
})
