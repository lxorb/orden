import type { Change } from '@orden/scan/search/replace'
import { amend, isRecord, isString, stored, withinSpace } from '../../platform/src/api'
import { type HoldsNotes, writeUnasked } from './note-text'

const OWED = 'orden:rewrites-owed'
const listed = (said: unknown, job: string): string[] => {
  const paths = isRecord(said) ? said[job] : null
  return Array.isArray(paths) ? paths.filter(isString) : []
}
export const owedIn = (job: string, root: string): string[] =>
  listed(stored(OWED), job).filter((path) => withinSpace(root, path) !== null)
function owe(job: string, root: string, paths: readonly string[]) {
  if (!paths.length && !owedIn(job, root).length) return
  const next = (was: () => unknown) => {
    const said = was()
    const elsewhere = listed(said, job).filter((path) => withinSpace(root, path) === null)
    return { ...(isRecord(said) ? said : {}), [job]: [...elsewhere, ...paths] }
  }
  amend(OWED, next, { quiet: true })
}
export function beingWritten(ws: HoldsNotes, path: string): boolean {
  const open = ws.documentAt(path)
  return open !== null && (open.dirty || open.revision > 0 || open.shared !== null)
}
export async function carriedOut(
  ws: HoldsNotes,
  root: string,
  job: string,
  changes: readonly Change[],
  unread: readonly string[],
  begun: () => void,
): Promise<number> {
  const paths = [...unread, ...changes.map((change) => change.path)]
  owe(job, root, paths)
  begun()
  const ready = changes.filter((change) => !beingWritten(ws, change.path))
  const { written, left } = await writeUnasked(ws, ready, { throughLocks: true })
  const done = new Set(ready.map((change) => change.path).filter((path) => !left.includes(path)))
  owe(
    job,
    root,
    paths.filter((path) => !done.has(path)),
  )
  return written
}
