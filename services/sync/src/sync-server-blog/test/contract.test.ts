import { describe, expect, test } from 'vitest'
import { keptCover } from '../src/kept-cover'
import { titled } from '../src/markdown'
import { readOptions } from '../src/published'

describe('covers', () => {
  test('reads a cover from kept metadata and ignores one without a source', () => {
    expect(keptCover(null)).toBeNull()
    expect(keptCover('{}')).toBeNull()
    expect(keptCover(JSON.stringify({ cover: 'https://b.example/c.png' }))).toMatchObject({
      src: 'https://b.example/c.png',
    })
  })
})
describe('the options of a published note', () => {
  test('show the name and keep search engines away unless said otherwise', () => {
    expect(readOptions(null)).toEqual({ byline: true, indexed: false, camera: null })
    expect(readOptions('{"byline":false,"indexed":true}')).toEqual({ byline: false, indexed: true, camera: null })
    expect(readOptions('not json')).toEqual({ byline: true, indexed: false, camera: null })
  })
  test('keep the view a canvas was published on, and no view that is not one', () => {
    expect(readOptions('{"camera":{"x":10,"y":-20,"scale":2}}').camera).toEqual({
      x: 10,
      y: -20,
      scale: 2,
      width: 1200,
      height: 800,
    })
    expect(readOptions('{"camera":{"x":10,"y":-20,"scale":0}}').camera).toBeNull()
  })
})
describe('the title of a page', () => {
  test('is the note’s own heading, with the name under it', () => {
    expect(titled('<h1 id="a">A</h1><p>x</p>', 'B', 'Ada')).toBe('<h1 id="a">A</h1><p class="by">by Ada</p><p>x</p>')
  })
  test('or its name when the note has no heading, escaped', () => {
    expect(titled('<p>x</p>', '<B>', null)).toBe('<h1>&lt;B&gt;</h1><p>x</p>')
  })
})
