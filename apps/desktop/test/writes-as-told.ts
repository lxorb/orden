import type { Across } from '../src/lib/documents/src/api'
import { tokenOf } from './look'

export const writesAsTold: Across = {
  wroteHere: () => Promise.resolve(),
  listed: () => undefined,
  writing: (note, _path, write) => {
    const words = note.latest
    const revision = note.revision
    const known = note.onDisk
    return write(words, known === null ? 'none' : { kind: 'text', text: known, token: tokenOf(known) }).then(() => {
      note.onDisk = words
      return { words, revision }
    })
  },
}
