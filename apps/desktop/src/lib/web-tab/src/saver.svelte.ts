import { KeptText } from '../../platform/src/api'
import { isSaver, type Saver } from './resting'

const kept = new KeptText<Saver>('orden:memory-saver', (text) => (isSaver(text) ? text : 'off'))
export const saver = {
  get mode(): Saver {
    return kept.value
  },
  set(mode: Saver) {
    kept.change(() => mode)
  },
}
