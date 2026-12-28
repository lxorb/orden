import { type Across, unixLines } from '../src/lib/documents/src/api'
import { tokenOf } from './look'
import { disk } from './machine'

export const writesAsTold: Across = {
  wroteHere: () => Promise.resolve(),
  listed: () => undefined,
  writing: (note, path, write) => {
    const words = note.text
    const revision = note.revision
    const known = note.onDisk
    const held = disk.files.get(path)
    const bytes = held !== undefined && unixLines(held) === known ? held : (known ?? '')
    return write(words, known === null ? 'none' : { kind: 'text', text: known, token: tokenOf(bytes) }).then(() => {
      note.onDisk = words
      return { words, revision, over: known }
    })
  },
}
