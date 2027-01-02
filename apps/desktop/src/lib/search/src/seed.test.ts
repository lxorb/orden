import { describe, expect, test } from 'vitest'
import { parseQuery } from '@orden/scan/search/query'
import { asWritten } from './seed'

describe('the search a selection asks for', () => {
  const word = (text: string) => ({ kind: 'text', text, fold: true })
  test('is the words as written, never the operators they look like', () => {
    expect(parseQuery(asWritten('-webkit-box'))).toEqual(word('-webkit-box'))
    expect(parseQuery(asWritten('tag:x'))).toEqual(word('tag:x'))
    expect(parseQuery(asWritten('say "hi" \\o/'))).toEqual({
      kind: 'all',
      of: [word('say'), word('"hi"'), word('\\o/')],
    })
    expect(parseQuery(asWritten('this OR that'))).toEqual({
      kind: 'all',
      of: [word('this'), word('OR'), word('that')],
    })
  })
  test('is words even where its tokens together look like a pattern or a property', () => {
    expect(parseQuery(asWritten('/Users/David to Backups/'))).toEqual({
      kind: 'all',
      of: [word('/Users/David'), word('to'), word('Backups/')],
    })
    expect(parseQuery(asWritten('[citation needed]'))).toEqual({
      kind: 'all',
      of: [word('[citation'), word('needed]')],
    })
    expect(parseQuery(asWritten('/tmp/a+b c/'))).toEqual({
      kind: 'all',
      of: [word('/tmp/a+b'), word('c/')],
    })
    expect(parseQuery(asWritten('(a b)'))).toEqual({ kind: 'all', of: [word('(a'), word('b)')] })
  })
  test('and leaves plain words as they were', () => {
    expect(asWritten('quick brown')).toBe('quick brown')
  })
})
