import { expect, test } from 'vitest'
import { sha256 } from '../src/sync-server/src/api'
import { knockOf } from '../src/sync-server-engine/src/rooms/access'
import { engineSpace } from './engine-kit'
import { call, pastGuest } from './harness'

const { at, device, passed } = engineSpace()
const DAY = 24 * 60 * 60 * 1000
const listed = async (token: string) => (await call(at.env, '/v1/spaces', { token })).json

test('a guest who was in a whole space keeps it, writes in it and sends what they wrote (lxorb/orden-issues#1973)', async () => {
  const owner = await device('owner', { 'plan.md': 'one\n\ntwo\n\nthree\n' })
  await passed(owner)
  const guest = await pastGuest(at.env, at.space, 'write', { since: Date.now() - DAY })
  const { spaces, locked } = await listed(guest.token)
  expect(spaces.map((one) => [one.id, one.role])).toEqual([[at.space, 'write']])
  expect(locked).toEqual([])
  const theirs = await device('guest', {}, { token: guest.token, role: 'write' })
  await passed(theirs)
  expect(await theirs.disk.read(`${theirs.root}/plan.md`)).toBe('one\n\ntwo\n\nthree\n')
  await theirs.disk.typed(`${theirs.root}/plan.md`, 'one\n\ntwo\n\nthree, by the guest\n')
  await theirs.engine.foreign(`${theirs.root}/plan.md`)
  await theirs.disk.typed(`${theirs.root}/new.md`, 'made by the guest\n')
  await theirs.engine.created(`${theirs.root}/new.md`, false, 'made by the guest\n')
  await passed(theirs, owner)
  expect(theirs.engine.waiting(at.space)).toBe(false)
  expect(await owner.disk.read(`${owner.root}/plan.md`)).toContain('by the guest')
  expect(await owner.disk.read(`${owner.root}/new.md`)).toBe('made by the guest\n')
})
test.each([
  ['write', 'write', { role: 'write', whole: 1 }],
  ['write', 'read', { role: 'write', whole: 1 }],
  ['read', 'write', { role: 'write', whole: 0 }],
  ['read', 'read', { role: 'read', whole: 0 }],
] as const)('a guest at %s in a whole space and at %s in one note has the stronger', async (role, item, wanted) => {
  await passed(await device('owner', { 'plan.md': 'one\n' }))
  const guest = await pastGuest(at.env, at.space, role, { since: Date.now() - DAY })
  at.env.db
    .prepare(
      `insert into guest_members (space_id, guest_id, item, role, joined_at, created_at)
       select space_id, ?, id, ?, 1, 1 from notes where path = 'plan.md'`,
    )
    .run(guest.id, item)
  const { id } = at.env.db.prepare("select id from notes where path = 'plan.md'").get() as { id: string }
  expect(await knockOf(at.env, id, await sha256(guest.token), '')).toMatchObject(wanted)
})
test('a guest who came later is asked for an account (lxorb/orden-issues#1973)', async () => {
  const guest = await pastGuest(at.env, at.space)
  const { spaces, locked } = await listed(guest.token)
  expect(spaces).toEqual([])
  expect(locked).toEqual([at.space])
  const feed = await call(at.env, `/v1/spaces/${at.space}/changes?since=0`, { token: guest.token })
  expect(feed.status).toBe(404)
})
