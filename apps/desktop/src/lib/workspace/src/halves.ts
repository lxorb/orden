import { oneEdit } from '@orden/markdown/edits'
import type { Edit } from '@orden/scan/search/replace'
import {
  inTurn,
  isNumber,
  isRecord,
  isString,
  Kept,
  log,
  look,
  type Missing,
  readEach,
  removeTaking,
  without,
  wordsHash,
} from '../../platform/src/api'
import { unixLines } from '../../documents/src/api'
import { changeText, type HoldsOpen } from '../../file-writes/src/api'
import type { Rewrote } from '../../file-undo/src/api'
import type { Retargeting } from '../../link-index/src/api'
import { carvable } from './note-text'

export interface Finishes extends HoldsOpen {
  fileGone(path: string, kind: 'file', back?: string): Promise<void>
  retarget(from: string, to: string, how?: Retargeting): Promise<number>
  loadTree(): Promise<void>
  rootHolding(path: string | null): string | null
  missing(path: string): Promise<Missing | null>
  readonly protection: {
    copied(from: string, to: string, root: string | null, into: string | null): void
  }
}
export function keptLike(ws: Finishes, from: string, to: string): void {
  ws.protection.copied(from, to, ws.rootHolding(from), ws.rootHolding(to))
}
interface Turn {
  path: string
  was: string
  edits: Edit[]
}
interface Half {
  from: string
  was: string
  to: string
  says: string
  cut: Edit[] | null
  links: Turn[] | null
}
const isEdit = (one: unknown): one is Edit =>
  isRecord(one) && isNumber(one.from) && isNumber(one.to) && isString(one.insert)
const isTurn = (one: unknown): one is Turn =>
  isRecord(one) && isString(one.path) && isString(one.was) && Array.isArray(one.edits) && one.edits.every(isEdit)
function halfIn(saved: unknown): Half | null {
  if (!isRecord(saved)) return null
  const { from, was, to, says, cut, links } = saved
  if (!isString(from) || !isString(was) || !isString(to) || !isString(says)) return null
  return {
    from,
    was,
    to,
    says,
    cut: Array.isArray(cut) ? cut.filter(isEdit) : null,
    links: Array.isArray(links) ? links.filter(isTurn) : null,
  }
}
const LINK = /\[\[[^\]\n]*\]\]|\]\([^)\n]*\)/g
export const saidBesideLinks = (text: string) => wordsHash(text.replace(LINK, '[]'))
export function turnBack({ path, before, after }: Rewrote): Turn {
  const edit = oneEdit(unixLines(after), unixLines(before))
  return { path, was: wordsHash(after), edits: edit ? [edit] : [] }
}
const halves = new Kept('orden:composing', (saved) => readEach(saved, halfIn))
export const noted = (half: Half) => halves.change((all) => ({ ...all, [half.from]: half }))
const over = (from: string) => halves.change((all) => without(all, from))
const inItsTurn = <T>(from: string, run: () => Promise<T>) => inTurn(() => `orden:composing:${from}`, run)
export const asOne = <T>(from: string, run: () => Promise<T>) => inItsTurn(from, () => run().finally(() => over(from)))
export async function finishHalves(ws: Finishes): Promise<void> {
  const left = Object.keys(halves.now)
  const finish = (from: string) =>
    inItsTurn(from, async () => {
      const half = halves.now[from]
      if (half && (await finished(ws, half))) over(from)
    }).catch((error: unknown) => log('warn', `${from} is still in two places: ${String(error)}`))
  await Promise.all(left.map(finish))
  if (left.length) await ws.loadTree()
}
async function finished(ws: Finishes, { from, was, to, says, cut, links }: Half): Promise<boolean> {
  const [there, left] = [await look(to), await look(from)]
  if (there.kind === 'gone') return (await ws.missing(to)) !== null
  if (there.kind === 'unread' || left.kind === 'unread' || !carvable(from) || !carvable(to)) return false
  if (saidBesideLinks(there.text) !== says) return true
  if (!links) keptLike(ws, from, to)
  const still = (text: string) => wordsHash(text) === was
  if (!cut && left.kind === 'text' && !still(ws.documentAt(from)?.text ?? left.text)) return true
  const cuts: Turn[] = cut ? [{ path: from, was, edits: cut }] : []
  for (const one of [...cuts, ...(links ?? [])])
    await changeText(ws, one.path, (now) => (wordsHash(now) === one.was ? one.edits : null))
  if (!links) await ws.retarget(from, to, cut ? { part: there.text } : {})
  if (cut) return true
  if (left.kind === 'text') await removeTaking(from, left)
  await ws.fileGone(from, 'file')
  return true
}
