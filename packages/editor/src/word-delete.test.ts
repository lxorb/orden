// @vitest-environment jsdom
import { beforeAll, describe, expect, test } from 'vitest'
import { noteView, press } from '../test/notes'
import { loadLineCommands } from './line-door'
import { setModes } from './modes'

beforeAll(loadLineCommands)
function deleted(marked: string, key: 'Backspace' | 'Delete', quiet = false): string {
  const view = noteView(marked)
  if (quiet) setModes(view, { quietMarks: true })
  press(view, key, { ctrlKey: true })
  return view.state.doc.toString()
}
describe('Ctrl+Backspace takes the word that is seen, with the marks round it when they hold nothing more', () => {
  test.each([
    ['a **bold** ‸z', 'a z'],
    ['see [docs](https://x.com) ‸z', 'see z'],
    ['a [[Note]] ‸z', 'a z'],
    ['see[^1] ‸z', 'seez'],
    ['a <u>under</u> ‸z', 'a z'],
    ['a <https://x.com> ‸z', 'a z'],
    ['a **one two three** ‸z', 'a **one two** z'],
    ['a *one two* ‸z', 'a *one* z'],
    ['a <u>one two</u> ‸z', 'a <u>one</u> z'],
    ['a **one *two three*** ‸z', 'a **one** z'],
    ['a ***one two*** ‸z', 'a z'],
    ['a **read [the guide](https://x.test)** ‸z', 'a **read** z'],
    ['a **run `npm install`** ‸z', 'a **run** z'],
    ['a ==🔴 one== ‸z', 'a z'],
    ['a **one\ntwo** ‸z', 'a **one**\n z'],
    ['**Note**:‸ text', '**Note** text'],
    ['See [[Plans]].‸ Next', 'See [[Plans]] Next'],
    ['see *this*,‸ then', 'see *this* then'],
    ['![a](x.png).‸ More', '![a](x.png) More'],
    ['run `ls`:‸ list', 'run `ls` list'],
    ['- ‸item', 'item'],
    ['- [ ] ‸task', '- task'],
  ])('%j', (marked, wanted) => {
    expect(deleted(marked, 'Backspace')).toBe(wanted)
  })
  test('with the marks out of sight too', () => {
    expect(deleted('- ‸item', 'Backspace', true)).toBe('item')
    expect(deleted('**bold** *‸it*', 'Backspace', true)).toBe('*it*')
  })
})
describe('Ctrl+Delete does so forward', () => {
  test.each([
    ['a‸ **bold** z', 'a z'],
    ['a‸ [^1] z', 'a z'],
    ['a‸ <u>under</u> z', 'a z'],
    ['a‸ **one two three** z', 'a **two three** z'],
    ['a‸ **[the guide](https://x.test) here** z', 'a **here** z'],
    ['a‸ ==🔴 one two== z', 'a ==🔴 two== z'],
    ['x ‸(**bold**) y', 'x **bold**) y'],
  ])('%j', (marked, wanted) => {
    expect(deleted(marked, 'Delete')).toBe(wanted)
  })
  test('with the marks out of sight too', () => {
    expect(deleted('*it‸* **bold**', 'Delete', true)).toBe('*it*')
  })
})
