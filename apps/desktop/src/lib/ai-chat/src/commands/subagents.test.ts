import { expect, test, vi } from 'vitest'
import { newThread } from '../chat/threads'
import type { Thread } from '../../../ai-providers/src/chat/types'
import type { Host } from '../commands/host'
import type { Ended } from '../commands/types'

vi.mock('../../../workspace/src/api', () => ({
  workspace: {
    spaces: [{ id: 'space', root: '/vault' }],
    activeSpace: null,
    leftOutOf: () => [],
  },
}))
const { fork, research, subtask } = await import('./helpers')
function hosted(stop: Ended['stop'] = 'end') {
  const adopted: Thread[] = []
  const lines: { text: string; code?: string | undefined; threads?: readonly string[] }[] = []
  const ended: Ended = { stop, turn: null, usage: null }
  const host = {
    turn: () => Promise.resolve(ended),
    adopt: (thread: Thread) => adopted.push(thread),
    touched: vi.fn(),
    line: (_thread: Thread, text: string, code?: string, threads?: readonly string[]) =>
      lines.push({ text, code, ...(threads ? { threads } : {}) }),
  } as unknown as Host
  return { host, adopted, lines }
}
function parent(): Thread {
  const thread = newThread('space', 'p', 'm')
  thread.title = 'Serie 6'
  thread.turns = [{ id: 'y1', role: 'you', at: 1, parts: [] }]
  return thread
}
test('/subtask and /deep-research run a helper of the parent, which their line opens', async () => {
  const { host, adopted, lines } = hosted()
  const from = parent()
  await subtask(host, from, 'check the proof')
  await research(host, from, 'who proved it')
  expect(adopted.map((one) => one.parent)).toEqual([from.id, from.id])
  expect(lines.map((one) => one.threads)).toEqual([[adopted[0]?.id], [adopted[1]?.id]])
})
test('a stopped /subtask or /deep-research says so in the chat (lxorb/orden-issues#2031)', async () => {
  const { host, adopted, lines } = hosted('stopped')
  await subtask(host, parent(), 'check the proof')
  await research(host, parent(), 'who proved it')
  expect(lines).toEqual(adopted.map((one) => ({ text: '', code: 'stopped', threads: [one.id] })))
})
test('/fork leaves a chat of the reader’s own, even of a helper', () => {
  const { host, adopted } = hosted()
  const helper = { ...parent(), parent: 'above' }
  fork(host, helper, '')
  expect(adopted[0]).not.toHaveProperty('parent')
})
test('a helper the slash commands start keeps out what its parent keeps out, in no wider a mode', async () => {
  const { host, adopted } = hosted()
  const from = { ...parent(), mode: 'plan' as const, without: ['browser_open', 'edit_note'], only: ['read_note'] }
  await subtask(host, from, 'check the proof')
  await research(host, from, 'who proved it')
  fork(host, from, 'go on')
  await vi.waitFor(() => expect(adopted).toHaveLength(3))
  for (const one of adopted) {
    expect(one.without).toEqual(expect.arrayContaining(['browser_open', 'edit_note']))
    expect(one.mode).toBe('plan')
    expect(one.only).toEqual(['read_note'])
  }
})
