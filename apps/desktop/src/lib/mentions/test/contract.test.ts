import { beforeEach, expect, test, vi } from 'vitest'
import { peopleIn, withPeople } from '../src/api'

interface World {
  me: string | null
  others: string[]
  names: Record<string, string>
  signOut: (() => void)[]
}
const world = vi.hoisted((): World => ({
  me: 'me',
  others: ['mira', 'gone'],
  names: { me: 'Ada', mira: 'Mira' },
  signOut: [],
}))
vi.mock('../../accounts/src/api', () => ({
  account: {
    get user() {
      return world.me === null ? null : { id: world.me }
    },
    space: (id: string | null) => (id === 'team' ? { people: world.others } : undefined),
    forgetWithSession: (forget: () => void) => world.signOut.push(forget),
  },
}))
vi.mock('../../sync-store/src/api', () => ({
  sync: { remoteIdFor: (root: string) => (root === '/Team' ? 'team' : null) },
}))
vi.mock('../../profiles/src/api', () => ({
  people: { told: () => Promise.resolve(), called: (id: string) => world.names[id] },
}))
vi.mock('../../faces/src/api', () => ({ Avatar: {} }))
vi.mock('../../platform/src/api', () => ({ mountInTab: vi.fn(), quietly: vi.fn() }))
beforeEach(() => {
  world.me = 'me'
  world.others = ['mira', 'gone']
})
const index = { files: [] } as never

test('nobody can be mentioned outside a shared space, alone in one, or signed out', () => {
  expect(peopleIn(null)).toBeUndefined()
  expect(peopleIn('/Private')).toBeUndefined()
  world.others = []
  expect(peopleIn('/Team')).toBeUndefined()
  world.others = ['mira']
  world.me = null
  expect(peopleIn('/Team')).toBeUndefined()
  expect(withPeople(index, '/Team')).toBe(index)
})
test('in a shared space it is the others and oneself, each offered once their name is known', async () => {
  const here = peopleIn('/Team')
  expect(here?.ids).toEqual(['mira', 'gone', 'me'])
  expect((await here?.offered())?.map(({ id, name }) => [id, name])).toEqual([
    ['mira', 'Mira'],
    ['me', 'Ada'],
  ])
})
test('the same people are the same object, until they change or somebody signs out', () => {
  const here = peopleIn('/Team')
  const placed = withPeople(index, '/Team')
  expect(peopleIn('/Team')).toBe(here)
  expect(placed.people).toBe(here)
  expect(withPeople(index, '/Team')).toBe(placed)
  world.others = ['mira']
  const fewer = peopleIn('/Team')
  expect(fewer?.ids).toEqual(['mira', 'me'])
  expect(withPeople(index, '/Team').people).toBe(fewer)
  for (const forget of world.signOut) forget()
  expect(peopleIn('/Team')).not.toBe(fewer)
})
