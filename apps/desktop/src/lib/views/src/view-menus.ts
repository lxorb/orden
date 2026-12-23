import ChartColumn from 'lucide/dist/esm/icons/chart-column.mjs'
import ChartGantt from 'lucide/dist/esm/icons/chart-gantt.mjs'
import ClipboardList from 'lucide/dist/esm/icons/clipboard-list.mjs'
import Copy from 'lucide/dist/esm/icons/copy.mjs'
import CopyPlus from 'lucide/dist/esm/icons/copy-plus.mjs'
import Database from 'lucide/dist/esm/icons/database.mjs'
import File from 'lucide/dist/esm/icons/file.mjs'
import FileDown from 'lucide/dist/esm/icons/file-down.mjs'
import FileText from 'lucide/dist/esm/icons/file-text.mjs'
import LayoutGrid from 'lucide/dist/esm/icons/layout-grid.mjs'
import LayoutTemplate from 'lucide/dist/esm/icons/layout-template.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import Lock from 'lucide/dist/esm/icons/lock.mjs'
import LockOpen from 'lucide/dist/esm/icons/lock-open.mjs'
import Palette from 'lucide/dist/esm/icons/palette.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Plus from 'lucide/dist/esm/icons/plus.mjs'
import Rows2 from 'lucide/dist/esm/icons/rows-2.mjs'
import Rows3 from 'lucide/dist/esm/icons/rows-3.mjs'
import Rows4 from 'lucide/dist/esm/icons/rows-4.mjs'
import SquareKanban from 'lucide/dist/esm/icons/square-kanban.mjs'
import Table from 'lucide/dist/esm/icons/table.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import UnfoldVertical from 'lucide/dist/esm/icons/unfold-vertical.mjs'
import Zap from 'lucide/dist/esm/icons/zap.mjs'
import type { IconNode } from 'lucide'
import { type Base, blankView, writeBase } from '@orden/bases'
import { relativeTo, shownName } from '../../platform/src/api'
import { copyText } from '../../ui-controls/src/api'
import { DIVIDER, menu, type MenuEntry } from '../../ui-kit/src/api'
import { grouped, menuOf } from './column-menu'
import { copyCsv, saveCsv } from './csv'
import { addView, freeViewName, removeView, setBaseOrden, setViewOrden } from './edit'
import type { Kit } from './kit'
import { layoutsFor, switched } from './layout'
import { copiesToBase, copyToBase } from './save'
import { homeOf, templates } from './templates'
import { type Layout, layoutName, layoutOf } from './words'

const HEIGHTS = [
  { lines: 1, label: 'Short', icon: Rows4 },
  { lines: 2, label: 'Medium', icon: Rows3 },
  { lines: 4, label: 'Tall', icon: Rows2 },
]
const LAYOUT_ICONS: Record<Layout, IconNode> = {
  table: Table,
  cards: LayoutGrid,
  kanban: SquareKanban,
  timeline: ChartGantt,
  chart: ChartColumn,
  form: ClipboardList,
}
export const UNLOCKING = { unlocking: true }
export const viewTitle = ({ live, spec }: Kit, title: string): string =>
  spec.builtin !== 'todos' && live.view?.name.trim() ? live.view.name : title
async function templateRows(
  kit: Kit,
  chosen: string | undefined,
  pick: (link: string | null) => void,
): Promise<MenuEntry[]> {
  const found = await templates(homeOf(kit.home))
  return [
    { label: 'Blank', icon: File, checked: chosen === undefined, run: () => pick(null) },
    ...found.map((one) => ({
      label: shownName(one.name),
      icon: FileText,
      checked: chosen === one.link,
      run: () => pick(one.link),
    })),
  ]
}
export function viewMenus(kit: Kit, title: string, rename: (place: () => number) => void) {
  const { live } = kit
  const called = (name: string | undefined) => (name?.trim() ? name : title)
  const holdsNotes = () => (live.view?.orden.rows ?? 'notes') === 'notes'
  const csvRows = (): MenuEntry[] => [
    { label: 'Copy as CSV', icon: Copy, run: () => void copyCsv(live) },
    { label: 'Save as CSV', icon: FileDown, run: () => void saveCsv(live, viewTitle(kit, title)) },
  ]
  const viewActs = (place: () => number) => ({
    rename: { label: 'Rename', icon: Pencil, run: () => rename(place) },
    copy: {
      label: 'Duplicate view',
      icon: CopyPlus,
      run: () => void kit.changed(addView, { at: place(), show: place() + 1 }),
    },
    remove: {
      label: 'Delete view',
      icon: Trash2,
      danger: true,
      run: () => void kit.changed(removeView, { at: place() }),
    },
  })
  const lockRow = (what: 'view' | 'base', locked: boolean | undefined): MenuEntry => ({
    label: `${locked ? 'Unlock' : 'Lock'} ${what}`,
    icon: locked ? LockOpen : Lock,
    run: () => {
      const next = { locked: locked ? undefined : true }
      void kit.changed((b, at) => (what === 'view' ? setViewOrden(b, at, next) : setBaseOrden(b, next)), UNLOCKING)
    },
  })
  function viewRows(base: Base): MenuEntry[] {
    const acts = viewActs(live.followed(live.at))
    const several = base.views.length > 1
    const places = base.views.map((one, at) => {
      const place = live.followed(at)
      return {
        label: one.name || title,
        icon: LAYOUT_ICONS[layoutOf(one.type)],
        checked: at === live.at,
        run: () => (live.at = place()),
      }
    })
    return menuOf(
      ...(several ? places : []),
      DIVIDER,
      kit.writable && several && acts.rename,
      kit.writable && { label: 'New view', icon: Plus, run: () => kit.change(addView, 'table') },
      kit.writable && acts.copy,
      kit.writable && several && acts.remove,
      DIVIDER,
      kit.file === null &&
        copiesToBase(kit.home) && {
          label: 'Copy to a base',
          icon: Database,
          run: () => void copyToBase(writeBase(base), viewTitle(kit, title), kit.home),
        },
    )
  }
  function more(event?: MouseEvent): MenuEntry[] {
    const { base, view } = live
    if (!base) return []
    if (!kit.writable) return csvRows()
    return menuOf(
      {
        label: 'Colour',
        icon: Palette,
        checked: view?.orden.colour !== undefined,
        run: () => (live.panel = { kind: 'colour' }),
      },
      layoutOf(view?.type ?? 'table') === 'table' &&
        grouped(event, 'Row height', UnfoldVertical, () =>
          HEIGHTS.map((one) => ({
            label: one.label,
            icon: one.icon,
            checked: (view?.orden.lines ?? 1) === one.lines,
            run: () => kit.change(setViewOrden, { lines: one.lines === 1 ? undefined : one.lines }),
          })),
        ),
      kit.file !== null && {
        label: 'Automations',
        icon: Zap,
        checked: Array.isArray(base.orden.kept.automations),
        run: () => (live.panel = { kind: 'automations' }),
      },
      holdsNotes() &&
        grouped(event, 'Default template', LayoutTemplate, () =>
          templateRows(kit, view?.orden.template ?? base.orden.template, (link) =>
            kit.change(setViewOrden, { template: link ?? undefined }),
          ),
        ),
      DIVIDER,
      ...csvRows(),
      DIVIDER,
      lockRow('view', view?.orden.locked),
      kit.file !== null && lockRow('base', base.orden.locked),
    )
  }
  return {
    more,
    name: (event: MouseEvent) => {
      if (live.base)
        menu.show(event, [...viewRows(live.base), DIVIDER, ...more(event)], { title: viewTitle(kit, title) })
    },
    newNote: (event: MouseEvent) => {
      if (!holdsNotes() || !live.base) return
      event.preventDefault()
      void templateRows(kit, undefined, (link) => kit.add(undefined, link)).then((items) =>
        menu.show(event, items, { title: 'New note' }),
      )
    },
    newView: (event: MouseEvent) => {
      const add = (layout: Layout) => (base: Base, at: number) => {
        const rows = base.views[at]?.orden.rows
        const fresh = blankView('table', freeViewName(base, layoutName(layout)))
        if (rows) fresh.orden.rows = rows
        return switched({ ...base, views: [...base.views, fresh] }, base.views.length, layout, live.rows)
      }
      const entries = layoutsFor(kit).map((one) => ({
        label: layoutName(one),
        icon: LAYOUT_ICONS[one],
        run: () => void kit.changed(add(one), { show: live.base?.views.length ?? 0 }),
      }))
      if (live.base) menu.show(event, entries, { title: 'New view' })
    },
    tab: (event: MouseEvent, at: number) => {
      const { base } = live
      if (!base) return
      event.preventDefault()
      const { file } = kit
      const name = base.views[at]?.name
      const acts = viewActs(live.followed(at))
      const root = homeOf(file)?.root ?? ''
      menu.show(
        event,
        menuOf(
          ...(kit.writable ? [acts.rename, acts.copy] : csvRows()),
          file !== null &&
            !!name && {
              label: 'Copy link',
              icon: Link,
              run: () => void copyText(`![[${relativeTo(root, file)}#${name}]]`),
            },
          DIVIDER,
          kit.writable && base.views.length > 1 && acts.remove,
        ),
        { title: called(name) },
      )
    },
  }
}
