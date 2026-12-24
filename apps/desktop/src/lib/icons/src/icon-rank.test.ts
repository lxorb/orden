import { describe, expect, test } from 'vitest'
import { rankIcons } from './api'

const LIBRARY = [
  'Book',
  'Book Open',
  'Bookmark Minus',
  'Bookmark',
  'Briefcase',
  'Building2',
  'Calendar',
  'Calendar Days',
  'Laptop',
  'Notebook Pen',
  'Notebook',
  'Star',
  'Sparkles',
  'Graduation Cap',
].map((said) => ({ name: said.replace(' ', ''), words: said.toLowerCase() }))
describe('searching the library', () => {
  test('puts the exact name first, a whole word above a fragment, in any case', () => {
    expect(rankIcons(LIBRARY, 'book')[0]).toBe('Book')
    expect(rankIcons(LIBRARY, 'BOOK')[0]).toBe('Book')
    expect(rankIcons(LIBRARY, 'star')[0]).toBe('Star')
    expect(rankIcons(LIBRARY, 'book')).toContain('BookOpen')
    expect(rankIcons(LIBRARY, 'book open')[0]).toBe('BookOpen')
    const found = rankIcons(LIBRARY, 'book')
    expect(found.indexOf('BookOpen')).toBeLessThan(found.indexOf('BookmarkMinus'))
  })
  test('understands words that are not icon names, their plurals, inside a longer query', () => {
    for (const [query, name] of [
      ['work', 'Briefcase'],
      ['uni', 'GraduationCap'],
      ['journal', 'NotebookPen'],
      ['notes', 'NotebookPen'],
      ['work journal', 'Briefcase'],
      ['work journal', 'NotebookPen'],
      ['grduation', 'GraduationCap'],
    ] as const) {
      expect(rankIcons(LIBRARY, query), query).toContain(name)
    }
    expect(rankIcons(LIBRARY, 'maths')).toEqual(rankIcons(LIBRARY, 'math'))
    expect(rankIcons(LIBRARY, 'calndar')[0]).toBe('Calendar')
  })
  test('never puts a near miss ahead of a name that matches', () => {
    const entries = [
      { name: 'Building2', words: 'building2' },
      { name: 'Bug', words: 'bug' },
    ]
    expect(rankIcons(entries, 'bug')).toEqual(['Bug', 'Building2'])
  })
  test('gives back the whole set for an empty query, nothing for no match, and honours the limit', () => {
    expect(rankIcons(LIBRARY, '  ').length).toBe(LIBRARY.length)
    expect(rankIcons(LIBRARY, 'zzzzz')).toEqual([])
    expect(rankIcons(LIBRARY, '', 3).length).toBe(3)
  })
})
describe('searching a set whose names are already words', () => {
  const emoji = [
    { name: '🚀', words: 'rocket rocket' },
    { name: '💰', words: 'money bag money bag' },
    { name: '📅', words: 'calendar calendar' },
  ]
  test.each([
    ['money', ['💰']],
    ['rocket', ['🚀']],
    ['bag', ['💰']],
    ['', ['🚀', '💰', '📅']],
    ['aardvark', []],
  ])('%j finds by the words it is called or inside them, empty in the set s order', (query, found) => {
    expect(rankIcons(emoji, query)).toEqual(found)
  })
})
describe('searching by what an icon is for rather than what it is called', () => {
  const entries = [
    { name: 'Angle', words: 'angle', terms: 'degree corner geometry measure math' },
    { name: 'Parentheses', words: 'parentheses', terms: 'brackets math' },
    { name: 'Mathematician', words: 'mathematician' },
    { name: 'Calendar', words: 'calendar', terms: 'date month year event' },
    { name: 'Update', words: 'update' },
  ]
  test('finds one by its keywords, the name first, a whole keyword ahead of a fragment, not letters', () => {
    expect(rankIcons(entries, 'math')).toContain('Angle')
    expect(rankIcons(entries, 'geometry')).toEqual(['Angle'])
    expect(rankIcons(entries, 'math')[0]).toBe('Mathematician')
    expect(rankIcons(entries, 'date')).toEqual(['Calendar', 'Update'])
    expect(rankIcons(entries, 'dgm')).toEqual([])
  })
})
