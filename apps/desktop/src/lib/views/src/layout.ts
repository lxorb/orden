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
export const pickLayout = (kit: Kit, next: Layout) => kit.change((one, at) => switched(one, at, next, kit.live.rows))
export function switched(base: Base, at: number, layout: Layout, rows: readonly Row[]): Base {
  let next = setLayout(base, at, layout)
  const view = next.views[at]
  if (!view) return next
  const kinds = 'notes'
  if (layout === 'kanban' && !view.groupBy) {
    const property =
      knownProperties(base, kinds, rows).find((one) => one.startsWith('note.') && optionsAt(base, one).length) ??
      'note.status'
    next = setGroup(next, at, { property, direction: 'ASC' })
  }
  if (layout === 'timeline' && !view.orden.date) {
    const date = knownProperties(base, kinds, rows).find(
      (one) => one.startsWith('note.') && editorOf(base, one, rows) === 'date',
    )
    next = setOrdenOption(next, at, 'date', date ?? 'file.ctime')
  }
  return next
}
