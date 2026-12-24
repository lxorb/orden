import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { type Answer, call, mail, signIn, type TestEnv, testEnv } from './harness'

interface Addresses {
  email: string
  second: string | null
  error?: string
}
let env: TestEnv
let token: string
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, 'ann@example.com')
})
afterEach(() => env.close())
function codeIn(said: string): string {
  const found = /(\d{3}) (\d{3})/.exec(said)
  if (!found) throw new Error(`no code was sent:\n${said}`)
  return `${found[1]}${found[2]}`
}
function undoIn(said: string): string {
  const undo = /\/v1\/account\/undo\/([a-f0-9]+)/.exec(said)?.[1]
  if (!undo) throw new Error(`no way back was sent:\n${said}`)
  return undo
}
async function confirmed(
  email: string,
  as: 'primary' | 'second',
  by = token,
): Promise<{ answer: Answer<Addresses>; mailed: string }> {
  const said = await mail(() => call(env, '/v1/account/addresses/code', { token: by, body: { email } }))
  const got: Answer<Addresses>[] = []
  const mailed = await mail(async () => {
    got.push(
      await call<Addresses>(env, '/v1/account/addresses', {
        token: by,
        body: { email, code: codeIn(said), as },
      }),
    )
  })
  const [answer] = got
  if (!answer) throw new Error('no answer')
  return { answer, mailed }
}
const idOf = async (as: string): Promise<string> => (await call(env, '/v1/me', { token: as })).json.user.id
const memberRows = () => env.db.prepare('select email from space_members order by email').all() as { email: string }[]
describe('a second address (#2029)', () => {
  test('is added once its code is given, and signs in to the same account', async () => {
    const { answer } = await confirmed('ann@work.example', 'second')
    expect(answer.json).toEqual({ email: 'ann@example.com', second: 'ann@work.example' })
    const again = await signIn(env, 'ann@work.example')
    expect(await idOf(again)).toBe(await idOf(token))
    expect(env.db.prepare('select count(*) as n from users').get()).toEqual({ n: 1 })
  })
  test('is told to the account’s own address, with a way back to the addresses it had', async () => {
    await confirmed('ann@home.example', 'second')
    const { mailed } = await confirmed('ann@work.example', 'second')
    expect(mailed).toContain('[mail] ann@example.com - Your Orden address was changed')
    expect(mailed).toContain('now signs in with ann@work.example as well as this address')
    expect((await call(env, `/v1/account/undo/${undoIn(mailed)}`, { method: 'POST' })).status).toBe(200)
    const back = await signIn(env, 'ann@example.com')
    expect((await call<Addresses>(env, '/v1/account/addresses', { token: back })).json).toEqual({
      email: 'ann@example.com',
      second: 'ann@home.example',
    })
  })
  test('is refused with a wrong code, and nothing changes', async () => {
    await mail(() => call(env, '/v1/account/addresses/code', { token, body: { email: 'ann@work.example' } }))
    const wrong = await call<Addresses>(env, '/v1/account/addresses', {
      token,
      body: { email: 'ann@work.example', code: '000000', as: 'second' },
    })
    expect(wrong.status).toBe(400)
    expect((await call<Addresses>(env, '/v1/account/addresses', { token })).json.second).toBeNull()
  })
  test('becomes the primary, and the old one becomes the second', async () => {
    await confirmed('ann@work.example', 'second')
    const swapped: Answer<Addresses>[] = []
    const mailed = await mail(async () => {
      swapped.push(
        await call<Addresses>(env, '/v1/account/addresses/second/primary', {
          token,
          method: 'POST',
        }),
      )
    })
    expect(mailed).toContain('Your Orden address was changed')
    expect(swapped[0]?.json).toEqual({ email: 'ann@work.example', second: 'ann@example.com' })
    expect(await idOf(await signIn(env, 'ann@example.com'))).toBe(await idOf(token))
  })
  test('is taken away, and then signs in to an account of its own', async () => {
    await confirmed('ann@work.example', 'second')
    const takenAway = () => call<Addresses>(env, '/v1/account/addresses/second', { token, method: 'DELETE' })
    const mailed = await mail(async () => {
      expect((await takenAway()).json.second).toBeNull()
    })
    expect(mailed).toContain('this address only, no longer with ann@work.example')
    expect((await takenAway()).status).toBe(200)
    expect((await call(env, `/v1/account/undo/${undoIn(mailed)}`)).text).toContain(
      'goes back to signing in with ann@example.com and ann@work.example.',
    )
    expect(await idOf(await signIn(env, 'ann@work.example'))).not.toBe(await idOf(token))
  })
  test.each([
    ['POST', '/second/primary'],
    ['DELETE', '/second'],
  ])('is left as it is by a %s of %s while the address was changed elsewhere', async (method, path) => {
    await confirmed('ann@work.example', 'second')
    env.justBefore(/update users set email/, () => env.db.exec("update users set email = 'ann@else.example'"))
    const late = await call<Addresses>(env, `/v1/account/addresses${path}`, { token, method })
    expect([late.status, late.json.error]).toEqual([409, expect.stringContaining('changed meanwhile')])
    expect((await call<Addresses>(env, '/v1/account/addresses', { token })).json).toEqual({
      email: 'ann@else.example',
      second: 'ann@work.example',
    })
  })
  test('is not put back by a change under way while the owner undoes it, nor swapped once the second one is another', async () => {
    const undo = undoIn((await confirmed('ann@work.example', 'second')).mailed)
    const swap = () => call(env, '/v1/account/addresses/second/primary', { token, method: 'POST' })
    env.beforeBatch(/update users set email/, async () => {
      env.db.exec("update user_addresses set email = 'ann@else.example'")
    })
    expect((await swap()).status).toBe(409)
    env.beforeBatch(/update users set email/, async () => {
      expect((await call(env, `/v1/account/undo/${undo}`, { method: 'POST' })).status).toBe(200)
      env.db
        .prepare('insert into user_addresses (email, user_id, created_at) values (?, ?, 1)')
        .run('ann@else.example', (env.db.prepare('select id from users').get() as { id: string }).id)
    })
    expect((await swap()).status).toBe(409)
    expect(env.db.prepare('select email from users').get()).toEqual({ email: 'ann@example.com' })
  })
  test('opens the account no more once it was taken away, not even for a sign-in under way', async () => {
    await confirmed('ann@work.example', 'second')
    env.beforeBatch(/insert into sessions/, async () => {
      const gone = await call(env, '/v1/account/addresses/second', { token, method: 'DELETE' })
      expect(gone.status).toBe(200)
    })
    await expect(signIn(env, 'ann@work.example')).rejects.toThrow('that code has expired')
    expect(env.db.prepare('select count(*) as many from sessions').get()).toEqual({ many: 1 })
  })
  test('that belongs to another account is refused, before the code and after it', async () => {
    const bob = await signIn(env, 'bob@example.com')
    const asked = await call<Addresses>(env, '/v1/account/addresses/code', {
      token,
      body: { email: 'bob@example.com' },
    })
    expect(asked.status).toBe(409)
    const said = await mail(() =>
      call(env, '/v1/account/addresses/code', { token, body: { email: 'shared@example.com' } }),
    )
    env.db
      .prepare('insert into user_addresses (email, user_id, created_at) values (?, ?, 1)')
      .run('shared@example.com', await idOf(bob))
    const late = await call<Addresses>(env, '/v1/account/addresses', {
      token,
      body: { email: 'shared@example.com', code: codeIn(said), as: 'second' },
    })
    expect(late.status).toBe(409)
    expect(late.json.error).toBe('that address belongs to another account')
  })
  test('an invite sent to it, before or after it was added, reaches the account', async () => {
    const bob = await signIn(env, 'bob@example.com')
    const space = (await call(env, '/v1/spaces', { token: bob, body: { name: 'Team' } })).json.space.id
    const other = (await call(env, '/v1/spaces', { token: bob, body: { name: 'Other' } })).json.space.id
    const invite = (id: string) =>
      mail(() =>
        call(env, `/v1/spaces/${id}/share/invite`, {
          token: bob,
          body: { email: 'ann@work.example', role: 'write' },
        }),
      )
    await invite(space)
    expect(memberRows()).toEqual([{ email: 'ann@work.example' }])
    await confirmed('ann@work.example', 'second')
    expect(memberRows()).toEqual([{ email: 'ann@example.com' }])
    await invite(other)
    expect(memberRows()).toEqual([{ email: 'ann@example.com' }, { email: 'ann@example.com' }])
  })
})
describe('two addresses that were each let in to the same place', () => {
  test('become one account that keeps the most either was given', async () => {
    const bob = await signIn(env, 'bob@example.com')
    const space = (await call(env, '/v1/spaces', { token: bob, body: { name: 'Team' } })).json.space.id
    for (const [email, role] of [
      ['ann@example.com', 'read'],
      ['ann@work.example', 'write'],
    ]) {
      await mail(() => call(env, `/v1/spaces/${space}/share/invite`, { token: bob, body: { email, role } }))
    }
    const vault = env.db.prepare(
      'insert into pass_members (vault_id, email, role, state, key, key_version, seq) values (?, ?, ?, ?, ?, 1, ?)',
    )
    vault.run('v1', 'ann@work.example', 'manager', 'active', 'sealed', 1)
    vault.run('v1', 'ann@example.com', 'viewer', 'pending', null, 2)
    vault.run('v2', 'ann@example.com', 'editor', 'active', 'own', 3)
    vault.run('v2', 'ann@work.example', 'viewer', 'pending', null, 4)
    await confirmed('ann@work.example', 'second')
    expect(env.db.prepare('select email, role from space_members').all()).toEqual([
      { email: 'ann@example.com', role: 'write' },
    ])
    expect(
      env.db.prepare('select vault_id, email, role, state, key from pass_members order by vault_id').all(),
    ).toEqual([
      { vault_id: 'v1', email: 'ann@example.com', role: 'manager', state: 'active', key: 'sealed' },
      { vault_id: 'v2', email: 'ann@example.com', role: 'editor', state: 'active', key: 'own' },
    ])
  })
  test('ask for nothing the other one was given', async () => {
    const bob = await signIn(env, 'bob@example.com')
    const space = (await call(env, '/v1/spaces', { token: bob, body: { name: 'Team' } })).json.space.id
    const body = { email: 'ann@example.com', role: 'read' }
    await mail(() => call(env, `/v1/spaces/${space}/share/invite`, { token: bob, body }))
    env.db
      .prepare(
        "insert into space_requests (space_id, email, role, created_at) values (?, 'ann@work.example', 'read', ?)",
      )
      .run(space, Date.now())
    await confirmed('ann@work.example', 'second')
    expect(env.db.prepare('select email from space_requests').all()).toEqual([])
    expect(memberRows()).toEqual([{ email: 'ann@example.com' }])
  })
})
describe('changing the address (#2029)', () => {
  test('takes the new one once confirmed, moves what was shared, and tells the old one how to undo', async () => {
    const bob = await signIn(env, 'bob@example.com')
    const space = (await call(env, '/v1/spaces', { token: bob, body: { name: 'Team' } })).json.space.id
    await mail(() =>
      call(env, `/v1/spaces/${space}/share/invite`, {
        token: bob,
        body: { email: 'ann@example.com', role: 'write' },
      }),
    )
    const { answer, mailed } = await confirmed('ann@new.example', 'primary')
    expect(answer.json).toEqual({ email: 'ann@new.example', second: null })
    expect(memberRows()).toEqual([{ email: 'ann@new.example' }])
    expect(mailed).toContain('ann@example.com')
    expect(mailed).toContain('Your Orden address was changed')
    const undo = undoIn(mailed)
    expect((await call(env, `/v1/account/undo/${undo}`)).status).toBe(200)
    expect((await call<Addresses>(env, '/v1/account/addresses', { token })).json.email).toBe('ann@new.example')
    const undone = await call(env, `/v1/account/undo/${undo}`, { method: 'POST' })
    expect(undone.status).toBe(200)
    expect(memberRows()).toEqual([{ email: 'ann@example.com' }])
    expect((await call(env, '/v1/me', { token })).status).toBe(401)
    expect((await call(env, `/v1/account/undo/${undo}`, { method: 'POST' })).status).toBe(404)
  })
  test('undone gives back every address and signs every device out, whatever changed since', async () => {
    await confirmed('ann@home.example', 'second')
    const first = undoIn((await confirmed('ann@new.example', 'primary')).mailed)
    env.db.exec('update cached set until = until - 1000')
    const later = undoIn((await confirmed('ann@newer.example', 'primary')).mailed)
    await call(env, '/v1/account/addresses/second', { token, method: 'DELETE' })
    expect((await call(env, `/v1/account/undo/${first}`, { method: 'POST' })).status).toBe(200)
    expect((await call(env, '/v1/me', { token })).status).toBe(401)
    expect((await call(env, `/v1/account/undo/${later}`, { method: 'POST' })).status).toBe(404)
    const back = await signIn(env, 'ann@home.example')
    expect((await call<Addresses>(env, '/v1/account/addresses', { token: back })).json).toEqual({
      email: 'ann@example.com',
      second: 'ann@home.example',
    })
  })
  test('is undone in one step: where any part of it fails nothing has changed, and the link still works', async () => {
    const undo = undoIn((await confirmed('ann@new.example', 'primary')).mailed)
    const press = () => call(env, `/v1/account/undo/${undo}`, { method: 'POST' })
    env.db.exec("create trigger down before delete on cached begin select raise(abort, 'down'); end")
    expect((await press()).status).toBe(500)
    expect((await call<Addresses>(env, '/v1/account/addresses', { token })).json.email).toBe('ann@new.example')
    env.db.exec('drop trigger down')
    expect((await press()).status).toBe(200)
    expect((await call(env, '/v1/me', { token })).status).toBe(401)
  })
  test('to an address another account holds is refused, and the account keeps its own', async () => {
    await signIn(env, 'bob@example.com')
    const asked = await call<Addresses>(env, '/v1/account/addresses/code', {
      token,
      body: { email: 'bob@example.com' },
    })
    expect(asked.status).toBe(409)
    expect((await call<Addresses>(env, '/v1/account/addresses', { token })).json.email).toBe('ann@example.com')
  })
  test('is refused by the database itself where two accounts race for one address', () => {
    const insert = (id: string, email: string) =>
      env.db.prepare('insert into user_addresses (email, user_id, created_at) values (?, ?, 1)').run(email, id)
    expect(() => insert('somebody', 'ann@example.com')).toThrow(/address taken/)
    insert('somebody', 'free@example.com')
    expect(() =>
      env.db.prepare('insert into users (id, email, created_at) values (?, ?, 1)').run('another', 'free@example.com'),
    ).toThrow(/address taken/)
  })
})
