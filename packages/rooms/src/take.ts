import * as Y from 'yjs'
import { buriedOf, planeOf } from './plane'

export const MINE = 'mine'
const WORDS: readonly string[] = ['text', 'label']
type Card = Y.Map<unknown>
type Named = Y.Snapshot['ds']
interface Words {
  all: string
  unseen: string
}
interface Lost {
  id: string
  fields: Map<string, unknown>
  words: Map<string, Words>
}
function wordsIn(text: Y.Text, stood: (item: Y.Item) => boolean, named: Named): Words {
  const words = { all: '', unseen: '' }
  for (let item = text._start; item; item = item.right) {
    if (!stood(item) || !(item.content instanceof Y.ContentString)) continue
    const { client, clock } = item.id
    for (let at = 0; at < item.content.str.length; at++) {
      const char = item.content.str.charAt(at)
      words.all += char
      if (!Y.isDeleted(named, Y.createID(client, clock + at))) words.unseen += char
    }
  }
  return words
}
function lostIn(id: string, card: Card, event: Y.YMapEvent<Card>, named: Named): Lost | null {
  const stood = (item: Y.Item) => !item.deleted || event.deletes(item)
  const lost: Lost = { id, fields: new Map(), words: new Map() }
  for (const [key, item] of card._map) {
    if (!stood(item)) continue
    const value: unknown = item.content.getContent().at(-1)
    const unseen = Y.isDeleted(named, item.id) ? '' : value
    if (value instanceof Y.Text) lost.words.set(key, wordsIn(value, stood, named))
    else if (WORDS.includes(key) && typeof value === 'string')
      lost.words.set(key, { all: value, unseen: String(unseen) })
    else lost.fields.set(key, value)
  }
  return [...lost.words.values()].some((words) => words.unseen.trim()) ? lost : null
}
function putBack(doc: Y.Doc, { id, fields, words }: Lost) {
  const plane = planeOf(doc)
  const there = plane.get(id)
  if (!there) {
    const card: Card = new Y.Map(fields)
    for (const [key, { all }] of words) card.set(key, key === 'text' ? new Y.Text(all) : all)
    plane.set(id, card)
    buriedOf(doc).delete(id)
    return
  }
  for (const [key, { all, unseen }] of words) {
    if (!unseen.trim()) continue
    const text = there.get(key)
    const now = text instanceof Y.Text ? text.toJSON() : ''
    if (!(text instanceof Y.Text) || all.includes(now)) there.set(key, key === 'text' ? new Y.Text(all) : all)
    else if (!now.includes(all)) text.insert(now.length, `\n${unseen.trim()}`)
  }
}
export function take(doc: Y.Doc, update: Uint8Array, origin: unknown) {
  const plane = planeOf(doc)
  const named = Y.decodeUpdate(update).ds
  const lost: Lost[] = []
  const heard = (event: Y.YMapEvent<Card>) => {
    for (const [id, change] of event.changes.keys) {
      const card: unknown = change.oldValue
      const one = card instanceof Y.Map ? lostIn(id, card, event, named) : null
      if (one) lost.push(one)
    }
  }
  plane.observe(heard)
  try {
    Y.applyUpdate(doc, update, origin)
  } finally {
    plane.unobserve(heard)
  }
  if (lost.length) doc.transact(() => lost.forEach((one) => putBack(doc, one)), MINE)
}
