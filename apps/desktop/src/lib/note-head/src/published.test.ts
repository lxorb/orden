import { beforeEach, expect, test, vi } from 'vitest'
import type { AccountDouble, Me } from '../../accounts/test/fakes'

const PAGE = { slug: 'page', url: 'https://orden.so/p/page' }
const world = vi.hoisted(() => ({
  asked: [] as string[],
  refuse: false,
  lost: false,
  pages: Object.create(null) as Record<string, unknown>,
  account: null as AccountDouble | null,
  look: Promise.resolve(),
}))
vi.mock('../../accounts/src/api', async () => {
  const account = (await import('../../accounts/test/fakes')).accountDouble()
  account.loadSpaces = () => Promise.resolve(void world.asked.push('spaces'))
  world.account = account
  const answer = (said: string, published: unknown) => (me: Me, _space: string, note: string) =>
    me.ask(async () => {
      world.asked.push(said)
      const refuse = world.refuse
      if (said === 'look') await world.look
      if (refuse) throw new Error('no')
      if (said === 'look') return { published: world.pages[note] ?? null }
      world.pages[note] = published
      if (world.lost) throw new TypeError('no answer')
      return { published }
    })
  return {
    account,
    api: {
      notePublished: answer('look', null),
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
  world.lost = false
  world.pages = {}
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
  await Promise.resolve()
  world.refuse = false
  await Promise.all([refused, publishing.publish(OTHER)])
  expect(publishing.of('note')).toEqual({ published: null, working: false, error: 'no' })
  expect(publishing.of('other')).toEqual({ published: PAGE, working: false, error: null })
})
test('a publish and an unpublish whose answer is lost show what the server holds, and no error (lxorb/orden-issues#2946)', async () => {
  world.lost = true
  await publishing.publish(NOTE)
  expect(publishing.of('note')).toEqual({ published: PAGE, working: false, error: null })
  await publishing.unpublish(NOTE)
  expect(publishing.of('note')).toEqual({ published: null, working: false, error: null })
})
test('with no server to ask, the error stands until the state is seen to have changed', async () => {
  world.refuse = true
  await publishing.publish(NOTE)
  expect(publishing.of('note').error).toBe('no')
  world.refuse = false
  await publishing.lookAgain(NOTE)
  expect(publishing.of('note').error).toBe('no')
  world.pages.note = PAGE
  await publishing.lookAgain(NOTE)
  expect(publishing.of('note')).toEqual({ published: PAGE, working: false, error: null })
})
test('a note whose state could not be asked says so instead of passing for one that is not published', async () => {
  world.refuse = true
  await publishing.look(NOTE)
  expect(publishing.of('note')).toEqual({ published: undefined, working: false, error: 'could not reach the server' })
  world.refuse = false
  await publishing.look(NOTE)
  expect(publishing.of('note')).toEqual({ published: null, working: false, error: null })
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
  world.pages.other = PAGE
  await publishing.look(OTHER)
  const publish = publishing.publish(NOTE)
  world.account?.signInAs('b')
  await publish
  for (const note of ['note', 'other'])
    expect(publishing.of(note)).toEqual({ published: undefined, working: false, error: null })
})
