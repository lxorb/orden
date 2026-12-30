import { describe, expect, test } from 'vitest'
import { inRooms, roomKind, roomKindOf, rooms } from '../src/api'

describe('which room a note needs', () => {
  test('a note is words, a canvas or a notebook a plane, a web address none', () => {
    expect(roomKind('/Notes/plan.md')).toBe('words')
    expect(roomKind('/Boards/board.canvas')).toBe('plane')
    expect(roomKind('/Decks/talk.pages')).toBe('plane')
    expect(roomKind('/Links/orden.url')).toBeNull()
    expect(roomKind(null)).toBe('words')
  })
  test('a shared draft with no file is asked by its kind', () => {
    expect(roomKindOf({ path: null, shared: 'note-1', kind: 'canvas' })).toBe('plane')
    expect(roomKindOf({ path: null, shared: 'note-1', kind: 'note' })).toBe('words')
    expect(roomKindOf({ path: '/Notes/plan.md', shared: null, kind: 'canvas' })).toBe('words')
  })
})
test('the notes a room is asked for on their own are those shared alone; the engine carries the rest', () => {
  const note = (shared: string | null) => ({ shared }) as unknown as Parameters<typeof inRooms>[0][number]['note']
  const [mine, theirs] = [note(null), note('shared-c')]
  expect(
    inRooms([
      { key: 'k1', note: mine },
      { key: 'k2', note: theirs },
    ]),
  ).toEqual([{ key: 'k2', noteId: 'shared-c', note: theirs }])
})
describe('the room store', () => {
  test('remembers who else is in a note per key and forgets a key nobody is in', () => {
    const people = [{ key: 'u-ada', name: 'Ada' }]
    rooms.heard('k', people)
    expect(rooms.people.k).toEqual(people)
    rooms.heard('k', [])
    expect(rooms.people).not.toHaveProperty('k')
  })
  test('carries no note until a room has settled', () => {
    expect(rooms.carries('note-1')).toBe(false)
  })
})
