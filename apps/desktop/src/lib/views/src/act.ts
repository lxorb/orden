import { newCause } from '../../file-undo/src/api'
import type { Cause } from '@orden/contracts'
import type { Row } from '@orden/bases'
import { blockIds, freeBlockId } from '@orden/markdown/links'
import { changed, type RowChange } from '../../rows/src/api'
import { insideSpace } from '../../platform/src/api'
import { replaceInNotes, workspace, writeUnasked } from '../../workspace/src/api'
import { type Said, undoToast } from '../../undo-toast/src/api'
import { duplicatedTask, withoutTask } from './task-block'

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
async function rewrite(notes: Iterable<[path: string, after: After]>, said?: Said): Promise<boolean> {
  const cause = newCause()
  if (!(await replaceInNotes(workspace, madeBy(notes), { cause }))) return false
  const made = workspace.undone.stepOf(cause.act)
  if (said && made) undoToast.tell(made, said, workspace.undone.stack)
  return true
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
async function rewriteTask(
  row: Row,
  after: (now: string, anchor: { line: number; hash: string }) => string | null,
  said?: Said,
): Promise<boolean> {
  const { anchor } = row
  if (!row.task || !anchor) return false
  return rewrite([[notePath(row), (now) => after(now, anchor)]], said)
}
export const deleteTask = (row: Row): Promise<boolean> => rewriteTask(row, withoutTask, 'deleted')
export const duplicateTask = (row: Row): Promise<boolean> => rewriteTask(row, duplicatedTask)
export async function linkToTask(row: Row): Promise<string | null> {
  const note = row.path.replace(/\.md$/i, '')
  if (row.task?.block) return `[[${note}#^${row.task.block}]]`
  let id = ''
  const named = await rewriteTask(row, (now) => {
    id = freeBlockId(new Set(blockIds(now).map((one) => one.id)))
    return changed(now, row, { task: { block: id } })
  })
  return named ? `[[${note}#^${id}]]` : null
}
