import { oneEdit } from '@orden/markdown/edits'
import * as Y from 'yjs'
import { oneMark } from './boxes'
import { diedIn, oneMatter } from './matter'
import { buriedOf, planeOf } from './plane'

export const MINE = 'mine'
const LABEL = 'label'
const ENDS: readonly string[] = ['fromNode', 'toNode']
type Card = Y.Map<unknown>
type Deleted = Y.Snapshot['ds']
interface Letter {
  said: string
  known: boolean
}
interface Field {
  now: unknown
  known: boolean
  letters?: Letter[]
}
interface Ended {
  id: string
  fields: Map<string, Field>
  written: boolean
}
const begun = new WeakMap<Card, Y.ID>()
function begin(doc: Y.Doc, card: Card | undefined) {
  const client = card?._item?.id.client
  if (card && client !== undefined) begun.set(card, Y.createID(client, Y.getState(doc.store, client)))
}
const cardIn = (item: Y.Item | undefined): Card | undefined => {
  const card: unknown = item?.content.getContent().at(-1)
  return card instanceof Y.Map ? card : undefined
}
const joined = (letters: readonly Letter[]) => letters.map((one) => one.said).join('')
function endedAs(id: string, card: Card, gone: Deleted, named: Deleted): Ended {
  const from = begun.get(card)
  const knows = (one: Y.ID) => Y.isDeleted(named, one) || (from?.client === one.client && one.clock < from.clock)
  const stood = (item: Y.Item) => !item.deleted || Y.isDeleted(gone, item.id)
  const lettersOf = (text: Y.Text): Letter[] => {
    const letters: Letter[] = []
    for (let item = text._start; item; item = item.right) {
      const said = stood(item) && item.content instanceof Y.ContentString ? item.content.str : ''
      for (let at = 0; at < item.length; at++) {
        const known = knows(Y.createID(item.id.client, item.id.clock + at))
        if (said || known) letters.push({ said: said.charAt(at), known })
      }
    }
    return letters
  }
  const fields = new Map<string, Field>()
  let written = false
  for (const [key, item] of card._map) {
    if (!stood(item)) continue
    const now: unknown = item.content.getContent().at(-1)
    const known = knows(item.id)
    if (now instanceof Y.Text) {
      const letters = lettersOf(now)
      fields.set(key, { now: joined(letters), known, letters })
      written ||= letters.some((one) => !one.known && one.said.trim())
    } else {
      fields.set(key, { now, known })
      written ||= key === LABEL && !known && !!now
    }
  }
  return { id, fields, written }
}
function endedBy(doc: Y.Doc, update: Uint8Array, turn: Y.Transaction): Ended[] {
  const plane = planeOf(doc)
  const before = new Map(plane._map)
  Y.applyUpdate(doc, update)
  const touched = [...turn.changed].find(([type]) => Object.is(type, plane))
  const changed = [...(touched?.[1] ?? [])].filter((id) => id !== null)
  if (!changed.length) return []
  const [gone, named] = [Y.mergeDeleteSets([turn.deleteSet]), Y.decodeUpdate(update).ds]
  const cards = changed.flatMap((id) => {
    const item = before.get(id)
    const card = item && Y.isDeleted(gone, item.id) ? cardIn(item) : undefined
    if (plane._map.get(id) !== item) begin(doc, plane.get(id))
    return card ? [endedAs(id, card, gone, named)] : []
  })
  if (!cards.length) return []
  const there = new Set<unknown>([...plane.keys(), ...cards.map((one) => one.id)])
  const labelled = [...plane.values()].filter((one) => one.get(LABEL)).map((one) => ENDS.map((key) => one.get(key)))
  const written = cards.filter((one) => one.written).map(({ fields }) => ENDS.map((key) => fields.get(key)?.now))
  const ends = new Set([...labelled, ...written].filter((arrow) => arrow.every((end) => there.has(end))).flat())
  return cards.filter((one) => plane.has(one.id) || one.written || ends.has(one.id))
}
function stand(doc: Y.Doc, ended: readonly Ended[]) {
  const plane = planeOf(doc)
  for (const { id, fields } of ended) {
    if (plane.has(id)) continue
    const card = new Y.Map<unknown>()
    for (const [key, { now, known, letters }] of fields) {
      if (known) card.set(key, letters ? new Y.Text(joined(letters.filter((one) => one.known))) : now)
    }
    plane.set(id, card)
    buriedOf(doc).delete(id)
    begin(doc, card)
  }
}
function write(text: Y.Text, now: string, letters: readonly Letter[]) {
  const there = text.toJSON()
  const known = letters.filter((one) => one.known)
  const dead = there.length === known.length && known.every((one, at) => !one.said || one.said === there.charAt(at))
  if (!dead && there !== joined(known)) {
    const change = oneEdit(there, now)
    if (change) text.insert(change.from, change.insert)
    return
  }
  let at = 0
  for (const one of letters) {
    if (!one.known) text.insert(at, one.said)
    else if (!one.said && dead) text.delete(at, 1)
    at += one.said.length
  }
}
function fill(doc: Y.Doc, ended: readonly Ended[]) {
  for (const { id, fields } of ended) {
    const card = planeOf(doc).get(id)
    for (const [key, { now, known, letters }] of fields) {
      const there = card?.get(key)
      if (there instanceof Y.Text && letters) write(there, String(now), letters)
      else if (!known && there !== now) card?.set(key, letters ? new Y.Text(String(now)) : now)
    }
  }
}
export function take(doc: Y.Doc, update: Uint8Array, origin: unknown): null {
  const ended = doc.transact((turn) => endedBy(doc, update, turn), origin)
  if (!ended.length) return null
  doc.transact(() => stand(doc, ended), MINE)
  doc.transact(() => fill(doc, ended), MINE)
  return null
}
export function rule(doc: Y.Doc, update: Uint8Array, origin: unknown, knew?: Uint8Array): Uint8Array | null {
  let said: Uint8Array | null = null
  const saying = (one: Uint8Array) => {
    said = one
  }
  diedIn(doc)
  const heard = { gone: Y.decodeUpdate(update).ds, knew: knew ? Y.decodeStateVector(knew) : null }
  doc.on('update', saying)
  try {
    const decided = doc.transact((turn) => {
      const ended = endedBy(doc, update, turn)
      stand(doc, ended)
      fill(doc, ended)
      const settled = [oneMark(turn), oneMatter(turn, heard)]
      return settled.includes(true) || ended.length > 0
    }, origin)
    return decided ? said : null
  } finally {
    doc.off('update', saying)
  }
}
