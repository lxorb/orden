import FileOutput from 'lucide/dist/esm/icons/file-output.mjs'
import Merge from 'lucide/dist/esm/icons/merge.mjs'
import Split from 'lucide/dist/esm/icons/split.mjs'
import { type EditorView, inCell } from '@orden/editor'
import type { Command } from './commands'
import { type MenuItem, prompt } from '../../ui-kit/src/api'
import { shownName, isMarkdownPath } from '../../platform/src/api'
import { pageLock } from '../../page-lock/src/api'
import { carvable, mergeable, workspace } from '../../workspace/src/api'

const mergeTargets = (from: string) => workspace.notes.filter((note) => note.path !== from && isMarkdownPath(note.path))
async function merge(from: string) {
  const options = mergeTargets(from).map((note) => ({ id: note.path, label: shownName(note.name) }))
  const into = await prompt.find('names', { title: 'Merge into', options, placeholder: 'Note' })
  if (into) await workspace.mergeInto(from, into)
}
export function composerCommands(view?: EditorView): (Command & MenuItem)[] {
  const { active, activeSpace } = workspace
  const typed = !view?.state.readOnly && pageLock.editable(active?.note) ? (active?.path ?? null) : null
  const merges = typed !== null && mergeable(activeSpace?.root ?? null, typed) && mergeTargets(typed).length > 0
  const carved = view && typed !== null && carvable(typed) && !inCell(view) ? view.state : null
  return [
    {
      id: 'merge-into',
      touches: 'note',
      agents: 'notes.write',
      label: 'Merge into…',
      icon: Merge,
      disabled: !merges,
      run: () => void (typed && merge(typed)),
    },
    {
      id: 'split-at-caret',
      touches: 'note',
      agents: 'notes.write',
      label: 'Split at caret',
      icon: Split,
      disabled: !carved?.doc.sliceString(carved.selection.main.head).trim(),
      run: () => void (view && workspace.splitAtCaret(view.state.selection.main.head)),
    },
    {
      id: 'extract-selection',
      touches: 'note',
      agents: 'notes.write',
      label: 'Extract selection',
      icon: FileOutput,
      disabled: !carved || carved.selection.main.empty,
      run: () => {
        const range = view?.state.selection.main
        if (range) void workspace.extractSelection(range.from, range.to)
      },
    },
  ]
}
