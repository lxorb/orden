// @vitest-environment jsdom
import { renderMarkdown } from '@orden/markdown'
import { beforeAll, describe, expect, test } from 'vitest'
import { noteView, press, shown, typed } from '../test/notes'
import { parsed } from '../test/parsed'
import { foldAtCaret } from './fold'
import { loadLineCommands } from './line-door'
import { setModes } from './modes'

beforeAll(loadLineCommands)
function played(marked: string, script: string, folded = false): string {
  const view = noteView(marked)
  if (folded) foldAtCaret(view)
  for (const step of script.split(/(⏎)/u).filter(Boolean)) {
    if (step !== '⏎') typed(view, step)
    else if (!press(view, 'Enter')) typed(view, '\n')
    parsed(view.state)
  }
  return shown(view.state)
}
describe('Enter goes on with what the line is, and twice ends it', () => {
  test.each([
    ['- an item‸', '⏎', '- an item\n- ‸'],
    ['1. one‸', '⏎', '1. one\n2. ‸'],
    ['1. [x] done‸', '⏎', '1. [x] done\n2. [ ] ‸'],
    ['- [ ] a task‸', '⏎', '- [ ] a task\n- [ ] ‸'],
    ['> a quote‸', '⏎', '> a quote\n> ‸'],
    ['- an item‸', '⏎⏎', '- an item\n\n‸'],
    ['1. one‸', '⏎⏎', '1. one\n\n‸'],
    ['- [ ] a task‸', '⏎⏎', '- [ ] a task\n\n‸'],
    ['> a quote‸', '⏎⏎', '> a quote\n\n‸'],
    ['> [!note] Title\n> body‸', '⏎⏎', '> [!note] Title\n> body\n\n‸'],
    ['> > deep‸', '⏎⏎', '> > deep\n>\n> ‸'],
    ['- one\n    - two‸', '⏎⏎', '- one\n    - two\n- ‸'],
  ])('%j %s', (marked, script, wanted) => {
    expect(played(marked, script)).toBe(wanted)
  })
  test.each([
    ['1. one‸\n2. two\n3. three', 3],
    ['1. [ ] one‸\n2. [ ] two', 2],
    ['> 1. one‸\n> 2. two', 2],
  ])('words between the halves of %j leave both lists', (marked, items) => {
    const drawn = renderMarkdown(played(marked, '⏎⏎Between').replace('‸', ''))
    expect(drawn).toContain('<p>Between</p>')
    expect(drawn.split('<li')).toHaveLength(items + 1)
  })
  test.each(['Steps:\n1. ‸Preheat\n2. Mix', 'Shopping:\n- ‸milk\n- eggs', '- Parent\n  1. ‸first\n  2. second'])(
    'at the start of the first item, %j keeps its list and the words over it',
    (marked) => {
      const items = marked.split(/^ *(?:-|\d\.) /m).length
      const drawn = renderMarkdown(played(marked, '⏎').replace('‸', ''))
      expect(drawn.split('<li')).toHaveLength(items + 1)
      expect(drawn).not.toMatch(/<h\d/)
    },
  )
})
describe('Enter in code', () => {
  test.each([
    ['```‸', '```\n‸\n```'],
    ['```ts‸', '```ts\n‸\n```'],
    ['```‸\nmore text', '```\n‸\n```\nmore text'],
    ['~~~~‸', '~~~~\n‸\n~~~~'],
    ['- step\n  ```bash‸\nmore', '- step\n  ```bash\n  ‸\n  ```\nmore'],
    ['- ```js‸', '- ```js\n  ‸\n  ```'],
    ['> ```js‸', '> ```js\n> ‸\n> ```'],
    ['- - ```js‸', '- - ```js\n    ‸\n    ```'],
    ['- - ```\n    x‸\n    ```', '- - ```\n    x\n    ‸\n    ```'],
    ['- a\n  ```yaml\n  - x‸\n  ```', '- a\n  ```yaml\n  - x\n  ‸\n  ```'],
    ['> ```\n> > x‸\n> ```', '> ```\n> > x\n> ‸\n> ```'],
    ['```‸\ncode\n```', '```\n‸\ncode\n```'],
    ['```\ncode\n```‸', '```\ncode\n```\n‸'],
    ['- a\n  - ```js\n    code\n    ```\n\n```\nx\n```‸', '- a\n  - ```js\n    code\n    ```\n\n```\nx\n```\n‸'],
    ['> ```\n> code\n\n```\nx\n```‸', '> ```\n> code\n\n```\nx\n```\n‸'],
    ['> a\n> ```\n> x‸\n> ```', '> a\n> ```\n> x\n> ‸\n> ```'],
    ['> ```js\n>   x‸\n> ```', '> ```js\n>   x\n>   ‸\n> ```'],
    ['> [!note]\n> ```js‸\n> ```', '> [!note]\n> ```js\n> ‸\n> ```'],
    ['- ```js‸\n  x\n  ```', '- ```js\n  ‸\n  x\n  ```'],
    ['- a\n\n  ```js\n  x\n‸\n  y\n  ```', '- a\n\n  ```js\n  x\n\n  ‸\n  y\n  ```'],
    ['```\n>‸\n```', '```\n>\n‸\n```'],
    ['<div\n  class="x"\n>‸', '<div\n  class="x"\n>\n‸'],
  ])('%j', (marked, wanted) => {
    expect(played(marked, '⏎')).toBe(wanted)
  })
  test('adds a blank line at every press', () => {
    expect(played('> ```\n> x‸\n> ```', '⏎⏎')).toBe('> ```\n> x\n> \n> ‸\n> ```')
  })
})
describe('Enter at the end of a folded line goes after what is hidden', () => {
  test.each([
    ['- item‸\n  - child\n- next', '- item\n  - child\n- new‸\n- next'],
    ['- item ‸\n  - child\n- next', '- item\n  - child\n- new‸\n- next'],
    ['1. item‸\n   - child\n2. next', '1. item\n   - child\n2. new‸\n3. next'],
    ['9. item  ‸\n   - child\n10. next', '9. item\n   - child\n10. new‸\n11. next'],
    ['> [!tip] A\n> ```sh‸\n> npm i\n> ```\n> Run.', '> [!tip] A\n> ```sh\n> npm i\n> ```\n> new‸\n> Run.'],
    ['> ```sh‸\n> npm i\n> ```\n\nafter', '> ```sh\n> npm i\n> ```\n> new‸\n\nafter'],
  ])('%j', (marked, wanted) => {
    expect(played(marked, '⏎new', true)).toBe(wanted)
  })
  test.each([
    '# Plan‸\nStep one.\n\n# Later',
    '# Plan‸\n- milk\n- eggs\n\n# Later',
    '# Plan‸\n| a |\n| --- |\n| b |\n\n# Later',
    '# Plan‸\n> Keep it short.\n\n# Later',
    '> [!note] Plans\n> # Plan‸\n> Call the bank.\n\n# Later',
    '> # Plan‸\n> Call the bank.\n> # Later\n> Rest.',
  ])('and joins neither side of %j', (marked) => {
    const drawn = renderMarkdown(played(marked, '⏎new', true).replace('‸', ''))
    expect(drawn).toContain('<p>new</p>')
    expect(drawn.indexOf('Plan</h1>')).toBeLessThan(drawn.indexOf('<p>new</p>'))
    expect(drawn).toMatch(/<p>new<\/p>[^]*Later<\/h1>/)
  })
})
test('Enter at the start of a heading whose marks are out of sight pushes the whole heading down', () => {
  const view = noteView('Intro\n\n## Res‸ults\n\nText')
  setModes(view, { quietMarks: true })
  press(view, 'Home')
  expect(shown(view.state)).toBe('Intro\n\n## ‸Results\n\nText')
  press(view, 'Enter')
  expect(view.state.doc.toString()).toMatch(/^Intro\n\n+## Results\n\nText$/)
})
