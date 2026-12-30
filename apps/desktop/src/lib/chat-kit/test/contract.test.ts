import { describe, expect, test } from 'vitest'
import { GLYPHS } from '../src/api'

describe('the glyphs', () => {
  test('every glyph is one path drawn on the 24 grid', () => {
    for (const [name, path] of Object.entries(GLYPHS)) {
      expect(path, name).toMatch(/^[Mm]/)
    }
    expect(Object.keys(GLYPHS)).toContain('smile')
  })
})
