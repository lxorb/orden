import { type Base, BUTTON, groupName, type Row, type Value } from '@orden/bases'
import { type Into, pathOf } from '@orden/contracts'
import type { RowChange } from '../../rows/src/api'
import { canWriteAt, canWriteWordsAt } from '../../sharing/src/api'
import { rootedAt } from '../../platform/src/api'
import { homeOf } from './templates'
import { workspace } from '../../workspace/src/api'
import { notePath, writeRow } from './act'
import { addNote } from './add'
import { type Taken, takenBy } from './drag.svelte'
import { dropInto } from './drop'
import { keyWritten, type Place, valuesAt } from './columns'
import { pressButton } from './press'
import type { BaseEdit, LiveView } from './live.svelte'
import { layoutOf } from './words'

export interface Kit {
  live: LiveView
  file: string | null
  readonly home: Into
  compact: boolean
  open(row: Row, tab?: boolean): void
  writes(row: Row): boolean
  readonly writable: boolean
  readonly adds: boolean
  write(row: Row, change: RowChange): void
  press(row: Row, column: string): void
  drop(row: Row, key: Value, property?: string, from?: Taken): void
  add(group?: Place, template?: string | null): void
  change<Args extends unknown[]>(edit: (base: Base, at: number, ...args: Args) => Base, ...args: Args): void
  changeBase<Args extends unknown[]>(edit: (base: Base, ...args: Args) => Base, ...args: Args): void
  changed(edit: BaseEdit, how?: Changing): Promise<boolean>
}
interface Changing {
  at?: number
  show?: number
  unlocking?: boolean
}
function walkOf(live: LiveView): string[] {
  const seen = new Set<string>()
  const layout = layoutOf(live.view?.type ?? 'table')
  const hidden = layout === 'kanban' ? (live.view?.orden.hidden ?? []) : []
  for (const group of live.answer?.groups ?? []) {
    if (hidden.includes(groupName(group.key))) continue
    for (const row of group.rows) seen.add(notePath(row))
  }
  return [...seen]
}
export function kitFor(live: LiveView, file: string | null, compact: boolean): Kit {
  const writes = (row: Row) => canWriteWordsAt(notePath(row))
  const reachable = () => {
    const at = pathOf(live.writtenAt)
    return at === null || canWriteWordsAt(at)
  }
  const kit: Kit = {
    live,
    file,
    get home() {
      return file ?? live.writtenAt
    },
    compact,
    writes,
    get writable() {
      return !live.fixed && reachable()
    },
    get adds() {
      if (!reachable() || live.kinds === 'tasks') return false
      const root = homeOf(kit.home)?.root
      return root !== undefined && canWriteAt(pathOf(kit.home) ?? root)
    },
    open(row, tab = false) {
      const path = notePath(row)
      const line = row.anchor?.line ?? 0
      const away = compact ? rootedAt(workspace.spaces, row.root) : undefined
      const there = away && away.id !== workspace.activeSpaceId ? workspace.showSpace(away.id) : Promise.resolve()
      const opening = there.then(() =>
        tab ? workspace.open(path) : import('./peek').then((one) => one.peek(path, walkOf(live))),
      )
      void opening.then(() => {
        workspace.goto = { path, line }
      })
    },
    write(row, change) {
      if (writes(row)) void writeRow(row, change)
    },
    press(row, column) {
      if (live.base && writes(row)) void pressButton(live.base, column.slice(BUTTON.length), row)
    },
    drop(row, key, property, from) {
      const by = property ?? live.view?.groupBy?.property
      if (by === undefined || !writes(row)) return
      const written = live.base ? keyWritten(live.base, by, key, live.rows) : key
      const change = dropInto(by, written, row, takenBy(by, from)?.key ?? null)
      if (change) void writeRow(row, change)
    },
    add(group, template) {
      const base = live.base
      if (!base || !reachable()) return
      const properties = valuesAt(base, live.rows, group ? [group] : [])
      void addNote(base, live.at, kit.home, { properties, ...(template === undefined ? {} : { template }) })
    },
    change(edit, ...args) {
      void kit.changed((base, at) => edit(base, at, ...args))
    },
    changeBase(edit, ...args) {
      void kit.changed((base) => edit(base, ...args))
    },
    async changed(edit, { at = live.at, show, unlocking = false } = {}) {
      if (!kit.writable || at < 0) return false
      if (live.locked && !unlocking) {
        live.refused++
        return false
      }
      return live.change(edit, at, show)
    },
  }
  return kit
}
