import { oneEdit } from '@orden/markdown/edits'
import { keptAway } from '../../away/src/api'
import { prompt } from '../../ui-kit/src/api'
import { converted } from './convert'
import { protection } from '../../protect/src/api'
import { type Change, changeOf } from '@orden/scan/search/replace'
import { isMarkdownPath } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'

export function syntaxChanges(
  notes: readonly { path: string; text: string }[],
  names: readonly string[],
): { changes: Change[]; rewrites: number } {
  const changes: Change[] = []
  let rewrites = 0
  for (const note of notes) {
    if (!isMarkdownPath(note.path) || protection.locked(note.path)) continue
    const said = converted(note.text, names)
    if (!said.changes) continue
    const edit = oneEdit(note.text, said.text)
    if (!edit) continue
    changes.push(changeOf(note.path, note.text, [edit]))
    rewrites += said.changes
  }
  return { changes, rewrites }
}
export async function convertSyntax() {
  const open = workspace.active
  const names = workspace.notes.map((one) => one.name)
  const where =
    !open?.path || !isMarkdownPath(open.path)
      ? 'space'
      : await prompt.choose('outside', {
          title: 'Convert syntax',
          options: [
            { id: 'note', label: 'In this note', primary: true },
            { id: 'space', label: 'In the whole space' },
          ],
        })
  if (!where) return
  const notes = where === 'note' && open?.path ? [{ path: open.path, text: open.doc }] : await everyNote()
  const { changes, rewrites } = syntaxChanges(notes, names)
  if (!rewrites) {
    await prompt.confirm('outside', {
      title: 'Nothing here needs converting.',
      confirmLabel: 'Close',
    })
    return
  }
  const sure = await prompt.confirm('outside', {
    title: rewrites === 1 ? 'Rewrite 1 thing?' : `Rewrite ${rewrites} things?`,
    detail: changes.length === 1 ? 'In 1 note.' : `In ${changes.length} notes.`,
    confirmLabel: 'Rewrite',
  })
  if (sure) await workspace.replaceInNotes(changes)
}
async function everyNote(): Promise<{ path: string; text: string }[]> {
  const found: { path: string; text: string }[] = []
  const paths = workspace.notes.map(({ path }) => path).filter((path) => !protection.locked(path))
  await keptAway.bringAhead(paths)
  for (const path of paths) {
    const text = await workspace.noteText(path)
    if (text !== null) found.push({ path, text })
  }
  return found
}
