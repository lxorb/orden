import { lentMoved, pageSizes, warmPdf } from '../../pdf/src/api'
import { onDisk, readText, removeTaking } from '../../platform/src/api'
import { writeIfAbsent } from '../../file-writes/src/api'
import type { Turning } from './from-pdf'

export function turningIn(root: string | null, move: (from: string, to: string) => Promise<void>): Turning {
  warmPdf()
  return {
    root,
    exists: onDisk,
    read: (path) => readText(path),
    write: writeIfAbsent,
    move: async (from, to) => {
      await move(from, to)
      lentMoved(from, to)
    },
    discard: (path) => removeTaking(path),
    sizes: pageSizes,
  }
}
