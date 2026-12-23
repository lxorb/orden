// @vitest-environment jsdom
import { beforeAll, describe, expect, test } from 'vitest'
import { noteView, press, typed } from '../test/notes'
import { parsed } from '../test/parsed'
import { loadLineCommands } from './line-door'
import { setModes } from './modes'

beforeAll(loadLineCommands)
const KEYS: Record<string, [string, KeyboardEventInit?]> = {
  '⌫': ['Backspace'],
  '⌦': ['Delete'],
  '⌃⌫': ['Backspace', { ctrlKey: true }],
  '⌃⌦': ['Delete', { ctrlKey: true }],
}
function deleted(marked: string, ...keys: string[]): string {
  const view = noteView(marked)
  setModes(view, { quietMarks: true })
  for (const key of keys) {
    press(view, ...KEYS[key]!)
    parsed(view.state)
  }
  return view.state.doc.toString()
}
describe('with the marks out of sight, a delete takes what is seen and never half a mark', () => {
  test.each([
    ['a **bold** ‸z', ['⌫', '⌫'], 'a **bol**z'],
    ['run `make`‸ now', ['⌫'], 'run `mak` now'],
    ['a ‸**bold** z', ['⌦'], 'a **old** z'],
    ['a **b**‸ z', ['⌫'], 'a  z'],
    ['a **ab‸** z', ['⌫', '⌫'], 'a  z'],
    ['**one** *‸two*', ['⌫'], '**one***two*'],
    ['a **bold** `‸code` z', ['⌫'], 'a **bold**`code` z'],
    ['a **bold‸** `code` z', ['⌦'], 'a **bold**`code` z'],
    ['one\n**‸bold** z', ['⌫'], 'one**bold** z'],
    ['a **bold‸**\nnext', ['⌦'], 'a **bold**next'],
    ['one **two three‸** z', ['⌃⌫'], 'one **two** z'],
    ['one **‸two** z', ['⌃⌫'], '**two** z'],
    ['one _t‸wo three_ z', ['⌃⌫'], 'one _wo three_ z'],
    ['one **two‸** z', ['⌃⌦'], 'one **two**'],
    ['one _two thr‸ee_ z', ['⌃⌦'], 'one _two thr_ z'],
  ])('%j %j', (marked, keys, wanted) => {
    expect(deleted(marked, ...keys)).toBe(wanted)
  })
  test.each([
    '- **‸Note**: words',
    '1. **‸Note**: words',
    '1) `‸install` it',
    '## `‸install` it',
    '- [ ] **‸call** it',
  ])('at the start of %j as in front of its mark, never gluing the marker to the words', (marked) => {
    const outside = marked.replace(/(\*\*|`)‸/u, '‸$1')
    const written = deleted(`one\n\n${marked}`, '⌫')
    expect(written).toBe(deleted(`one\n\n${outside}`, '⌫'))
    expect(written).not.toMatch(/[-.)\]#][*`]/)
  })
  test('a word made bold and taken back leaves no stray stars', () => {
    const view = noteView('Buy ‸')
    setModes(view, { quietMarks: true })
    press(view, 'b', { ctrlKey: true })
    for (const letter of 'milk') typed(view, letter)
    expect(view.state.doc.toString()).toBe('Buy **milk**')
    press(view, 'Backspace', { ctrlKey: true })
    expect(view.state.doc.toString()).toBe('Buy ')
  })
})
