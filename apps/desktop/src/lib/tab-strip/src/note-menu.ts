import BookOpen from 'lucide/dist/esm/icons/book-open.mjs'
import ChevronsDownUp from 'lucide/dist/esm/icons/chevrons-down-up.mjs'
import ChevronsUpDown from 'lucide/dist/esm/icons/chevrons-up-down.mjs'
import Download from 'lucide/dist/esm/icons/download.mjs'
import FileCode from 'lucide/dist/esm/icons/file-code.mjs'
import FoldVertical from 'lucide/dist/esm/icons/fold-vertical.mjs'
import ListChevronsUpDown from 'lucide/dist/esm/icons/list-chevrons-up-down.mjs'
import ListCollapse from 'lucide/dist/esm/icons/list-collapse.mjs'
import Printer from 'lucide/dist/esm/icons/printer.mjs'
import RotateCcwClock from 'lucide/dist/esm/icons/rotate-ccw-clock.mjs'
import type { IconNode } from 'lucide'
import { portOf, runCommand } from '@orden/contracts'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import { views } from '../../panes/src/api'

const GROUPS: readonly (readonly string[])[] = [
  ['reading'],
  ['source'],
  ['view.fold', 'view.fold-all', 'view.fold-more', 'view.fold-less', 'view.unfold-all'],
]
const ICONS: Record<string, IconNode> = {
  history: RotateCcwClock,
  print: Printer,
  reading: BookOpen,
  source: FileCode,
  'view.fold': FoldVertical,
  'view.fold-all': ListCollapse,
  'view.fold-more': ChevronsDownUp,
  'view.fold-less': ChevronsUpDown,
  'view.unfold-all': ListChevronsUpDown,
}
export async function noteMenu(paneId: string): Promise<MenuEntry[]> {
  const commands = portOf('commands.app')
  const rows = commands.ok ? await commands.value.rows(views.of(paneId)) : []
  const byId = new Map(rows.map((one) => [one.id, one]))
  const pick = (ids: readonly string[]): MenuEntry[] =>
    ids.flatMap((id) => {
      const one = byId.get(id)
      return one ? [{ ...one, icon: one.icon ?? ICONS[id] ?? FileCode }] : []
    })
  return [
    ...pick(['history', 'print']),
    { label: 'Export', icon: Download, asks: true, run: () => void runCommand('export.picker') },
    ...GROUPS.flatMap((ids) => [DIVIDER, ...pick(ids)]),
  ]
}
