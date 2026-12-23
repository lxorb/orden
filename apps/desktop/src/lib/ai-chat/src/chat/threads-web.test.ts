import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'

vi.mock('../../../platform/src/tauri', async (original) => ({
  ...(await original<object>()),
  invoke: () => Promise.reject(new Error('not here')),
}))
const { deleteThread, listThreads, newThread, writeThread } = await import('./threads')
test('threads written at once in one space are all in its list', async () => {
  const made = Array.from({ length: 12 }, (_, at) => {
    const thread = newThread('space-1', 'anthropic', 'claude-opus-5-5', 'high', 'full')
    thread.title = `Chat ${String(at)}`
    return thread
  })
  await Promise.all(made.map((one) => writeThread(one)))
  const listed = (await listThreads('space-1')).map((one) => one.id).sort()
  expect(listed).toEqual(made.map((one) => one.id).sort())
  const [gone, ...rest] = made
  if (!gone) throw new Error('no thread')
  await Promise.all([deleteThread('space-1', gone.id), ...rest.map((one) => writeThread(one))])
  expect((await listThreads('space-1')).map((one) => one.id).sort()).toEqual(rest.map((one) => one.id).sort())
})
test('a thread is listed with its words for the search', async () => {
  const thread = newThread('space-3', 'anthropic', 'claude-opus-5-5', 'high', 'full')
  const draft = { text: 'What is in\nBirds.md?', attachments: [] }
  thread.turns = [
    { id: 'y1', role: 'you', at: 1, draft, parts: [] },
    {
      id: 'm1',
      role: 'model',
      at: 2,
      parts: [
        { kind: 'thinking', text: 'hm', ms: 40 },
        { kind: 'text', text: 'Herons.' },
      ],
    },
  ]
  await writeThread(thread)
  expect((await listThreads('space-3')).map((one) => one.words)).toEqual(['What is in Birds.md? Herons.'])
})
test('threads two windows write at once in one space are all in its list', async () => {
  vi.resetModules()
  const other = await import('./threads')
  const made = Array.from({ length: 12 }, (_, at) => {
    const thread = newThread('space-2', 'anthropic', 'claude-opus-5-5', 'high', 'full')
    thread.title = `Chat ${String(at)}`
    return thread
  })
  await Promise.all(made.map((one, at) => (at % 2 ? other.writeThread(one) : writeThread(one))))
  expect((await listThreads('space-2')).map((one) => one.id).sort()).toEqual(made.map((one) => one.id).sort())
})
