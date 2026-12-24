import type { Base, Row } from '@orden/bases'
import { viewport } from '../../ui-kit/src/api'
import { editorOf, knownProperties, optionsAt } from './columns'
import { setGroup, setLayout, setOrdenOption } from './edit'
import type { Kit } from './kit'
import { type Layout, LAYOUTS } from './words'

export const layoutsFor = (kit: Kit): Layout[] =>
  LAYOUTS.filter(
    (one) =>
      (one !== 'timeline' || (!kit.compact && viewport.device !== 'phone')) &&
      (one !== 'form' || (kit.live.view?.orden.rows ?? 'notes') === 'notes'),
  )
export const pickLayout = (kit: Kit, next: Layout) => kit.change(switched, next, kit.live.rows)
export function switched(base: Base, at: number, layout: Layout, rows: readonly Row[]): Base {
  const next = setLayout(base, at, layout)
  const view = next.views[at]
  if (!view) return next
  const first = (suits: (property: string) => boolean) =>
    knownProperties(base, 'notes', rows).find((one) => one.startsWith('note.') && suits(one))
  if (layout === 'kanban' && !view.groupBy) {
    const property = first((one) => optionsAt(base, one).length > 0) ?? 'note.status'
    return setGroup(next, at, { property, direction: 'ASC' })
  }
  if (layout === 'timeline' && !view.orden.date)
    return setOrdenOption(next, at, 'date', first((one) => editorOf(base, one, rows) === 'date') ?? 'file.ctime')
  return next
}
