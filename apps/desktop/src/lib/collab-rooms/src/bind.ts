import type { ChangeSet, SharedDoc, Text } from '@orden/editor'
import type { Replacement } from '@orden/rooms/fold'
import { textops } from '@orden/rooms/textops'
import * as Y from 'yjs'
import { HERE } from './door'

interface Op {
  retain?: number
  insert?: unknown
  delete?: number
}
export function replacements(delta: readonly Op[]): Replacement[] {
  const edits: Replacement[] = []
  let at = 0
  for (const op of delta) {
    if (typeof op.retain === 'number') {
      at += op.retain
      continue
    }
    const beside = edits.at(-1)?.to === at ? edits.at(-1) : undefined
    if (typeof op.delete === 'number') {
      if (beside) beside.to = at + op.delete
      else edits.push({ from: at, to: at + op.delete, insert: '' })
      at += op.delete
      continue
    }
    if (typeof op.insert !== 'string') continue
    if (beside) beside.insert += op.insert
    else edits.push({ from: at, to: at, insert: op.insert })
  }
  return edits
}
function put(text: Y.Text, { from, to, insert }: Replacement) {
  if (to > from) text.delete(from, to - from)
  if (insert) text.insert(from, insert)
}
export function replace(text: Y.Text, change: Replacement) {
  const { from, to, insert } = change
  if (to === from || !insert) {
    put(text, change)
    return
  }
  const held = text.toJSON()
  textops(text, held, held.slice(0, from) + insert + held.slice(to), HERE, 'semantic')
}
function unit(words: Text, at: number): number {
  return at < 0 || at >= words.length ? 0 : words.sliceString(at, at + 1).charCodeAt(0)
}
function apply(text: Y.Text, changes: ChangeSet, words: Text) {
  const edits: Replacement[] = []
  changes.iterChanges((fromA, toA, fromB, toB) => {
    const before = unit(words, fromB - 1)
    const after = unit(words, toB)
    const front = before >= 0xd800 && before <= 0xdbff ? 1 : 0
    const back = after >= 0xdc00 && after <= 0xdfff ? 1 : 0
    const from = fromB - front
    edits.push({ from, to: from + toA - fromA + front + back, insert: words.sliceString(from, toB + back) })
  })
  const write = edits.length === 1 ? replace : put
  for (const edit of edits) write(text, edit)
}
export function bind(note: SharedDoc, text: Y.Text): () => void {
  const doc = text.doc
  if (!doc) throw new Error('a shared text with no document behind it')
  note.onLocal = (changes: ChangeSet) => doc.transact(() => apply(text, changes, note.roomWords), HERE)
  const heard = (event: Y.YTextEvent, transaction: Y.Transaction) => {
    if (transaction.origin === HERE) return
    const edits = replacements(event.delta as readonly Op[])
    if (edits.length) note.arrived(edits)
  }
  text.observe(heard)
  return () => {
    text.unobserve(heard)
    note.onLocal = null
  }
}
