import { beforeEach, describe, expect, test } from 'vitest'
import { folded, type NoteEvent } from '../src/sync-server-engine/src/activity'
import { sharesAlone, slugFor } from '../src/sync-server-engine/src/spaces/published'
import { call, joined, type Reply, signIn, testEnv, type TestEnv } from './harness'

let env: TestEnv
let owner: string
let space: string
let note: string
const made = async (path: string, content = '# Words\n') =>
  (await call(env, `/v1/spaces/${space}/notes`, { token: owner, body: { path, content } })).json.note.id
const publish = (id: string, body: object = {}, token = owner) =>
  call<Reply & { published: Published }>(env, `/v1/spaces/${space}/publish/${id}`, { method: 'PUT', token, body })
const state = (id: string, token = owner) =>
  call<Reply & { published: Published | null }>(env, `/v1/spaces/${space}/publish/${id}`, { token })
const events = async (id: string, query = '', token = owner) =>
  (await call<{ events: NoteEvent[]; more: boolean }>(env, `/v1/notes/${id}/activity${query}`, { token })).json
interface Published {
  slug: string
  url: string
  options: { byline: boolean; indexed: boolean }
  camera: { x: number; y: number; scale: number; width: number; height: number } | null
}
const linkTo = (item: string, mode: 'open' | 'approval') =>
  call(env, `/v1/spaces/${space}/share/link?item=${item}`, {
    method: 'PUT',
    token: owner,
    body: { role: 'read', mode },
  })
const kinds = async (id: string) => (await events(id)).events.map((one) => one.kind)
beforeEach(async () => {
  env = testEnv()
  owner = await signIn(env, 'owner@example.com')
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Trips' } })).json.space.id
  note = await made('Trip to Lisbon.md')
})
describe('publishing one note (#2624)', () => {
  test('is nothing until asked, then a page under orden.so/p with a slug of its title', async () => {
    expect((await state(note)).json).toEqual({ published: null })
    const answer = await publish(note)
    expect(answer.status).toBe(200)
    const published = answer.json.published
    expect(published.slug).toMatch(/^trip-to-lisbon-[a-z0-9]{6}$/)
    expect(published.url).toBe(`https://orden.so/p/${published.slug}`)
    expect(published.options).toEqual({ byline: true, indexed: false })
    expect((await state(note)).json.published?.slug).toBe(published.slug)
  })
  test('keeps its slug when its options change and when the note is renamed', async () => {
    const first = (await publish(note)).json.published
    const changed = (await publish(note, { options: { indexed: true } })).json.published
    expect(changed.slug).toBe(first.slug)
    expect(changed.options).toEqual({ byline: true, indexed: true })
    await call(env, `/v1/notes/${note}`, {
      method: 'PUT',
      token: owner,
      body: { path: 'Lisbon in May.md', content: '# Words\n' },
    })
    expect((await state(note)).json.published?.slug).toBe(first.slug)
  })
  test('refuses options that are not true or false', async () => {
    expect((await publish(note, { options: { byline: 'yes' } })).status).toBe(400)
  })
  test('is undone by unpublishing, and the page is gone', async () => {
    await publish(note)
    expect((await call(env, `/v1/spaces/${space}/publish/${note}`, { method: 'DELETE', token: owner })).json).toEqual({
      ok: true,
    })
    expect((await state(note)).json).toEqual({ published: null })
  })
  test('takes only notes, notebooks, canvases and databases', async () => {
    for (const path of ['Board.canvas', 'Paper.pages'])
      expect((await publish(await made(path, '{}'))).status, path).toBe(200)
    const site = await made(
      'Site.webloc',
      '<plist><dict><key>URL</key><string>https://example.com</string></dict></plist>',
    )
    expect((await publish(site)).status).toBe(422)
    expect(['Plan.md', 'Board.canvas', 'Paper.pages', 'Books.base'].every(sharesAlone)).toBe(true)
    expect(['Site.url', 'Chat.chat', 'paper.pdf', 'notes.txt'].some(sharesAlone)).toBe(false)
  })
  test('is for those who manage the space; a writer may read whether it is published', async () => {
    const writer = await joined(env, owner, space, 'writer@example.com', 'write')
    expect((await publish(note, {}, writer)).status).toBe(403)
    expect((await state(note, writer)).status).toBe(200)
  })
  test('shows its page before it is published, in the scheme asked for, to those who manage the space', async () => {
    const light = await call(env, `/v1/spaces/${space}/publish/${note}/preview`, { token: owner })
    expect(light.status).toBe(200)
    expect(light.headers.get('content-type')).toContain('text/html')
    expect(light.text).toContain('Words')
    const dark = await call(env, `/v1/spaces/${space}/publish/${note}/preview?theme=dark`, { token: owner })
    expect(dark.text).toContain('dark')
    const writer = await joined(env, owner, space, 'previewer@example.com', 'write')
    expect((await call(env, `/v1/spaces/${space}/publish/${note}/preview`, { token: writer })).status).toBe(403)
    expect((await state(note)).json).toEqual({ published: null })
  })
  test("keeps a canvas's view to open its page on, and no view for a note", async () => {
    const board = await made('Board.canvas', '{"nodes":[],"edges":[]}')
    const view = { x: 120, y: -40, scale: 1.5 }
    const first = (await publish(board, { camera: view })).json.published
    expect(first.camera).toEqual({ ...view, width: 1200, height: 800 })
    const kept = (await publish(board, { options: { indexed: true } })).json.published
    expect(kept.camera).toEqual(first.camera)
    const moved = (await publish(board, { camera: { x: 0, y: 0, scale: 2, width: 900, height: 600 } })).json.published
    expect(moved.camera).toEqual({ x: 0, y: 0, scale: 2, width: 900, height: 600 })
    expect((await publish(board, { camera: null })).json.published.camera).toBeNull()
    expect((await publish(board, { camera: { x: 'far', y: 0, scale: 1 } })).status).toBe(400)
    expect((await publish(note, { camera: view })).json.published.camera).toBeNull()
    const preview = await call(env, `/v1/spaces/${space}/publish/${board}/preview?camera=10,20,2,400,300`, {
      token: owner,
    })
    expect(preview.text).toContain('viewBox="-90 -55 200 150"')
  })
  test('makes a different slug for each note of one name', () => {
    expect(slugFor('Plan.md')).not.toBe(slugFor('Plan.md'))
    expect(slugFor('Ünïcode & Co!.md')).toMatch(/^unicode-co-[a-z0-9]{6}$/)
    expect(slugFor('???.md')).toMatch(/^note-[a-z0-9]{6}$/)
  })
})
describe('publishing a whole space (#2624)', () => {
  test('is gone, with its site and domain routes', async () => {
    for (const [method, path] of [
      ['PUT', `/v1/spaces/${space}/blog`],
      ['DELETE', `/v1/spaces/${space}/blog`],
      ['GET', `/v1/spaces/${space}/blog/domain`],
      ['PUT', `/v1/spaces/${space}/site`],
      ['POST', `/v1/spaces/${space}/site/preview`],
    ] as const) {
      const answer = await call(env, path, { method, token: owner, body: method === 'GET' ? undefined : {} })
      expect(answer.status, `${method} ${path}`).toBe(404)
    }
  })
})
describe("a note's activity (#2624, #2625)", () => {
  test('tells publishing, unpublishing and a rename with both names, newest first', async () => {
    await publish(note)
    await call(env, `/v1/spaces/${space}/publish/${note}`, { method: 'DELETE', token: owner })
    await call(env, `/v1/notes/${note}`, {
      method: 'PUT',
      token: owner,
      body: { path: 'Lisbon.md', content: '# Words\n' },
    })
    const said = (await events(note)).events.filter((one) => one.kind !== 'edited' && one.kind !== 'created')
    expect(said.map((one) => one.kind)).toEqual(['renamed', 'unpublished', 'published'])
    expect(said[0]).toMatchObject({ from: 'Trip to Lisbon.md', to: 'Lisbon.md', by: { name: expect.any(String) } })
  })
  test('tells a note shared with a person and with the link, and taken back', async () => {
    await joined(env, owner, space, 'friend@example.com', 'read', { item: note })
    await linkTo(note, 'open')
    await linkTo(note, 'approval')
    await call(env, `/v1/spaces/${space}/share/members/friend@example.com?item=${note}`, {
      method: 'DELETE',
      token: owner,
    })
    const said = (await events(note)).events.filter((one) => one.kind === 'shared' || one.kind === 'unshared')
    expect(said.map((one) => [one.kind, one.to, one.role])).toEqual([
      ['unshared', 'friend@example.com', undefined],
      ['unshared', 'link', undefined],
      ['shared', 'link', 'read'],
      ['shared', 'friend@example.com', 'read'],
    ])
  })
  test('tells an archive and its undoing, and a lock the app reports', async () => {
    await call(env, `/v1/spaces/${space}/archived`, {
      method: 'PUT',
      token: owner,
      body: { archived: { 'Trip to Lisbon.md': 5 } },
    })
    await call(env, `/v1/spaces/${space}/archived`, { method: 'PUT', token: owner, body: { archived: {} } })
    await call(env, `/v1/notes/${note}/activity`, { token: owner, body: { kind: 'locked' } })
    expect((await kinds(note)).slice(0, 3)).toEqual(['locked', 'unarchived', 'archived'])
    expect((await call(env, `/v1/notes/${note}/activity`, { token: owner, body: { kind: 'shared' } })).status).toBe(400)
  })
  const PUT = (path: string, body: object) => call(env, path, { method: 'PUT', token: owner, body })
  const DELETE = (path: string) => call(env, path, { method: 'DELETE', token: owner })
  const invited = (role: string) =>
    call(env, `/v1/spaces/${space}/share/invite?item=${note}`, {
      token: owner,
      body: { email: 'friend@example.com', role },
    })
  const friend = () => `/v1/spaces/${space}/share/members/friend@example.com?item=${note}`
  const CHANGES: [string, () => Promise<unknown>][] = [
    ['published', () => publish(note)],
    ['unpublished', () => DELETE(`/v1/spaces/${space}/publish/${note}`)],
    ['shared', () => invited('read')],
    ['shared', () => invited('write')],
    ['unshared', () => DELETE(friend())],
    ['shared', () => linkTo(note, 'open')],
    ['unshared', () => DELETE(`/v1/spaces/${space}/share/link?item=${note}`)],
    ['archived', () => PUT(`/v1/spaces/${space}/archived`, { archived: { 'Trip to Lisbon.md': 5 } })],
    ['unarchived', () => PUT(`/v1/spaces/${space}/archived`, { archived: {} })],
    ['renamed', () => PUT(`/v1/notes/${note}`, { path: 'Lisbon.md', content: '# Words\n' })],
    ['restored', () => call(env, `/v1/trash/notes/${note}/restore`, { method: 'POST', token: owner })],
  ]
  test('tells each change once, however often it is asked for, and who made it', async () => {
    const told = async () =>
      (await events(note)).events.filter((one) => one.kind !== 'edited' && one.kind !== 'created')
    for (const [at, [kind, change]] of CHANGES.entries()) {
      if (kind === 'restored') await DELETE(`/v1/notes/${note}`)
      await change()
      await change()
      const said = await told()
      expect([said.length, said.map((one) => one.kind).includes(kind as NoteEvent['kind'])]).toEqual([at + 1, true])
      expect(said.every((one) => one.by)).toBe(true)
    }
  })
  test('is written with the change or neither is', async () => {
    const rows = () =>
      ['published_notes', 'space_members', 'space_links', 'note_activity'].map((table) =>
        env.db.prepare(`select * from ${table} order by 1, 2, 3`).all(),
      )
    const held = () => [...rows(), env.db.prepare('select path, deleted from notes').all(), archived()]
    const archived = () => env.db.prepare('select archived from spaces order by id').all()
    for (const [kind, change] of CHANGES) {
      if (kind === 'restored') await DELETE(`/v1/notes/${note}`)
      const before = held()
      env.db.exec(`create trigger full before insert on note_activity begin select raise(abort, 'full'); end`)
      await change()
      env.db.exec('drop trigger full')
      expect(held(), kind).toEqual(before)
      await change()
      expect(held(), kind).not.toEqual(before)
    }
  })
  test('a guest is let in with the role the answer was given for, or not yet', async () => {
    env.db.prepare("insert into guests (id, name, created_at) values ('g', 'Guest', 1)").run()
    env.db
      .prepare("insert into guest_members (space_id, item, guest_id, role, created_at) values (?, ?, 'g', 'write', 1)")
      .run(space, note)
    const letIn = () => call(env, `/v1/spaces/${space}/share/guests/g?item=${note}`, { method: 'POST', token: owner })
    env.justBefore(/select name from guests/, () => {
      env.db.prepare("update guest_members set role = 'read'").run()
    })
    const early = await letIn()
    expect([early.status, early.json.error]).toEqual([409, 'what is shared with this note has changed, look again'])
    expect((await kinds(note)).includes('shared')).toBe(false)
    expect((await letIn()).status).toBe(200)
    expect((await events(note)).events[0]).toMatchObject({ kind: 'shared', to: 'Guest', role: 'read' })
  })
  test('is read by a reader of the note, and the lock is not theirs to report', async () => {
    const reader = await joined(env, owner, space, 'reader@example.com', 'read')
    expect((await call(env, `/v1/notes/${note}/activity`, { token: reader })).status).toBe(200)
    expect((await call(env, `/v1/notes/${note}/activity`, { token: reader, body: { kind: 'locked' } })).status).toBe(
      403,
    )
    const stranger = await signIn(env, 'stranger@example.com')
    expect((await call(env, `/v1/notes/${note}/activity`, { token: stranger })).status).toBe(404)
  })
  test('tells the writer alone which AI wrote for them (lxorb/orden-issues#3492)', async () => {
    const friend = await joined(env, owner, space, 'friend@example.com', 'write')
    const say = (agent: unknown, token = owner) =>
      call(env, `/v1/notes/${note}/activity`, { token, body: { kind: 'ai', agent, by: 'someone' } })
    await call(env, `/v1/notes/${note}`, {
      method: 'PUT',
      token: owner,
      body: { path: 'Trip to Lisbon.md', content: '# By the AI\n' },
    })
    expect((await say({ name: 'Claude' })).status).toBe(400)
    for (let time = 0; time < 3; time++) await say(`Claude\n${'x'.repeat(90)}`)
    const mine = await events(note)
    const ai = mine.events.flatMap((one) => one.ai ?? [])
    expect(ai).toHaveLength(1)
    expect(ai[0]).toMatch(/^Claude ?x{30,34}$/)
    const theirs = await events(note, '', friend)
    expect(JSON.stringify(theirs)).not.toMatch(/Claude|"ai"/)
    expect(theirs.events).toHaveLength(mine.events.length)
    await say('Codex', friend)
    expect(JSON.stringify(await events(note))).not.toContain('Codex')
    expect(JSON.stringify(await events(note, '', friend))).not.toContain('Codex')
    expect(env.db.prepare("select count(*) as many from note_activity where kind = 'ai'").get()).toEqual({ many: 2 })
  })
  test('pages with before and limit', async () => {
    for (const kind of ['locked', 'unlocked', 'locked']) {
      await call(env, `/v1/notes/${note}/activity`, { token: owner, body: { kind } })
    }
    const first = await events(note, '?limit=2')
    expect(first.events).toHaveLength(2)
    expect(first.more).toBe(true)
  })
})
describe('edits folded into one', () => {
  const by = (id: string | null) => (id ? { id, name: id, avatar: null } : null)
  const edit = (at: number, who: string | null): NoteEvent => ({ at, kind: 'edited', by: by(who), version: at })
  const MINUTE = 60_000
  test('one person writing for an hour with pauses under half an hour is one edit', () => {
    const shown = folded([edit(60 * MINUTE, 'ada'), edit(40 * MINUTE, 'ada'), edit(15 * MINUTE, 'ada')])
    expect(shown).toEqual([{ ...edit(60 * MINUTE, 'ada'), since: 15 * MINUTE, changes: 3 }])
  })
  test('another person, a longer pause or another event in between keeps them apart', () => {
    const locked: NoteEvent = { at: 30 * MINUTE, kind: 'locked', by: by('ada') }
    const shown = folded([
      edit(100 * MINUTE, 'ada'),
      edit(95 * MINUTE, 'bo'),
      edit(40 * MINUTE, 'bo'),
      locked,
      edit(20 * MINUTE, 'ada'),
    ])
    expect(shown.map((one) => [one.kind, one.by?.id, one.changes])).toEqual([
      ['edited', 'ada', 1],
      ['edited', 'bo', 1],
      ['edited', 'bo', 1],
      ['locked', 'ada', undefined],
      ['edited', 'ada', 1],
    ])
  })
})
describe('what may be shared on its own (#2624)', () => {
  test('a link or an invitation only for a note, notebook, canvas, database or chat', async () => {
    env.db
      .prepare(
        `insert into notes (id, space_id, path, seq, updated_at, deleted, size, hash, kind)
         values ('paper', ?, 'paper.pdf', 1, 1, 0, 3, 'abc', 'file')`,
      )
      .run(space)
    expect((await linkTo('paper', 'approval')).status).toBe(422)
    expect((await linkTo(await made('Talk.chat', ''), 'approval')).status).toBe(200)
    expect((await linkTo(note, 'approval')).status).toBe(200)
  })
  test('a link that asks first and has nobody on it does not mark the note as shared', async () => {
    const marks = async () =>
      ((await call(env, '/v1/spaces', { token: owner })).json.spaces as { id: string; sharedItems: string[] }[]).find(
        (one) => one.id === space,
      )?.sharedItems
    await linkTo(note, 'approval')
    expect(await marks()).toEqual([])
    await linkTo(note, 'open')
    expect(await marks()).toEqual([note])
  })
})
