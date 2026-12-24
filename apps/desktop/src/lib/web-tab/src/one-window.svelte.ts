import { untrack } from 'svelte'
import { unawaited } from '@orden/contracts'
import { holdIfFree, invoke, locksHere, oneAtATime, windows } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'

const lockOf = (path: string) => `orden:web-page:${path}`
const webTabs = () => workspace.tabs.filter((one) => one.kind === 'web')
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- how each page is let go; nothing renders from it
const held = new Map<string, () => void>()
export async function openElsewhere(path: string, show: boolean): Promise<boolean> {
  const locks = await (await locksHere())?.query()
  if (held.has(path) || !locks?.held?.some((one) => one.name === lockOf(path))) return false
  return !show || (await windows.ask('web-page', path))
}
const settle = oneAtATime(async () => {
  for (const [path, free] of held) {
    if (webTabs().some((one) => one.path === path)) continue
    held.delete(path)
    free()
  }
  for (const tab of webTabs()) {
    const { path } = tab
    if (path === null || held.has(path)) continue
    const free = await holdIfFree(lockOf(path))
    if (free) held.set(path, free)
    else if (tab.path === path) workspace.asUnsaved(tab, tab)
  }
})
let started = false
function start(): void {
  if (started || typeof window === 'undefined') return
  started = true
  windows.answers('web-page', (path: string) => {
    const tab = webTabs().find((one) => one.path === path)
    if (!tab) return null
    workspace.activate(tab.id)
    unawaited(invoke('show_window').catch(() => undefined))
    return true
  })
  $effect.root(() => {
    $effect(() => {
      const paths = webTabs().map((one) => one.path)
      untrack(() => {
        if (paths.length || held.size) void settle()
      })
    })
  })
}
start()
