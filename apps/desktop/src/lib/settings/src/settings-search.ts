import { sought } from '@orden/markdown/sought'
import type { SettingsSectionId } from '@orden/contracts'
import { choicesOf, type Field, type Group, type Pane, rowsOf } from './fields'

export interface Place {
  section: SettingsSectionId
  label: string
  text: string[]
}
export type Hit =
  | { kind: 'field'; section: SettingsSectionId; pane: Pane; group: Group; field: Field }
  | { kind: 'place'; section: SettingsSectionId; label: string }
export function search(query: string, panes: Pane[], places: Place[]): Hit[] {
  const needle = sought(query.trim())
  if (!needle) return []
  const has = (text: string) => sought(text).includes(needle)
  return [
    ...rowsOf(panes)
      .filter(({ field, group, pane }) => words(field, group, pane).some(has))
      .map((row): Hit => ({ kind: 'field', section: row.pane.id, ...row })),
    ...places
      .filter((place) => [place.label, ...place.text].some(has))
      .map(({ section, label }): Hit => ({ kind: 'place', section, label })),
  ]
}
function words(field: Field, group: Group, pane: Pane): string[] {
  const own = field.kind === 'slider' && field.unit ? [field.unit] : choicesOf(field).map((choice) => choice.label)
  return [field.label, group.title, pane.label, ...(field.hint ? [field.hint] : []), ...own, ...(field.words ?? [])]
}
