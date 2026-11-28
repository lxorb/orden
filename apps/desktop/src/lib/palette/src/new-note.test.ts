import { describe, expect, test } from 'vitest'
import { namesAgents, noteToMake } from './new-note'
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
  test('makes no note, at the top or in a folder, and says it is the reserved name', () => {
    for (const term of ['AGENTS', 'agents.md', 'Uni/AGENTS', 'Uni / agents']) {
      expect(noteToMake(term), term).toBeNull()
      expect(namesAgents(term), term).toBe(true)
    }
  })
  test('is nothing to do with any other name', () => {
    expect(namesAgents('Groceries')).toBe(false)
    expect(namesAgents('AGENTS/Plan')).toBe(false)
    expect(namesAgents('')).toBe(false)
  })
})
describe('what the palette offers for the name', () => {
  test('the way to the setting, keyboard-chosen like any row', () => {
    expect(withOffers([], 'AGENTS', null, null)).toEqual([{ kind: 'agents' }])
    expect(withOffers([], 'Uni/agents.md', null, null)).toEqual([{ kind: 'agents' }])
  })
  test('nothing of the kind for another name', () => {
    expect(withOffers([], 'Plan', null, null)).toEqual([])
  })
})
