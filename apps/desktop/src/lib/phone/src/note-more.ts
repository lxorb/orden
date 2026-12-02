import type { IconNode } from 'lucide'
import Layers from 'lucide/dist/esm/icons/layers.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import ListTree from 'lucide/dist/esm/icons/list-tree.mjs'
import { surfaceLoad } from '@orden/contracts'
import { DIVIDER, menu, trim, type MenuEntry } from '../../ui-kit/src/api'
import { noteMenus, tabMenus } from '../../tab-strip/src/api'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'
import { HEADED_KINDS, TAB_KINDS, type TabPanel } from '../../tab-kinds/src/api'

interface HeadRow {
  icon: IconNode
  label: string
  checked?: boolean
  toggles?: boolean
  run: () => void
}
interface HeadRows {
  noteHeadRows: (
    path: string,
    kind: string,
    at: { paneId: string; typed: boolean },
    done: (run: () => void) => () => void,
  ) => HeadRow[]
}
const PANEL_WORDS: Record<TabPanel, () => string> = {
  outline: () => 'Outline',
  links: () => 'Links',
}
const PANEL_ICONS: Record<TabPanel, IconNode> = {
  outline: ListTree,
  links: Link,
}
async function headRows(tab: Tab): Promise<MenuEntry[]> {
  const path = tab.path
  if (!path || !HEADED_KINDS.has(tab.kind)) return []
  const { noteHeadRows } = (await surfaceLoad('note-head-rows')) as HeadRows
  const at = { paneId: workspace.panes.focusedId, typed: false }
  return noteHeadRows(path, tab.kind, at, (run) => run).map((one) => ({
    label: one.label,
    icon: one.icon,
    run: one.run,
    ...(one.toggles ? { checked: one.checked === true } : {}),
  }))
}
export async function showNoteMore(from: HTMLElement, tabs: { count: number; show: () => void } | null = null) {
  const first: MenuEntry[] = tabs?.count
    ? [{ label: 'Tabs', detail: String(tabs.count), icon: Layers, run: tabs.show }]
    : []
  const box = from.getBoundingClientRect()
  const at = new MouseEvent('contextmenu', { clientX: box.right, clientY: box.bottom })
  const tab = workspace.active
  const [{ tabMenu }, { noteMenu }, head] = await Promise.all([
    tabMenus(tab?.kind),
    noteMenus(),
    tab ? headRows(tab) : Promise.resolve([]),
  ])
  const writes = tab && TAB_KINDS[tab.kind].editor ? await noteMenu(workspace.panes.focusedId) : []
  const title = tab?.shown
  menu.show(
    at,
    noteMore(tabMenu, [...head, DIVIDER, ...writes], first),
    title ? { title, opener: from } : { opener: from },
  )
}
function noteMore(tabMenu: (tab: Tab, paneId: string) => MenuEntry[], writes: MenuEntry[], first: MenuEntry[]) {
  const tab = workspace.active
  if (!tab) return []
  const paneId = workspace.panes.focusedId
  const panels: MenuEntry[] = TAB_KINDS[tab.kind].panels
    .filter((panel) => workspace.offers(panel))
    .map((panel) => ({ label: PANEL_WORDS[panel](), icon: PANEL_ICONS[panel], run: () => workspace.showPanel(panel) }))
  const said = new Set<string>()
  const once = (entries: MenuEntry[]) =>
    entries.filter((one) => {
      if (one === DIVIDER) return true
      if (said.has(one.label)) return false
      said.add(one.label)
      return true
    })
  return trim([
    ...once(first),
    DIVIDER,
    ...once(panels),
    DIVIDER,
    ...once(writes),
    DIVIDER,
    ...once(tabMenu(tab, paneId)),
  ])
}
