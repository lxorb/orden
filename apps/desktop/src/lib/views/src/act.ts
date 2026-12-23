import { gatherLast } from '../../file-undo/src/api'
import type { Row } from '@orden/bases'
import { blockIds, freeBlockId } from '@orden/markdown/links'
import { changed, type RowChange } from '../../rows/src/api'
import { insideSpace } from '../../platform/src/api'
import { replaceInNotes, workspace } from '../../workspace/src/api'
import { type Said, undoToast } from '../../undo-toast/src/api'
import { duplicatedTask, withoutTask } from './task-block'

type After = (now: string) => string | null
export function notePath(row: Row): string | null {
  const space = workspace.spaces.find((one) => one.name === row.space)
  return space ? insideSpace(space.root, row.path) : null
}
async function rewrite(notes: Iterable<[path: string, after: After]>, said?: Said): Promise<boolean> {
  const changes = [...notes].map(([path, after]) => ({
    path,
    make: (now: string) => {
      const next = after(now)
      return next === now ? null : next
    },
  }))
  if (!(await replaceInNotes(workspace, changes))) return false
  const last = workspace.undone.last
  if (said && last) undoToast.tell(last, said, workspace.undone.stack)
  return true
}
export async function asOneUndo(steps: readonly (() => Promise<unknown>)[]): Promise<void> {
  let made = 0
  for (const step of steps) {
    const top = workspace.undone.stack.at(-1)
    const said = await step()
    if (workspace.undone.stack.at(-1) !== top) made++
    if (said === false) break
  }
  if (made < 2) return
  for (; made > 1; made--) if (!(await gatherLast(workspace.undone))) return
}
export async function writeEach(
  pairs: readonly { row: Row; change: RowChange }[],
  changes?: (row: Row) => void,
): Promise<boolean> {
  const notes = new Map<string, After>()
  for (const { row, change } of pairs) {
    const path = notePath(row)
    if (path === null) continue
    const before = notes.get(path) ?? ((now) => now)
    notes.set(path, (now) => {
      const next = before(now)
      const made = next === null ? null : changed(next, row, change)
      if (made === null || made === next) return next
      changes?.(row)
      return made
    })
  }
  return rewrite(notes)
}
export const writeRow = (row: Row, change: RowChange): Promise<boolean> => writeEach([{ row, change }])
async function rewriteTask(
  row: Row,
  after: (now: string, anchor: { line: number; hash: string }) => string | null,
  said?: Said,
): Promise<boolean> {
  const { anchor } = row
  const path = notePath(row)
  if (!row.task || !anchor || path === null) return false
  return rewrite([[path, (now) => after(now, anchor)]], said)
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
