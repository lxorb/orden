import { shownName } from '../../platform/src/api'
import { type Tab, UNTITLED } from '../../documents/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { prompt } from '../../ui-kit/src/api'
import { titleOf, workspace } from '../../workspace/src/api'

export async function renameShown(tab: Tab): Promise<void> {
  const path = tab.path
  if (path !== null && !canWriteAt(path)) return
  const draft = tab.note.name === UNTITLED ? '' : shownName(tab.note.name)
  let value = path === null ? draft : titleOf(path)
  let title = 'Rename'
  const at = workspace.followed(path ?? '')
  for (;;) {
    const typed = await prompt.ask('names', { title, value, placeholder: UNTITLED, confirmLabel: 'Rename' })
    if (typed === null) return
    if (path === null) {
      tab.note.name = typed.trim() || UNTITLED
      return
    }
    const refused = await workspace.retitle(at.path, typed)
    if (refused === null) return
    title = refused
    value = typed
  }
}
