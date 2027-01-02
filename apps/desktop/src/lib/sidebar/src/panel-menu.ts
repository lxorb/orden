import AppWindow from 'lucide/dist/esm/icons/app-window.mjs'
import ArrowUpDown from 'lucide/dist/esm/icons/arrow-up-down.mjs'
import Eye from 'lucide/dist/esm/icons/eye.mjs'
import EyeOff from 'lucide/dist/esm/icons/eye-off.mjs'
import PanelLeft from 'lucide/dist/esm/icons/panel-left.mjs'
import PanelRight from 'lucide/dist/esm/icons/panel-right.mjs'
import { searching, type SearchSort, sidebarPart } from '@orden/contracts'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import { panels, type Panel, type PanelSide } from '../../session/src/api'
import { workspace } from '../../workspace/src/api'

const sortMenu = (making: MenuEntry[]): MenuEntry[] => [
  {
    label: workspace.treeOptions.showHidden ? 'Hide hidden files' : 'Show hidden files',
    icon: workspace.treeOptions.showHidden ? EyeOff : Eye,
    run: () => workspace.toggleHidden(),
  },
  DIVIDER,
  ...making,
]
async function resultsMenu(): Promise<MenuEntry[]> {
  const search = await searching()?.panel()
  if (!search) return []
  const arrow = (key: SearchSort) =>
    search.ordering.sort === key ? (search.ordering.descending ? '↓' : '↑') : undefined
  return (['relevance', 'name', 'modified', 'created'] as const).map((key) => ({
    label: `Sort by ${key}`,
    icon: ArrowUpDown,
    hint: arrow(key),
    run: () => search.setSort(key),
  }))
}
export async function panelMenu(
  id: Panel,
  side: PanelSide | undefined,
  making: MenuEntry[] = [],
): Promise<MenuEntry[]> {
  const sorts = id === 'tree' ? sortMenu(making) : id === 'search' ? await resultsMenu() : making
  const toTab = sidebarPart(id)?.toTab
  const asTab: MenuEntry[] = toTab ? [{ label: 'Open in new tab', icon: AppWindow, run: () => void toTab() }] : []
  const own = [...asTab, ...(asTab.length && sorts.length ? [DIVIDER] : []), ...sorts]
  const there: PanelSide = side === 'right' ? 'left' : 'right'
  if (!panels.mayLiveOn(id, there)) return own
  return [
    ...own,
    ...(own.length ? [DIVIDER] : []),
    {
      label: there === 'right' ? 'Move to the right' : 'Move to the left',
      icon: there === 'right' ? PanelRight : PanelLeft,
      run: () => workspace.movePanel(id, there),
    },
  ]
}
