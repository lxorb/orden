// @vitest-environment jsdom
import { CompletionContext } from '@codemirror/autocomplete'
import { afterEach, describe, expect, test } from 'vitest'
import { noteState } from '../test/notes'
import { setSnippets } from './snippets'
import { snippetCompletions } from './completions'

afterEach(() => setSnippets({}))
function offered(marked: string, triggers: string[], explicit = false) {
  setSnippets(Object.fromEntries(triggers.map((trigger) => [trigger, `> [!NOTE]\n> ${trigger}`])))
  const state = noteState(marked)
  return snippetCompletions(new CompletionContext(state, state.selection.main.head, explicit))
}
describe('a snippet is offered when its trigger is typed in full', () => {
  test.each([
    ['text todo‸', 'todo', 5],
    ['todo‸', 'Todo', 0],
    ['Meet at café‸', 'café', 8],
    ['Meet at cafe\u0301‸', 'cafe\u0301', 8],
    ['मैंने कहा नमस्ते‸', 'नमस्ते', 10],
    ['พูดว่า สวัสดี‸', 'สวัสดี', 7],
    ['พูดว่าสวัสดี‸', 'สวัสดี', 6],
    ['Thanks ;sig‸', ';sig', 7],
    ['Due (;sig‸', ';sig', 5],
    ['She wrote ";sig‸', ';sig', 11],
    ['**;sig‸', ';sig', 2],
    ['谢谢你的帮助;sig‸', ';sig', 6],
    ['---\ntitle: a\n---\ndate‸\n', 'date', 17],
  ])('%j', (marked, trigger, from) => {
    const found = offered(marked, [trigger, 'other'])
    expect(found?.from).toBe(from)
    expect(found?.options).toMatchObject([{ label: trigger, apply: `> [!NOTE]\n> ${trigger}`, detail: '> [!NOTE]' }])
  })
  test.each([
    ['I said no‸', ['note']],
    ['design‸', ['ign', ';sig']],
    ['x;sig‸', [';sig']],
    ['todo‸', []],
    ['```py\nnote‸\n```\n', ['note']],
    ['run `note‸` here\n', ['note']],
    ['---\ntitle: date‸\n---\nwords\n', ['date']],
  ])('not in %j', (marked, triggers) => {
    expect(offered(marked, triggers)).toBeNull()
  })
  test('and, asked for, from its second letter on', () => {
    expect(offered('text tod‸', ['Todo', 'note'], true)).toMatchObject({ from: 5, options: [{ label: 'Todo' }] })
    for (const marked of ['zzz‸', 't‸', '```py\nto‸\n```\n']) expect(offered(marked, ['todo'], true)).toBeNull()
  })
})
