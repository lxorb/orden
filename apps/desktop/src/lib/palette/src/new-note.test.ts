import { describe, expect, test } from 'vitest'
import { noteToMake } from './new-note'
import { withOffers } from './offers'

describe('a name typed into the palette, as a note', () => {
  test('is a note at the top of the space', () => {
    expect(noteToMake('Groceries')).toEqual({ folder: '', name: 'Groceries.md' })
  })
  test('keeps an ending that was typed', () => {
    expect(noteToMake('Groceries.md')).toEqual({ folder: '', name: 'Groceries.md' })
  })
  test('takes a slash for a folder, either way round', () => {
    expect(noteToMake('Uni / Lecture 3')).toEqual({ folder: 'Uni', name: 'Lecture 3.md' })
    expect(noteToMake('Uni\\Maths\\Sheet 1')).toEqual({ folder: 'Uni/Maths', name: 'Sheet 1.md' })
  })
  test('is nothing where a part could not be written', () => {
    expect(noteToMake('')).toBeNull()
    expect(noteToMake('  /  ')).toBeNull()
    expect(noteToMake('a\u0001b')).toBeNull()
  })
  test('is any other name, even one a disk could not hold, since a space keeps notes by name', () => {
    expect(noteToMake('What?')).toEqual({ folder: '', name: 'What?.md' })
    expect(noteToMake('CON/Notes')).toEqual({ folder: 'CON', name: 'Notes.md' })
  })
})
describe('the name AGENTS typed into the palette', () => {
  test('is a note like any other, offered to be made', () => {
    for (const term of ['AGENTS', 'agents.md', 'Uni/AGENTS']) expect(noteToMake(term), term).not.toBeNull()
    const make = noteToMake('AGENTS')
    expect(withOffers([], 'AGENTS', null, make)).toEqual([{ kind: 'make', make }])
  })
})
