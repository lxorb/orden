import { onceLoaded, pressLoaded } from '@orden/contracts'
import type { AgentsMay, CommandExtension } from '@orden/contracts'
import { invoke, isDesktop } from '../../platform/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { workspace } from '../../workspace/src/api'
import { pages, type Step } from './pages.svelte'

const muting = onceLoaded(() => import('./mute'))
const clearing = onceLoaded(() => import('./clearing-asked.svelte'))
async function mute(tab: string, muted: boolean) {
  const { muteSite } = await pressLoaded(muting)
  await muteSite(tab, muted)
}
async function clearData(tab: string) {
  const { clearingAsked } = await pressLoaded(clearing)
  clearingAsked.tab = tab
}
export function webRows(): CommandExtension[] {
  const tab = workspace.active
  if (!isDesktop || tab?.kind !== 'web') return []
  const page = pages.of(tab.id)
  const rows: [Step, AgentsMay, string, string][] = [
    ['reload', 'view', 'Reload', 'web.reload'],
    ['fresh', 'reader', 'Hard reload', 'web.fresh'],
  ]
  if (page.loading) rows.push(['stop', 'view', 'Stop', 'web.stop'])
  return [
    ...rows.map(([step, agents, label, key]) => ({
      id: `web-${step}`,
      touches: 'nothing' as const,
      agents,
      label,
      hint: shortcuts.hint(key),
      run: () => void pages.step(tab.id, step),
    })),
    {
      id: 'web-find',
      touches: 'nothing',
      agents: 'view',
      label: 'Find',
      hint: shortcuts.hint('edit.find'),
      run: () => (page.find.asked = {}),
    },
    {
      id: 'web-mute',
      touches: 'nothing',
      agents: 'reader',
      label: page.muted ? 'Unmute site' : 'Mute site',
      hint: shortcuts.hint('web.mute'),
      run: () => void mute(tab.id, !page.muted),
    },
    {
      id: 'web-clear-data',
      touches: 'nothing',
      agents: 'reader',
      label: 'Delete browsing data',
      hint: shortcuts.hint('web.clear-data'),
      run: () => void clearData(tab.id),
    },
    {
      id: 'web-devtools',
      touches: 'nothing',
      agents: 'reader',
      label: 'Developer tools',
      hint: shortcuts.hint('web.devtools'),
      run: () => void invoke('web_devtools', { tab: tab.id }).catch(() => undefined),
    },
  ]
}
