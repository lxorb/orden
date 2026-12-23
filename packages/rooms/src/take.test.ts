import { type Canvas, type CanvasNode, emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-merge'
import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { pushPlane, readPlane, seedPlane } from './plane'
import { take } from './take'

const EDITS = ['write', 'delete', 'put back', 'move'] as const
type Edit = (typeof EDITS)[number]
type TextNode = Extract<CanvasNode, { type: 'text' }>
interface End {
  doc: Uint8Array
  up: Uint8Array[]
  down: Uint8Array[]
  left: number
}
interface World {
  room: Uint8Array
  ends: End[]
  owed: string[]
  written: string[]
  path: string
}
const card = (text: string): TextNode => ({ id: 'a', type: 'text', x: 0, y: 0, width: 100, height: 100, text })
const cardIn = (canvas: Canvas) => canvas.nodes.find((one): one is TextNode => one.type === 'text')
function opened(state: Uint8Array, client: number): Y.Doc {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, state)
  doc.clientID = client
  return doc
}
function copied(world: World, step: string): World {
  const ends = world.ends.map((end) => ({ ...end, up: [...end.up], down: [...end.down] }))
  return { ...world, ends, path: `${world.path}, ${step}` }
}
function sent(world: World, at: number): World | null {
  const next = copied(world, `the room hears ${at}`)
  const update = next.ends[at]?.up.shift()
  if (!update) return null
  const room = opened(world.room, 2)
  room.on('update', (said: Uint8Array, origin: unknown) => {
    for (const [other, end] of next.ends.entries()) if (other !== origin) end.down.push(said)
  })
  take(room, update, at)
  return { ...next, room: Y.encodeStateAsUpdate(room) }
}
function at(world: World, index: number, step: string, act: (doc: Y.Doc, next: World, end: End) => boolean) {
  const next = copied(world, `${index} ${step}`)
  const end = next.ends[index]
  if (!end) return null
  const doc = opened(end.doc, 10 + index)
  doc.on('update', (said: Uint8Array, origin: unknown) => {
    if (origin !== 'room') end.up.push(said)
  })
  if (!act(doc, next, end)) return null
  end.doc = Y.encodeStateAsUpdate(doc)
  return next
}
const heard = (world: World, index: number) =>
  at(world, index, 'hears', (doc, _, end) => {
    const update = end.down.shift()
    if (update) take(doc, update, 'room')
    return !!update
  })
const edited = (world: World, index: number, edit: Edit) =>
  at(world, index, edit, (doc, next, end) => {
    const before = readPlane(doc)
    const now = cardIn(before)
    if (!end.left || !!now === (edit === 'put back')) return false
    const word = `word${index}${end.left}`
    const after = {
      write: [{ ...card(`${now?.text} ${word}`), x: now?.x ?? 0 }],
      delete: [],
      'put back': [card('base')],
    }
    const nodes = edit === 'move' ? [{ ...card(now?.text ?? ''), x: 5 + index }] : after[edit]
    if (edit === 'write') {
      next.owed = [...world.owed, word]
      next.written = [...world.written, word]
    }
    if (edit === 'delete') next.owed = world.owed.filter((one) => !now?.text.includes(one))
    const canvas = stamped(before, { ...before, nodes }, 1000 + index * 10 + end.left)
    end.left -= 1
    doc.transact(() => pushPlane(doc, before, canvas), 'here')
    return true
  })
function wrong(world: World): string | null {
  const shown = readPlane(opened(world.room, 9))
  const text = cardIn(shown)?.text ?? ''
  const apart = world.ends.some((end) => writeCanvas(readPlane(opened(end.doc, 9))) !== writeCanvas(shown))
  if (apart) return `not the same everywhere: ${world.path}`
  if (world.owed.some((word) => !text.includes(word))) return `a word nobody deleted is gone: ${world.path}`
  if (world.written.some((word) => text.split(word).length > 2)) return `a word stands twice: ${world.path}`
  return null
}
const key = ({ path: _, ...world }: World) =>
  JSON.stringify(world, (_, value: unknown) => (value instanceof Uint8Array ? value.join() : value))
test('a card in which somebody wrote stays when another deletes it before hearing of the words, in every order', () => {
  const start = new Y.Doc()
  start.clientID = 1
  seedPlane(start, { ...emptyCanvas(), nodes: [card('base')] })
  const doc = Y.encodeStateAsUpdate(start)
  const ends = [2, 1].map((left): End => ({ doc, up: [], down: [], left }))
  const seen = new Set<string>()
  const broken: string[] = []
  let worlds: World[] = [{ room: doc, ends, owed: [], written: [], path: 'start' }]
  while (worlds.length) {
    const after: World[] = []
    for (const world of worlds) {
      const quiet = world.ends.every((end) => !end.up.length && !end.down.length)
      const said = quiet ? wrong(world) : null
      if (said) broken.push(said)
      for (const index of world.ends.keys()) {
        for (const next of [
          sent(world, index),
          heard(world, index),
          ...EDITS.map((edit) => edited(world, index, edit)),
        ]) {
          if (!next || seen.has(key(next))) continue
          seen.add(key(next))
          after.push(next)
        }
      }
    }
    worlds = after
  }
  expect(seen.size).toBeGreaterThan(1000)
  expect(broken.slice(0, 3)).toEqual([])
}, 60_000)
