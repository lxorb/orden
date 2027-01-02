import { describe, expect, test } from 'vitest'
import { foldable, foldedAll, headingKeys, holderOf, outlineRows } from './outline-rows'

const doc = (...levels: number[]) => levels.map((level, line) => ({ level, text: `h${line}`, line }))
const shown = (rows: ReturnType<typeof outlineRows>) => rows.map((row) => `${row.index}@${row.depth}`)
describe('the outline rows', () => {
  test('nest by the headings above, so a skipped level indents one step and not two', () => {
    expect(shown(outlineRows(doc(1, 3, 3, 2, 1), new Set()))).toEqual(['0@0', '1@1', '2@1', '3@1', '4@0'])
  })
  test('start from the shallowest heading the note has', () => {
    expect(shown(outlineRows(doc(2, 3, 2), new Set()))).toEqual(['0@0', '1@1', '2@0'])
  })
  test('hide what a folded heading holds, down to its next sibling or shallower', () => {
    const headings = doc(1, 2, 3, 2, 1, 2)
    const keys = headingKeys(headings)
    expect(shown(outlineRows(headings, new Set([keys[1] ?? ''])))).toEqual(['0@0', '1@1', '3@1', '4@0', '5@1'])
    expect(shown(outlineRows(headings, new Set([keys[0] ?? ''])))).toEqual(['0@0', '4@0', '5@1'])
  })
  test('never fold a heading with nothing under it', () => {
    const headings = doc(1, 1)
    const rows = outlineRows(headings, new Set(headingKeys(headings)))
    expect(rows.map((row) => [row.kids, row.open])).toEqual([
      [false, true],
      [false, true],
    ])
  })
  test('give each row the path of the headings that hold it', () => {
    expect(outlineRows(doc(1, 2, 3, 2), new Set()).map((row) => row.path)).toEqual(['0', '0/1', '0/1/2', '0/3'])
  })
  test('key a heading by its words and how often they came before, so a fold survives lines moving', () => {
    const headings = [
      { level: 1, text: 'Notes', line: 0 },
      { level: 2, text: 'Notes', line: 4 },
    ]
    expect(new Set(headingKeys(headings)).size).toBe(2)
    expect(headingKeys(headings).join()).not.toContain('Notes')
    const moved = headings.map((one) => ({ ...one, line: one.line + 10 }))
    expect(headingKeys(moved)).toEqual(headingKeys(headings))
  })
  test('mark the folded heading that holds the place when the place itself is hidden', () => {
    const headings = doc(1, 2, 3, 1)
    const keys = headingKeys(headings)
    const open = outlineRows(headings, new Set())
    expect(holderOf(open, 2)).toBe(2)
    expect(holderOf(outlineRows(headings, new Set([keys[1] ?? ''])), 2)).toBe(1)
    expect(holderOf(outlineRows(headings, new Set([keys[0] ?? ''])), 2)).toBe(0)
    expect(holderOf(open, -1)).toBe(-1)
  })
  test('fold all of them only when every heading with something under it is folded', () => {
    const headings = doc(1, 2, 1, 2, 1)
    expect(foldable(headings)).toEqual([headingKeys(headings)[0], headingKeys(headings)[2]])
    expect(foldedAll(headings, new Set(foldable(headings)))).toBe(true)
    expect(foldedAll(headings, new Set(foldable(headings).slice(1)))).toBe(false)
    expect(foldedAll(doc(1, 1), new Set())).toBe(false)
  })
})
