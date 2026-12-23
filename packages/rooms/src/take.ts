import * as Y from 'yjs'
import { buriedOf, planeOf } from './plane'

export const MINE = 'mine'
const LABEL = 'label'
const MOST_COMPARED = 1_000_000
type Card = Y.Map<unknown>
type Named = Y.Snapshot['ds']
interface Word {
  text: string
  unseen: boolean
}
interface Lost {
  id: string
  fields: Map<string, unknown>
  words: Map<string, Word[]>
}
const split = (text: string): string[] => text.match(/\s*\S+|\s+$/g) ?? []
function wordsIn(text: Y.Text, stood: (item: Y.Item) => boolean, named: Named): Word[] {
  let all = ''
  const unseen: boolean[] = []
  for (let item = text._start; item; item = item.right) {
    if (!stood(item) || !(item.content instanceof Y.ContentString)) continue
    const { client, clock } = item.id
    for (const [at, char] of item.content.str.split('').entries()) {
      all += char
      unseen.push(!!char.trim() && !Y.isDeleted(named, Y.createID(client, clock + at)))
    }
  }
  let at = 0
  return split(all).map((word) => ({ text: word, unseen: unseen.slice(at, (at += word.length)).includes(true) }))
}
function lostIn(id: string, card: Card, event: Y.YMapEvent<Card>, named: Named): Lost | null {
  const stood = (item: Y.Item) => !item.deleted || event.deletes(item)
  const lost: Lost = { id, fields: new Map(), words: new Map() }
  for (const [key, item] of card._map) {
    if (!stood(item)) continue
    const value: unknown = item.content.getContent().at(-1)
    if (value instanceof Y.Text) lost.words.set(key, wordsIn(value, stood, named))
    else lost.fields.set(key, value)
    if (key !== LABEL || typeof value !== 'string' || !value) continue
    lost.words.set(key, [{ text: value, unseen: !Y.isDeleted(named, item.id) }])
  }
  return [...lost.words.values()].flat().some((word) => word.unseen) ? lost : null
}
function added(text: Y.Text, words: readonly Word[]) {
  const there = split(text.toJSON())
  if (there.length * words.length > MOST_COMPARED) {
    const unseen = words.filter((word) => word.unseen).map((word) => word.text)
    text.insert(text.length, `\n${unseen.join('').trim()}`)
    return
  }
  const same = (at: number, one: number) => there[at]?.trim() === words[one]?.text.trim()
  const width = words.length + 1
  const most = new Uint32Array((there.length + 1) * width)
  const shared = (at: number, one: number) => most[at * width + one] ?? 0
  for (let at = there.length - 1; at >= 0; at--) {
    for (let one = words.length - 1; one >= 0; one--) {
      most[at * width + one] = same(at, one)
        ? shared(at + 1, one + 1) + 1
        : Math.max(shared(at + 1, one), shared(at, one + 1))
    }
  }
  let at = 0
  let place = 0
  for (const [one, word] of words.entries()) {
    while (at < there.length && !same(at, one) && shared(at + 1, one) > shared(at, one + 1))
      place += there[at++]?.length ?? 0
    if (at < there.length && same(at, one)) {
      place += there[at++]?.length ?? 0
    } else if (word.unseen) {
      const put = `${place && !/^\s/.test(word.text) ? ' ' : ''}${word.text}${!place && /^\S/.test(there[0] ?? '') ? ' ' : ''}`
      text.insert(place, put)
      place += put.length
    }
  }
}
function putBack(doc: Y.Doc, { id, fields, words }: Lost) {
  const card = planeOf(doc).get(id) ?? planeOf(doc).set(id, new Y.Map(fields))
  buriedOf(doc).delete(id)
  for (const [key, said] of words) {
    const text = card.get(key)
    if (text instanceof Y.Text) added(text, said)
    else if (key !== LABEL) card.set(key, new Y.Text(said.map((word) => word.text).join('')))
    else if (said[0]?.unseen) card.set(key, said[0].text)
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
