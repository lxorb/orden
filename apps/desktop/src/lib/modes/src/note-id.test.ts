import { describe, expect, test } from 'vitest'
import { noteId } from './note-id'

describe('the name a unique note gets', () => {
  test('is the moment as one number, to the minute, with single digits padded', () => {
    expect(noteId(new Date(2026, 8, 7, 4, 5, 6))).toBe('202609070405')
  })
})
