import { oneEdit } from '@orden/markdown/edits'
import type { MetaPatch } from '@orden/sync-core'
import { keptAway } from '../../away/src/api'
import type { Gives } from '../../crate/src/api'
import { links } from '../../link-index/src/api'
import { invoke, log, isMarkdownPath, quietly, readDisk, samePath, joinPath } from '../../platform/src/api'
import { type Change, changeOf } from '@orden/scan/search/replace'
import type { ItemMetaStore } from '../../space-kept/src/api'
import { type HoldsNotes, noteText } from './note-text'
import { carriedOut, owedIn } from './unasked'

export interface Notes extends HoldsNotes {
  readonly itemMeta: ItemMetaStore
}
const JOB = 'own-keys'
const moving = new Map<string, Promise<void>>()
const triedHere = new Set<string>()
export function moveOwnKeysSoon(root: string, workspace: Notes, signedIn: boolean): Promise<void> {
  const running = moving.get(root)
  if (running) return running
  const left = !triedHere.has(root) && owedIn(JOB, root).length > 0
  if (workspace.itemMeta.movedFromText(root) && !left) return Promise.resolve()
  const moved = moveOwnKeys(root, workspace, signedIn)
    .catch((error: unknown) => log('warn', `own keys stayed in the notes: ${String(error)}`))
    .finally(() => moving.delete(root))
  moving.set(root, moved)
  return moved
}
function mayMove(root: string, workspace: Notes, signedIn: boolean): boolean {
  return !signedIn || workspace.itemMeta.describes(root)
}
async function moveOwnKeys(root: string, workspace: Notes, signedIn: boolean): Promise<void> {
  await links.scanned()
  if (!samePath(links.rootOf(), root) || !mayMove(root, workspace, signedIn)) return
  const held = links.held()
  if (!held.length) return
  const done = workspace.itemMeta.movedFromText(root)
  const owed = new Set(owedIn(JOB, root))
  const unread: string[] = []
  const patches: Record<string, MetaPatch> = {}
  const changes: Change[] = []
  const { ownKeysTaken } = await import('@orden/scan/own-keys')
  const wearing = held.flatMap((note): [string, string][] => {
    if (!isMarkdownPath(note.path) || !(note.icon || note.iconColor || note.cover)) return []
    const path = joinPath(root, note.path)
    return done && !owed.has(path) ? [] : [[note.path, path]]
  })
  await keptAway.bringAhead(wearing.map(([, path]) => path))
  for (const [relative, path] of wearing) {
    const before = await noteText(workspace, path)
    const taken = before === null ? null : ownKeysTaken(before)
    if (before === null && done) unread.push(path)
    if (before === null || !taken) continue
    const had = workspace.itemMeta.of(path, root) ?? {}
    const fresh = Object.fromEntries(Object.entries(taken.meta).filter(([key]) => !(key in had)))
    if (Object.keys(fresh).length) patches[relative] = fresh
    const edit = oneEdit(before, taken.text)
    if (edit) changes.push(changeOf(path, before, [edit]))
  }
  if (!mayMove(root, workspace, signedIn) || workspace.itemMeta.movedFromText(root) !== done) return
  triedHere.add(root)
  await keepingTimes(
    changes.map((one) => one.path),
    () =>
      carriedOut(workspace, root, JOB, changes, unread, () => {
        if (done) return
        workspace.itemMeta.setMany(root, patches)
        workspace.itemMeta.markMoved(root)
      }),
  )
}
async function keepingTimes(paths: readonly string[], change: () => Promise<unknown>): Promise<void> {
  const stamps = new Map<string, NonNullable<Gives<'file_stamp'>>>()
  for (const path of paths) {
    const read = await readDisk('file_stamp', { path })
    if (read.kind === 'there') stamps.set(path, read.value)
  }
  try {
    await change()
  } finally {
    for (const [path, { modified, created }] of stamps)
      await invoke('set_file_times', { path, modified, ...(created ? { created } : {}) }).catch(quietly)
  }
}
