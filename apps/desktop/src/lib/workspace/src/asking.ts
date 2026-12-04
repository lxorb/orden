import type { Confirming } from '../../modes/src/api'
import { folderOf, nameOf, rootedAt, rowName, samePath, shownName } from '../../platform/src/api'
import { mayLeaveShared } from '../../sharing/src/api'
import { filesIn, outermost } from '../../tree/src/api'
import { workspace } from './workspace.svelte'

export type Verb = 'Move' | 'Copy' | 'Duplicate' | 'Delete' | 'Archive' | 'Unarchive' | 'Restore'
export interface Row {
  name: string
  folder: boolean
  files: number
}
interface Places {
  from?: string | null
  to?: string
}
const KINDS: Record<Verb, Confirming> = {
  Move: 'confirmMove',
  Copy: 'confirmCopy',
  Duplicate: 'confirmCopy',
  Delete: 'confirmDelete',
  Archive: 'confirmArchive',
  Unarchive: 'confirmArchive',
  Restore: 'confirmRestore',
}
export const rowOf = (path: string, folder = false): Row => {
  const entry = workspace.entryAt(path)
  return {
    name: nameOf(path),
    folder: entry?.is_dir ?? folder,
    files: entry ? filesIn(entry) : folder ? 0 : 1,
  }
}
const rowsOf = (paths: readonly string[]): Row[] => outermost([...paths]).map((path) => rowOf(path))
function said(rows: readonly Row[]): string {
  const files = rows.reduce((sum, row) => sum + row.files, 0)
  const [only, ...more] = rows
  if (!rows.some((row) => row.folder)) return `${files} files`
  const what = only && !more.length ? rowName(only.name, true) : `${rows.length} items`
  return files > rows.length ? `${what} with ${files} files` : what
}
function placeOf(folder: string): string {
  return rootedAt(workspace.spaces, folder)?.name ?? (shownName(nameOf(folder)) || folder)
}
function sharedFolder(paths: readonly string[]): string | null {
  const [first, ...rest] = paths.map((path) => folderOf(path))
  return first !== undefined && rest.every((one) => samePath(one, first)) ? first : null
}
export async function mayChange(verb: Verb, rows: readonly Row[], places: Places = {}): Promise<boolean> {
  const { modes } = await import('../../modes/src/api')
  const kind = KINDS[verb]
  if (!modes[kind] || rows.reduce((sum, row) => sum + Math.max(1, row.files), 0) < 2) return true
  const { prompt } = await import('../../ui-kit/src/api')
  const from = places.from ? ` from ${placeOf(places.from)}` : ''
  const to = places.to === undefined ? '' : ` to ${placeOf(places.to)}`
  const answer = await prompt.confirmTicking({
    title: `${verb} ${said(rows)}${from}${to}?`,
    confirmLabel: verb,
    danger: verb === 'Delete',
    lands: true,
    tick: "Don't ask again",
  })
  if (answer?.ticked) modes.setConfirm(kind, false)
  return answer !== null
}
export function mayChangePaths(verb: Verb, paths: readonly string[], to?: string): Promise<boolean> {
  return mayChange(verb, rowsOf(paths), {
    ...(verb === 'Move' ? { from: sharedFolder(paths) } : {}),
    ...(to === undefined ? {} : { to }),
  })
}
export async function mayMove(paths: readonly string[], into: string): Promise<boolean | null> {
  const { canWriteAt } = await import('../../sharing/src/api')
  if (![into, ...paths].every((path) => canWriteAt(path))) return null
  return (await mayLeaveShared(paths, into)) ?? mayChangePaths('Move', paths, into)
}
