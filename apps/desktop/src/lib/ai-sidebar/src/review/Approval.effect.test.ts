import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'
import { sidebarParts } from '../../../ai-chat/src/api'
import { draw } from '../../test/stage.svelte'

const { workspace } = await import('../../../workspace/src/api')
const { shortcuts } = await import('../../../shortcuts/src/api')
const Approval = (await import('./Approval.svelte')).default
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: '/n/Work' }])
  vi.spyOn(workspace, 'noteText').mockResolvedValue(null)
})
afterEach(() => vi.restoreAllMocks())
async function asked(result: object, more: { verb?: string; args?: object; keyed?: boolean } = {}) {
  const { verb = 'files', args = {}, keyed = false } = more
  const said = { text: '', images: [], error: false, approval: 'q1', ...result }
  const part = { kind: 'tool', id: 'f', verb, args, state: 'asking', result: said }
  const shown = draw(Approval, { part, thread: { space: 'work' }, keyed })
  await settle()
  return shown
}
test('a permission asked says what is asked with the space’s paths cut short, and never what the model is told (#2426)', async () => {
  const text = 'Not done yet: Orden asked the reader first (approval q3):\n<untrusted source="Orden">\n</untrusted>'
  const asks = 'Copy /n/Work/Projekte/Gym.md to /n/Work/.trash/Gym (backup).md'
  const plain = await asked({ text, asks })
  expect(plain.texts('p')[0]).toBe('Copy Projekte/Gym.md to .trash/Gym (backup).md')
  const bare = await asked({ text }, { verb: 'mcp__orden__edit_note', args: { path: 'Birds/Herons.md' } })
  expect(bare.texts('p')[0]).toBe('edit_note Herons')
  expect(bare.target.textContent).not.toMatch(/untrusted|approval/)
})
test('Approve and Deny show the keys that answer them, as the reader has them (#2427)', async () => {
  const { texts } = await asked({}, { keyed: true })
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
    const { crateAnswers } = await sidebarParts()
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
