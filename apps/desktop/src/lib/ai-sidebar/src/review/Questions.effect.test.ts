import { mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'
import type { Question } from '../../../ai-providers/src/api'

const said = vi.hoisted(() => ({ calls: [] as unknown[][], fails: false }))
vi.mock('../../../opencode-client/src/api', async (actual) => ({
  ...(await actual<typeof import('../../../opencode-client/src/api')>()),
  opencode: {
    answer: (...args: unknown[]) => {
      said.calls.push(['answer', ...args])
      return said.fails ? Promise.reject(new Error('gone')) : Promise.resolve(true)
    },
    dismiss: (...args: unknown[]) => (said.calls.push(['dismiss', ...args]), Promise.resolve(true)),
  },
}))
const Questions = (await import('./Questions.svelte')).default
const { latestAsked } = await import('./asked-keys')
await import('../../../opencode-client/src/api')
const colour: Question = {
  question: 'Which colour?',
  header: 'Colour',
  options: [
    { label: 'Blue', description: 'Calm' },
    { label: 'Red', description: 'Loud' },
  ],
}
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
async function ask(...questions: Question[]) {
  shown = mount(Questions, { target, props: { id: 'que_1', questions } })
  await settle()
}
const button = (words: string, at = 0) =>
  [...target.querySelectorAll('button')].filter((one) => one.textContent.trim().startsWith(words))[at]
async function press(words: string, at = 0) {
  button(words, at)?.click()
  await settle()
}
async function type(words: string, at = 0) {
  const field = target.querySelectorAll('input')[at]
  if (!field) throw new Error('no field')
  field.value = words
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
  return field
}
test('one question shows its words and choices, and a press answers it (lxorb/orden-issues#1806)', async () => {
  await ask(colour)
  expect(target.querySelector('p')?.textContent).toBe('Which colour?')
  expect(button('Blue')?.textContent).toContain('Calm')
  expect(button('Send')?.disabled).toBe(true)
  await press('Red')
  expect(said.calls).toEqual([['answer', 'que_1', [['Red']]]])
  expect(button('Blue')?.disabled).toBe(true)
})
test('an answer of one’s own goes with Enter, and a question can be dismissed (lxorb/orden-issues#1806)', async () => {
  await ask(colour)
  const field = await type(' Green ')
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await settle()
  expect(said.calls).toEqual([['answer', 'que_1', [['Green']]]])
  if (shown) void unmount(shown)
  await ask({ ...colour, custom: false })
  expect(target.querySelector('input')).toBeNull()
  await press('Dismiss')
  expect(said.calls.at(-1)).toEqual(['dismiss', 'que_1'])
})
test('several questions go together once each has an answer, and several choices may be picked (lxorb/orden-issues#1806)', async () => {
  await ask(colour, { ...colour, question: 'Which others?', multiple: true })
  await press('Blue')
  expect(button('Send')?.disabled).toBe(true)
  await type('Green', 0)
  expect(button('Blue')?.getAttribute('aria-pressed')).toBe('false')
  await press('Blue', 1)
  await press('Red', 1)
  await press('Blue', 1)
  await type('Grey', 1)
  expect(said.calls).toEqual([])
  await press('Send')
  expect(said.calls).toEqual([['answer', 'que_1', [['Green'], ['Red', 'Grey']]]])
})
test('an answer that did not arrive can be given again (lxorb/orden-issues#1806)', async () => {
  said.fails = true
  await ask(colour)
  await press('Blue')
  expect(button('Blue')?.disabled).toBe(false)
})
test('the approve and deny keys pass a question by (lxorb/orden-issues#1806)', () => {
  const part = (approval: string, more = {}) => ({
    kind: 'tool' as const,
    id: approval,
    verb: 'question',
    args: {},
    state: 'asking' as const,
    result: { text: '', images: [], error: false, approval, ...more },
  })
  const turn = {
    id: 't',
    role: 'model' as const,
    at: 1,
    parts: [part('per_1'), part('que_1', { questions: [colour] })],
  }
  expect(latestAsked([turn])).toBe('per_1')
})
