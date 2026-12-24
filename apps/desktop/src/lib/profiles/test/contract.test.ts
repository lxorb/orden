import { expect, test, vi } from 'vitest'
import { changeProfile, people } from '../src/api'

const hash = 'a'.repeat(64)
const said = [
  {
    id: 'u1',
    name: 'Ada',
    avatar: { s: hash, l: hash },
    pronouns: 7,
    status: { emoji: 'x', text: 'away', until: 'soon' },
    presence: 'busy',
  },
  { id: 'u2', name: 'B', avatar: { s: 'short', l: hash } },
  { id: 'u3' },
]
const signedIn: { me: string | null } = vi.hoisted(() => ({ me: 'token' }))
vi.mock('../../accounts/src/api', async (actual) => ({
  ...(await actual<object>()),
  account: {
    get me() {
      return signedIn.me
    },
    user: null,
    forgetWithSession: () => undefined,
  },
  request: () => Promise.resolve({ people: said }),
}))

test('a person is read from the server with only the fields that are shaped right', async () => {
  for (const { id } of said) people.of(id)
  await vi.waitFor(() => expect(people.known.u1).toBeDefined())
  expect(people.known.u1).toEqual({
    id: 'u1',
    name: 'Ada',
    avatar: { s: hash, l: hash },
    bio: null,
    status: { emoji: 'x', text: 'away', until: null, quiet: false },
    zone: null,
    presence: 'offline',
  })
  expect(people.known.u2?.avatar).toBeNull()
  expect(people.known).not.toHaveProperty('u3')
})
test('nobody changes a profile signed out', async () => {
  signedIn.me = null
  await expect(changeProfile({ bio: 'Writes things' })).rejects.toThrow('sign in first')
})
