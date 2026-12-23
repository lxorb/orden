import { beforeEach, expect, test, vi } from 'vitest'
import type { AccountDouble, Me } from '../../accounts/test/fakes'

const PAGE = { slug: 'page', url: 'https://orden.so/p/page' }
const world = vi.hoisted(() => ({
  asked: [] as string[],
  refuse: false,
  account: null as AccountDouble | null,
}))
vi.mock('../../accounts/src/api', async () => {
  const account = (await import('../../accounts/test/fakes')).accountDouble()
  account.loadSpaces = () => Promise.resolve(void world.asked.push('spaces'))
  world.account = account
  const answer = (said: string, published: unknown) => (me: Me) =>
    me.ask(() => {
      world.asked.push(said)
      return world.refuse ? Promise.reject(new Error('no')) : Promise.resolve({ published })
    })
  return {
    account,
    api: {
      notePublished: answer('look', PAGE),
      publishNote: answer('publish', PAGE),
      unpublishNote: answer('unpublish', null),
    },
  }
})
const { publishing } = await import('./published.svelte')

beforeEach(() => {
  world.refuse = false
  world.account?.signInAs('a')
  publishing.forget()
  world.asked = []
})
test('publishing and unpublishing read the spaces again, which carry the published note (lxorb/orden-issues#1924)', async () => {
  await publishing.publish('space', 'note')
  expect(publishing.of('note')).toEqual(PAGE)
  await publishing.unpublish('space', 'note')
  expect(publishing.of('note')).toBeNull()
  expect(world.asked).toEqual(['publish', 'spaces', 'unpublish', 'spaces'])
})
test('a refused publish changes nothing and says so', async () => {
  world.refuse = true
  await publishing.publish('space', 'note')
  expect(world.asked).toEqual(['publish'])
  expect(publishing.error).toBe('no')
})
test('what one account has published is not shown to the next, even when its answer comes late', async () => {
  await publishing.look('space', 'first')
  const publish = publishing.publish('space', 'second')
  world.account?.signInAs('b')
  await publish
  expect([publishing.of('first'), publishing.of('second'), publishing.working]).toEqual([null, null, null])
  expect(publishing.error).toBeFalsy()
})
