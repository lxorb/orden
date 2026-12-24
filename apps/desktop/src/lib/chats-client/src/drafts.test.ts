import { expect, test, vi } from 'vitest'
import { MemoryCache } from './cache'
import { Drafts } from './drafts'

test('words typed while the drafts cannot be read are on the disk too, and the next start puts them behind the earlier draft (lxorb/orden-issues#2969)', async () => {
  const cache = new MemoryCache()
  const run = async (typed?: string) => {
    const drafts = new Drafts(cache, () => false)
    await drafts.read()
    if (typed) drafts.keep('c', typed)
    await drafts.save()
    return drafts
  }
  await run('begun yesterday')
  const unread = vi.spyOn(cache, 'drafts').mockRejectedValue(new Error('disk busy'))
  ;(await run('typed today')).letGo()
  ;(await run('typed tonight')).letGo()
  unread.mockRestore()
  const whole = 'begun yesterday\n\ntyped today\n\ntyped tonight'
  expect((await run()).of('c')).toBe(whole)
  expect((await cache.drafts()).map(({ chat, text }) => [chat, text])).toEqual([['c', whole]])
})
