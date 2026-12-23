import { type EditorView, later, typedOver } from '@orden/editor'
import { sayNotice } from '@orden/contracts'
import { busy, message } from '../../ui-kit/src/api'
import { views } from '../../panes/src/api'
import { workspace } from '../../workspace/src/api'
import { recognise } from './device'
import { deviceHears } from './engines.svelte'
import { spacedIn } from './spot'

let stop: (() => void) | null = null
export const dictatingInNote = (): boolean => stop !== null
export function canDictateInNote(view?: EditorView): boolean {
  return !!view && !view.state.readOnly && !!workspace.active && deviceHears()
}
export function toggleInNote(view: EditorView): void {
  if (stop) stop()
  else busy.start('Listening', () => listening(view))
}
async function listening(view: EditorView): Promise<void> {
  let mine = (): void => undefined
  const stopped = new Promise<void>((done) => {
    mine = () => {
      if (stop === mine) stop = null
      done()
    }
  })
  stop = mine
  try {
    const recogniser = await recognise({
      heard: (words, sure) => {
        if (sure && words.trim()) put(view, words.trim())
      },
      level: () => undefined,
      ended: (trouble) => {
        if (trouble) sayNotice(trouble)
        mine()
      },
    })
    await stopped
    await recogniser.finish()
  } catch (error) {
    sayNotice(message(error, 'That microphone could not be opened.'))
  } finally {
    mine()
  }
}
function put(view: EditorView, words: string): void {
  const into = [views.of(workspace.panes.focusedId), view].find((one) => one && !one.state.readOnly)
  if (!into) return
  const land = later(into, undefined, true)
  land((state) => {
    const { from } = state.selection.main
    return typedOver(state, spacedIn(state.sliceDoc(Math.max(0, from - 1), from), words, ''))
  })
}
