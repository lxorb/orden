import { describe, expect, test } from 'vitest'
import { call, joined, type ShareView, signIn } from './harness'
import { spaceField } from './space-field'

const { at, put, listed, kept } = spaceField('bookmarks')
const note = { kind: 'note', path: 'Read me.md', text: '' }
const folder = { kind: 'folder', path: 'Work', text: '' }
const heading = { kind: 'heading', path: 'Read me.md', text: 'Why it works' }
const search = { kind: 'search', path: '', text: 'tea' }
kept([], [note, folder, heading, search], [folder, note])
describe("a space's bookmarks", () => {
  test('keep only the fields a bookmark has', async () => {
    await put([{ ...note, colour: 'red', run: 'rm -rf' }])
    expect(await listed()).toEqual([note])
  })
})
describe('bookmarks belong to each person in the space', () => {
  const guest = async () => {
    const made = await call<ShareView>(at.env, `/v1/spaces/${at.space}/share/link`, {
      method: 'PUT',
      token: at.token,
      body: { role: 'write', mode: 'open' },
    })
    const link = /\/join\/([a-f0-9]+)/.exec(made.json.link?.url ?? '')?.[1] ?? ''
    return (await call(at.env, `/v1/join/${link}`, { method: 'POST', body: { device: 'Windows' } })).json.token
  }
  test('two members keep their own, and neither sees what the other changed', async () => {
    const writer = await joined(at.env, at.token, at.space, 'c@d.dev', 'write')
    await put([note])
    expect(await listed(writer)).toEqual([])
    expect((await put([folder], { as: writer })).status).toBe(200)
    expect(await listed(writer)).toEqual([folder])
    expect(await listed()).toEqual([note])
    await put([search])
    expect(await listed(writer)).toEqual([folder])
  })
  test('a reader keeps a list of their own too', async () => {
    const reader = await joined(at.env, at.token, at.space, 'c@d.dev', 'read')
    await put([note])
    expect((await put([heading], { as: reader })).status).toBe(200)
    expect(await listed(reader)).toEqual([heading])
    expect(await listed()).toEqual([note])
  })
  test("a guest never reads anybody's, and what a guest keeps stays the guest's", async () => {
    await put([note])
    const visitor = await guest()
    expect(await listed(visitor)).toEqual([])
    expect((await put([folder], { as: visitor })).status).toBe(200)
    expect(await listed(visitor)).toEqual([folder])
    expect(await listed()).toEqual([note])
  })
  test('the list a space held before is shown to nobody', async () => {
    at.env.db.prepare('update spaces set bookmarks = ? where id = ?').run(JSON.stringify([note]), at.space)
    const writer = await joined(at.env, at.token, at.space, 'c@d.dev', 'write')
    expect(await listed()).toEqual([])
    expect(await listed(writer)).toEqual([])
  })
  test('are kept in a row of their own, under the person', async () => {
    await put([note])
    const id = (at.env.db.prepare("select id from users where email = 'a@b.dev'").get() as { id: string }).id
    expect(at.env.db.prepare('select count(*) as n from space_bookmarks where holder = ?').get(`user:${id}`)).toEqual({
      n: 1,
    })
  })
})
describe('bookmarks belong to one account', () => {
  test('are not another account’s to write', async () => {
    const other = await signIn(at.env, 'e@f.dev')
    expect((await put([note], { as: other })).status).toBe(404)
    expect(await listed()).toEqual([])
  })
  test('need a session at all, and a space that is there', async () => {
    expect((await call(at.env, `/v1/spaces/${at.space}/bookmarks`, { method: 'PUT' })).status).toBe(401)
    expect((await put([note], { id: 'nope' })).status).toBe(404)
  })
  test('are not another account’s to read', async () => {
    const other = await signIn(at.env, 'c@d.dev')
    await put([note])
    const theirs = await call(at.env, '/v1/spaces', { token: other })
    expect(theirs.json.spaces.map((one) => one.id)).not.toContain(at.space)
    expect(theirs.json.spaces.flatMap((one) => one.bookmarks)).toEqual([])
  })
})
describe('a list that is not one', () => {
  test('is refused', async () => {
    expect((await put('Read me.md')).status).toBe(400)
    expect((await put({ 0: note })).status).toBe(400)
    expect((await put(null)).status).toBe(400)
  })
  test('says what is wrong with it', async () => {
    expect((await put('x')).json.error).toBe('bookmarks must be a list')
    expect((await put([7])).json.error).toBe('a bookmark must be an object')
    expect((await put([{ kind: 'tag', path: '', text: 'x' }])).json.error).toContain('what kind')
  })
  test('leaves what was there as it was', async () => {
    await put([note])
    await put([{ kind: 'nonsense' }])
    expect(await listed()).toEqual([note])
  })
})
describe('a bookmark of a graph view', () => {
  const view = { kind: 'graph', path: '', text: 'Work', view: '{"filter":"tag:work"}' }
  test('keeps the view it carries', async () => {
    const set = await put([view])
    expect(set.status).toBe(200)
    expect(set.json.bookmarks).toEqual([view])
    expect(await listed()).toEqual([view])
  })
  test('and refuses one longer than a view ever is', async () => {
    expect((await put([{ ...view, view: 'a'.repeat(401) }])).status).toBe(400)
    expect((await put([{ ...view, view: 'a'.repeat(400) }])).status).toBe(200)
    expect((await put([{ ...view, view: 7 }])).status).toBe(400)
  })
  test('a view on any other kind is kept as it was sent', async () => {
    expect((await put([{ kind: 'note', path: 'a.md', text: '', view: '{}' }])).status).toBe(200)
  })
})
describe('a bookmark past its bounds', () => {
  test('is refused for a kind nothing knows', async () => {
    expect((await put([{ kind: 'tag', path: 'a', text: '' }])).status).toBe(400)
    expect((await put([{ path: 'a', text: '' }])).status).toBe(400)
  })
  test('is refused for a path or a text that is not one', async () => {
    expect((await put([{ kind: 'note', path: 7, text: '' }])).status).toBe(400)
    expect((await put([{ kind: 'note', path: 'a', text: null }])).status).toBe(400)
  })
  test('is refused for a path longer than a path', async () => {
    expect((await put([{ kind: 'note', path: 'a'.repeat(301), text: '' }])).status).toBe(400)
    expect((await put([{ kind: 'note', path: 'a'.repeat(300), text: '' }])).status).toBe(200)
  })
  test('is refused for a text longer than a heading', async () => {
    expect((await put([{ kind: 'search', path: '', text: 'a'.repeat(201) }])).status).toBe(400)
    expect((await put([{ kind: 'search', path: '', text: 'a'.repeat(200) }])).status).toBe(200)
  })
  test('is refused when the path is not inside the space', async () => {
    for (const path of ['/etc/passwd', '../secret.md', 'a/../../b.md', String.raw`C:\secret.md`]) {
      expect((await put([{ kind: 'note', path, text: '' }])).status, path).toBe(400)
    }
  })
  test('takes a path with dots in a name of its own', async () => {
    expect((await put([{ kind: 'note', path: 'Work/..hidden/a.md', text: '' }])).status).toBe(200)
  })
})
describe('more bookmarks than a space holds', () => {
  const many = (count: number) =>
    Array.from({ length: count }, (_, at) => ({ kind: 'note', path: `${at}.md`, text: '' }))
  test('is refused by the count', async () => {
    expect((await put(many(60))).status).toBe(200)
    expect((await put(many(61))).status).toBe(400)
  })
  test('is refused by the size, when every entry is legal on its own', async () => {
    const big = Array.from({ length: 60 }, (_, at) => ({
      kind: 'note',
      path: `${'folder/'.repeat(40)}${at}.md`,
      text: 'a'.repeat(200),
    }))
    expect((await put(big)).status).toBe(413)
    expect(await listed()).toEqual([])
  })
})
describe('a list written by a newer build', () => {
  const column = (raw: string) =>
    at.env.db
      .prepare(
        `insert into space_bookmarks (space_id, holder, bookmarks, updated_at)
         select ?1, 'user:' || id, ?2, 1 from users where email = 'a@b.dev'
         on conflict (space_id, holder) do update set bookmarks = excluded.bookmarks`,
      )
      .run(at.space, raw)
  test('is read as far as this one understands it', async () => {
    column(JSON.stringify([note, { kind: 'tag', path: '', text: 'tea' }, 7]))
    expect(await listed()).toEqual([note])
  })
  test('is read as nothing when it is not a list at all', async () => {
    column('not json')
    expect(await listed()).toEqual([])
    column('{"a":1}')
    expect(await listed()).toEqual([])
  })
})
