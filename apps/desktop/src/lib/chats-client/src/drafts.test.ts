import { expect, test } from 'vitest'
import { MemoryCache } from './cache'
import { Drafts } from './drafts'
import { pollKeyOf } from './shapes'

function slowly() {
  const waiting: { done: () => void; fail: (error: Error) => void }[] = []
  const queued = () => new Promise<void>((done, fail) => waiting.push({ done, fail }))
  return { waiting, queued }
}
test('every send takes the words of its moment, and what is typed meanwhile stays (lxorb/orden-issues#2652)', async () => {
  const cache = new MemoryCache()
  const drafts = new Drafts(cache)
  const { waiting, queued } = slowly()
  drafts.keep('chat', 'one')
  const first = drafts.hand('chat', queued)
  expect(drafts.of('chat')).toBe('')
  drafts.keep('chat', 'two')
  const second = drafts.hand('chat', queued)
  drafts.keep('chat', 'three')
  await drafts.save()
  expect((await cache.drafts()).map((one) => one.text)).toEqual(['one\n\ntwo\n\nthree'])
  for (const one of waiting) one.done()
  await Promise.all([first, second])
  expect(drafts.of('chat')).toBe('three')
})
test('sends that fail give their words back in the order they were written', async () => {
  const drafts = new Drafts(null)
  const { waiting, queued } = slowly()
  const sent = ['ok', 'two', 'ok'].map((words) => {
    drafts.keep('chat', words)
    return drafts.hand('chat', queued).catch(() => undefined)
  })
  drafts.keep('chat', 'four')
  waiting[2]?.done()
  waiting[1]?.fail(new Error('disk full'))
  waiting[0]?.fail(new Error('disk full'))
  await Promise.all(sent)
  expect(drafts.of('chat')).toBe('ok\n\ntwo\n\nfour')
})
test('a poll that fails while the next one is written leaves the next one whole', async () => {
  const drafts = new Drafts(null)
  const { waiting, queued } = slowly()
  const key = pollKeyOf('chat')
  drafts.keep(key, '{"question":"one"}')
  const sent = drafts.hand(key, queued).catch(() => undefined)
  drafts.keep(key, '{"question":"two"}')
  waiting[0]?.fail(new Error('disk full'))
  await sent
  expect(drafts.of(key)).toBe('{"question":"two"}')
})
