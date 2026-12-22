import { describe, expect, test } from 'vitest'
import { croppable } from '../src/api'

const drawn = (src = 'blob:held', naturalWidth = 40) => ({ src, naturalWidth }) as HTMLImageElement
const KEPT = `https://orden.so/i/${'a'.repeat(64)}`
describe('a picture offers Crop', () => {
  test.each(['cat.png', 'assets/cat.JPG', '../a b.jpeg', 'cat.webp?v=2', 'cat.avif', 'cat.bmp', `${KEPT}.png`])(
    'when it is a still one this device can read: %s',
    (src) => expect(croppable(src, drawn())).toBe(true),
  )
  test.each(['cat.gif', 'cat.svg', 'https://example.com/cat.png', '//example.com/cat.png', `${KEPT}.gif`])(
    'and not when it moves, has no pixels or is somebody else’s: %s',
    (src) => expect(croppable(src, drawn())).toBe(false),
  )
  test('and not while it is missing, broken or still on its way', () => {
    expect(croppable('cat.png', null)).toBe(false)
    expect(croppable('cat.png', drawn('blob:held', 0))).toBe(false)
    expect(croppable('cat.png', drawn('data:image/gif;base64,R0lG', 1))).toBe(false)
  })
})
