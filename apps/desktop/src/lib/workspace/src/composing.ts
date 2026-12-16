import { carving, merged, type Split } from '../../link-format/src/api'
import { links, type Retargeting } from '../../link-index/src/api'
import { bodyFor } from '@orden/markdown/note-name'
import {
  movedTo,
  folderOf,
  isMarkdownPath,
  nameOf,
  samePath,
  shownName,
  withinSpace,
  invoke,
  joinPath,
  readText,
} from '../../platform/src/api'
import { type Tab, UNTITLED, unixLines } from '../../documents/src/api'
import { writeNewNote } from '../../file-writes/src/api'
import type { FileAction, FileActions } from '../../file-undo/src/api'
import { putBack, writeAt, type WritesAt } from './write-at'

export interface Composes extends WritesAt {
  readonly activeSpace: { root: string } | null
  readonly active: Tab | null
  readonly undone: FileActions
  flush(): void
  fileGone(path: string, kind: 'file', back?: string): Promise<void>
  retarget(from: string, to: string, how?: Retargeting): Promise<number>
  open(path: string): Promise<void>
  freeNameOnDisk(dir: string, wanted: string): Promise<string>
  loadTree(): Promise<void>
  persist(): void
  rootHolding(path: string | null): string | null
  readonly protection: {
    copied(from: string, to: string, root: string | null, into: string | null): void
  }
}
function keptLike(ws: Composes, from: string, to: string): void {
  ws.protection.copied(from, to, ws.rootHolding(from), ws.rootHolding(to))
}
export function mergeable(root: string | null, path: string, writable: (path: string) => boolean): boolean {
  return root !== null && isMarkdownPath(path) && withinSpace(root, path) !== null && writable(path)
}
export function carvable(path: string, writable: (path: string) => boolean): boolean {
  return isMarkdownPath(path) && writable(path)
}
const movedBy = (step: FileAction, path: string): string =>
  step.kind === 'many'
    ? step.steps.reduce((at, one) => movedBy(one, at), path)
    : step.kind === 'move' || step.kind === 'rename'
      ? (movedTo(path, step.from, step.to) ?? path)
      : path
function halfMerged(steps: readonly FileAction[], from: string, into: string, later = (path: string) => path): boolean {
  return steps.some((step, at) => {
    const now = (path: string) => later(steps.slice(at + 1).reduce((was, one) => movedBy(one, was), path))
    if (step.kind === 'many') return halfMerged(step.steps, from, into, now)
    return (
      step.kind === 'replace' &&
      !!step.merging &&
      samePath(now(step.merging.from), from) &&
      samePath(now(step.merging.into), into)
    )
  })
}
export async function mergeInto(ws: Composes, from: string, into: string): Promise<void> {
  if (samePath(from, into)) return
  if (halfMerged(ws.undone.stack, from, into)) {
    throw new Error(`${from} is half merged into ${into}: undo puts it back`)
  }
  const root = ws.activeSpace?.root ?? null
  const { canWriteAt } = await import('../../sharing/src/api')
  if (!mergeable(root, from, canWriteAt) || !mergeable(root, into, canWriteAt)) return
  ws.flush()
  const words = (path: string) => ws.documentAt(path)?.text ?? readText(path)
  const [fromContent, intoContent] = await Promise.all([words(from), words(into)])
  if (fromContent === null || intoContent === null) return
  const joined = merged(intoContent, (await links.rebased(fromContent, from, into)) ?? fromContent)
  await invoke('snapshot_note', { path: into, content: intoContent }).catch(() => undefined)
  const wrote = await writeAt(ws, into, intoContent, joined)
  const relinks: { path: string; before: string; after: string }[] = []
  const stop = async (why: string) => {
    const step = putBack([{ path: into, ...wrote }, ...relinks])
    const { putWordsBack } = await import('./undoing')
    const back = await putWordsBack(ws, step).then(
      () => true,
      () => false,
    )
    if (back) throw new Error(`${from} is not merged: ${why}`)
    ws.undone.record({ ...step, merging: { from, into } })
    throw new Error(`${from} is half merged into ${into}: undo puts it back`)
  }
  if (wrote.kind !== 'written') await stop(`${into} was not written (${wrote.kind}) ${wrote.why}`)
  keptLike(ws, from, into)
  const relinked: string[] = []
  await ws.retarget(from, into, { touched: relinked, wrote: relinks })
  const intoAfter = ws.documentAt(into)?.text ?? (await invoke<string>('read_note', { path: into }).catch(() => joined))
  await invoke('snapshot_note', { path: from, content: fromContent }).catch(() => undefined)
  ws.flush()
  const left = ws.documentAt(from)?.text ?? (await readText(from))
  const said = [...relinks].reverse().find((one) => samePath(one.path, from))?.after ?? fromContent
  if (left === null || unixLines(left) !== unixLines(said)) await stop('it was written in meanwhile')
  await invoke('delete_note', { path: from })
  const back = crypto.randomUUID()
  await ws.fileGone(from, 'file', back)
  ws.undone.record({
    kind: 'merge',
    from,
    fromContent,
    into,
    intoContent: wrote.before,
    intoAfter,
    relinked,
    relinks,
    back,
  })
  await ws.loadTree()
  await ws.open(into)
}
const stemOf = (path: string): string | null => (isMarkdownPath(path) ? shownName(nameOf(path)) : null)
export async function splitAtCaret(ws: Composes, at: number): Promise<void> {
  const tab = ws.active
  if (!tab?.path) return
  ws.flush()
  const doc = tab.doc
  const path = tab.path
  const { splitAt } = await carving()
  await carve(ws, path, doc, (named) => splitAt(doc, at, UNTITLED, named, stemOf(path) ?? undefined), 'split')
}
export async function extractSelection(ws: Composes, from: number, to: number): Promise<void> {
  const tab = ws.active
  if (!tab?.path) return
  ws.flush()
  const doc = tab.doc
  const path = tab.path
  const { extracted } = await carving()
  await carve(ws, path, doc, (named) => extracted(doc, from, to, UNTITLED, named, stemOf(path) ?? undefined), 'extract')
}
async function carve(
  ws: Composes,
  path: string,
  before: string,
  cut: (named?: string) => Split | null,
  kind: 'split' | 'extract',
) {
  const { canWriteAt } = await import('../../sharing/src/api')
  if (!carvable(path, canWriteAt)) return
  const wanted = cut()
  if (!wanted) return
  const folder = folderOf(path)
  let file = await ws.freeNameOnDisk(folder, `${wanted.name}.md`)
  for (let other = 2; links.takesOver(joinPath(folder, file)) && other < 100; other++) {
    file = await ws.freeNameOnDisk(folder, `${wanted.name} ${other}.md`)
  }
  const stem = file.replace(/\.md$/, '')
  const named = cut(stem) ?? wanted
  const carved = { ...named, taken: bodyFor(stem, named.taken) }
  const created = await writeNewNote(joinPath(folder, file), carved.taken)
  keptLike(ws, path, created)
  await invoke('snapshot_note', { path, content: before }).catch(() => undefined)
  const wrote = await writeAt(ws, path, before, carved.kept)
  if (wrote.kind === 'refused' || wrote.kind === 'gone') {
    ws.undone.record({
      kind,
      from: path,
      fromContent: wrote.before,
      fromAfter: wrote.after,
      created,
      createdContent: carved.taken,
    })
    throw new Error(`${path} was not written: ${wrote.why}`)
  }
  const relinked: string[] = []
  const relinks: { path: string; before: string; after: string }[] = []
  await ws.retarget(path, created, { part: carved.taken, touched: relinked, wrote: relinks })
  const now = (one: string, was: string) =>
    [...relinks].reverse().find((each) => samePath(each.path, one))?.after ?? was
  ws.undone.record({
    kind,
    from: path,
    fromContent: wrote.before,
    fromAfter: ws.documentAt(path)?.text ?? now(path, wrote.after),
    created,
    createdContent: now(created, carved.taken),
    relinked,
    relinks,
  })
  await ws.loadTree()
  ws.persist()
}
