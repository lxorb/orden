import type { OpenHow } from '@orden/contracts'
import { nameOf, samePath, shownName } from '../../platform/src/api'
import { basesOn } from '../../gates/src/api'
import { workspace } from '../../workspace/src/api'
import { builtinName, isTodos, type ViewSpec } from '../../tab-kinds/src/api'

function openSpec(spec: ViewSpec, name: string, path: string | null, how: OpenHow) {
  const there = workspace.tabs.find(
    (tab) =>
      tab.kind === 'view' &&
      tab.paneId === workspace.panes.focusedId &&
      (path === null ? isTodos(tab) : samePath(tab.path, path)),
  )
  if (there) {
    if (how.activate !== false) workspace.activate(there.id)
    return there
  }
  return workspace.openView(JSON.stringify(spec), name, path, how)
}
export const openTodos = (how: OpenHow = {}) => openSpec({ builtin: 'todos' }, builtinName('todos'), null, how)
export function openBaseFile(path: string, how: OpenHow = {}, view?: string) {
  if (!basesOn()) return null
  const name = shownName(nameOf(path))
  return openSpec(view === undefined ? {} : { view }, name, path, how)
}
