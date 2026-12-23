import { afterEach, expect, test, vi } from 'vitest'
import { draw, model, panel } from '../test/stage.svelte'

const shown = vi.hoisted(() => [] as string[])
vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
vi.mock('@orden/contracts', async (actual) => ({
  ...(await actual<typeof import('@orden/contracts')>()),
  settingsWindow: () => ({ show: (pane: string) => void shown.push(pane) }),
}))
const { ai } = await import('../../ai-providers/src/api')
const Reply = (await import('./Reply.svelte')).default
const PLAN = { id: 'plan', kind: 'claude-code', name: 'Claude Code', model: 'default' }
const KEY = { id: 'key', kind: 'anthropic', name: 'Claude', model: 'claude-sonnet-4-5' }
afterEach(() => vi.restoreAllMocks())
test('a chat at its plan limit asks again with another provider, or offers to add one where there is none (#2414)', () => {
  panel.head = { id: 'c1' }
  panel.provider = PLAN
  panel.resets = { c1: { until: Date.UTC(2026, 10, 22, 19), waiting: false } }
  const turn = model('t1', { kind: 'notice', code: 'error', text: 'Your Claude plan is at its limit.' })
  const limited = (...providers: unknown[]) => {
    vi.spyOn(ai, 'providers', 'get').mockReturnValue(providers as never)
    return draw(Reply, { turn, sources: [], last: true, live: false })
  }
  const two = limited(PLAN, KEY)
  expect(two.button('Ask Claude Code')).toBeUndefined()
  two.button('Ask Claude')?.click()
  expect(panel.retryWith).toHaveBeenCalledWith('key')
  limited(PLAN).button('Add a provider')?.click()
  expect(shown).toEqual(['ai'])
})
