import { describe, expect, test } from 'vitest'
import { paperPlaces } from './paper'

describe('where a page looks for its paper', () => {
  const places = (file: string, note: string, card = false) => paperPlaces({ file, note, root: '/s', card })
  test("in the note's own paper first, then where its name points", () => {
    expect(places('Lecture.pdf', '/s/Week/Lecture.pages')).toEqual([
      '/s/Week/Lecture.pages.pdf',
      '/s/Week/Lecture.pdf',
      '/s/Lecture.pdf',
    ])
  })
  test('once, where the page names that paper already', () => {
    expect(places('Optics.pages.pdf', '/s/Optics.pages')).toEqual(['/s/Optics.pages.pdf'])
  })
  test('and only where it names one: a blank sheet has no paper behind it', () => {
    expect(places('', '/s/Lecture.pages')).toEqual([])
  })
  test('a canvas has no paper of its own', () => {
    expect(places('paper.pdf', '/s/Board.canvas', true)).toEqual(['/s/paper.pdf'])
  })
})
