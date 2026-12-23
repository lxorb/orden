import { type Dictates, voice } from '../../../dictation/src/api'

class Dictation {
  field: Dictates | null = null
  toggle(on?: boolean): void {
    if (this.field) void voice.toggle(this.field, on)
  }
}
export const dictation = new Dictation()
