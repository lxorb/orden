import { oneEdit } from '@orden/markdown/edits'
import { reverse } from '@orden/scan/search/replace'
import { samePath } from '../../platform/src/api'
import type { FileAction, FileActions } from './undo.svelte'

type Replaced = Extract<FileAction, { kind: 'replace' }>['notes'][number]
export function joinedAction(
  earlier: FileAction | undefined,
  notes: readonly Replaced[],
  gathering = false,
): FileAction | null {
  if (earlier?.kind !== 'replace') return null
  const next = [...earlier.notes]
  for (const note of notes) {
    const at = next.findIndex((one) => samePath(one.path, note.path))
    const was = next[at]
    if (!was && gathering) {
      next.push(note)
      continue
    }
    if (was?.after !== note.content) return null
    const edit = oneEdit(was.content, note.after)
    next[at] = {
      path: was.path,
      content: was.content,
      after: note.after,
      edits: edit ? reverse(was.content, [edit]) : [],
    }
  }
  return { kind: 'replace', notes: next }
}
export function joinLast(undone: FileActions, gathering: boolean): boolean {
  const last = undone.stack.at(-1)
  if (last?.kind !== 'replace') return false
  const action = joinedAction(undone.stack.at(-2), last.notes, gathering)
  if (!action) return false
  undone.stack = [...undone.stack.slice(0, -2), action]
  return true
}
