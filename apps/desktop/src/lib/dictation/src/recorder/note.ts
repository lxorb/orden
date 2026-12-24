import { type EditorState, type EditorView, typedOver } from '@orden/editor'
import { canWriteAt, canWriteWordsAt } from '../../../sharing/src/api'
import { isMarkdownPath } from '../../../platform/src/api'
import { views } from '../../../panes/src/api'
import { HERE } from '@orden/contracts'
import { type NoteDoc, workspace } from '../../../workspace/src/api'
import { recordingNoteName } from './transcript'

export const viewFor = (path: string): EditorView | null => shownIn((note) => note.path === path)
export function shownIn(is: (note: NoteDoc) => boolean): EditorView | null {
  for (const tab of workspace.tabs) {
    if (!is(tab.note) || workspace.showing(tab.paneId) !== tab) continue
    const view = views.of(tab.paneId)
    if (view) return view
  }
  return null
}
export function onOwnLine(state: EditorState, text: string) {
  const range = state.selection.main
  const line = state.doc.lineAt(range.from)
  const before = range.from === line.from ? '' : '\n'
  const after = range.to === line.to ? '' : '\n'
  return {
    ...typedOver(state, `${before}${text}${after}`),
    selection: { anchor: range.from + before.length + text.length },
  }
}
export async function appendTo(path: string, text: string): Promise<boolean> {
  const before = mayRecordInto(path) ? await workspace.noteText(path) : null
  return before !== null && workspace.writeNoteText(path, before, before + text)
}
export function mayRecordInto(path: string): boolean {
  return canWriteWordsAt(path) && viewFor(path)?.state.readOnly !== true
}
export function notePathOpen(): string | null {
  const open = workspace.active
  return open?.kind === 'note' && open.path && isMarkdownPath(open.path) ? open.path : null
}
export async function noteToRecordInto(): Promise<NoteDoc | null> {
  const open = notePathOpen()
  if (open) return mayRecordInto(open) ? (workspace.active?.note ?? null) : null
  if (!workspace.activeSpace || !canWriteAt(workspace.activeSpace.root)) return null
  await workspace.createNote(HERE, `${recordingNoteName(new Date())}.md`)
  return workspace.active?.note ?? null
}
