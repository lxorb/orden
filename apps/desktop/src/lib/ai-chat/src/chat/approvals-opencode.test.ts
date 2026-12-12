import { beforeEach, expect, test, vi } from 'vitest'

const replied = vi.hoisted(() => [] as unknown[][])
const invoked = vi.hoisted(() => [] as unknown[][])
const refused = vi.hoisted(() => ({ now: false }))
const sent = (args: unknown[], into: unknown[][]) => {
  into.push(args)
  return refused.now ? Promise.reject(new Error('refused')) : Promise.resolve(true)
}
vi.mock('../../../opencode-client/src/api', () => ({
  opencode: { reply: (...args: unknown[]) => sent(args, replied) },
}))
vi.mock('../../../platform/src/api', async (actual) => ({
  ...(await actual<typeof import('../../../platform/src/api')>()),
  invoke: (...args: unknown[]) => sent(args, invoked),
}))
const { crateAnswers } = await import('./approvals')
beforeEach(() => {
  replied.length = 0
  invoked.length = 0
  refused.now = false
})
test('a permission OpenCode asked is answered to OpenCode: once, always or a refusal (#2470)', async () => {
  await crateAnswers.answer('per_1', true)
  await crateAnswers.answer('per_2', true, true)
  await crateAnswers.answer('per_3', false)
  expect(replied).toEqual([
    ['per_1', 'once'],
    ['per_2', 'always'],
    ['per_3', 'reject'],
  ])
  expect(invoked).toEqual([])
})
test('Orden’s own approvals still go to the app, an Always in the thread with them (lxorb/orden-issues#2188)', async () => {
  await crateAnswers.answer('q7', true, true)
  expect(invoked).toEqual([['agents_answer', { id: 'q7', allow: true, always: false, inThread: true }]])
})
test('an answer says whether it went through, to OpenCode and to the app alike (lxorb/orden-issues#2168)', async () => {
  for (const id of ['per_9', 'q9']) {
    refused.now = false
    expect(await crateAnswers.answer(id, true), id).toBe(true)
    refused.now = true
    expect(await crateAnswers.answer(id, true), id).toBe(false)
  }
})
