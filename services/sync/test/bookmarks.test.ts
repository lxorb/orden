import { expect, test } from 'vitest'
import { call, pastGuest, signIn } from './harness'
import { spaceFields } from './space-field'

const { at, put: putField, listed: listedField, member } = spaceFields()
const put = (value: unknown, options = {}) => putField('bookmarks', value, options)
const listed = (as?: string) => listedField('bookmarks', as)
const note = { kind: 'note', path: 'Read me.md', text: '' }
const folder = { kind: 'folder', path: 'Work/..hidden', text: '' }
const heading = { kind: 'heading', path: 'Read me.md', text: 'Why it works' }
const search = { kind: 'search', path: '', text: 'tea' }
const view = { kind: 'graph', path: '', text: 'Work', view: '{"filter":"tag:work"}' }
test('a list is kept whole with only the fields a bookmark has, and replaced by the next', async () => {
  expect(await listed()).toEqual([])
  const set = await put([{ ...note, colour: 'red', run: 'rm -rf' }, folder, heading, search, view])
  expect(set.json.bookmarks).toEqual([note, folder, heading, search, view])
  expect(await listed()).toEqual([note, folder, heading, search, view])
  await put([folder])
  expect(await listed()).toEqual([folder])
})
test.each(['read', 'write'] as const)('a member who may %s keeps a list nobody else sees', async (role) => {
  const theirs = await member(role)
  await put([note])
  expect(await listed(theirs)).toEqual([])
  expect((await put([folder], { as: theirs })).status).toBe(200)
  await put([search])
  expect(await listed(theirs)).toEqual([folder])
  expect(await listed()).toEqual([search])
})
test('the list a space held before is shown to nobody', async () => {
  at.env.db.prepare('update spaces set bookmarks = ? where id = ?').run(JSON.stringify([note]), at.space)
  expect(await listed()).toEqual([])
  expect(await listed(await member('write'))).toEqual([])
})
test('nobody outside the space reads or writes one', async () => {
  await put([note])
  const stranger = await signIn(at.env, 'e@f.dev')
  const visitor = (await pastGuest(at.env, at.space)).token
  expect((await put([folder], { as: stranger })).status).toBe(404)
  expect((await put([folder], { as: visitor })).status).toBe(403)
  expect((await put([folder], { as: null })).status).toBe(401)
  expect((await put([folder], { id: 'nope' })).status).toBe(404)
  const theirs = await call(at.env, '/v1/spaces', { token: stranger })
  expect(theirs.json.spaces.flatMap((one) => one.bookmarks)).toEqual([])
  expect(await listed()).toEqual([note])
})
test('what is not a list of bookmarks is refused, and leaves what was there', async () => {
  await put([note])
  const list = (length: number, one: object) => Array.from({ length }, () => one)
  const refused: [unknown, number, string][] = [
    ['x', 400, 'bookmarks must be a list'],
    [[7], 400, 'a bookmark must be an object'],
    [[{ ...note, kind: 'tag' }], 400, 'a bookmark must say what kind it is'],
    [[{ ...note, path: 'a'.repeat(301) }], 400, "a bookmark's path must be text of at most 300 characters"],
    [[{ ...note, text: null }], 400, "a bookmark's text must be text of at most 200 characters"],
    [[{ ...view, view: 'a'.repeat(401) }], 400, 'a bookmarked view must be text of at most 400 characters'],
    [[{ ...note, path: '../secret.md' }], 400, 'a bookmark points inside its own space'],
    [list(61, note), 400, 'bookmarks holds at most 60 entries'],
  ]
  for (const [sent, status, says] of refused) {
    const answer = await put(sent)
    expect([answer.status, answer.json.error]).toEqual([status, says])
  }
  expect(await listed()).toEqual([note])
})
test('as many bookmarks as a list may hold are kept, each as long as it may be (lxorb/orden-issues#2957)', async () => {
  const longest = { kind: 'graph', path: 'é'.repeat(300), text: '漢'.repeat(200), view: '"'.repeat(400) }
  const full = Array.from({ length: 60 }, () => longest)
  expect((await put(full)).status).toBe(200)
  expect(await listed()).toEqual(full)
})
test('a list written by a newer build is read as far as this one understands it', async () => {
  await put([note])
  const column = (raw: string) => at.env.db.prepare('update space_bookmarks set bookmarks = ?').run(raw)
  column(JSON.stringify([note, { kind: 'tag', path: '', text: 'tea' }, 7]))
  expect(await listed()).toEqual([note])
  for (const raw of ['not json', '{"a":1}']) {
    column(raw)
    expect(await listed()).toEqual([])
  }
})
