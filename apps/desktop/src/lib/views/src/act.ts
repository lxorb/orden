import { newCause } from '../../file-undo/src/api'
import type { Cause } from '@orden/contracts'
import type { Row } from '@orden/bases'
import { changed, type RowChange } from '../../rows/src/api'
import { insideSpace } from '../../platform/src/api'
import { replaceInNotes, workspace, writeUnasked } from '../../workspace/src/api'

type After = (now: string) => string | null
export const notePath = (row: Row): string => insideSpace(row.root, row.path)
const madeBy = (notes: Iterable<[path: string, after: After]>) =>
  [...notes].map(([path, after]) => ({
    path,
    make: (now: string) => {
      const next = after(now)
      return next === now ? null : next
    },
  }))
async function rewrite(notes: Iterable<[path: string, after: After]>): Promise<boolean> {
  return (await replaceInNotes(workspace, madeBy(notes), { cause: newCause() })) > 0
}
export const asOneUndo = (steps: readonly (() => Promise<unknown>)[]): Promise<void> =>
  workspace.undone.batch(async () => {
    for (const step of steps) if ((await step()) === false) break
  })
type Pairs = readonly { row: Row; change: RowChange }[]
function eachNote(pairs: Pairs): Map<string, After> {
  const notes = new Map<string, After>()
  for (const { row, change } of pairs) {
    const path = notePath(row)
    const before = notes.get(path) ?? ((now) => now)
    notes.set(path, (now) => {
      const next = before(now)
      return (next === null ? null : changed(next, row, change)) ?? next
    })
  }
  return notes
}
export const writeEach = (pairs: Pairs): Promise<boolean> => rewrite(eachNote(pairs))
export const writeEachUnasked = (pairs: Pairs, cause: Cause) =>
  writeUnasked(workspace, madeBy(eachNote(pairs)), { undoable: true, cause })
export const writeRow = (row: Row, change: RowChange): Promise<boolean> => writeEach([{ row, change }])
