import FileOutput from 'lucide/dist/esm/icons/file-output.mjs'
import FileText from 'lucide/dist/esm/icons/file-text.mjs'
import Merge from 'lucide/dist/esm/icons/merge.mjs'
import Split from 'lucide/dist/esm/icons/split.mjs'
import { type EditorView, inCell } from '@orden/editor'
import type { Command } from './commands'
import { type MenuEntry } from '../../ui-kit/src/api'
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
function canWrite(path: string | null, view?: EditorView): path is string {
  if (!path || !typable(view)) return false
  return carvable(path, canWriteAt)
}
function typable(view?: EditorView): boolean {
  return !view?.state.readOnly && pageLock.editable(workspace.active?.note)
}
export function composerCommands(view?: EditorView): Command[] {
  const path = workspace.active?.path ?? null
  return [
    {
      id: 'merge-into',
      label: 'Merge into…',
      icon: Merge,
      disabled: !canMerge(path, view),
      run: () => {
        if (path) void merge(path)
      },
    },
    {
      id: 'split-at-caret',
      label: 'Split at caret',
      icon: Split,
      disabled: !canWrite(path, view) || !hasRest(view),
      run: () => {
        if (view) void workspace.splitAtCaret(view.state.selection.main.head)
      },
    },
    {
      id: 'extract-selection',
      label: 'Extract selection',
      icon: FileOutput,
      disabled: !canWrite(path, view) || !hasSelection(view),
      run: () => {
        if (!view) return
        const range = view.state.selection.main
        void workspace.extractSelection(range.from, range.to)
      },
    },
  ]
}
async function merge(path: string) {
  const into = await askForNote(path)
  if (into) await workspace.mergeInto(path, into)
}
export function composerEntries(view?: EditorView): MenuEntry[] {
  return composerCommands(view).map((command) => ({
    label: command.label,
    icon: command.icon ?? FileText,
    disabled: command.disabled ?? false,
    run: command.run,
  }))
}
