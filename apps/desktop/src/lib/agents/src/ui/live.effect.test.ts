import { flushSync } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

const shown = vi.hoisted(() => ({
  notices: [] as { title: string; body: string; tag: string; lead: unknown }[],
  taken: [] as string[],
}))
vi.mock('../../../notify/src/api', () => ({
  notify: (title: string, body: string, tag: string, lead: unknown) => shown.notices.push({ title, body, tag, lead }),
  unshow: (tag: string) => shown.taken.push(tag),
}))
const { FakeCrate } = await import('../fake')
const { ended, start } = await import('./live.svelte')
afterEach(() => {
  ended()
  shown.notices = []
  shown.taken = []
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
    fake.ask('claude-code', 'paying', 'Place order')
    flushSync()
    expect(shown.notices[0]?.lead).toEqual({ to: 'agent', agent: 'claude-code' })
  })
  test('is taken back once it has been answered', async () => {
    const fake = new FakeCrate()
    void fake.hear(start(fake))
    fake.connect('Claude Code')
    const asked = fake.ask('claude-code', 'paying', 'Place order')
    flushSync()
    await fake.answer(asked.id, true, false)
    flushSync()
    expect(shown.taken).toEqual([`agent-question-${asked.id}`])
  })
  test('is no notification when it is a client asking to pair, which has a bubble', () => {
    const fake = new FakeCrate()
    void fake.hear(start(fake))
    fake.ask('', 'pairing', 'Codex')
    flushSync()
    expect(shown.notices).toEqual([])
  })
})
