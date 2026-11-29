import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { subprotocol } from '@orden/rooms'
import { call, invitation, mail, signIn, testEnv, type ShareView, type TestEnv } from './harness'

const OWNER = 'owner@example.com'
const ANN = 'ann@example.com'
let env: TestEnv
let owner: string
let space: string
let note: string
beforeEach(async () => {
  env = testEnv()
  owner = await signIn(env, OWNER)
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Team' } })).json.space.id
  note = (
    await call(env, `/v1/spaces/${space}/notes`, { token: owner, body: { path: 'plan.md', content: '# Plan\n' } })
  ).json.note.id
})
afterEach(() => env.close())
async function standing(email: string, item = '') {
  const { json } = await call<ShareView>(env, `/v1/spaces/${space}/share${item ? `?item=${item}` : ''}`, {
    token: owner,
  })
  return json.members.find((one) => one.email === email)
}
async function openLink(mode: 'open' | 'approval' = 'open', role: 'write' | 'read' = 'write'): Promise<string> {
  const { json } = await call<ShareView>(env, `/v1/spaces/${space}/share/link`, {
    method: 'PUT',
    token: owner,
    body: { role, mode },
  })
  const found = /\/join\/([a-f0-9]+)/.exec(json.link?.url ?? '')?.[1]
  if (!found) throw new Error('no link was made')
  return found
}
const follow = (link: string, token?: string) =>
  call(env, `/v1/join/${link}`, { method: 'POST', ...(token ? { token } : {}) })
function codeIn(said: string): string {
  const found = /(\d{3}) (\d{3})/.exec(said)
  if (!found) throw new Error(`no code was sent:\n${said}`)
  return `${found[1]}${found[2]}`
}
async function secondAddress(token: string, email: string): Promise<void> {
  const said = await mail(() => call(env, '/v1/account/addresses/code', { token, body: { email } }))
  await mail(() => call(env, '/v1/account/addresses', { token, body: { email, code: codeIn(said), as: 'second' } }))
}
describe('a person invited by mail is in, not invited, however they came in', () => {
  test('by just opening the space in the app, without the mailed link, which still works afterwards', async () => {
    const link = await invitation(env, owner, space, ANN, 'write')
    const ann = await signIn(env, ANN)
    expect((await standing(ANN))?.pending).toBe(true)
    expect((await call(env, `/v2/spaces/${space}/feed?since=0`, { token: ann })).status).toBe(200)
    expect(await standing(ANN)).toMatchObject({ pending: false, since: expect.any(Number) })
    expect((await follow(link, ann)).status).toBe(200)
    expect((await standing(ANN))?.pending).toBe(false)
  })
  test('as an admin who opens the space', async () => {
    await invitation(env, owner, space, ANN, 'admin' as 'write')
    const ann = await signIn(env, ANN)
    expect((await call(env, `/v1/spaces/${space}/share`, { token: ann })).status).toBe(200)
    expect(await standing(ANN)).toMatchObject({ admin: true, pending: false })
  })
  test('by opening a note shared on its own', async () => {
    await invitation(env, owner, space, ANN, 'read', note)
    const ann = await signIn(env, ANN)
    await call(env, `/rooms/${note}`, { headers: { upgrade: 'websocket', 'sec-websocket-protocol': subprotocol(ann) } })
    expect((await standing(ANN, note))?.pending).toBe(false)
  })
  test('by following the mailed link', async () => {
    const link = await invitation(env, owner, space, ANN, 'write')
    await follow(link, await signIn(env, ANN))
    expect((await standing(ANN))?.pending).toBe(false)
  })
  test('by an open link', async () => {
    await invitation(env, owner, space, ANN, 'write')
    await follow(await openLink(), await signIn(env, ANN))
    expect((await standing(ANN))?.pending).toBe(false)
  })
  test('by a link that asks first, which lets them straight in', async () => {
    await invitation(env, owner, space, ANN, 'read')
    expect((await follow(await openLink('approval'), await signIn(env, ANN))).json.space.role).toBe('read')
    expect(await standing(ANN)).toMatchObject({ role: 'read', pending: false })
  })
  test('by having come in before the invitation was sent', async () => {
    await follow(await openLink(), await signIn(env, ANN))
    await invitation(env, owner, space, ANN, 'read')
    expect(await standing(ANN)).toMatchObject({ role: 'read', pending: false })
  })
  test('as a guest who then signs in with the invited address', async () => {
    await invitation(env, owner, space, ANN, 'write')
    const guest = (await follow(await openLink('open', 'read'))).json.token
    await signIn(env, ANN, guest)
    expect((await standing(ANN))?.pending).toBe(false)
  })
  test('at another address that becomes the same account', async () => {
    await invitation(env, owner, space, 'ann@work.example', 'write')
    const ann = await signIn(env, ANN)
    await follow(await openLink('open', 'read'), ann)
    await secondAddress(ann, 'ann@work.example')
    const members = (await call<ShareView>(env, `/v1/spaces/${space}/share`, { token: owner })).json.members
    expect(members).toMatchObject([{ email: ANN, role: 'write', pending: false }])
  })
  test('and somebody else following the link leaves the invitation open', async () => {
    const link = await invitation(env, owner, space, ANN, 'write')
    expect((await follow(link, await signIn(env, 'bob@example.com'))).status).toBe(403)
    expect((await standing(ANN))?.pending).toBe(true)
  })
})
