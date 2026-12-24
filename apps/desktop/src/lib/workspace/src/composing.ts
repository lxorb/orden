import { carving, type Split } from '../../link-format/src/api'
import { links, type Retargeting } from '../../link-index/src/api'
import { oneEdit } from '@orden/markdown/edits'
import { bodyFor } from '@orden/markdown/note-name'
import type { Edit } from '@orden/scan/search/replace'
import {
  asked,
  folderOf,
  inTurn,
  isMarkdownPath,
  isNumber,
  isRecord,
  isString,
  Kept,
  log,
  type Missing,
  nameOf,
  readEach,
  samePath,
  shownName,
  joinPath,
  keepVersion,
  look,
  readText,
  removeTaking,
  without,
  wordsHash,
} from '../../platform/src/api'
import { UNTITLED, unixLines } from '../../documents/src/api'
import { changeText, type HoldsOpen, turned, unwritten, writeNewNote } from '../../file-writes/src/api'
import type { FileActions, Rewrote } from '../../file-undo/src/api'
import { carvable, mergeable } from './note-text'

export interface Composes extends HoldsOpen {
  readonly activeSpace: { root: string } | null
  readonly undone: FileActions
  fileGone(path: string, kind: 'file', back?: string): Promise<void>
  retarget(from: string, to: string, how?: Retargeting): Promise<number>
  open(path: string): Promise<void>
  freeNameOnDisk(dir: string, wanted: string, spoken: (name: string) => boolean): Promise<string>
  loadTree(): Promise<void>
  rootHolding(path: string | null): string | null
  missing(path: string): Promise<Missing | null>
  readonly protection: {
    copied(from: string, to: string, root: string | null, into: string | null): void
  }
}
export interface Whole {
  readonly path: string
  readonly doc: string
}
function keptLike(ws: Composes, from: string, to: string): void {
  ws.protection.copied(from, to, ws.rootHolding(from), ws.rootHolding(to))
}
interface Half {
  from: string
  was: string
  to: string
  says: string
  made: boolean
  cut: Edit[] | null
}
const isEdit = (one: unknown): one is Edit =>
  isRecord(one) && isNumber(one.from) && isNumber(one.to) && isString(one.insert)
function halfIn(saved: unknown): Half | null {
  if (!isRecord(saved)) return null
  const { from, was, to, says, made } = saved
  if (!isString(from) || !isString(was) || !isString(to) || !isString(says)) return null
  return { from, was, to, says, made: made === true, cut: Array.isArray(saved.cut) ? saved.cut.filter(isEdit) : null }
}
const halves = new Kept('orden:composing', (saved) => readEach(saved, halfIn))
const noted = (half: Half) => halves.change((all) => ({ ...all, [half.from]: half }))
const over = (from: string) => halves.change((all) => without(all, from))
const oneAtATime = <T>(run: () => Promise<T>) => inTurn(() => 'orden:composing', run)
const asOne = (from: string, run: () => Promise<void>) => oneAtATime(() => run().finally(() => over(from)))
export async function finishHalves(ws: Composes): Promise<void> {
  if (!Object.keys(halves.now).length) return
  await oneAtATime(async () => {
    for (const half of Object.values(halves.now)) {
      const done = await finished(ws, half).catch((error: unknown) => {
        log('warn', `${half.from} is still in two places: ${String(error)}`)
        return false
      })
      if (done) over(half.from)
    }
  })
  await ws.loadTree()
}
async function finished(ws: Composes, half: Half): Promise<boolean> {
  const { from, was, to, says, made, cut } = half
  const [there, left] = [await look(to), await look(from)]
  if (there.kind === 'gone') return (await ws.missing(to)) !== null
  if (there.kind === 'unread' || left.kind === 'unread' || !carvable(from) || !carvable(to)) return false
  if (!made && wordsHash(there.text) !== says) return true
  noted({ ...half, made: true })
  keptLike(ws, from, to)
  const still = (text: string) => wordsHash(text) === was
  if (cut) {
    await changeText(ws, from, (now) => (still(now) ? cut : null))
    await ws.retarget(from, to, { part: there.text })
    return true
  }
  if (left.kind === 'text' && !still(ws.documentAt(from)?.text ?? left.text)) return true
  await ws.retarget(from, to)
  if (left.kind === 'text') await removeTaking(from, left)
  await ws.fileGone(from, 'file')
  return true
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
  const half = { from, was: wordsHash(fromContent), to: into, says: '', made: false, cut: null }
  const wrote = await changeText(
    ws,
    into,
    (now) => {
      const both = merged(now, coming)
      half.says = wordsHash(both)
      noted(half)
      return both
    },
    { keep: true },
  ).catch(unwritten)
  const relinks: Rewrote[] = []
  const stop = async (why: string) => {
    noted(half)
    const left = await putWordsBack(ws, undoOf([{ path: into, ...wrote }, ...relinks]))
    if (!left) throw new Error(`${from} is not merged: ${why}`)
    ws.undone.record(left)
    throw new Error(`${from} is half merged into ${into}: undo puts it back`)
  }
  if (wrote.kind !== 'written') await stop(`${into} was not written (${wrote.kind}) ${wrote.why}`)
  noted({ ...half, made: true })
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
    says: wordsHash(carved.taken),
    made: false,
    cut: edit ? [edit] : [],
  }
  noted(half)
  const created = await asked(() => writeNewNote(half.to, carved.taken))
  if (created === null) return
  noted({ ...half, to: created, made: true })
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
