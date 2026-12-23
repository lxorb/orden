import { expect, test } from 'vitest'
import app from '../src'
import { type Device, engineSpace, kit } from './engine-kit'
import { call, joined, pastGuest, signIn } from './harness'

const { at, device, passed } = engineSpace()
const words = async (path: string): Promise<string | null> => {
  const { json } = await call(at.env, `/v1/spaces/${at.space}/changes?since=0`, { token: at.token })
  const note = json.notes.find((one) => one.path === path && !one.deleted)
  if (!note) return null
  return (await call(at.env, `/v1/notes/${note.id}`, { token: at.token })).json.content
}
const paths = async () =>
  (await call(at.env, `/v1/spaces/${at.space}/changes?since=0`, { token: at.token })).json.notes
    .filter((one) => !one.deleted)
    .map((one) => one.path)
    .sort()
async function onceGuest() {
  const before = await joined(at.env, at.token, at.space, 'before@example.com', 'write')
  const guest = await pastGuest(at.env, at.space)
  const reaching = { as: before }
  const made = await (
    await kit()
  ).testDevice({
    fetch: async (request) => {
      const headers = new Headers(request.headers)
      headers.set('authorization', `Bearer ${reaching.as}`)
      return await app.fetch(new Request(request, { headers }), at.env)
    },
    token: guest.token,
    name: 'guest',
  })
  const core = made.engine.core
  core.addSpace(at.space, made.root, 'write')
  await core.commit()
  expect(await (await kit()).firstPass(core, core.spaces.get(at.space), null)).toBe(true)
  await at.rooms.settle()
  await passed(made)
  await call(at.env, `/v1/spaces/${at.space}/share/members/before@example.com`, { method: 'DELETE', token: at.token })
  reaching.as = guest.token
  return { made, guest }
}
const edited = async (one: Device, path: string, text: string) => {
  await one.disk.typed(`${one.root}/${path}`, text)
  await one.engine.foreign(`${one.root}/${path}`)
}
async function signedInOver(made: Device, guest: { token: string }) {
  const token = await signIn(at.env, 'guest@example.com', guest.token)
  const k = await kit()
  await made.engine.quit()
  const left = await k.Engine.start(made.engine.core.world, made.store.open())
  const mirrors = await k.mirrorsAsSent(left.core)
  const v1 = mirrors[made.root]
  expect(Object.keys(v1?.notes ?? {}).length).toBeGreaterThan(0)
  const files = Object.fromEntries(
    [...made.disk.files].map(([path, text]) => [path.slice(made.root.length + 1), text] as const),
  )
  const next = await k.testDevice({
    fetch: async (request) => await app.fetch(request, at.env),
    token,
    name: 'account',
    files,
  })
  next.engine.core.addSpace(at.space, next.root, 'write')
  await next.engine.core.commit()
  expect(await k.firstPass(next.engine.core, next.engine.core.spaces.get(at.space), v1)).toBe(true)
  await at.rooms.settle()
  await passed(next)
  return next
}
test('what a guest of the whole space had not sent reaches the space once they sign in (lxorb/orden-issues#1973)', async () => {
  const owner = await device('owner', { 'plan.md': 'one\n\ntwo\n\nthree\n', 'other.md': 'other\n' })
  await passed(owner)
  const { made, guest } = await onceGuest()
  await edited(made, 'plan.md', 'one\n\ntwo\n\nthree, by the guest\n')
  await made.engine.created(`${made.root}/new.md`, false, 'made by the guest\n')
  await made.disk.typed(`${made.root}/new.md`, 'made by the guest\n')
  await made.disk.move(`${made.root}/other.md`, `${made.root}/renamed.md`)
  await made.engine.moved(`${made.root}/other.md`, `${made.root}/renamed.md`)
  for (let tries = 0; tries < 3; tries += 1) {
    await expect(made.engine.pass(at.space)).rejects.toMatchObject({ status: 404 })
  }
  expect(made.engine.waiting(at.space)).toBe(true)
  expect(await made.disk.read(`${made.root}/plan.md`)).toContain('by the guest')
  expect(await words('plan.md')).not.toContain('by the guest')
  await edited(owner, 'plan.md', 'one, by the owner\n\ntwo\n\nthree\n')
  await passed(owner)
  const next = await signedInOver(made, guest)
  expect(next.engine.held.notes).toEqual([])
  expect(await words('plan.md')).toBe('one, by the owner\n\ntwo\n\nthree, by the guest\n')
  expect(await words('new.md')).toBe('made by the guest\n')
  expect(await paths()).toEqual(['new.md', 'plan.md', 'renamed.md'])
})
test('a guest with nothing unsent sends nothing once they sign in (lxorb/orden-issues#1973)', async () => {
  const owner = await device('owner', { 'plan.md': 'one\n' })
  await passed(owner)
  const { made, guest } = await onceGuest()
  expect(made.engine.waiting(at.space)).toBe(false)
  await edited(owner, 'plan.md', 'one, by the owner\n')
  await passed(owner)
  await signedInOver(made, guest)
  expect(await words('plan.md')).toBe('one, by the owner\n')
  expect(await paths()).toEqual(['plan.md'])
})
