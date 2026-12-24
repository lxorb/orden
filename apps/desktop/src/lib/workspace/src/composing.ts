import { carving, type Split } from '../../link-format/src/api'
import { links } from '../../link-index/src/api'
import { oneEdit } from '@orden/markdown/edits'
import { bodyFor } from '@orden/markdown/note-name'
import {
  asked,
  folderOf,
  isMarkdownPath,
  nameOf,
  samePath,
  shownName,
  joinPath,
  keepVersion,
  look,
  readText,
  type Recorded,
  recorded,
  removeTaking,
  wordsHash,
} from '../../platform/src/api'
import { UNTITLED, unixLines } from '../../documents/src/api'
import { changeText, turned, unwritten, writeNewNote } from '../../file-writes/src/api'
import type { FileActions, Rewrote } from '../../file-undo/src/api'
import { asOne, type Finishes, keptLike, noted, saidBesideLinks } from './halves'
import { carvable, mergeable } from './note-text'
export { finishHalves } from './halves'

export interface Composes extends Finishes {
  readonly activeSpace: { root: string } | null
  readonly undone: FileActions
  open(path: string): Promise<void>
  freeNameOnDisk(dir: string, wanted: string, spoken: (name: string) => boolean): Promise<string>
}
export interface Whole {
  readonly path: string
  readonly doc: string
}
export const mergeInto = (ws: Composes, from: string, into: string): Promise<void> =>
  asOne(from, () => merging(ws, from, into))
async function merging(ws: Composes, from: string, into: string): Promise<void> {
  if (samePath(from, into)) return
  const root = ws.activeSpace?.root ?? null
  if (!mergeable(root, from) || !mergeable(root, into)) return
  const words = (path: string) => ws.documentAt(path)?.text ?? readText(path)
  const [fromContent, intoContent] = await Promise.all([words(from), words(into)])
  if (fromContent === null || intoContent === null) return
  await keepVersion(from, fromContent)
  const coming = (await links.rebased(fromContent, from, into)) ?? fromContent
  const [{ merged }, { putWordsBack, undoOf }] = await Promise.all([carving(), import('./undoing')])
  const half = { from, was: wordsHash(fromContent), to: into, says: '', cut: null, links: null }
  noted({ ...half, says: saidBesideLinks(merged(intoContent, coming)) })
  const intoNote = (_told: Recorded) =>
    changeText(
      ws,
      into,
      (now) => {
        const both = merged(now, coming)
        half.says = saidBesideLinks(both)
        noted(half)
        return both
      },
      { keep: true },
    ).catch(unwritten)
  const wrote = await intoNote(await recorded())
  const relinks: Rewrote[] = []
  const stop = async (why: string) => {
    const step = undoOf([{ path: into, ...wrote }, ...relinks])
    step.notes.reverse()
    const left = await putWordsBack(ws, step)
    if (!left) throw new Error(`${from} is not merged: ${why}`)
    ws.undone.record(left)
    throw new Error(`${from} is half merged into ${into}: undo puts it back`)
  }
  if (wrote.kind !== 'written') await stop(`${into} was not written (${wrote.kind}) ${wrote.why}`)
  keptLike(ws, from, into)
  const relinked: string[] = []
  await ws.retarget(from, into, { touched: relinked, wrote: relinks })
  const intoAfter = (await words(into)) ?? wrote.after
  const seen = ws.documentAt(from) ? undefined : await look(from)
  const left = ws.documentAt(from)?.text ?? (seen?.kind === 'text' ? seen.text : null)
  if (left === null || unixLines(left) !== unixLines(fromContent)) await stop('it was written in meanwhile')
  await removeTaking(from, seen).catch((error: unknown) => stop(String(error)))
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
export async function splitAtCaret(ws: Composes, { path, doc }: Whole, at: number): Promise<void> {
  const { splitAt } = await carving()
  await carve(ws, path, doc, (named) => splitAt(doc, at, UNTITLED, named, stemOf(path) ?? undefined), 'split')
}
export async function extractSelection(ws: Composes, { path, doc }: Whole, from: number, to: number): Promise<void> {
  const { extracted } = await carving()
  await carve(ws, path, doc, (named) => extracted(doc, from, to, UNTITLED, named, stemOf(path) ?? undefined), 'extract')
}
type Cut = (named?: string) => Split | null
const carve = (ws: Composes, path: string, before: string, cut: Cut, kind: 'split' | 'extract') =>
  asOne(path, () => carvingFrom(ws, path, before, cut, kind))
async function carvingFrom(ws: Composes, path: string, before: string, cut: Cut, kind: 'split' | 'extract') {
  if (!carvable(path)) return
  const wanted = cut()
  if (!wanted) return
  const folder = folderOf(path)
  const file = await ws.freeNameOnDisk(folder, `${wanted.name}.md`, (name) => links.takesOver(joinPath(folder, name)))
  const stem = file.replace(/\.md$/, '')
  const named = cut(stem) ?? wanted
  const carved = { ...named, taken: bodyFor(stem, named.taken) }
  await keepVersion(path, before)
  const edit = oneEdit(unixLines(before), unixLines(carved.kept))
  const half = {
    from: path,
    was: wordsHash(before),
    to: joinPath(folder, file),
    says: saidBesideLinks(carved.taken),
    cut: edit ? [edit] : [],
    links: null,
  }
  noted(half)
  const newNote = (_told: Recorded) => asked(() => writeNewNote(half.to, carved.taken))
  const created = await newNote(await recorded())
  if (created === null) return
  noted({ ...half, to: created })
  keptLike(ws, path, created)
  const relinks: Rewrote[] = []
  const wrote = await changeText(ws, path, turned(before, carved.kept)).catch(unwritten)
  if (wrote.kind !== 'written' && wrote.kind !== 'deferred') {
    ws.undone.record({
      kind,
      from: path,
      fromContent: wrote.before,
      fromAfter: wrote.after,
      created,
      createdContent: carved.taken,
      relinks,
    })
    throw new Error(`${path} was not written: ${wrote.why}`)
  }
  await ws.retarget(path, created, { part: carved.taken, wrote: relinks })
  const now = (one: string, was: string) =>
    [...relinks].reverse().find((each) => samePath(each.path, one))?.after ?? was
  ws.undone.record({
    kind,
    from: path,
    fromContent: wrote.before,
    fromAfter: ws.documentAt(path)?.text ?? now(path, wrote.after),
    created,
    createdContent: now(created, carved.taken),
    relinks,
  })
  await ws.loadTree()
}
