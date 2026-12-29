import { beforeEach, describe, expect, test, vi } from 'vitest'
import { call, mail, signIn, testEnv, type TestEnv, rpc } from './harness'

let env: TestEnv
beforeEach(() => {
  env = testEnv()
})
async function firstNote(token: string) {
  const spaces = await call(env, '/v1/spaces', { token })
  const id = spaces.json.spaces[0]?.id ?? ''
  const changes = await call(env, `/v1/spaces/${id}/changes?since=0`, { token })
  const note = changes.json.notes[0]
  if (!note) throw new Error('the account was given no note')
  const fetched = await call(env, `/v1/notes/${note.id}`, { token })
  return { note, content: fetched.json.content }
}
async function signInFrom(email: string, language: string): Promise<string> {
  const logged = await mail(() => call(env, '/v1/auth/code', { body: { email } }))
  const code = /(\d{3}) (\d{3})/.exec(logged)
  if (!code) throw new Error(`no code was sent:\n${logged}`)
  const verified = await call(env, '/v1/auth/verify', {
    body: { email, code: `${code[1]}${code[2]}` },
    headers: { 'accept-language': language },
  })
  return verified.json.token
}
describe('a new account', () => {
  test('owns one space, named and marked so the rail can draw it', async () => {
    const token = await signIn(env, 'a@b.dev')
    const { json } = await call(env, '/v1/spaces', { token })
    expect(json.spaces.map((one) => [one.name, one.icon, one.role])).toEqual([['Notes', 'NotebookPen', 'owner']])
  })
  test('owns a space that has its tree from the first moment, and a note whose pictures are written down', async () => {
    await signIn(env, 'a@b.dev')
    expect(env.db.prepare('select prepared_at = created_at as born from spaces').all()).toEqual([{ born: 1 }])
    expect(env.db.prepare('select epoch, front_rev > 0 as read from notes').all()).toEqual([{ epoch: 1, read: 1 }])
  })
  test('holds one note in it, at the path the browser build also seeds', async () => {
    const token = await signIn(env, 'a@b.dev')
    const { note, content } = await firstNote(token)
    expect(note.path).toBe('Read me.md')
    expect(note.version).toBe(1)
    expect(content).toContain('# Welcome to Orden')
  })
  test('is somewhere the connector can write without being told to make a space', async () => {
    const token = await signIn(env, 'a@b.dev')
    const key = await call(env, '/v1/mcp/token', { token, body: { readOnly: false } })
    const said = await rpc(env, key.json.token, 'tools/call', {
      name: 'write_note',
      arguments: { space: 'Notes', path: 'clip.md', content: 'x' },
    })
    expect(said.json.result.content[0]?.text).toBe('Saved clip.md.')
  })
  test('counts the note it was given against its storage', async () => {
    const token = await signIn(env, 'a@b.dev')
    const usage = await call(env, '/v1/usage', { token })
    expect(usage.json.used).toBeGreaterThan(0)
  })
})
describe('the space a new account is given', () => {
  test('is made once, however often the same address signs in', async () => {
    const token = await signIn(env, 'a@b.dev')
    await signIn(env, 'a@b.dev')
    await signIn(env, 'a@b.dev')
    const { json } = await call(env, '/v1/spaces', { token })
    expect(json.spaces).toHaveLength(1)
    const changes = await call(env, `/v1/spaces/${json.spaces[0]?.id ?? ''}/changes?since=0`, {
      token,
    })
    expect(changes.json.notes).toHaveLength(1)
  })
  test('is made once when a second verify arrives for the same address', async () => {
    const logged = await mail(() => call(env, '/v1/auth/code', { body: { email: 'a@b.dev' } }))
    const code = /(\d{3}) (\d{3})/.exec(logged)
    const sent = { email: 'a@b.dev', code: `${code?.[1]}${code?.[2]}` }
    const first = await call(env, '/v1/auth/verify', { body: sent })
    await call(env, '/v1/auth/verify', { body: sent })
    const { json } = await call(env, '/v1/spaces', { token: first.json.token })
    expect(json.spaces.map((one) => one.name)).toEqual(['Notes'])
  })
  test('is not a second one for an account that already has a space', async () => {
    const token = await signIn(env, 'a@b.dev')
    await call(env, '/v1/spaces', { token, body: { name: 'Work' } })
    const again = await signIn(env, 'a@b.dev')
    const { json } = await call(env, '/v1/spaces', { token: again })
    expect(json.spaces.map((one) => one.name)).toEqual(['Notes', 'Work'])
  })
  test('does not come back for an account that has emptied its rail', async () => {
    const token = await signIn(env, 'a@b.dev')
    const { json } = await call(env, '/v1/spaces', { token })
    await call(env, `/v1/spaces/${json.spaces[0]?.id ?? ''}`, { method: 'DELETE', token })
    const again = await signIn(env, 'a@b.dev')
    expect((await call(env, '/v1/spaces', { token: again })).json.spaces).toEqual([])
  })
  test('comes with the account or not at all, so a sign-in that stopped is given it the next time', async () => {
    const stopped = () => Promise.reject(new Error('the server stopped'))
    const batch = vi.spyOn(env.DB, 'batch').mockImplementation((statements) => {
      for (const one of statements) one.run = stopped
      return stopped()
    })
    await expect(signIn(env, 'a@b.dev')).rejects.toThrow('sign-in failed')
    expect(env.db.prepare('select email from users').all()).toEqual([])
    batch.mockRestore()
    env.db.exec('update login_codes set sent_at = 0')
    const token = await signIn(env, 'a@b.dev')
    expect((await call(env, '/v1/spaces', { token })).json.spaces.map((one) => one.name)).toEqual(['Notes'])
  })
  test('is not worth a sign-in when the store will not take the note', async () => {
    env = testEnv({
      NOTES: {
        put: () => Promise.reject(new Error('no')),
        get: () => Promise.resolve(null),
        delete: () => Promise.resolve(),
      } as unknown as R2Bucket,
    })
    const token = await signIn(env, 'a@b.dev')
    expect(token).toBeTruthy()
    expect((await call(env, '/v1/me', { token })).json.user.email).toBe('a@b.dev')
    const [first] = (await call(env, '/v1/spaces', { token })).json.spaces
    expect(first?.name).toBe('Notes')
    const changes = await call(env, `/v1/spaces/${first?.id ?? ''}/changes?since=0`, { token })
    expect(changes.json.notes).toEqual([])
  })
  test('is not made for an account another sign-in made a moment sooner', async () => {
    env.justBefore(/insert into users/, () =>
      env.db.prepare("insert into users (id, email, created_at) values ('sooner', 'a@b.dev', 1)").run(),
    )
    const token = await signIn(env, 'a@b.dev')
    expect((await call(env, '/v1/me', { token })).json.user.id).toBe('sooner')
    expect(env.db.prepare('select id from spaces').all()).toEqual([])
  })
  test('is asked for again when the database fails for one moment', async () => {
    env.db.exec("create trigger down before insert on spaces begin select raise(abort, 'down'); end")
    await expect(signIn(env, 'a@b.dev')).rejects.toThrow('sign-in failed')
    env.db.exec('drop trigger down')
    expect(env.db.prepare('select email from users').all()).toEqual([])
    env.db.exec('update login_codes set sent_at = 0')
    const token = await signIn(env, 'a@b.dev')
    expect((await call(env, '/v1/spaces', { token })).json.spaces.map((one) => one.name)).toEqual(['Notes'])
  })
})
describe('the note a new account is given', () => {
  test('is in English whatever language the sign-in asked in', async () => {
    const german = await firstNote(await signInFrom('de@b.dev', 'de-DE,de;q=0.9,en;q=0.8'))
    const none = await firstNote(await signInFrom('bare@b.dev', ''))
    expect(german.content).toContain('# Welcome to Orden')
    expect(german.content).toBe(none.content)
  })
  test('shows what markdown does here, which is what it is for', async () => {
    const { content } = await firstNote(await signIn(env, 'a@b.dev'))
    expect(content).toContain('**Bold**')
    expect(content).toContain('*italic*')
    expect(content).toContain('==highlight==')
    expect(content).toContain('$E = mc^2$')
    expect(content).toContain('```js')
    expect(content).toContain('| What | Where |')
  })
  test('comes down through the ordinary routes, like any other note', async () => {
    const token = await signIn(env, 'a@b.dev')
    const { note, content } = await firstNote(token)
    expect(note.seq).toBe(1)
    expect(note.deleted).toBe(false)
    expect(note.size).toBe(new TextEncoder().encode(content).length)
  })
})
