import { expect, test, vi } from 'vitest'
import { Matcher } from '@orden/scan/search/match'
import { answerOf, type Query } from '@orden/scan/search/query'
import { newThread } from '../chat/threads'
import type { Thread } from '../../../ai-providers/src/api'
import type { Ended, Panel } from '../commands/types'

const ROOT = vi.hoisted(() => '/vault')
let ended: 'whole' | 'unread' = 'whole'
const NOTES: Record<string, string> = {
  'Inbox/a.md': 'a',
  'Inbox/Deep/e.md': 'e',
  'inbox/f.md': 'f',
  'Old Inbox/b.md': 'b',
  'Projects/Inbox/c.md': 'c',
  'MyInbox/d.md': 'd',
  'Elsewhere/g.md': '#todo',
  ...Object.fromEntries(Array.from({ length: 1_200 }, (_, at) => [`Big Data/${at}.md`, 'x'])),
  'Data/real.md': 'real',
}
vi.mock('../../../workspace/src/api', () => ({
  workspace: {
    spaces: [{ id: 'space', root: ROOT }],
    activeSpace: { id: 'space', root: ROOT },
  },
}))
vi.mock('../../../search/src/api', () => ({
  searched: (_root: string, query: Query, most: number) => {
    const matcher = new Matcher(query)
    const hits = Object.entries(NOTES)
      .flatMap(([relative, body]) =>
        matcher.hits({ path: `${ROOT}/${relative}`, relative, name: relative.replace(/^.*\//, ''), body }, most),
      )
      .slice(0, most)
    return Promise.resolve(answerOf(ended, hits))
  },
}))
const { batch } = await import('./helpers')
const { tasks } = await import('./tasks.svelte')
async function batched(instruction: string, space = 'space'): Promise<string[]> {
  const asked: string[] = []
  const ended: Ended = { stop: 'end', turn: null }
  const host = {
    turn: (_thread: Thread, text: string) => {
      asked.push(/\[\[(.*)\]\]/.exec(text)?.[1] ?? '')
      return Promise.resolve(ended)
    },
    adopt: vi.fn(),
    touched: vi.fn(),
    line: vi.fn(),
  } as unknown as Panel
  await batch(host, newThread(space, 'p', 'm'), instruction)
  return asked.sort()
}
test('/batch over Inbox/ takes only the notes in the folder Inbox', async () => {
  expect(await batched('tag every note in Inbox/ with done')).toEqual(['Inbox/Deep/e', 'Inbox/a', 'inbox/f'])
})
test('/batch in a chat whose space is gone takes no note of the space in front', async () => {
  expect(await batched('tag every note in Inbox/ with done', 'gone')).toEqual([])
})
test('/batch over a folder and a tag takes both, and only those', async () => {
  expect(await batched('tag every note in Projects/Inbox/ and #todo')).toEqual(['Elsewhere/g', 'Projects/Inbox/c'])
})
test('/batch over a short folder still finds it behind many paths that only contain it', async () => {
  expect(await batched('fix every note in Data/')).toEqual(['Data/real'])
})
test('/batch over a search that did not finish says so under its count', async () => {
  const line = vi.fn()
  const host = {
    turn: () => Promise.resolve({ stop: 'error', turn: null }),
    adopt: vi.fn(),
    touched: vi.fn(),
    line,
  } as unknown as Panel
  ended = 'unread'
  await batch(host, newThread('space', 'p', 'm'), 'fix Data/').finally(() => (ended = 'whole'))
  expect(line.mock.calls[0]?.[1]).toBe('↳ fix Data/\n\n✓ 0/1\n\nSome notes could not be read')
})
test('/batch stopped while it looks for its notes starts no helper and says it was stopped', async () => {
  const line = vi.fn()
  const turn = vi.fn()
  const parent = newThread('space', 'p', 'm')
  const batching = batch({ turn, touched: vi.fn(), line } as unknown as Panel, parent, 'fix Data/')
  tasks.stop(parent.id)
  await batching
  expect(turn).not.toHaveBeenCalled()
  expect(line.mock.calls[0]?.[1]).toBe('↳ fix Data/\n\n✓ 0/1\n\nStopped')
})
test('/batch runs helpers of the thread, which its line opens (#1062)', async () => {
  const adopted: Thread[] = []
  const line = vi.fn()
  const ended: Ended = { stop: 'end', turn: null }
  const host = {
    turn: () => Promise.resolve(ended),
    adopt: (thread: Thread) => adopted.push(thread),
    touched: vi.fn(),
    line,
  } as unknown as Panel
  const parent = newThread('space', 'p', 'm')
  await batch(host, parent, 'tag every note in Inbox/ with done')
  expect(adopted).toHaveLength(3)
  expect(adopted.every((one) => one.parent === parent.id)).toBe(true)
  expect(line).toHaveBeenCalledWith(
    parent,
    expect.any(String),
    undefined,
    adopted.map((one) => one.id),
  )
})
test('/batch helpers keep out what the thread keeps out', async () => {
  const adopted: Thread[] = []
  const ended: Ended = { stop: 'end', turn: null }
  const host = {
    turn: () => Promise.resolve(ended),
    adopt: (thread: Thread) => adopted.push(thread),
    touched: vi.fn(),
    line: vi.fn(),
  } as unknown as Panel
  const parent = { ...newThread('space', 'p', 'm', 'auto', 'approve'), without: ['browser_open'], only: ['edit_note'] }
  await batch(host, parent, 'tag every note in Inbox/ with done')
  expect(adopted).toHaveLength(3)
  expect(adopted.every((one) => one.without?.includes('browser_open') && one.mode === 'approve')).toBe(true)
  expect(adopted.every((one) => one.only?.join() === 'edit_note')).toBe(true)
})
