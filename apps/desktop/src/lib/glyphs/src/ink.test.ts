import { describe, expect, test } from 'vitest'
import { inkOfPixels } from './ink'

type Part = [share: number, colour: string, alpha?: number]
function icon(...parts: Part[]): number[] {
  return parts.flatMap(([share, colour, alpha = 255]) => {
    const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16))
    return Array.from({ length: share * 10 }, () => [r ?? 0, g ?? 0, b ?? 0, alpha]).flat()
  })
}
const CLEAR: Part = [50, '#000000', 0]
describe('the ink a site icon is drawn in', () => {
  test.each<[string, Part[], 'dark' | 'light' | null]>([
    ['a black mark on nothing', [CLEAR, [50, '#000000']], 'dark'],
    ['a slate mark', [CLEAR, [50, '#24292f']], 'dark'],
    ['a mark in two dark greys', [CLEAR, [25, '#111111'], [25, '#444444']], 'dark'],
    ['a navy mark', [CLEAR, [50, '#001f5c']], 'dark'],
    ['a white mark on nothing', [CLEAR, [50, '#ffffff']], 'light'],
    ['a pale grey mark', [CLEAR, [50, '#dddddd']], 'light'],
    [
      'a black tile with a white mark',
      [
        [85, '#000000'],
        [15, '#ffffff'],
      ],
      null,
    ],
    [
      'a black tile with a thin white mark',
      [
        [95, '#000000'],
        [5, '#ffffff'],
      ],
      null,
    ],
    [
      'a white tile with a black mark',
      [
        [80, '#ffffff'],
        [20, '#000000'],
      ],
      null,
    ],
    ['a middle grey mark', [CLEAR, [50, '#808080']], null],
    ['a blue mark', [CLEAR, [50, '#1d6ff2']], null],
    ['a yellow mark', [CLEAR, [50, '#ffd600']], null],
    ['a black mark with a red dot', [CLEAR, [45, '#000000'], [5, '#e01e1e']], null],
    ['a mark in two dark colours', [CLEAR, [25, '#00104a'], [25, '#4a0000']], null],
    [
      'four bright colours',
      [
        [25, '#ea4335'],
        [25, '#fbbc05'],
        [25, '#34a853'],
        [25, '#4285f4'],
      ],
      null,
    ],
    ['nothing at all', [CLEAR], null],
  ])('%s', (_name, parts, ink) => {
    expect(inkOfPixels(icon(...parts))).toBe(ink)
  })
})
