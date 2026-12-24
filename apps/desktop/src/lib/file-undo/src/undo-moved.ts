import { insideSpace, movedTo, relativeTo } from '../../platform/src/api'
import { landing, type FileOp } from '../../file-ops/src/api'
import { tabMoved } from '../../session/src/api'
import type { FileAction } from './undo.svelte'

function did(action: FileAction, from: string, to: string): boolean {
  if (action.kind === 'many') return action.steps.some((one) => did(one, from, to))
  if (action.kind !== 'move' && action.kind !== 'rename') return false
  return (action.from === from && action.to === to) || (action.from === to && action.to === from)
}
export function heardMove(steps: readonly FileAction[], op: Extract<FileOp, { op: 'moved' }>) {
  if (op.kind !== 'space' && (landing(op.to) || steps.some((one) => did(one, op.from, op.to)))) return
  for (const action of steps) rewritten(action, op.from, op.to)
}
export function rewritten(action: FileAction, from: string, to: string) {
  const at = (path: string) => movedTo(path, from, to) ?? path
  switch (action.kind) {
    case 'move':
    case 'rename':
      if (action.relinks) {
        action.relinks =
          at(action.from) === action.from ? action.relinks.filter((one) => at(one.path) === one.path) : []
      }
      action.from = at(action.from)
      action.to = at(action.to)
      for (const one of action.wrote ?? []) one.path = at(one.path)
      break
    case 'delete':
      if (action.trashId && at(action.path) !== action.path) {
        action.trashedAt ??= { path: action.path, root: from }
      }
      action.path = at(action.path)
      for (const note of action.notes ?? []) note.path = at(note.path)
      if (action.folders) action.folders = action.folders.map(at)
      if (action.restored) action.restored = action.restored.map(at)
      if (action.tabs) action.tabs = action.tabs.map((one) => tabMoved(one, from, to))
      break
    case 'create':
      action.path = at(action.path)
      break
    case 'many':
      for (const step of action.steps) rewritten(step, from, to)
      break
    case 'keep':
      action.root = at(action.root)
      break
    case 'merge':
      action.from = at(action.from)
      action.into = at(action.into)
      action.relinked = action.relinked.map(at)
      action.relinks = action.relinks.map((one) => ({ ...one, path: at(one.path) }))
      break
    case 'split':
    case 'extract':
      action.from = at(action.from)
      action.created = at(action.created)
      action.relinks = action.relinks.map((one) => ({ ...one, path: at(one.path) }))
      break
    case 'replace':
      for (const note of action.notes) note.path = at(note.path)
      break
    case 'import':
      action.paths = action.paths.map(at)
      action.wrote = Object.fromEntries(Object.entries(action.wrote).map(([path, hash]) => [at(path), hash]))
      break
    case 'copy':
      action.path = at(action.path)
      if (action.from !== undefined) action.from = at(action.from)
      break
    case 'archive':
    case 'unarchive': {
      const { root } = action
      action.root = at(root)
      const inside = (path: string) => relativeTo(action.root, at(insideSpace(root, path)))
      action.archived = action.archived.map(inside)
      action.restored = action.restored.map(inside)
      action.closed = action.closed.map((one) => tabMoved(one, from, to))
      break
    }
    case 'outside':
      break
  }
}
