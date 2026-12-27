import { type EditorView, later, typedOver } from '@orden/editor'
import { sayNotice, unawaited, untilLoaded } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { busy, message, reloading } from '../../ui-kit/src/api'
import { views } from '../../panes/src/api'
import { type NoteDoc, workspace } from '../../workspace/src/api'
import { recognise } from './device'
import { deviceHears } from './engines.svelte'
import { shownIn } from './recorder/note'
import type { Spoken } from './recorder/words'
import { spacedIn } from './spot'

let stop: (() => void) | null = null
let ended = Promise.resolve()
const stopped = () => new Promise<void>((done) => (stop = done))
export const dictatingInNote = (): boolean => stop !== null
export function canDictateInNote(view?: EditorView): boolean {
  return dictatingInNote() || (!!view && !view.state.readOnly && !!workspace.active && deviceHears())
}
export function toggleInNote(): void {
  const note = workspace.active?.note
  if (stop) stop()
  else if (note) busy.start('Listening', () => (ended = listening(note)))
}
async function listening(note: NoteDoc): Promise<void> {
  const over = stopped()
  try {
    const { finishTake, takeWords } = await import('./recorder/words')
    const taken = await takeWords(note)
    try {
      const recogniser = await recognise({
        heard: (words, sure) => {
          if (sure && words.trim()) placeFor(note, taken.microphone)(words.trim())
        },
        level: () => undefined,
        ended: (trouble) => {
          if (trouble) sayNotice(trouble)
          stop?.()
        },
      })
      await over
      await recogniser.finish()
    } finally {
      while (!(await finishTake(taken))) await stopped()
    }
  } catch (error) {
    sayNotice(message(error, 'That microphone could not be opened.'))
  } finally {
    stop = null
  }
}
function placeFor(note: NoteDoc, { keep }: Spoken): (words: string) => void {
  const shown = [views.of(workspace.panes.focusedId), shownIn((one) => one === note)]
  const into = shown.find((one) => one && !one.state.readOnly)
  if (!into) return keep
  const land = later(into, undefined, true)
  return (words) =>
    land((state) => {
      if (state.readOnly) {
        keep(words)
        return null
      }
      const picked = state.selection.main
      const { from } = picked
      return typedOver(picked, spacedIn(state.sliceDoc(Math.max(0, from - 1), from), words, ''))
    })
}
reloading.holds(dictatingInNote)
account.forgetWithSession((how, user) => {
  stop?.()
  if (how !== 'deleted' || !user) return
  unawaited(Promise.all([untilLoaded(() => import('./recorder/finish')), ended]).then(([{ dropOf }]) => dropOf(user)))
})
