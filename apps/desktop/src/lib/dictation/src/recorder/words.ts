import { sayNotice } from '@orden/contracts'
import { message } from '../../../ui-kit/src/api'
import type { NoteDoc } from '../../../workspace/src/api'
import { WORDS } from './container'
import { finish } from './finish'
import type { Hand, Microphone } from './microphone'
import { type Take, take, UNSAVED } from './take'

export interface Spoken extends Microphone {
  keep: (words: string) => void
}
const spoken = (piece: Hand): Promise<Spoken> =>
  Promise.resolve({
    type: WORDS,
    stop: () => Promise.resolve(),
    keep: (words) => piece(new Blob([`${words} `]), WORDS),
  })
export const takeWords = (note: NoteDoc) => take(note, note.path ?? '', () => undefined, spoken)
export async function finishTake(taken: Take): Promise<boolean> {
  try {
    await taken.stop()
    await finish(taken.id, {})
  } catch (error) {
    sayNotice(message(error, UNSAVED))
  }
  if (!taken.owes) taken.letGo()
  return !taken.owes
}
