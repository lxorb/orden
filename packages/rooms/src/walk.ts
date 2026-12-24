import * as Y from 'yjs'
import { type Fields, ON, PLACED, remember, remembered, saidIn } from './on-page'
import { deletedHere, planeOf, takenOf } from './plane'

const EVERY = ['kind', 'at', 'z']
const NEEDS: Readonly<Record<string, readonly string[]>> = {
  node: [...EVERY, 'type', 'x', 'y', 'width', 'height', 'file', 'url', 'shape', 'paper', 'pattern'],
  ink: [...EVERY, 'points', 'tool', 'color', 'size'],
  edge: [...EVERY, 'fromNode', 'toNode'],
}
function endedAs(record: Y.Map<unknown>, turn: Y.Transaction): Fields {
  const ended = [...record._map].filter(([, item]) => Y.isDeleted(turn.deleteSet, item.id))
  return Object.fromEntries(ended.map(([key, item]) => [key, item.content.getContent().at(-1) as unknown]))
}
function missing(record: Y.Map<unknown>, was: Fields): [string, unknown][] {
  const needs = NEEDS[String(record.get('kind') ?? was.kind)] ?? []
  const lost = needs.filter((key) => key in was && !record.has(key))
  const place = lost.some((key) => PLACED.includes(key)) ? PLACED.filter((key) => key in was) : []
  return [...new Set([...lost, ...place])].map((key) => [key, was[key]])
}
export function walked(doc: Y.Doc, history: Y.UndoManager, way: 'undo' | 'redo', by: unknown): boolean {
  const plane = planeOf(doc)
  const deleted = deletedHere(doc)
  const were = new Map<string, Fields>()
  const heard = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => {
    for (const { target, changes, path, transaction } of events) {
      const olds = [...changes.keys].flatMap(([key, { action, oldValue }]): [string, unknown][] =>
        action === 'add' ? [] : [[key, oldValue]],
      )
      if (target instanceof Y.Map && target.parent === plane) {
        const [id, was] = [String(path[0]), Object.fromEntries(olds)]
        were.set(id, was)
        remember(doc, id, saidIn({ ...target.toJSON(), ...was }))
      }
      if (target !== plane) continue
      for (const [id, record] of olds) {
        if (!(record instanceof Y.Map)) continue
        const ended = endedAs(record, transaction)
        deleted.set(id, ended)
        remember(doc, id, saidIn(ended))
      }
      for (const id of changes.keys.keys()) were.set(id, deleted.get(id) ?? {})
    }
  }
  plane.observeDeep(heard)
  const done = history[way]() !== null
  plane.unobserveDeep(heard)
  doc.transact(() => {
    for (const [id, was] of were) {
      const record = plane.get(id)
      if (!record) {
        if (was.type === 'page') takenOf(doc).set(id, was)
        continue
      }
      for (const [key, value] of missing(record, was)) record.set(key, value)
      const on = PLACED.some((key) => key in was) && remembered(doc, id, record)
      if (on) record.set(ON, on)
    }
  }, by)
  return done
}
