import { describe, expect, test } from 'vitest'
import { pastesMarkup } from './sharing.svelte'

describe('a paste that could have brought markup in', () => {
  test('is one the clipboard carried HTML for', () => {
    expect(pastesMarkup(['text/html', 'text/plain'], 'words')).toBe(true)
  })
  test('is one whose plain words hold a tag', () => {
    expect(pastesMarkup(['text/plain'], 'before <img src=x onerror=alert(1)> after')).toBe(true)
    expect(pastesMarkup(['text/plain'], '<script>alert(1)</script>')).toBe(true)
    expect(pastesMarkup(['text/plain'], '<br/>')).toBe(true)
    expect(pastesMarkup(['text/plain'], '<u>')).toBe(true)
  })
  test('is not ordinary words, or markdown, or arithmetic', () => {
    expect(pastesMarkup(['text/plain'], 'a plain paragraph')).toBe(false)
    expect(pastesMarkup(['text/plain'], '# A heading\n\n- one\n- two')).toBe(false)
    expect(pastesMarkup(['text/plain'], 'if a < b and c > d')).toBe(false)
    expect(pastesMarkup([], '')).toBe(false)
  })
})
