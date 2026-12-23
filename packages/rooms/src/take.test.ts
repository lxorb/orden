import { type Canvas, type CanvasNode, emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-stamp'
import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { pushPlane, readPlane, seedPlane } from './plane'
import { rule, take } from './take'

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
  const decided = rule(room, update, at)
  if (decided) next.ends[at]?.down.push(decided)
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
interface Act {
  at: number
  by: number
  nodes: (now: Canvas) => Canvas['nodes']
}
function together(begun: Canvas, clients: readonly number[], away: number, acts: readonly Act[]): Canvas[] {
  const start = new Y.Doc()
  start.clientID = 1
  seedPlane(start, begun)
  const [room = start, ...ends] = clients.map((client) => opened(Y.encodeStateAsUpdate(start), client))
  const due = acts.map(({ at, by, nodes }) => ({ at, act: () => change(ends[by] ?? room, nodes) }))
  let now = 0
  const change = (doc: Y.Doc, nodes: Act['nodes']) => {
    const before = readPlane(doc)
    const kept = nodes(before)
    const edges = before.edges.filter((edge) => kept.some((one) => one.id === edge.fromNode))
    const after = stamped(before, { ...before, nodes: kept, edges }, 1000 + now)
    doc.transact(() => pushPlane(doc, before, after), 'here')
  }
  const tell = (end: Y.Doc, said: Uint8Array) => due.push({ at: now + away, act: () => take(end, said, 'room') })
  room.on('update', (said: Uint8Array, origin: unknown) => {
    for (const end of ends) if (end !== origin) tell(end, said)
  })
  for (const end of ends) {
    end.on('update', (said: Uint8Array, origin: unknown) => {
      if (origin === 'room') return
      const act = () => {
        const decided = rule(room, said, end)
        if (decided) tell(end, decided)
      }
      due.push({ at: now + away, act })
    })
  }
  while (due.length) {
    const next = due.reduce((first, one) => (one.at < first.at ? one : first))
    due.splice(due.indexOf(next), 1)
    now = next.at
    next.act()
  }
  return [room, ...ends].map((doc) => readPlane(doc))
}
test.each([
  [true, true],
  [true, false],
  [false, true],
  [false, false],
])('an arrow with a new label stays with both of its cards: written first %s, drawn before %s', (first, drawn) => {
  const other = { ...card('other'), id: 'b' }
  const arrow = (label: string) => ({ id: 'e', fromNode: 'a', toNode: 'b', label })
  const start = new Y.Doc()
  seedPlane(start, { ...emptyCanvas(), nodes: [card('base'), other], edges: drawn ? [arrow('was')] : [] })
  const [room, writer, deleter] = [2, 3, 4].map((client) => opened(Y.encodeStateAsUpdate(start), client))
  if (!room || !writer || !deleter) throw new Error('nobody is there')
  const said = (doc: Y.Doc, change: Partial<Canvas>) => {
    const [before, sv] = [readPlane(doc), Y.encodeStateVector(doc)]
    doc.transact(() => pushPlane(doc, before, stamped(before, { ...before, ...change }, 1000)), 'here')
    return Y.encodeStateAsUpdate(doc, sv)
  }
  const label = said(writer, { edges: [arrow('new')] })
  const gone = said(deleter, { nodes: [other], edges: [] })
  const shown = first ? room : writer
  if (first) take(room, label, 'writer')
  if (first) rule(room, gone, 'deleter')
  else take(writer, gone, 'room')
  expect(readPlane(shown).edges.map((edge) => edge.label)).toEqual(['new'])
  expect(readPlane(shown).nodes.map((node) => node.id)).toHaveLength(2)
})
test('what the room writes into a card after putting another back lands where it belongs', () => {
  const start = new Y.Doc()
  seedPlane(start, { ...emptyCanvas(), nodes: [card('base'), { ...card('alpha bravo charlie echo'), id: 'b' }] })
  const [room, writer, away] = [2, 3, 4].map((client) => opened(Y.encodeStateAsUpdate(start), client))
  if (!room || !writer || !away) throw new Error('nobody is there')
  const said = (doc: Y.Doc, first: TextNode[], text: string) => {
    const [before, sv] = [readPlane(doc), Y.encodeStateVector(doc)]
    const nodes = [...first, { ...card(text), id: 'b' }]
    doc.transact(() => pushPlane(doc, before, stamped(before, { ...before, nodes }, 1000)), 'here')
    return Y.encodeStateAsUpdate(doc, sv)
  }
  rule(room, said(writer, [card('base mine')], 'alpha bravo charlie echo'), 'writer')
  said(room, [card('base mine')], 'alpha bravo charlie new echo')
  rule(room, said(away, [], 'first words here alpha bravo charlie echo'), 'away')
  said(room, [card('base mine')], 'first words here alpha bravo charlie new later echo')
  const shown = readPlane(room).nodes.map((node) => (node.type === 'text' ? node.text : ''))
  expect(shown.sort()).toEqual(['base mine', 'first words here alpha bravo charlie new later echo'])
})
test.each([100, 300])(
  'what two people type letter by letter while a third deletes the card is there whole, or the card is gone: %i ms away',
  (away) => {
    const begun = { ...emptyCanvas(), nodes: [card('base')] }
    const typed = (by: number, words: string, write: (was: string, letter: string) => string): Act[] =>
      Array.from(words, (letter, nth) => ({
        at: 10 + by * 45 + nth * 110,
        by,
        nodes: (now) => (cardIn(now) ? [card(write(cardIn(now)?.text ?? '', letter))] : []),
      }))
    const acts = [
      ...typed(0, ' hell🎈i<o', (was, letter) => (letter === '<' ? was.slice(0, -1) : was + letter)),
      ...typed(1, 'oemor', (was, letter) => letter + was),
    ]
    const ends = new Set<string | undefined>()
    for (const clients of [
      [100, 20, 30, 40],
      [10, 40, 30, 20],
      [25, 30, 20, 27],
    ]) {
      for (let at = 5; at < 600; at += 23) {
        const shown = together(begun, clients, away, [...acts, { at, by: 2, nodes: () => [] }])
        expect(new Set(shown.map(writeCanvas)).size).toBe(1)
        ends.add(shown[0] && cardIn(shown[0])?.text)
      }
    }
    if (away > 100) expect([...ends]).toEqual(['romeobase hell🎈o'])
    else expect([...ends].filter((text) => text && text !== 'romeobase hell🎈o')).toEqual([])
  },
)
