import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sweepLeftovers } from '../src/sync-server-engine/src/api'
import { forgetBodies, sha256, sweepVersions, versionKey } from '../src/sync-server/src/api'
import { call, signIn, type TestEnv, testEnv } from './harness'
import { live } from './sync2'

const FORTY_DAYS = 40 * 24 * 60 * 60 * 1000
let env: TestEnv
let token: string
let space: string
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, 'a@b.dev')
  space = (await call(env, '/v1/spaces', { token, body: { name: 'Work' } })).json.space.id
})
afterEach(() => env.close())
async function whileRefusing<T>(prefix: string, work: () => Promise<T>): Promise<T> {
  const put = env.NOTES.put.bind(env.NOTES)
  const refused = vi.fn(() => {
    setImmediate(() => vi.isFakeTimers() && vi.advanceTimersByTime(1100))
    return Promise.reject(new Error('storage is away'))
  })
  env.NOTES.put = ((...args: Parameters<typeof put>) =>
    args[0].startsWith(prefix) ? refused() : put(...args)) as typeof put
  if (prefix === 'versions/') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const answer = await work()
    expect(refused).toHaveBeenCalled()
    return answer
  } finally {
    vi.useRealTimers()
    env.NOTES.put = put
  }
}
const add = (path: string, content: string) =>
  call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
const save = (id: string, content: string) => call(env, `/v1/notes/${id}`, { method: 'PUT', token, body: { content } })
const read = async (id: string) => (await call(env, `/v1/notes/${id}`, { token })).json
describe.each(['an older space', 'a space on the tree'])('the row of a note in %s', (kind) => {
  beforeEach(async () => {
    if (kind === 'an older space') return
    live(env)
    expect((await call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })).status).toBe(200)
  })
  test('names no words storage did not take, and the same words sent again are kept', async () => {
    expect((await whileRefusing('versions/', () => add('plan.md', 'first'))).status).toBe(500)
    expect(env.db.prepare('select id from notes where path = ?').all('plan.md')).toEqual([])
    const id = (await add('plan.md', 'first')).json.note.id
    expect((await whileRefusing('versions/', () => save(id, 'second'))).status).toBeGreaterThanOrEqual(500)
    expect(await read(id)).toMatchObject({ content: 'first', note: { version: 1, hash: await sha256('first') } })
    expect((await save(id, 'second')).status).toBe(200)
    expect(await read(id)).toMatchObject({ content: 'second', note: { version: 2 } })
  })
  test('is read as it says where the copy beside it was not written, however old it grows', async () => {
    const id = (await add('plan.md', 'first')).json.note.id
    const made = await whileRefusing('spaces/', async () => {
      expect((await save(id, 'second')).status).toBe(200)
      return (await add('new.md', 'arrived')).json.note.id
    })
    env.db.exec(`update note_versions set at = at - ${String(FORTY_DAYS)}`)
    await sweepVersions(env, Date.now())
    await sweepLeftovers(env)
    expect(await (await env.NOTES.get(`spaces/${space}/${id}`))?.text()).toBe('first')
    expect((await read(id)).content).toBe('second')
    expect((await read(made)).content).toBe('arrived')
  })
})
test('a save that lost to another leaves its words to the sweep, and none that a note says', async () => {
  const id = (await add('plan.md', 'first')).json.note.id
  await add('other.md', 'theirs')
  for (const words of ['mine', 'theirs']) {
    const lost = env.losing(/update notes set path/)
    expect((await save(id, words)).status).toBe(409)
    expect(lost()).toBe(1)
  }
  await sweepLeftovers(env)
  expect(env.keys()).not.toContain(versionKey(await sha256('mine')))
  expect(env.keys()).toContain(versionKey(await sha256('theirs')))
  expect((await read(id)).content).toBe('first')
})
describe('words two notes say at once', () => {
  let key: string
  beforeEach(async () => {
    key = versionKey(await sha256('alike'))
  })
  test('are kept for both, though storage takes one write of them in a second', async () => {
    expect((await add('one.md', 'alike')).status).toBe(201)
    expect((await whileRefusing(key, () => add('two.md', 'alike'))).status).toBe(201)
  })
  test('are stored again where they were forgotten just before a note named them', async () => {
    const put = env.NOTES.put.bind(env.NOTES)
    env.NOTES.put = (async (...args: Parameters<typeof put>) => {
      const stored = await put(...args)
      if (args[0] === key) {
        env.NOTES.put = put
        await env.NOTES.delete(key)
      }
      return stored
    }) as typeof put
    expect((await add('one.md', 'alike')).status).toBe(201)
    expect(env.keys()).toContain(key)
  })
  test('are put back where a note named them while they were being forgotten', async () => {
    await env.NOTES.put(key, 'alike')
    const remove = env.NOTES.delete.bind(env.NOTES)
    env.NOTES.delete = async (keys) => {
      env.NOTES.delete = remove
      expect((await add('one.md', 'alike')).status).toBe(201)
      await remove(keys)
    }
    await forgetBodies(env, [await sha256('alike')])
    expect(env.keys()).toContain(key)
  })
})
