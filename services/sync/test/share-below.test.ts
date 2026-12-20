import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import { encodeTarget } from '@orden/markdown/links'
import { receive, syncStep1, syncUpdate, TEXT } from '@orden/rooms'
import type { OpsResponse, PushResponse } from '@orden/sync-core'
import * as Y from 'yjs'
import { call, joined, type ShareView, signIn, testEnv, type TestEnv } from './harness'
import { FakeSocket } from './room'
import { framed, live } from './sync2'

const scans = vi.hoisted(() => ({ count: 0 }))
vi.mock('../src/sync-server/src/pictures', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/sync-server/src/pictures')>()
  return {
    ...real,
    picturesOf: (...args: Parameters<typeof real.picturesOf>) => {
      scans.count += 1
      return real.picturesOf(...args)
    },
  }
})

const OWNER = 'owner@example.com'
const FRIEND = 'friend@example.com'
const READER = 'reader@example.com'
const SUB = 'sub@example.com'
const ALONE = 'alone@example.com'
interface TreeView {
  notes: { id: string; path: string; kind: string }[]
}
let env: TestEnv
let rooms: ReturnType<typeof live>
let owner: string
let space: string
let other: string
let counter = 0
let folderA = ''
let ids: Record<string, string>
let files: Record<string, { id: string; name: string; bytes: string; hash: string }>
let holders: Record<'friend' | 'reader' | 'guest' | 'sub' | 'alone' | 'stranger', string>
async function made(into: string, op: Record<string, unknown>): Promise<string> {
  counter += 1
  const id = `entry-${String(counter)}`
  const answer = await call<OpsResponse>(env, `/v2/spaces/${into}/ops`, {
    token: owner,
    body: { ops: [{ op: `op-${id}`, id, seen: 0, ...op }] },
  })
  expect(answer.json.results[0], answer.text).toMatchObject({ id })
  return id
}
async function file(into: string, parent: string | null, seed: string, named?: string) {
  const bytes = `%PDF ${seed}`
  const hash = createHash('sha256').update(bytes).digest('hex')
  await call(env, `/v2/blobs/${hash}`, {
    method: 'PUT',
    token: owner,
    raw: new TextEncoder().encode(bytes),
    headers: { 'content-type': 'application/pdf' },
  })
  const name = named ?? `${hash.slice(0, 16)}.pdf`
  return { id: await made(into, { t: 'create', kind: 'file', parent, name, hash }), name, bytes, hash }
}
async function note(path: string, content = '# Plan\n', into = space): Promise<string> {
  const answer = await call(env, `/v1/spaces/${into}/notes`, { token: owner, body: { path, content } })
  expect(answer.status, answer.text).toBe(201)
  return answer.json.note.id
}
async function prepared(name: string): Promise<string> {
  const id = (await call(env, '/v1/spaces', { token: owner, body: { name } })).json.space.id
  await call(env, `/v2/spaces/${id}/prepare`, { token: owner, method: 'POST' })
  return id
}
beforeEach(async () => {
  env = testEnv()
  rooms = live(env)
  owner = await signIn(env, OWNER)
  space = await prepared('Plans')
  other = await prepared('Other')
  const a = await made(space, { t: 'mkdir', parent: null, name: 'A' })
  const c = await made(space, { t: 'mkdir', parent: a, name: 'C' })
  folderA = a
  const ab = await made(space, { t: 'mkdir', parent: null, name: 'AB' })
  const assets = await made(space, { t: 'mkdir', parent: null, name: 'assets' })
  const elsewhere = await made(other, { t: 'mkdir', parent: null, name: 'A' })
  files = {
    'A/doc.pdf': await file(space, a, 'doc', 'doc.pdf'),
    'A/C/deep.pdf': await file(space, c, 'deep', 'deep.pdf'),
    'AB/beside.pdf': await file(space, ab, 'beside', 'beside.pdf'),
    'top.pdf': await file(space, null, 'top', 'top.pdf'),
    shown: await file(space, assets, 'shown'),
    hidden: await file(space, assets, 'hidden'),
    sibling: await file(space, assets, 'sibling'),
    'other:A/doc.pdf': await file(other, elsewhere, 'other', 'doc.pdf'),
  }
  ids = {
    'A/A.md': await note('A/A.md'),
    'A/B.md': await note('A/B.md', `See [it](../assets/${files.shown?.name ?? ''}).\n`),
    'A/C/C.md': await note('A/C/C.md'),
    'AB/AB.md': await note('AB/AB.md'),
    'B.md': await note('B.md', `See [it](assets/${files.sibling?.name ?? ''}).\n`),
    'other:A/A.md': await note('A/A.md', '# Plan\n', other),
  }
  const root = ids['A/A.md'] ?? ''
  const link = await call<ShareView>(env, `/v1/spaces/${space}/share/link?item=${root}`, {
    method: 'PUT',
    token: owner,
    body: { role: 'write', mode: 'open' },
  })
  const key = /\/join\/([a-f0-9]+)/.exec(link.json.link?.url ?? '')?.[1] ?? ''
  holders = {
    friend: await joined(env, owner, space, FRIEND, 'write', { item: root }),
    reader: await joined(env, owner, space, READER, 'read', { item: root }),
    guest: (await call(env, `/v1/join/${key}`, { method: 'POST', body: { name: 'Ada' } })).json.token,
    sub: await joined(env, owner, space, SUB, 'write', { item: ids['A/C/C.md'] ?? '' }),
    alone: await joined(env, owner, space, ALONE, 'write', { item: ids['B.md'] ?? '' }),
    stranger: await signIn(env, 'stranger@example.com'),
  }
})
afterEach(() => env.close())
const hidden = () => `../assets/${files.hidden?.name ?? ''}`
const fetched = (token: string, via: string, src: string, plain = false) =>
  call(env, `/v1/shared/${ids[via] ?? via}/file?src=${encodeURIComponent(src)}${plain ? '&plain=1' : ''}`, { token })
const makes = (token: string, via: string, path: string, content = '# New\n') =>
  call<{ note: { id: string; path: string }; path: string; error: string }>(
    env,
    `/v1/shared/${ids[via] ?? via}/notes`,
    { token, body: { path, content } },
  )
async function gets(token: string, via: string, src: string, bytes?: string, plain = false): Promise<boolean> {
  const answer = await fetched(token, via, src, plain)
  if (answer.status !== 200 && answer.status !== 404) throw new Error(`answered ${String(answer.status)}`)
  if (answer.status === 200 && bytes !== undefined) expect(answer.text).toBe(bytes)
  return answer.status === 200
}
describe('files under a shared folder note', () => {
  test.each(['friend', 'reader', 'guest'] as const)(
    'the %s gets each file in the folder, at any depth',
    async (who) => {
      const token = holders[who]
      expect(await gets(token, 'A/A.md', 'doc.pdf', files['A/doc.pdf']?.bytes)).toBe(true)
      expect(await gets(token, 'A/A.md', 'C/deep.pdf', files['A/C/deep.pdf']?.bytes)).toBe(true)
      expect(await gets(token, 'A/C/C.md', 'deep.pdf')).toBe(true)
      expect(await gets(token, 'A/C/C.md', '../doc.pdf')).toBe(true)
      expect(await gets(token, 'A/B.md', `../assets/${files.shown?.name ?? ''}`, files.shown?.bytes)).toBe(true)
    },
  )
  test.each(['friend', 'reader', 'guest'] as const)('the %s gets nothing beside or above the folder', async (who) => {
    const token = holders[who]
    expect(await gets(token, 'A/A.md', '../AB/beside.pdf')).toBe(false)
    expect(await gets(token, 'A/A.md', '../top.pdf')).toBe(false)
    expect(await gets(token, 'A/A.md', '/top.pdf')).toBe(false)
    expect(await gets(token, 'A/A.md', '../../top.pdf')).toBe(false)
    expect(await gets(token, 'A/A.md', `../assets/${files.hidden?.name ?? ''}`)).toBe(false)
    expect(await gets(token, 'A/B.md', `../assets/${files.sibling?.name ?? ''}`)).toBe(false)
    expect(await gets(token, 'AB/AB.md', 'beside.pdf')).toBe(false)
    expect(await gets(token, 'B.md', `assets/${files.sibling?.name ?? ''}`)).toBe(false)
    expect(await gets(token, 'other:A/A.md', 'doc.pdf')).toBe(false)
  })
  test('an attachment is reached through the note that shows it, and not through its sibling', async () => {
    const shown = `../assets/${files.shown?.name ?? ''}`
    expect(await gets(holders.friend, 'A/B.md', shown)).toBe(true)
    expect(await gets(holders.friend, 'A/A.md', shown)).toBe(false)
    expect(await gets(holders.friend, 'A/C/C.md', `../${shown}`)).toBe(false)
  })
  test('a wikilink name finds the file only where it may be read', async () => {
    expect(await gets(holders.friend, 'A/A.md', 'deep.pdf')).toBe(true)
    expect(await gets(holders.friend, 'A/A.md', 'beside.pdf')).toBe(false)
    expect(await gets(holders.friend, 'A/A.md', 'top.pdf')).toBe(false)
  })
  test('a person holding only a subnote gets only its folder', async () => {
    expect(await gets(holders.sub, 'A/C/C.md', 'deep.pdf')).toBe(true)
    expect(await gets(holders.sub, 'A/C/C.md', '../doc.pdf')).toBe(false)
    expect(await gets(holders.sub, 'A/A.md', 'doc.pdf')).toBe(false)
    expect(await gets(holders.sub, 'A/B.md', `../assets/${files.shown?.name ?? ''}`)).toBe(false)
  })
  test('a note shared on its own reaches the attachment it shows and no folder', async () => {
    expect(await gets(holders.alone, 'B.md', `assets/${files.sibling?.name ?? ''}`)).toBe(true)
    expect(await gets(holders.alone, 'B.md', 'top.pdf')).toBe(false)
    expect(await gets(holders.alone, 'B.md', `assets/${files.hidden?.name ?? ''}`)).toBe(false)
    expect(await gets(holders.alone, 'A/A.md', 'doc.pdf')).toBe(false)
  })
  test('a stranger gets nothing, and the owner gets everything in the space', async () => {
    for (const src of ['doc.pdf', 'C/deep.pdf', '../top.pdf']) {
      expect(await gets(holders.stranger, 'A/A.md', src)).toBe(false)
    }
    expect(await gets(owner, 'A/A.md', '../top.pdf')).toBe(true)
  })
  test('a file moved out of the folder, a deleted file and a taken back share are refused', async () => {
    expect(await gets(holders.friend, 'A/A.md', 'doc.pdf')).toBe(true)
    await call(env, `/v2/spaces/${space}/ops`, {
      token: owner,
      body: { ops: [{ op: 'op-gone', t: 'delete', id: files['A/C/deep.pdf']?.id, seen: 0 }] },
    })
    expect(await gets(holders.friend, 'A/A.md', 'C/deep.pdf')).toBe(false)
    await call(env, `/v1/spaces/${space}/share/members/${FRIEND}?item=${ids['A/A.md'] ?? ''}`, {
      method: 'DELETE',
      token: owner,
    })
    expect(await gets(holders.friend, 'A/A.md', 'doc.pdf')).toBe(false)
    expect(await gets(holders.reader, 'A/A.md', 'doc.pdf')).toBe(true)
  })
  test('the shared tree lists what the owner sees, in the order the owner arranged (lxorb/orden-issues#1931)', async () => {
    await file(space, folderA, 'picture', 'abb-niveaulinien.png')
    await file(space, folderA, 'paper', 'Grundlagen1.pages.pdf')
    await file(space, folderA, 'loose', 'Loose.pages.pdf')
    await note('A/Grundlagen1.pages', '{}')
    env.db
      .prepare('update spaces set arranged = ? where id = ?')
      .run(JSON.stringify({ A: ['C', 'Grundlagen1.pages', 'B.md'], 'A/C': ['C.md'], AB: ['AB.md'] }), space)
    const { json } = await call<TreeView & { arranged: Record<string, string[]> }>(
      env,
      `/v1/shared/${ids['A/A.md'] ?? ''}/tree`,
      { token: holders.guest },
    )
    const paths = json.notes.map((one) => one.path)
    expect(paths).toEqual(expect.arrayContaining(['Grundlagen1.pages', 'Loose.pages.pdf', 'doc.pdf', 'C/deep.pdf']))
    expect(paths).not.toContain('abb-niveaulinien.png')
    expect(paths).not.toContain('Grundlagen1.pages.pdf')
    expect(json.arranged).toEqual({ '': ['C', 'Grundlagen1.pages', 'B.md'], C: ['C.md'] })
  })
  test('the shared tree lists the files in the folder and none beyond it', async () => {
    const listed = await call<TreeView>(env, `/v1/shared/${ids['A/A.md'] ?? ''}/tree`, { token: holders.friend })
    const kept = listed.json.notes.filter((one) => one.kind === 'file').map((one) => one.path)
    expect(kept.sort()).toEqual(['C/deep.pdf', 'doc.pdf'])
    const sub = await call<TreeView>(env, `/v1/shared/${ids['A/C/C.md'] ?? ''}/tree`, { token: holders.sub })
    expect(sub.json.notes.filter((one) => one.kind === 'file').map((one) => one.path)).toEqual(['deep.pdf'])
  })
})
describe('a file whose name holds signs an address also uses', () => {
  const NAMES = [
    '50% x.png',
    '50%.png',
    '100%25.png',
    '%zz.png',
    'a#b.png',
    'a?b.png',
    'two words.png',
    'fish & chips (1).png',
    'sun \u{1f31e}.png',
    '\u00dcbersicht.png'.normalize('NFC'),
    '\u00c4rger.png'.normalize('NFD'),
  ]
  const spellings = (name: string) => [
    ['an old app, the bare name', name, false],
    ['an old app, a Markdown address', encodeTarget(name), false],
    ['an old app, a fully escaped address', encodeURIComponent(name), false],
    ['the name', name, true],
    ['the name in capitals', name.replace('.png', '.PNG'), true],
    ['the name composed', name.normalize('NFC'), true],
    ['the name decomposed', name.normalize('NFD'), true],
  ]
  test.each(NAMES)('%s is found from its folder and by its name alone', async (name) => {
    const { bytes } = await file(space, folderA, `odd ${name}`, name)
    for (const [how, src, plain] of spellings(name) as [string, string, boolean][]) {
      expect(await gets(holders.reader, 'A/A.md', src, bytes, plain), how).toBe(true)
      expect(await gets(holders.reader, 'A/C/C.md', src, bytes, plain), `${how}, one folder up`).toBe(true)
      expect(await gets(holders.sub, 'A/C/C.md', src, bytes, plain), `${how}, without the folder`).toBe(false)
      expect(await gets(holders.alone, 'B.md', src, bytes, plain), `${how}, from a note shared alone`).toBe(false)
    }
    for (const form of ['NFC', 'NFD'] as const) {
      const said = `../${name.normalize(form)}`
      expect(await gets(holders.reader, 'A/C/C.md', said, bytes, true), form).toBe(true)
      expect(await gets(holders.reader, 'A/C/C.md', encodeTarget(said), bytes), form).toBe(true)
    }
  })
  test.each(NAMES)('%s beside or above the folder stays shut, however it is spelled', async (name) => {
    await file(space, null, `outside ${name}`, name)
    for (const [how, said, plain] of spellings(name) as [string, string, boolean][]) {
      for (const src of [said, `../${said}`, `/${said}`, `..%2F${said}`, `%2E%2E/${said}`, `C/../../${said}`]) {
        expect(await gets(holders.friend, 'A/A.md', src, undefined, plain), `${how}: ${src}`).toBe(false)
        expect(await gets(holders.guest, 'A/A.md', src, undefined, plain), `${how}: ${src}`).toBe(false)
      }
    }
    expect(await gets(owner, 'A/A.md', `../${encodeTarget(name)}`)).toBe(true)
  })
  test('a name and an address that read alike each find their own file', async () => {
    const whole = await file(space, folderA, 'whole', '100%.png')
    const written = await file(space, folderA, 'written', '100%25.png')
    expect(await gets(holders.reader, 'A/A.md', '100%25.png', whole.bytes)).toBe(true)
    expect(await gets(holders.reader, 'A/A.md', '100%25.png', written.bytes, true)).toBe(true)
    expect(await gets(holders.reader, 'A/A.md', '100%2525.png', written.bytes)).toBe(true)
    expect(await gets(holders.reader, 'A/A.md', '100%.png', whole.bytes, true)).toBe(true)
  })
  test('an open file is found past a shut one of the same name', async () => {
    await file(space, null, 'shut', '50% x.png')
    const open = await file(space, folderA, 'open', '50% x.png')
    for (const plain of [true, false]) {
      expect(await gets(holders.reader, 'A/C/C.md', '50% x.png', open.bytes, plain)).toBe(true)
    }
  })
})
describe('new notes in a shared folder', () => {
  test.each(['friend', 'guest'] as const)('the %s with write makes one that the others see', async (who) => {
    const answer = await makes(holders[who], 'A/A.md', 'C/New.md')
    expect(answer.status, answer.text).toBe(201)
    expect(answer.json.note.path).toBe('A/C/New.md')
    expect(answer.json.path).toBe('C/New.md')
    const id = answer.json.note.id
    for (const token of [owner, holders.friend, holders.reader, holders.guest, holders.sub]) {
      expect((await call(env, `/v1/notes/${id}`, { token })).status).toBe(200)
    }
    for (const token of [holders.alone, holders.stranger]) {
      expect((await call(env, `/v1/notes/${id}`, { token })).status).toBe(404)
    }
    const listed = await call<TreeView>(env, `/v1/shared/${ids['A/A.md'] ?? ''}/tree`, { token: holders.reader })
    expect(listed.json.notes.map((one) => one.path)).toContain('C/New.md')
  })
  test('someone holding a subnote makes one in its folder only', async () => {
    expect((await makes(holders.sub, 'A/C/C.md', 'E.md')).json.note.path).toBe('A/C/E.md')
    expect((await makes(holders.sub, 'A/A.md', 'E.md')).status).toBe(404)
    expect((await makes(holders.sub, 'A/C/C.md', '../E.md')).status).toBe(400)
  })
  test('reading only, a stranger and a note shared alone make nothing', async () => {
    expect((await makes(holders.reader, 'A/A.md', 'New.md')).status).toBe(403)
    expect((await makes(holders.stranger, 'A/A.md', 'New.md')).status).toBe(404)
    expect((await makes(holders.alone, 'B.md', 'New.md')).status).toBe(403)
    expect((await makes(holders.friend, 'AB/AB.md', 'New.md')).status).toBe(404)
    expect((await makes(holders.friend, 'other:A/A.md', 'New.md')).status).toBe(404)
    const kept = env.db.prepare("select count(*) as n from notes where path like '%New.md'").get() as { n: number }
    expect(kept.n).toBe(0)
  })
  test.each(['../X.md', '../../X.md', '/X.md', 'C/../../AB/X.md', '', 'C/', 'x.pdf', 'run.term', 'a//b.md'])(
    'a path that leaves the folder or is no note is refused: %s',
    async (path) => {
      const answer = await makes(holders.friend, 'A/A.md', path)
      expect(answer.status).toBe(400)
      const outside = env.db
        .prepare("select count(*) as n from notes where space_id = ? and path not like 'A/%' and path like '%X.md'")
        .get(space) as { n: number }
      expect(outside.n).toBe(0)
    },
  )
  test('a taken place, and a taken back share, are refused', async () => {
    expect((await makes(holders.friend, 'A/A.md', 'B.md')).status).toBe(409)
    await call(env, `/v1/spaces/${space}/share/members/${FRIEND}?item=${ids['A/A.md'] ?? ''}`, {
      method: 'DELETE',
      token: owner,
    })
    expect((await makes(holders.friend, 'A/A.md', 'Later.md')).status).toBe(404)
  })
})
describe('an attachment a recipient names', () => {
  async function write(token: string, via: string, content: string): Promise<void> {
    const id = ids[via] ?? via
    const read = await call(env, `/v1/notes/${id}`, { token })
    const written = await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { path: read.json.note.path, content, baseVersion: read.json.note.version },
    })
    expect(written.status, written.text).toBe(200)
  }
  const userOf = (email: string) =>
    (env.db.prepare('select id from users where email = ?').get(email) as { id: string }).id
  test.each(['friend', 'guest'] as const)(
    'gives the %s nothing when they write its name into a note themselves',
    async (who) => {
      await write(holders[who], 'A/A.md', `See [it](${hidden()}).\n`)
      const shown = env.db.prepare('select hash from note_pictures where note_id = ?').all(ids['A/A.md'] ?? '')
      expect(shown).toContainEqual({ hash: files.hidden?.hash })
      for (const token of [holders.friend, holders.reader, holders.guest]) {
        expect(await gets(token, 'A/A.md', hidden())).toBe(false)
      }
      expect(await gets(owner, 'A/A.md', hidden())).toBe(true)
    },
  )
  test('stays shut when the owner later saves the note with the name still in it', async () => {
    await write(holders.friend, 'A/A.md', `See [it](${hidden()}).\n`)
    await write(owner, 'A/A.md', `# Plan\n\nSee [it](${hidden()}).\n`)
    expect(await gets(holders.friend, 'A/A.md', hidden())).toBe(false)
  })
  test('opens when the owner puts it in, stays open through a recipient edit, and shuts once taken out', async () => {
    await write(owner, 'A/A.md', `See [it](${hidden()}).\n`)
    expect(await gets(holders.reader, 'A/A.md', hidden(), files.hidden?.bytes)).toBe(true)
    await write(holders.friend, 'A/A.md', `Still [it](${hidden()}).\n`)
    expect(await gets(holders.reader, 'A/A.md', hidden())).toBe(true)
    await write(owner, 'A/A.md', '# Gone\n')
    await write(holders.friend, 'A/A.md', `Back [it](${hidden()}).\n`)
    expect(await gets(holders.reader, 'A/A.md', hidden())).toBe(false)
  })
  test('opens to the recipient whose own file it is, and to nobody else through them', async () => {
    env.db.prepare('update notes set made_by = ? where id = ?').run(userOf(FRIEND), files.hidden?.id ?? '')
    await write(holders.friend, 'A/A.md', `Mine [it](${hidden()}).\n`)
    expect(await gets(holders.friend, 'A/A.md', hidden(), files.hidden?.bytes)).toBe(true)
    expect(await gets(holders.reader, 'A/A.md', hidden())).toBe(false)
    expect(await gets(holders.guest, 'A/A.md', hidden())).toBe(false)
  })
  test('gives nothing when the name comes in through a new note a recipient makes', async () => {
    const made = await makes(holders.friend, 'A/A.md', 'Planted.md', `![](../assets/${files.hidden?.name ?? ''})\n`)
    expect(made.status, made.text).toBe(201)
    expect(await gets(holders.friend, made.json.note.id, hidden())).toBe(false)
    expect(await gets(holders.reader, made.json.note.id, hidden())).toBe(false)
  })
})
describe('one room, the owner and a recipient typing together', () => {
  class Device {
    readonly doc = new Y.Doc()
    readonly awareness = new Awareness(this.doc)
    readonly socket = new FakeSocket()
    type(words: string): Uint8Array {
      const before = Y.encodeStateVector(this.doc)
      const text = this.doc.getText(TEXT)
      text.insert(text.length, words)
      return syncUpdate(Y.encodeStateAsUpdate(this.doc, before))
    }
  }
  async function enter(noteId: string, item: boolean): Promise<Device> {
    const { room } = rooms.of(noteId)
    const device = new Device()
    await room.enter(
      device.socket as unknown as WebSocket,
      { noteId, spaceId: space, kind: 'words' },
      { writes: true, who: item ? 'friend' : 'owner', epoch: 1, ...(item ? { item: true } : {}) },
    )
    await say(noteId, device, syncStep1(device.doc))
    return device
  }
  async function say(noteId: string, device: Device, message: Uint8Array): Promise<void> {
    const { room, state } = rooms.of(noteId)
    await room.webSocketMessage(device.socket as unknown as WebSocket, message.slice().buffer)
    await state.idle()
    for (let round = 0; round < 12; round++) {
      const said = device.socket.take()
      if (!said.length) return
      for (const one of said) {
        const answer = receive(one, device.doc, device.awareness, 'room')
        if (answer) {
          await room.webSocketMessage(device.socket as unknown as WebSocket, answer.slice().buffer)
          await state.idle()
        }
      }
    }
  }
  test('each picture is judged by whose socket put it in', async () => {
    const id = ids['A/A.md'] ?? ''
    const ours = await enter(id, false)
    const theirs = await enter(id, true)
    const mine = `../assets/${files.sibling?.name ?? ''}`
    await say(id, ours, ours.type(`\nMine ![](${mine})\n`))
    await say(id, theirs, theirs.type(`\nTheirs [it](${hidden()})\n`))
    await rooms.settle()
    const shown = env.db.prepare('select hash from note_pictures where note_id = ?').all(id)
    expect(shown).toContainEqual({ hash: files.sibling?.hash })
    expect(shown).toContainEqual({ hash: files.hidden?.hash })
    expect(await gets(holders.reader, 'A/A.md', mine, files.sibling?.bytes)).toBe(true)
    expect(await gets(holders.friend, 'A/A.md', mine)).toBe(true)
    expect(await gets(holders.reader, 'A/A.md', hidden())).toBe(false)
    expect(await gets(holders.friend, 'A/A.md', hidden())).toBe(false)
  })
  test('a name typed one letter at a time is still the recipient’s', async () => {
    const id = ids['A/A.md'] ?? ''
    const ours = await enter(id, false)
    const theirs = await enter(id, true)
    for (const letter of `\n[it](${hidden()})\n`) await say(id, theirs, theirs.type(letter))
    const mine = `../assets/${files.sibling?.name ?? ''}`
    await say(id, ours, ours.type(`\n![](${mine})\n`))
    await rooms.settle()
    expect(await gets(holders.reader, 'A/A.md', hidden())).toBe(false)
    expect(await gets(holders.reader, 'A/A.md', mine)).toBe(true)
  })
  test('quick turns between the two keep the recipient’s name shut', async () => {
    const id = ids['A/A.md'] ?? ''
    const ours = await enter(id, false)
    const theirs = await enter(id, true)
    await say(id, ours, ours.type('a'))
    await say(id, theirs, theirs.type('b'))
    await say(id, ours, ours.type('c'))
    await say(id, theirs, theirs.type(`[it](${hidden()})`))
    await say(id, ours, ours.type('d'))
    await rooms.settle()
    expect(await gets(holders.reader, 'A/A.md', hidden())).toBe(false)
  })
  test('a name a recipient typed stays theirs when the room is put to sleep before it saves', async () => {
    const id = ids['A/A.md'] ?? ''
    const theirs = await enter(id, true)
    await say(id, theirs, theirs.type(`\n[it](${hidden()})\n`))
    const nothing = new Y.Doc()
    const behind = await framed<PushResponse>(env, '/v2/docs/push', owner, {
      docs: [
        {
          id,
          push: 'behind',
          epoch: 1,
          seq: 0,
          base: Y.encodeStateVector(nothing),
          update: Y.encodeStateAsUpdateV2(nothing),
          at: 1,
        },
      ],
    })
    expect(behind.value.docs[0]).toHaveProperty('moved')
    const held = rooms.of(id)
    held.state.takeAlarm()
    held.state.aborted = 'evicted'
    const ours = await enter(id, false)
    await say(id, ours, ours.type('\nmore\n'))
    await rooms.settle()
    const shown = env.db.prepare('select hash from note_pictures where note_id = ?').all(id)
    expect(shown).toContainEqual({ hash: files.hidden?.hash })
    expect(await gets(holders.reader, 'A/A.md', hidden())).toBe(false)
  })
  test('in a long note, typing does not read the whole note for pictures on every letter', async () => {
    const lines: string[] = []
    for (let at = 0; at < 500; at++) {
      lines.push(
        `Line ${String(at)} with some words to carry it ![](https://orden.so/i/${at.toString(16).padStart(64, '0')}.png)`,
      )
    }
    let words = lines.join('\n')
    while (words.length < 50_000) words += ' filler words'
    const id = (
      await call(env, `/v1/spaces/${space}/notes`, { token: owner, body: { path: 'A/Long.md', content: words } })
    ).json.note.id
    const ours = await enter(id, false)
    const theirs = await enter(id, true)
    const before = scans.count
    for (let at = 0; at < 200; at++) await say(id, ours, ours.type('x'))
    expect(scans.count - before).toBe(0)
    await say(id, theirs, theirs.type(`[it](${hidden()})`))
    expect(scans.count - before).toBeLessThanOrEqual(2)
    for (let at = 0; at < 200; at++) await say(id, theirs, theirs.type('y'))
    expect(scans.count - before).toBeLessThanOrEqual(2)
    await rooms.settle()
    expect(await gets(holders.reader, id, hidden())).toBe(false)
  })
  test('the owner typing the recipient’s name again in the same room opens nothing', async () => {
    const id = ids['A/A.md'] ?? ''
    const ours = await enter(id, false)
    const theirs = await enter(id, true)
    await say(id, theirs, theirs.type(`\n[it](${hidden()})\n`))
    await say(id, ours, ours.type(`\nalso [it](${hidden()})\n`))
    await rooms.settle()
    expect(await gets(holders.reader, 'A/A.md', hidden())).toBe(false)
  })
})
