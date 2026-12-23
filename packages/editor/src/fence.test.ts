// @vitest-environment jsdom
import { syntaxTree } from '@codemirror/language'
import '@orden/markdown/eager'
import { describe, expect, test } from 'vitest'
import { noteState } from '../test/notes'
import { aiFenceAt } from './ai/run'
import { fenceCaption, fenceCodeAt, fenceLanguage } from './fence'
import { fenceLanguage as languageNamed, fenceLanguages } from './languages'
import { runnableFenceAt } from './run/door'

test.each([
  ['```js\nlet a = 1\n```', 'js', ''],
  ['```ts src/main.ts\nlet a = 1\n```', 'ts', 'src/main.ts'],
  ['```js title="setup.js"\nlet a = 1\n```', 'js', 'setup.js'],
  ['```\nplain\n```', '', ''],
])('%j is %j with the caption %j', (note, language, caption) => {
  const state = noteState(note)
  const node = syntaxTree(state).topNode.getChild('FencedCode')
  expect(node && [fenceLanguage(state, node), fenceCaption(state, node)]).toEqual([language, caption])
})
test('a caption after the language leaves the language found, before and after the list has loaded', async () => {
  expect((await languageNamed('js title="app.js"')?.load())?.language.name).toBe('javascript')
  await fenceLanguages()
  expect(languageNamed('py title="main.py"')?.name).toBe('Python')
})
describe('the buttons of a fence find its code from its first line and from inside it', () => {
  test.each([
    ['‸```js\nlet a = 1\n\nlet b = 2\n```\n', 'let a = 1\n\nlet b = 2'],
    ['```js\nlet a = 1\nlet ‸b = 2\n```\n', 'let a = 1\nlet b = 2'],
    ['‸- ```js\n  let a = 1\n  let b = 2\n  ```\n', 'let a = 1\nlet b = 2'],
    ['- ```js\n  let ‸a = 1\n  let b = 2\n  ```\n', 'let a = 1\nlet b = 2'],
    ['- item\n\n‸  ```js\n  x()\n  ```\n', 'x()'],
    ['> ```js\n> let ‸a = 1\n> let b = 2\n> ```\n', 'let a = 1\nlet b = 2'],
    ['‸> - ```js\n>   x()\n>   ```\n', 'x()'],
    ['```js\nx()\n```\n\nWor‸ds.\n', ''],
  ])('%j', (marked, code) => {
    const at = (note: string) => {
      const state = noteState(note)
      return [state, state.selection.main.head] as const
    }
    expect(fenceCodeAt(...at(marked))).toBe(code)
    expect(runnableFenceAt(...at(marked))?.code ?? '').toBe(code)
    expect(aiFenceAt(...at(marked.replace('```js', '```ai')))?.prompt ?? '').toBe(code)
  })
  test('as the note says it now', () => {
    const state = noteState('```js\nlet a = 1\n```')
    const at = state.doc.toString().indexOf('1')
    expect(fenceCodeAt(state.update({ changes: { from: at, to: at + 1, insert: '7' } }).state, 0)).toBe('let a = 7')
  })
})
