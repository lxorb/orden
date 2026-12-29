import { mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'
import type { Question } from '../../../agent-protocol/src/api'

const said = vi.hoisted(() => ({ calls: [] as unknown[][], fails: false }))
vi.mock('../../../ai-chat/src/late', () => ({
  replyTo: (...args: unknown[]) => {
    said.calls.push(args)
    return said.fails ? Promise.reject(new Error('gone')) : Promise.resolve()
  },
}))
const Asked = (await import('./Question.svelte')).default
const colour: Question = { words: 'Which colour?', options: ['Blue', 'Red'] }
let shown: ReturnType<typeof mount> | null = null
const target = document.createElement('div')
beforeEach(() => {
  said.calls = []
  said.fails = false
  document.body.append(target)
})
afterEach(() => {
  if (shown) void unmount(shown)
  shown = null
  target.remove()
})
async function ask(question: Question) {
  shown = mount(Asked, { target, props: { id: 'ask_1', question } })
  await settle()
}
const button = (words: string) =>
  [...target.querySelectorAll('button')].find((one) => one.textContent.trim().startsWith(words))
async function press(words: string) {
  button(words)?.click()
  await settle()
}
async function type(words: string) {
  const field = target.querySelector('input')
  if (!field) throw new Error('no field')
  field.value = words
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
  return field
}
test('a question shows its words and choices, and a press answers it (lxorb/orden-issues#1806)', async () => {
  await ask(colour)
  expect(target.querySelector('p')?.textContent).toBe('Which colour?')
  expect(button('Send')?.disabled).toBe(true)
  await press('Red')
  expect(said.calls).toEqual([['ask_1', 'Red']])
  expect(button('Blue')?.disabled).toBe(true)
})
test('an answer of one’s own goes with Enter, and a question can be dismissed (lxorb/orden-issues#1806)', async () => {
  await ask(colour)
  const field = await type(' Green ')
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await settle()
  expect(said.calls).toEqual([['ask_1', 'Green']])
  if (shown) void unmount(shown)
  await ask(colour)
  await press('Dismiss')
  expect(said.calls.at(-1)).toEqual(['ask_1', null])
})
test('an answer that did not arrive can be given again (lxorb/orden-issues#1806)', async () => {
  said.fails = true
  await ask(colour)
  await press('Blue')
  expect(button('Blue')?.disabled).toBe(false)
})
