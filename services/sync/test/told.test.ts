import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { app } from '../src/index'
import { told, UNTOLD } from '../src/sync-server-engine/src/api'
import { claimGuest, type User } from '../src/sync-server/src/api'
import { call, type CallOptions, type Reply, sources, type TestEnv, testEnv, type TrashView } from './harness'
import { type Computer, computer, type Hubs, hubs } from './hub-fakes'

const APART = 5_000
test('every route that writes is told of, or stands in the one list that says why not', () => {
  const said = Object.values(UNTOLD).flat() as string[]
  const telling = app.routes.flatMap((one, at) => (one.handler === told ? [{ under: one.path.slice(0, -1), at }] : []))
  const writes = app.routes.flatMap(({ method, path }, at) =>
    method === 'ALL' || ['GET', 'HEAD', 'OPTIONS'].includes(method) ? [] : [{ name: `${method} ${path}`, path, at }],
  )
  const silent = writes.filter(({ path, at }) => !telling.some((one) => path.startsWith(one.under) && one.at < at))
  expect(silent.map((one) => one.name).filter((name) => !said.includes(name))).toEqual([])
  expect(said.filter((name) => !writes.some((one) => one.name === name))).toEqual([])
  expect(new Set(said).size).toBe(said.length)
})
test('a row takes its place in the feed only where everybody is told of it', () => {
  const places = sources().flatMap(({ name, text }) => {
    const taken = text.match(/\btakeSeq\((?!env: )|(into|update) space_cursor\b/g)
    return taken ? [`${name.split('/').slice(2).join('/')} ${String(taken.length)}`] : []
  })
  expect(places.sort()).toEqual(['guests.ts 1', 'notes.ts 2', 'sync2/tree.ts 2', 'trash.ts 2'])
})
describe('a change of a space or of the list of them', () => {
  let env: TestEnv
  let running: Hubs
  let laptop: Computer
  let desktop: Computer
  let member: Computer
  let stranger: Computer
  let space: string
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 8, 30, 12))
    env = testEnv()
    running = hubs(env)
    env.HUB = running.HUB
    laptop = await computer(env, running, 'owner@example.com', 'Laptop')
    desktop = await computer(env, running, 'owner@example.com', 'Desktop')
    member = await computer(env, running, 'member@example.com', 'Member')
    stranger = await computer(env, running, 'stranger@example.com', 'Stranger')
    space = (env.db.prepare('select id from spaces where user_id = ?').get(laptop.user) as { id: string }).id
    env.db
      .prepare(
        `insert into space_members (space_id, email, item, role, created_at, joined_at)
         values (?, 'member@example.com', '', 'write', 1, 1)`,
      )
      .run(space)
  })
  afterEach(() => vi.useRealTimers())
  const heard = () =>
    Object.entries({ laptop, desktop, member, stranger }).flatMap(([name, one]) =>
      one.socket.take().flatMap((said) => (said.t === 'poke' ? [`${name} ${said.space} ${said.seq}`] : [])),
    )
  const passes = async (ms: number) => {
    vi.setSystemTime(Date.now() + ms)
    for (const id of [`space:${space}`, laptop.user, member.user, stranger.user]) {
      const { hub, state } = running.of(id)
      if (state.alarm === null || state.alarm > Date.now()) continue
      state.alarm = null
      await hub.alarm()
    }
  }
  const rested = async () => {
    await passes(APART)
    await passes(APART)
    heard()
  }
  const writes = <T = Reply>(path: string, options: CallOptions, by = laptop) =>
    call<T>(env, path, { token: by.token, headers: { 'x-orden-device-id': by.id }, settles: true, ...options })
  const all = () => [`desktop ${space} 0`, `member ${space} 0`]
  test('reaches everybody who is in the space, and not the device that made it', async () => {
    for (const [method, path, body] of [
      ['PATCH', '', { name: 'Garden' }],
      ['PUT', '/icons', { icons: { Work: 'star' }, tints: {}, was: { icons: {}, tints: {} } }],
      ['PUT', '/share/link', { role: 'read', mode: 'open' }],
      ['DELETE', '', undefined],
    ] as const) {
      expect((await writes(`/v1/spaces/${space}${path}`, { method, body })).status, path).toBe(200)
      expect(heard(), `${method} ${path}`).toEqual(all())
      await rested()
    }
    expect((await writes(`/v1/trash/spaces/${space}/restore`, { method: 'POST' })).status).toBe(200)
    expect(heard(), 'the space back').toEqual(all())
  })
  test('that is only one person’s reaches the other devices of that person', async () => {
    for (const [method, path, body] of [
      ['POST', '/v1/spaces', { name: 'Second', id: crypto.randomUUID() }],
      ['PUT', '/v1/spaces/order', { order: [space] }],
      ['PUT', `/v1/spaces/${space}/bookmarks`, { bookmarks: [], was: { bookmarks: [] } }],
      ['PUT', `/v1/protected/spaces/${space}`, { protected: { Diary: 'device' } }],
    ] as const) {
      expect((await writes(path, { method, body })).status, path).toBeLessThan(300)
      expect(heard(), path).toEqual([`desktop * 0`])
      await rested()
    }
  })
  test('a seat given, changed or taken reaches whoever has it, with their chats, and everybody who is in the space', async () => {
    const seat = async (method: string, path: string, person: Computer, role?: string) => {
      const answer = await writes(`/v1/spaces/${space}/share/${path}`, { method, body: role && { role } })
      expect(answer.status, `${method} ${path}`).toBe(200)
      expect(person.socket.said, role).toContainEqual({ t: 'chats', space })
      const pokes = heard()
      await rested()
      return pokes
    }
    for (const role of ['read', 'write', 'admin']) {
      expect(await seat('PATCH', 'members/member@example.com', member, role), role).toEqual(all())
    }
    env.db
      .prepare(
        `insert into space_requests (space_id, email, role, created_at) values (?, 'stranger@example.com', 'read', 1)`,
      )
      .run(space)
    const everybody = [...all(), `stranger ${space} 0`]
    expect(await seat('POST', 'requests/stranger@example.com', stranger)).toEqual(everybody)
    expect(await seat('DELETE', 'members/stranger@example.com', stranger)).toEqual(everybody)
  })
  test('a note brought back reaches everybody who is in its space', async () => {
    const made = await writes(`/v1/spaces/${space}/notes`, { method: 'POST', body: { path: 'a.md', content: 'a' } })
    const { id } = made.json.note
    const itsPlace = () => {
      const { seq } = env.db.prepare('select seq from notes where id = ?').get(id) as { seq: number }
      return ['desktop', 'member'].map((name) => `${name} ${space} ${seq}`)
    }
    await rested()
    await writes(`/v1/notes/${id}`, { method: 'DELETE' })
    expect(heard()).toEqual(itsPlace())
    await rested()
    expect((await call<TrashView>(env, '/v1/trash', { token: laptop.token })).json.notes.map((one) => one.id)).toEqual([
      id,
    ])
    expect((await writes(`/v1/trash/notes/${id}/restore`, { method: 'POST' })).status).toBe(200)
    expect(heard()).toEqual(itsPlace())
  })
  test('of a note by a request that names no device reaches every device, also the one whose sign-in it used (lxorb/orden-issues#3432)', async () => {
    const places = () => {
      const { seq } = env.db.prepare('select max(seq) as seq from notes where space_id = ?').get(space) as {
        seq: number
      }
      return ['laptop', 'desktop', 'member'].map((name) => `${name} ${space} ${seq}`)
    }
    const unnamed = async (method: string, path: string, body?: object) => {
      laptop.socket.beatAt = new Date()
      const answer = await writes(path, { method, body, headers: {} })
      expect(answer.status, path).toBeLessThan(300)
      expect(heard(), `${method} ${path}`).toEqual(places())
      await rested()
      return answer
    }
    const made = await unnamed('POST', `/v1/spaces/${space}/notes`, { path: 'a.md', content: 'a' })
    const at = `/v1/notes/${made.json.note.id}`
    await unnamed('PUT', at, { path: 'a.md', content: 'b' })
    await unnamed('PUT', at, { path: 'b.md', content: 'b' })
    await unnamed('DELETE', at)
    await unnamed('POST', `/v1/trash/notes/${made.json.note.id}/restore`)
  })
  test('that a guest’s notes are an account’s now reaches everybody who is in the space', async () => {
    env.db.prepare(`insert into guests (id, name, created_at) values ('g1', 'Owl', 1)`).run()
    env.db
      .prepare(
        `insert into guest_members (space_id, guest_id, item, role, joined_at, created_at)
         values (?, 'g1', '', 'write', 1, 1)`,
      )
      .run(space)
    env.db.prepare(`update notes set made_by = 'g1' where space_id = ?`).run(space)
    await claimGuest(env, 'g1', env.db.prepare('select * from users where id = ?').get(stranger.user) as User)
    expect(heard()).toEqual(['laptop', 'desktop', 'member', 'stranger'].map((name) => `${name} ${space} 0`))
  })
  test('made ten times in a row is told twice: at once, and once more for the rest', async () => {
    for (let at = 0; at < 10; at += 1) {
      await writes(`/v1/spaces/${space}`, { method: 'PATCH', body: { name: `Name ${at}` } })
      await passes(APART / 20)
    }
    expect(heard()).toEqual(all())
    await passes(APART)
    expect(heard()).toEqual(all())
    await passes(APART)
    expect(heard()).toEqual([])
  })
  test('asks each person once in five seconds, however many notes are written, and tells the last of them', async () => {
    const write = (at: number) =>
      writes(`/v1/spaces/${space}/notes`, { method: 'POST', body: { path: `${at}.md`, content: 'a' } })
    running.asked.length = 0
    for (let at = 0; at < 50; at += 1) await write(at)
    const asked = (ask: string) => running.asked.filter((one) => one.ask === ask).length
    expect([asked('changed'), asked('poke')]).toEqual([50, 2])
    expect(heard()).toHaveLength(2)
    await passes(APART)
    expect([asked('changed'), asked('poke')]).toEqual([50, 4])
    expect(heard().map((one) => one.split(' ')[0])).toEqual(['desktop', 'member'])
    await passes(APART)
    expect(asked('poke')).toBe(4)
  })
  test('that could not be told of is told five seconds later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const prepare = env.DB.prepare.bind(env.DB)
    const down = vi.spyOn(env.DB, 'prepare').mockImplementation((query) => {
      if (query.includes('union select g.guest_id')) throw new Error('the database is unwell')
      return prepare(query)
    })
    await writes(`/v1/spaces/${space}`, { method: 'PATCH', body: { name: 'One' } })
    await passes(APART)
    expect(heard()).toEqual([])
    down.mockRestore()
    await passes(2 * APART)
    expect(heard()).toEqual(all())
  })
  describe('while the hub of one person does not answer', () => {
    let sought = 0
    const away = () => {
      const get = running.HUB.get.bind(running.HUB)
      return vi.spyOn(running.HUB, 'get').mockImplementation((id) => {
        if (String(id) !== member.user) return get(id)
        sought += 1
        throw new Error('the hub is starting again')
      })
    }
    const rename = (name: string) => writes(`/v1/spaces/${space}`, { method: 'PATCH', body: { name } })
    test('reaches that person seconds after the hub is back, and nobody again after that', async () => {
      const down = away()
      await rename('One')
      expect(heard()).toEqual([`desktop ${space} 0`])
      down.mockRestore()
      await passes(APART)
      expect(heard()).toEqual(all())
      const asked = running.asked.length
      await passes(100 * APART)
      expect(running.asked).toHaveLength(asked)
    })
    test('is tried again at twice the distance each time, up to five minutes, and what is new is told in five seconds', async () => {
      away()
      await rename('One')
      const tries: number[] = []
      for (let second = 5; second <= 1260; second += 5) {
        const before = sought
        await passes(APART)
        desktop.socket.beatAt = new Date()
        if (sought > before) tries.push(second)
      }
      expect(tries).toEqual([5, 15, 35, 75, 155, 315, 615, 915, 1215])
      heard()
      await rename('Two')
      await passes(0)
      expect(heard()).toEqual([`desktop ${space} 0`])
      await rename('Three')
      await passes(APART)
      expect(heard()).toEqual([`desktop ${space} 0`])
    })
  })
  test('held back while two devices change something reaches both of them', async () => {
    await writes(`/v1/spaces/${space}`, { method: 'PATCH', body: { name: 'One' } })
    heard()
    await writes(`/v1/spaces/${space}`, { method: 'PATCH', body: { name: 'Two' } })
    await writes(`/v1/spaces/${space}`, { method: 'PATCH', body: { name: 'Three' } }, desktop)
    await passes(APART)
    expect(heard()).toEqual([`laptop ${space} 0`, ...all()])
  })
  test('made while the one before is being told is still told five seconds later', async () => {
    const rename = (name: string) => writes(`/v1/spaces/${space}`, { method: 'PATCH', body: { name } })
    await rename('One')
    await rename('Two')
    heard()
    const prepare = env.DB.prepare.bind(env.DB)
    vi.spyOn(env.DB, 'prepare').mockImplementationOnce((query) => {
      const asked = prepare(query)
      const bind = asked.bind.bind(asked)
      asked.bind = (...values) => {
        const bound = bind(...values)
        const answer = bound.all.bind(bound)
        return Object.assign(bound, { all: () => rename('Three').then(() => answer()) })
      }
      return asked
    })
    await passes(APART)
    expect(heard()).toEqual(all())
    await passes(APART)
    expect(heard()).toEqual(all())
  })
  test('that was refused is told to nobody, and one the hub cannot tell of stands', async () => {
    await writes(`/v1/spaces/${space}`, { method: 'PATCH', body: { name: 'Mine now' } }, stranger)
    await writes(`/v1/spaces/${space}`, { method: 'PATCH', body: { name: '' } })
    expect(heard()).toEqual([])
    vi.spyOn(running.HUB, 'get').mockImplementation(() => {
      throw new Error('the namespace is unwell')
    })
    const answer = await writes<{ space: { name: string } }>(`/v1/spaces/${space}`, {
      method: 'PATCH',
      body: { name: 'Kept' },
    })
    expect([answer.status, answer.json.space.name]).toEqual([200, 'Kept'])
  })
})
