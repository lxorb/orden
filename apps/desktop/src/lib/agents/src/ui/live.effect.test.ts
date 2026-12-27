import type { NoticeLead } from '@orden/contracts'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

const shown = vi.hoisted(() => ({
  notices: [] as { title: string; body: string; tag: string; lead: NoticeLead }[],
}))
vi.mock('../../../notify/src/api', () => ({
  notify: (title: string, body: string, tag: string, lead: NoticeLead) =>
    shown.notices.push({ title, body, tag, lead }),
  takeBack: (over: (lead: NoticeLead) => boolean) => {
    shown.notices = shown.notices.filter(({ lead }) => !over(lead))
    return Promise.resolve()
  },
}))
const { FakeCrate } = await import('../fake')
const { ended, start } = await import('./live.svelte')
afterEach(() => {
  ended()
  shown.notices = []
})
describe("an agent's question", () => {
  test('is a notification, once, with the agent and what it asks', async () => {
    const fake = new FakeCrate()
    void fake.hear(start(fake))
    fake.connect('Claude Code')
    await vi.waitFor(() => expect(fake.grants.named('claude-code')).toBe('Claude Code'))
    const asked = fake.ask('claude-code', 'paying', 'Place order on shop.example')
    flushSync()
    flushSync()
    expect(shown.notices.map(({ title, body, tag }) => ({ title, body, tag }))).toEqual([
      {
        title: 'Claude Code',
        body: 'Place order on shop.example',
        tag: `agent-question-${asked.id}`,
      },
    ])
  })
  test('opens the agent session in the Ask panel when pressed', () => {
    const fake = new FakeCrate()
    void fake.hear(start(fake))
    fake.connect('Claude Code')
    const { id } = fake.ask('claude-code', 'paying', 'Place order')
    flushSync()
    expect(shown.notices[0]?.lead).toEqual({ to: 'agent', agent: 'claude-code', approval: id })
  })
  test('is taken back once it has been answered, also when a page before this one showed it (lxorb/orden-issues#3212)', async () => {
    const fake = new FakeCrate()
    fake.connect('Claude Code')
    const waiting = fake.ask('claude-code', 'paying', 'Place order')
    const bodies = () => (flushSync(), shown.notices.map((one) => one.body))
    const lead = { to: 'agent', agent: 'claude-code' } as const
    const [title, tag] = ['Claude Code', 'q']
    shown.notices = [
      { title, tag, body: 'Answered since', lead: { ...lead, approval: 'gone' } },
      { title, tag, body: 'Built', lead },
    ]
    void fake.hear(start(fake))
    await vi.waitFor(() => expect(bodies()).toEqual(['Built', 'Place order']))
    await fake.answer(waiting.id, true, false)
    expect(bodies()).toEqual(['Built'])
  })
  test('is no notification when it is a client asking to pair, which has a bubble', () => {
    const fake = new FakeCrate()
    void fake.hear(start(fake))
    fake.ask('', 'pairing', 'Codex')
    flushSync()
    expect(shown.notices).toEqual([])
  })
})
