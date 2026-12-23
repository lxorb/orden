import { type EditorView, later, typedOver } from '@orden/editor'
import { sayNotice } from '@orden/contracts'
import { busy, message } from '../../../ui-kit/src/api'
import { views } from '../../../panes/src/api'
import { workspace } from '../../../workspace/src/api'
import { recognise } from '../device'
import { spaced } from './dictation'

let stop: (() => void) | null = null
export function dictating(): boolean {
  return stop !== null
}
export function toggle(view: EditorView): void {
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
        if (sure && words.trim()) put(view, words)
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
  const one = views.of(workspace.panes.focusedId) ?? view
  if (one.state.readOnly) return
  later(
    one,
    undefined,
    true,
  )((state) => {
    const { from } = state.selection.main
    return typedOver(state, spaced(state.sliceDoc(Math.max(0, from - 1), from), words.trim()))
  })
}
