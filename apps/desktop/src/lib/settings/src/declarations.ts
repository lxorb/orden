import { registered } from '@orden/contracts'
import type { EditorView } from '@orden/editor'
import { declaredPanes } from './preferences'
import { themeDeclarations } from './appearance-pane'
import { exportFields } from './export-fields'
import { shortcutFields } from './shortcut-fields'
import type { Field } from './fields'

export async function declarations(view?: EditorView): Promise<Field[]> {
  await registered()
  const rows = declaredPanes(view).flatMap((pane) => pane.groups.flatMap((group) => group.fields))
  const all = [...rows, ...(await themeDeclarations()), ...shortcutFields(), ...exportFields()]
  const seen = new Set<string>()
  return all.filter((one) => {
    if (!one.key) return false
    const name = one.member === undefined ? one.key : `${one.key}\u0000${one.member}`
    if (seen.has(name)) return false
    seen.add(name)
    return true
  })
}
