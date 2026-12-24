import { beforeEach, expect, test, vi } from 'vitest'
import type { AccountDouble, Me } from '../../accounts/test/fakes'

const PAGE = { slug: 'page', url: 'https://orden.so/p/page' }
const world = vi.hoisted(() => ({
  asked: [] as string[],
  refuse: false,
  account: null as AccountDouble | null,
  look: Promise.resolve(),
}))
vi.mock('../../accounts/src/api', async () => {
  const account = (await import('../../accounts/test/fakes')).accountDouble()
  account.loadSpaces = () => Promise.resolve(void world.asked.push('spaces'))
  world.account = account
  const answer = (said: string, published: unknown) => (me: Me) =>
    me.ask(async () => {
      world.asked.push(said)
      const refuse = world.refuse
      if (said === 'look') await world.look
      if (refuse) throw new Error('no')
      return { published }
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

const NOTE = { space: 'space', note: 'note' }
const OTHER = { space: 'space', note: 'other' }
beforeEach(() => {
  world.refuse = false
  world.look = Promise.resolve()
  world.account?.signInAs('a')
  publishing.forget()
  world.asked = []
})
test('publishing and unpublishing read the spaces again, which carry the published note (lxorb/orden-issues#1924)', async () => {
  await publishing.publish(NOTE)
  expect(publishing.of('note').published).toEqual(PAGE)
  await publishing.unpublish(NOTE)
  expect(publishing.of('note').published).toBeNull()
  expect(world.asked).toEqual(['publish', 'spaces', 'unpublish', 'spaces'])
})
test('a refused publish says so on its own note, and holds up no other', async () => {
  world.refuse = true
  const refused = publishing.publish(NOTE)
  world.refuse = false
  await Promise.all([refused, publishing.publish(OTHER)])
  expect(publishing.of('note')).toEqual({ published: undefined, working: false, error: 'no' })
  expect(publishing.of('other')).toEqual({ published: PAGE, working: false, error: null })
})
test('a look answered after the note was unpublished does not show it as published', async () => {
  let answer = () => undefined as unknown
  world.look = new Promise((done) => (answer = () => done()))
  const look = publishing.look(NOTE)
  await publishing.unpublish(NOTE)
  answer()
  await look
  expect(publishing.of('note').published).toBeNull()
})
test('what one account has published is not shown to the next, even when its answer comes late', async () => {
  await publishing.look(OTHER)
  const publish = publishing.publish(NOTE)
  world.account?.signInAs('b')
  await publish
  for (const note of ['note', 'other'])
    expect(publishing.of(note)).toEqual({ published: undefined, working: false, error: null })
})
