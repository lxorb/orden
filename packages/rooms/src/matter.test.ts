import { oneEdit } from '@orden/markdown/edits'
import { frontMatterEntry } from '@orden/markdown/front-matter'
import { readProperties } from '@orden/markdown/properties'
import { writeList, writeProperty } from '@orden/markdown/property-edits'
import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { rule } from './take'
import { TEXT } from './wire'

type Act = (note: string) => string
interface Person {
  acts: Act[]
  client?: number
}
const NOTE = '---\nstatus: Todo\ndue: 2026-12-24\nempty:\ntags: [a]\nwho:\n  - x\n---\nbody\n'
const ONE = '---\ntags: [a]\n---\nbody\n'
const applied = (note: string, edit: ReturnType<typeof writeProperty>) =>
  edit ? note.slice(0, edit.from) + edit.insert + note.slice(edit.to) : note
const set =
  (key: string, value: string | null): Act =>
  (note) =>
    applied(note, writeProperty(note, key, value))
const items = (note: string, key: string) => readProperties(note)?.find((one) => one.key === key)?.items ?? []
const list =
  (key: string, item: string, on = true): Act =>
  (note) => {
    const held = items(note, key).filter((one) => one !== item)
    return applied(note, writeList(note, key, on ? [...held, item] : held))
  }
function write(doc: Y.Doc, now: string) {
  const text = doc.getText(TEXT)
  const edit = oneEdit(text.toJSON(), now)
  if (!edit) return
  doc.transact(() => {
    if (edit.to > edit.from) text.delete(edit.from, edit.to - edit.from)
    if (edit.insert) text.insert(edit.from, edit.insert)
  })
}
function crossed(note: string, away: boolean, ...people: Person[]) {
  const [room, start] = [new Y.Doc(), new Y.Doc()]
  start.getText(TEXT).insert(0, note)
  Y.applyUpdate(room, Y.encodeStateAsUpdate(start))
  const ends = people.map(({ acts, client }) => {
    const doc = new Y.Doc()
    doc.clientID = client ?? doc.clientID
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(start))
    const before = Y.encodeStateVector(doc)
    const sent: { update: Uint8Array; knew: Uint8Array }[] = []
    doc.on('update', (update: Uint8Array, _origin: unknown, _doc: Y.Doc, turn: Y.Transaction) =>
      sent.push({ update, knew: Y.encodeStateVector(turn.beforeState) }),
    )
    for (const act of acts) write(doc, act(doc.getText(TEXT).toJSON()))
    const own = doc.getText(TEXT).toJSON()
    return { doc, own, sent: away ? [{ update: Y.encodeStateAsUpdate(doc, before), knew: before }] : sent }
  })
  const heard: Uint8Array[] = []
  room.on('update', (update: Uint8Array) => heard.push(update))
  for (const { sent } of ends) for (const { update, knew } of sent) rule(room, update, 'socket', knew)
  const now = room.getText(TEXT).toJSON()
  for (const { doc } of ends) {
    for (const update of heard) Y.applyUpdate(doc, update)
    expect(doc.getText(TEXT).toJSON()).toBe(now)
  }
  return { now, own: ends.map((one) => one.own) }
}
const both = (note: string, one: Act, other: Act) =>
  [true, false].flatMap((away) =>
    [
      [one, other],
      [other, one],
    ].map((acts) => crossed(note, away, ...acts.map((act) => ({ acts: [act] }))).now),
  )
test('what two people do to the properties at once is done to the properties (lxorb/orden-issues#2825)', () => {
  for (const now of both(ONE, set('tags', null), list('tags', 'b'))) expect(now).toBe('---\ntags: [a, b]\n---\nbody\n')
  for (const now of both(NOTE, set('due', null), set('due', '2026-12-31')))
    expect(now).toBe(NOTE.replace('12-24', '12-31'))
  for (const now of both(NOTE, list('tags', 'a', false), list('tags', 'c'))) expect(now).toContain('\ntags: [c]\n')
  for (const now of both('body\n', set('one', '1a'), set('two', '2a')))
    expect(now).toMatch(/^---\n(?:one: 1a\ntwo: 2a|two: 2a\none: 1a)\n---\nbody\n$/)
  for (const now of both(NOTE, list('new', 'x'), list('new', 'y'))) expect(items(now, 'new').sort()).toEqual(['x', 'y'])
  for (const now of both(ONE.replace('\nbody\n', ''), set('tags', null), set('due', '1a')))
    expect(now).toBe('---\ndue: 1a\n---')
  const [first, then] = both(NOTE, set('status', 'Doing'), set('status', 'Done'))
  expect([first, then]).toEqual([NOTE.replace('Todo', 'Done'), NOTE.replace('Todo', 'Doing')])
})
function chance(seed: number) {
  let at = seed * 7919 + 1
  return (most: number) => {
    at = (at * 1103515245 + 12345) & 0x7fffffff
    return (at >> 8) % most
  }
}
const KEYS = ['status', 'due', 'empty', 'title', 'tags', 'who', 'new']
const VALUES = ['', 'one', '2026-12-31', 'true', 'a: b, c']
function anyAct(some: (most: number) => number): Act {
  const key = KEYS[some(KEYS.length)] ?? ''
  if (!some(6)) return set(key, null)
  return KEYS.indexOf(key) > 3 ? list(key, 'abcxy'.charAt(some(5)), some(3) > 0) : set(key, VALUES[some(5)] ?? '')
}
test('whatever two or three people do, the properties can be read, each stands once, and no untouched one changes', () => {
  for (let game = 0; game < 200; game++) {
    const some = chance(game)
    const note = [NOTE, ONE, 'body\n', '---\nstatus: x\n---\n\nbody\n'][some(4)] ?? ''
    const people = Array.from({ length: 2 + some(2) }, (_, at) => ({
      acts: Array.from({ length: 1 + some(4) }, () => anyAct(some)),
      client: some(2) ? 10 - at : 10 + at,
    }))
    const { now, own } = crossed(note, true, ...people)
    const rows = readProperties(now)?.map((one) => one.key) ?? []
    const told = JSON.stringify({ game, note, own, now })
    expect(now.replace(/^---\n(?:[^\n]*\n)+?---\n/, '').trim(), told).toBe('body')
    expect(rows.length > 0, told).toBe(now.startsWith('---'))
    expect(new Set(rows).size, told).toBe(rows.length)
    for (const key of KEYS) {
      const was = frontMatterEntry(note, key)
      const made = own.map((one) => frontMatterEntry(one, key)).filter((one) => one !== was)
      const got = frontMatterEntry(now, key)
      if (!made.length) expect(got, `${key} ${told}`).toBe(was)
      else expect(got === null, `${key} ${told}`).toBe(made.every((one) => one === null))
      const added = own.flatMap((one) => items(one, key).filter((item) => !items(note, key).includes(item)))
      expect(items(now, key), `${key} ${told}`).toEqual(expect.arrayContaining(added))
    }
  }
})
test('a property two people set at once stands once, below a line that is not finished (lxorb/orden-issues#3198)', () => {
  const to =
    (was: string, now: string): Act =>
    (note) =>
      note.replace(was, now)
  const half = ONE.replace('tags', 'sta\ntitle: Plan\ntags')
  for (const now of both(half, to('Plan', 'Oak'), to('Plan', 'Elm')))
    expect([half.replace('Plan', 'Oak'), half.replace('Plan', 'Elm')]).toContain(now)
  for (const now of both(half, to('tags', 'due: 1\ntags'), to('tags', 'due: 2\ntags')))
    expect(now.match(/^due: [12]$/gm)).toHaveLength(1)
  const open = '---\ntitle: Plan\nfirst words of a line\nnext one\n'
  for (const now of both(open, to('first words of a line\n', ''), to('words', 'new words')))
    expect(now).toContain('new')
})
test('what one person writes alone is never ruled on', () => {
  for (let game = 0; game < 300; game++) {
    const some = chance(game)
    const [room, doc] = [new Y.Doc(), new Y.Doc()]
    doc.on('update', (update: Uint8Array, _origin: unknown, _doc: Y.Doc, turn: Y.Transaction) => {
      expect(rule(room, update, 'socket', Y.encodeStateVector(turn.beforeState))).toBeNull()
      expect(room.getText(TEXT).toJSON()).toBe(doc.getText(TEXT).toJSON())
    })
    const text = doc.getText(TEXT)
    text.insert(0, NOTE)
    for (let step = 0; step < 12; step++) {
      const now = text.toJSON()
      const at = some(now.length)
      const way = some(4)
      if (way === 0) write(doc, anyAct(some)(now))
      else if (way === 1) text.insert(at, 'ab:- ,[]\n'.charAt(some(9)))
      else if (way === 2) text.delete(at, Math.min(1 + some(12), now.length - at))
      else text.insert(now.lastIndexOf('\n', at - 1) + 1, `${now.split('\n')[some(6)] ?? ''}\n`)
    }
  }
})
