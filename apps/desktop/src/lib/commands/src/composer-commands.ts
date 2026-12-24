import FileOutput from 'lucide/dist/esm/icons/file-output.mjs'
import Merge from 'lucide/dist/esm/icons/merge.mjs'
import Split from 'lucide/dist/esm/icons/split.mjs'
import { type EditorView, inCell } from '@orden/editor'
import type { Command } from './commands'
import type { MenuItem } from '../../ui-kit/src/api'
import { shownName, isMarkdownPath } from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { pageLock } from '../../page-lock/src/api'
import { carvable, mergeable, workspace } from '../../workspace/src/api'

function mergeTargets(exclude: string) {
  return workspace.notes.filter((note) => note.path !== exclude && isMarkdownPath(note.path))
}
async function askForNote(exclude: string): Promise<string | null> {
  const { prompt } = await import('../../ui-kit/src/api')
  const options = mergeTargets(exclude).map((note) => ({
    id: note.path,
    label: shownName(note.name),
  }))
  if (!options.length) return null
  return prompt.find({ title: 'Merge into', options, placeholder: 'Note' })
}
function hasSelection(view?: EditorView): boolean {
  return !!view && !view.state.selection.main.empty && !view.state.readOnly && !inCell(view)
}
function hasRest(view?: EditorView): boolean {
  if (!view || view.state.readOnly || inCell(view)) return false
  const at = view.state.selection.main.head
  return view.state.doc.sliceString(at).trim().length > 0
}
function canMerge(path: string | null, view?: EditorView): boolean {
  if (!path || !mergeTargets(path).length || !typable(view)) return false
  return mergeable(workspace.activeSpace?.root ?? null, path, canWriteAt)
}
const canWrite = (path: string | null, view?: EditorView): boolean =>
  path !== null && typable(view) && carvable(path, canWriteAt)
function typable(view?: EditorView): boolean {
  return !view?.state.readOnly && pageLock.editable(workspace.active?.note)
}
export function composerCommands(view?: EditorView): (Command & MenuItem)[] {
  const path = workspace.active?.path ?? null
  const carves = canWrite(path, view)
  return [
    {
      id: 'merge-into',
      label: 'Merge into…',
      icon: Merge,
      disabled: !canMerge(path, view),
      run: () => void (path && merge(path)),
    },
    {
      id: 'split-at-caret',
      label: 'Split at caret',
      icon: Split,
      disabled: !carves || !hasRest(view),
      run: () => void (view && workspace.splitAtCaret(view.state.selection.main.head)),
    },
    {
      id: 'extract-selection',
      label: 'Extract selection',
      icon: FileOutput,
      disabled: !carves || !hasSelection(view),
      run: () => {
        const range = view?.state.selection.main
        if (range) void workspace.extractSelection(range.from, range.to)
      },
    },
  ]
}
async function merge(path: string) {
  const into = await askForNote(path)
  if (into) await workspace.mergeInto(path, into)
}
