import type { Across } from '../src/lib/documents/src/api'

export const writesAsTold: Across = {
  wroteHere: () => undefined,
  owe: () => undefined,
  listed: () => undefined,
  writing: (note, _path, write) => {
    const words = note.latest
    const revision = note.revision
    return write(words).then(() => {
      note.onDisk = words
      return { words, revision }
    })
  },
}
