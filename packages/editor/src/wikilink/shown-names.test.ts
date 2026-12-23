import { parseWikilink } from '@orden/markdown/links'
import { expect, test } from 'vitest'
import { shownTarget } from './notes'

test.each([
  ['Board.canvas', 'maps/Board.canvas', 'Board'],
  ['Plan.md#Today', 'Plan.md', 'Plan#Today'],
  ['Plan#^a1b2c3', 'Plan.md', 'Plan#^a1b2c3'],
  ['Ideas.canvas.md', 'Ideas.canvas.md', 'Ideas.canvas'],
  ['Gone.canvas', null, 'Gone.canvas'],
  ['#Today', 'One.md', '#Today'],
])('a card or embed of %s that reaches %s is named %s', (inner, path, wanted) => {
  expect(shownTarget(parseWikilink(inner, true)!, path)).toBe(wanted)
})
