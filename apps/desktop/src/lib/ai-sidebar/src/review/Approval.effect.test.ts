import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'
import type { Ask } from '../../../agent-protocol/src/api'
import { draw } from '../../test/stage.svelte'

const { agentMarks, workspace } = await import('../../../workspace/src/api')
const { shortcuts } = await import('../../../shortcuts/src/api')
const { chat, crateAnswers } = await import('../../../ai-chat/src/late')
const Approval = (await import('./Approval.svelte')).default
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: '/n/Work' }])
  vi.spyOn(chat, 'spaceOf').mockReturnValue('work')
})
afterEach(() => vi.restoreAllMocks())
async function asked(more: Partial<Ask> = {}) {
  const ask = { id: 'q1', thread: 't1', summary: 'Run ls', ...more }
  agentMarks.ofAgents = [ask]
  const shown = draw(Approval, { ask })
  await settle()
  return shown
}
test('a permission asked says what is asked with the space’s paths cut short (#2426)', async () => {
  const { texts } = await asked({ summary: 'Copy /n/Work/Projekte/Gym.md to /n/Work/.trash/Gym (backup).md' })
  expect(texts('p')[0]).toBe('Copy Projekte/Gym.md to .trash/Gym (backup).md')
})
test('Approve and Deny show the keys that answer them, as the reader has them (#2427)', async () => {
  chat.head = { id: 't1' } as never
  const { texts } = await asked()
  const keys = () => texts('.answers .orden-keys')
  expect(keys()).toEqual([shortcuts.keys('ai.approve'), shortcuts.keys('ai.deny')])
  shortcuts.set('ai.approve', 'Alt-j')
  await settle()
  expect(keys()[0]).toBe(shortcuts.hint('ai.approve'))
  shortcuts.reset('ai.approve')
})
test.each([
  ['sent', () => Promise.resolve(true), false],
  ['refused', () => Promise.resolve(false), true],
  ['lost', () => Promise.reject(new Error('the reply could not be sent')), true],
])(
  'an answer that was %s leaves the card answered, or free to be answered again, Always too (lxorb/orden-issues#2168, #2188)',
  async (_, outcome, freed) => {
    const send = vi.spyOn(crateAnswers, 'answer').mockImplementation(outcome)
    const { target } = await asked({ category: 'writing' })
    const buttons = () => [...target.querySelectorAll<HTMLButtonElement>('.answers button')]
    buttons()[2]?.click()
    await settle()
    expect(buttons().map((one) => one.disabled)).toEqual([!freed, !freed, !freed])
    buttons()[1]?.click()
    await settle()
    expect(send.mock.calls).toEqual([['q1', false, false], ...(freed ? [['q1', true, true]] : [])])
  },
)
