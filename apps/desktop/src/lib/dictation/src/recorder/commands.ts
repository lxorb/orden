import { onceLoaded, pressLoaded } from '@orden/contracts'
import type { CommandExtension } from '@orden/contracts'
import type { EditorView } from '@orden/editor'
import { embedKind, parseWikilink } from '@orden/markdown/links'
import { canTranscribe } from '../../../ai-providers/src/api'
import { account } from '../../../accounts/src/api'
import { canWriteAt } from '../../../sharing/src/api'
import { workspace } from '../../../workspace/src/api'
import { canDictateInNote, dictatingInNote, toggleInNote } from '../in-note'
import { canRecordHere } from './container'
import { notePathOpen } from './note'

const recording = onceLoaded(() => import('./recording.svelte'))
const transcribing = onceLoaded(() => import('./transcribing'))
let woken: (typeof import('./recording.svelte'))['recorder'] | null = null
export function canRecord(view?: EditorView): boolean {
  const space = workspace.activeSpace
  if (!canRecordHere() || !space || view?.state.readOnly === true) return false
  return canWriteAt(notePathOpen() ?? space.root)
}
export function recordRows(view?: object): CommandExtension[] {
  const editor = view as EditorView | undefined
  return [
    {
      id: 'dictate',
      touches: 'note',
      agents: 'reader',
      label: dictatingInNote() ? 'Stop' : 'Dictate',
      byHand: true,
      disabled: !canDictateInNote(editor),
      run: toggleInNote,
    },
    {
      id: 'record',
      touches: 'note',
      agents: 'reader',
      label: woken?.on ? 'Stop recording' : 'Record',
      byHand: true,
      disabled: !canRecord(editor),
      run: () => void pressLoaded(recording).then(({ recorder }) => (woken = recorder).toggle()),
    },
  ]
}
function recordingAt(view: EditorView, at: number): string | null {
  const line = view.state.doc.lineAt(at)
  const column = at - line.from
  for (const match of line.text.matchAll(/!\[\[([^\]\n]*)\]\]/g)) {
    if (column < match.index || column > match.index + match[0].length) continue
    const link = parseWikilink(match[1] ?? '', true)
    if (!link?.target) continue
    return embedKind(link.target) === 'audio' ? link.target : null
  }
  return null
}
async function transcribeEmbed(view: EditorView, at: number) {
  const target = recordingAt(view, at)
  const note = workspace.active?.note
  if (!target || !note) return
  const { transcribeInto } = await pressLoaded(transcribing)
  await workspace.whileHeld(note, () => transcribeInto(view, at, target))
}
export function transcribeRows(spot?: object): CommandExtension[] {
  const { view, at } = (spot ?? {}) as { view?: EditorView; at?: number }
  if (!view || at === undefined || view.state.readOnly || !(__AI__ ? canTranscribe() : !!account.me)) return []
  if (!recordingAt(view, at)) return []
  return [
    {
      id: 'transcribe',
      touches: 'note',
      agents: 'reader',
      label: 'Transcribe',
      run: () => void transcribeEmbed(view, at),
    },
  ]
}
