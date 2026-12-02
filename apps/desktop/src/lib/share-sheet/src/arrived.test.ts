import type { Arrived, SharedItem } from '@orden/contracts'
import { describe, expect, test } from 'vitest'
import { arrivedFrom, countOf, pictureUrl, previewOf } from './arrived'

const item = (one: Partial<SharedItem>): SharedItem => ({ name: '', mime: '', size: 0, text: null, ...one })
const arrived = (items: SharedItem[], subject = ''): Arrived => ({
  action: 'android.intent.action.SEND',
  subject,
  items,
})
describe('what a share shows before it is saved', () => {
  test('a link shows its first lines, one thing and no picture', () => {
    const one = arrived([item({ text: 'Read this\n\n  https://x.test/a  \nthird\nfourth' })])
    expect(previewOf(one)).toEqual({ lines: 'Read this\nhttps://x.test/a\nthird', count: 1, picture: null, files: 0 })
    expect(countOf(one)).toBe('1 text')
  })
  test('several things are counted by kind, and the first picture is the one drawn', () => {
    const many = arrived([
      item({ text: 'Look' }),
      item({ name: 'deck.pdf', mime: 'application/pdf', size: 9 }),
      item({ name: 'a.jpg', mime: 'image/jpeg', size: 4 }),
      item({ name: 'b.webp', mime: '', size: 4 }),
    ])
    expect(previewOf(many)).toEqual({ lines: 'Look', count: 4, picture: 2, files: 3 })
    expect(countOf(many)).toBe('1 text, 2 pictures, 1 file')
  })
  test('very long words are cut', () => {
    expect(previewOf(arrived([item({ text: 'x'.repeat(400) })])).lines).toHaveLength(241)
  })
  test('the picture drawn is made from its bytes, and with none there is nothing to draw', () => {
    const one = arrived([item({ name: 'a.png', mime: 'image/png', size: 3 })])
    expect(pictureUrl(one, new Map())).toBe(null)
    const drawn = pictureUrl(one, new Map([[0, new Uint8Array([1, 2, 3])]]))
    expect(drawn?.startsWith('blob:')).toBe(true)
    if (drawn) URL.revokeObjectURL(drawn)
    expect(pictureUrl(arrived([item({ text: 'words' })]), new Map([[0, new Uint8Array([1])]]))).toBe(null)
  })
  test('what the activity said is read here once for every app', () => {
    expect(arrivedFrom('{"subject":"S","items":[{"text":"t"},{"name":"a.png","size":0}]}')).toEqual({
      action: '',
      subject: 'S',
      items: [{ name: '', mime: '', size: 0, text: 't' }],
    })
    expect(arrivedFrom('nope')).toBe(null)
  })
})
