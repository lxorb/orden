import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { call, joined, signIn, testEnv, type TestEnv } from './harness'

let env: TestEnv
let owner: string
let space: string
const ids: Record<string, string> = {}
async function makeNote(path: string): Promise<string> {
  const made = await call(env, `/v1/spaces/${space}/notes`, { token: owner, body: { path, content: '# Words\n' } })
  ids[path] = made.json.note.id
  return made.json.note.id
}
async function linked(token = owner): Promise<{ sharedItems: string[]; linkedItems: string[] }> {
  const listed = await call(env, '/v1/spaces', { token })
  const mine = listed.json.spaces.find((one) => one.id === space)
  return { sharedItems: mine?.sharedItems ?? [], linkedItems: mine?.linkedItems ?? [] }
}
const link = (item: string, role: 'read' | 'write', mode: 'open' | 'approval') =>
  call(env, `/v1/spaces/${space}/share/link?item=${item}`, { method: 'PUT', token: owner, body: { role, mode } })
const unlink = (item: string) =>
  call(env, `/v1/spaces/${space}/share/link?item=${item}`, { method: 'DELETE', token: owner })
beforeEach(async () => {
  env = testEnv()
  owner = await signIn(env, 'owner@example.com')
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Plans' } })).json.space.id
  for (const path of ['A/A.md', 'A/B.md', 'A/C.md', 'page.md', 'plan.md']) await makeNote(path)
})
afterEach(() => env.close())
describe('the notes a space lists as having their own link (lxorb/orden-issues#1924)', () => {
  test('hold a note shared to anyone with the link, to read or to write', async () => {
    await link(ids['A/A.md'] ?? '', 'read', 'open')
    await link(ids['plan.md'] ?? '', 'write', 'open')
    expect((await linked()).linkedItems.sort()).toEqual([ids['A/A.md'], ids['plan.md']].sort())
  })
  test('and not a note whose link asks first', async () => {
    await link(ids['plan.md'] ?? '', 'read', 'approval')
    expect((await linked()).linkedItems).toEqual([])
  })
  test('and not a note shared only by invitation, though it is still shared', async () => {
    await joined(env, owner, space, 'friend@example.com', 'write', { item: ids['plan.md'] ?? '' })
    expect(await linked()).toEqual({ sharedItems: [ids['plan.md']], linkedItems: [] })
  })
  test('and not the subnotes below a linked note, unless one has a link of its own', async () => {
    await link(ids['A/A.md'] ?? '', 'read', 'open')
    expect((await linked()).linkedItems).toEqual([ids['A/A.md']])
    await link(ids['A/C.md'] ?? '', 'read', 'open')
    expect((await linked()).linkedItems.sort()).toEqual([ids['A/A.md'], ids['A/C.md']].sort())
  })
  test('and not any note when the whole space has the link or its members', async () => {
    await call(env, `/v1/spaces/${space}/share/link`, {
      method: 'PUT',
      token: owner,
      body: { role: 'read', mode: 'open' },
    })
    await joined(env, owner, space, 'member@example.com', 'write')
    expect((await linked()).linkedItems).toEqual([])
  })
  test('hold a published note until it is unpublished', async () => {
    const page = ids['page.md'] ?? ''
    expect(
      (await call(env, `/v1/spaces/${space}/publish/${page}`, { method: 'PUT', token: owner, body: {} })).status,
    ).toBe(200)
    expect((await linked()).linkedItems).toEqual([page])
    await call(env, `/v1/spaces/${space}/publish/${page}`, { method: 'DELETE', token: owner })
    expect((await linked()).linkedItems).toEqual([])
  })
  test('lose a note the moment its link is taken back or made to ask first', async () => {
    const plan = ids['plan.md'] ?? ''
    await link(plan, 'read', 'open')
    await link(plan, 'read', 'approval')
    expect((await linked()).linkedItems).toEqual([])
    await link(plan, 'write', 'open')
    await unlink(plan)
    expect((await linked()).linkedItems).toEqual([])
  })
  test('are listed for a member of the space too', async () => {
    const writer = await joined(env, owner, space, 'writer@example.com', 'write')
    await link(ids['plan.md'] ?? '', 'read', 'open')
    expect((await linked(writer)).linkedItems).toEqual([ids['plan.md']])
  })
})
