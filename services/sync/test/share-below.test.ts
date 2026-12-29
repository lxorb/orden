import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import { encodeTarget } from '@orden/markdown/links'
import { receive, syncStep1, syncUpdate, TEXT } from '@orden/rooms'
import type { OpsResponse, PushResponse } from '@orden/sync-core'
import * as Y from 'yjs'
import { call, joined, type Reply, type ShareView, signIn, testEnv, type TestEnv } from './harness'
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

const FRIEND = 'friend@example.com'
const ROOT = 'A/A.md'
interface Kept {
  id: string
  name: string
  bytes: string
  hash: string
}
let env: TestEnv
let rooms: ReturnType<typeof live>
let owner: string
let space: string
let counter = 0
let folderA = ''
let ids: Record<string, string>
let files: Record<string, Kept>
let holders: Record<'friend' | 'reader' | 'guest' | 'sub' | 'alone' | 'stranger', string>
const ask = <T = Reply>(as: string, method: string, path: string, body?: object) =>
  call<T>(env, path, { method, token: as, ...(body && { body }) })
const at = (path: string) => ids[path] ?? path
const kept = (path: string): Kept => {
  const found = files[path]
  if (!found) throw new Error(`no file at ${path}`)
  return found
}
async function made(into: string, op: object): Promise<string> {
  counter += 1
  const id = `entry-${String(counter)}`
  const ops = [{ op: `op-${id}`, id, seen: 0, ...op }]
  const answer = await ask<OpsResponse>(owner, 'POST', `/v2/spaces/${into}/ops`, { ops })
  expect(answer.json.results[0], answer.text).toMatchObject({ id })
  return id
}
const folder = (name: string, parent: string | null = null, into = space) => made(into, { t: 'mkdir', parent, name })
async function file(parent: string | null, seed: string, named?: string, into = space): Promise<Kept> {
  const bytes = `%PDF ${seed}`
  const raw = new TextEncoder().encode(bytes)
  const hash = createHash('sha256').update(raw).digest('hex')
  const headers = { 'content-type': 'application/pdf' }
  await call(env, `/v2/blobs/${hash}`, { method: 'PUT', token: owner, raw, headers })
  const name = named ?? `${hash.slice(0, 16)}.pdf`
  return { id: await made(into, { t: 'create', kind: 'file', parent, name, hash }), name, bytes, hash }
}
async function note(path: string, content = '# Plan\n', into = space): Promise<string> {
  const answer = await ask(owner, 'POST', `/v1/spaces/${into}/notes`, { path, content })
  expect(answer.status, answer.text).toBe(201)
  return answer.json.note.id
}
async function prepared(name: string): Promise<string> {
  const id = (await ask(owner, 'POST', '/v1/spaces', { name })).json.space.id
  await ask(owner, 'POST', `/v2/spaces/${id}/prepare`)
  return id
}
beforeEach(async () => {
  env = testEnv()
  rooms = live(env)
  owner = await signIn(env, 'owner@example.com')
  space = await prepared('Plans')
  const other = await prepared('Other')
  folderA = await folder('A')
  const assets = await folder('assets')
  files = {
    'A/doc.pdf': await file(folderA, 'doc', 'doc.pdf'),
    'A/C/deep.pdf': await file(await folder('C', folderA), 'deep', 'deep.pdf'),
    'AB/beside.pdf': await file(await folder('AB'), 'beside', 'beside.pdf'),
    'top.pdf': await file(null, 'top', 'top.pdf'),
    shown: await file(assets, 'shown'),
    hidden: await file(assets, 'hidden'),
    sibling: await file(assets, 'sibling'),
    'other:A/doc.pdf': await file(await folder('A', null, other), 'other', 'doc.pdf', other),
  }
  ids = {
    [ROOT]: await note(ROOT),
    'A/B.md': await note('A/B.md', `See [it](../${asset('shown')}).\n`),
    'A/C/C.md': await note('A/C/C.md'),
    'AB/AB.md': await note('AB/AB.md'),
    'B.md': await note('B.md', `See [it](${asset('sibling')}).\n`),
    'other:A/A.md': await note(ROOT, '# Plan\n', other),
  }
  const link = { role: 'write', mode: 'open' }
  const { json } = await ask<ShareView>(owner, 'PUT', `/v1/spaces/${space}/share/link?item=${at(ROOT)}`, link)
  const join = `/v1${/\/join\/[a-f0-9]+/.exec(json.link?.url ?? '')?.[0] ?? ''}`
  const given = (email: string, role: 'write' | 'read', path: string) =>
    joined(env, owner, space, email, role, { item: at(path) })
  holders = {
    friend: await given(FRIEND, 'write', ROOT),
    reader: await given('reader@example.com', 'read', ROOT),
    guest: (await call(env, join, { method: 'POST', body: { name: 'Ada' } })).json.token,
    sub: await given('sub@example.com', 'write', 'A/C/C.md'),
    alone: await given('alone@example.com', 'write', 'B.md'),
    stranger: await signIn(env, 'stranger@example.com'),
  }
})
const asset = (name: 'shown' | 'hidden' | 'sibling') => `assets/${kept(name).name}`
const hidden = () => `../${asset('hidden')}`
const takeBack = () => ask(owner, 'DELETE', `/v1/spaces/${space}/share/members/${FRIEND}?item=${at(ROOT)}`)
const makes = (token: string, via: string, path: string, content = '# New\n') =>
  ask<{ note: { id: string; path: string }; path: string }>(token, 'POST', `/v1/shared/${at(via)}/notes`, {
    path,
    content,
  })
async function gets(token: string, via: string, src: string, bytes?: string, plain = false): Promise<boolean> {
  const asked = { src, ...(plain ? { plain: '1' } : {}) }
  const answer = await ask(token, 'POST', `/v1/shared/${at(via)}/file`, asked)
  const older = await ask(token, 'GET', `/v1/shared/${at(via)}/file?${new URLSearchParams(asked).toString()}`)
  expect([older.status, older.text]).toEqual([answer.status, answer.text])
  if (answer.status !== 200 && answer.status !== 404) throw new Error(`answered ${String(answer.status)}`)
  if (answer.status === 200 && bytes !== undefined) expect(answer.text).toBe(bytes)
  return answer.status === 200
}
interface TreeView {
  notes: { path: string; kind: string }[]
  arranged: Record<string, string[]>
}
const treeOf = async (token: string, via: string) =>
  (await ask<TreeView>(token, 'GET', `/v1/shared/${at(via)}/tree`)).json
describe('files under a shared folder note', () => {
  describe.each(['friend', 'reader', 'guest'] as const)('the %s', (who) => {
    test('gets each file in the folder, at any depth', async () => {
      const token = holders[who]
      const [doc, deep, shown] = [kept('A/doc.pdf'), kept('A/C/deep.pdf'), kept('shown')]
      expect(await gets(token, ROOT, 'doc.pdf', doc.bytes)).toBe(true)
      expect(await gets(token, ROOT, 'C/deep.pdf', deep.bytes)).toBe(true)
      expect(await gets(token, 'A/C/C.md', 'deep.pdf', deep.bytes)).toBe(true)
      expect(await gets(token, 'A/C/C.md', '../doc.pdf', doc.bytes)).toBe(true)
      expect(await gets(token, 'A/B.md', `../${asset('shown')}`, shown.bytes)).toBe(true)
    })
    test('gets nothing beside or above the folder', async () => {
      for (const [via, src] of [
        [ROOT, '../AB/beside.pdf'],
        [ROOT, '../top.pdf'],
        [ROOT, '/top.pdf'],
        [ROOT, '../../top.pdf'],
        [ROOT, hidden()],
        ['A/B.md', `../${asset('sibling')}`],
        ['AB/AB.md', 'beside.pdf'],
        ['B.md', asset('sibling')],
        ['other:A/A.md', 'doc.pdf'],
      ] as const) {
        expect(await gets(holders[who], via, src), `${via} ${src}`).toBe(false)
      }
    })
  })
  test('an attachment is reached through the note that shows it, and not through its sibling', async () => {
    const shown = `../${asset('shown')}`
    expect(await gets(holders.friend, 'A/B.md', shown)).toBe(true)
    expect(await gets(holders.friend, ROOT, shown)).toBe(false)
    expect(await gets(holders.friend, 'A/C/C.md', `../${shown}`)).toBe(false)
  })
  test('a wikilink name finds the file only where it may be read', async () => {
    expect(await gets(holders.friend, ROOT, 'deep.pdf')).toBe(true)
    expect(await gets(holders.friend, ROOT, 'beside.pdf')).toBe(false)
    expect(await gets(holders.friend, ROOT, 'top.pdf')).toBe(false)
  })
  test('a person holding only a subnote gets only its folder', async () => {
    expect(await gets(holders.sub, 'A/C/C.md', 'deep.pdf')).toBe(true)
    expect(await gets(holders.sub, 'A/C/C.md', '../doc.pdf')).toBe(false)
    expect(await gets(holders.sub, ROOT, 'doc.pdf')).toBe(false)
    expect(await gets(holders.sub, 'A/B.md', `../${asset('shown')}`)).toBe(false)
  })
  test('a note shared on its own reaches the attachment it shows and no folder', async () => {
    expect(await gets(holders.alone, 'B.md', asset('sibling'))).toBe(true)
    expect(await gets(holders.alone, 'B.md', 'top.pdf')).toBe(false)
    expect(await gets(holders.alone, 'B.md', asset('hidden'))).toBe(false)
    expect(await gets(holders.alone, ROOT, 'doc.pdf')).toBe(false)
  })
  test('a stranger gets nothing, and the owner gets everything in the space', async () => {
    for (const src of ['doc.pdf', 'C/deep.pdf', '../top.pdf']) {
      expect(await gets(holders.stranger, ROOT, src)).toBe(false)
      expect(await gets(owner, ROOT, src)).toBe(true)
    }
  })
  test('a deleted file and a taken back share are refused', async () => {
    expect(await gets(holders.friend, ROOT, 'doc.pdf')).toBe(true)
    const ops = [{ op: 'op-gone', t: 'delete', id: kept('A/C/deep.pdf').id, seen: 0 }]
    await ask(owner, 'POST', `/v2/spaces/${space}/ops`, { ops })
    expect(await gets(holders.friend, ROOT, 'C/deep.pdf')).toBe(false)
    await takeBack()
    expect(await gets(holders.friend, ROOT, 'doc.pdf')).toBe(false)
    expect(await gets(holders.reader, ROOT, 'doc.pdf')).toBe(true)
  })
  test('the shared tree lists what the owner sees, in the order the owner arranged (lxorb/orden-issues#1931)', async () => {
    await file(folderA, 'picture', 'abb-niveaulinien.png')
    await file(folderA, 'paper', 'Grundlagen1.pages.pdf')
    await file(folderA, 'loose', 'Loose.pages.pdf')
    await note('A/Grundlagen1.pages', '{}')
    const arranged = { A: ['C', 'Grundlagen1.pages', 'B.md'], 'A/C': ['C.md'], AB: ['AB.md'] }
    env.db.prepare('update spaces set arranged = ? where id = ?').run(JSON.stringify(arranged), space)
    const listed = await treeOf(holders.guest, ROOT)
    const paths = listed.notes.map((one) => one.path)
    expect(paths).toEqual(expect.arrayContaining(['Grundlagen1.pages', 'Loose.pages.pdf', 'doc.pdf', 'C/deep.pdf']))
    expect(paths).not.toContain('abb-niveaulinien.png')
    expect(paths).not.toContain('Grundlagen1.pages.pdf')
    expect(listed.arranged).toEqual({ '': ['C', 'Grundlagen1.pages', 'B.md'], C: ['C.md'] })
    env.db.prepare("update notes set pos = 'a' where space_id = ? and name = 'B.md'").run(space)
    env.db.prepare("update folders set pos = 'b' where space_id = ? and name = 'C'").run(space)
    const icons = { 'A/C': 'rocket', 'A/Kept.url': 'star' }
    env.db.prepare('update spaces set icons = ? where id = ?').run(JSON.stringify(icons), space)
    const again = await treeOf(holders.guest, ROOT)
    expect(again.arranged).toEqual({ '': ['B.md', 'C'], C: ['C.md'] })
    expect((again as { folders?: unknown }).folders).toEqual({ C: { icon: 'rocket' } })
  })
  test('the shared tree lists the files in the folder and none beyond it', async () => {
    const listed = async (token: string, via: string) =>
      (await treeOf(token, via)).notes
        .filter((one) => one.kind === 'file')
        .map((one) => one.path)
        .sort()
    expect(await listed(holders.friend, ROOT)).toEqual(['C/deep.pdf', 'doc.pdf'])
    expect(await listed(holders.sub, 'A/C/C.md')).toEqual(['deep.pdf'])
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
  const spellings = (name: string): [how: string, src: string, plain: boolean][] => [
    ['an old app, the bare name', name, false],
    ['an old app, a Markdown address', encodeTarget(name), false],
    ['an old app, a fully escaped address', encodeURIComponent(name), false],
    ['the name', name, true],
    ['the name in capitals', name.replace('.png', '.PNG'), true],
    ['the name composed', name.normalize('NFC'), true],
    ['the name decomposed', name.normalize('NFD'), true],
  ]
  test.each(NAMES)('%s is found from its folder and by its name alone', async (name) => {
    const { bytes } = await file(folderA, `odd ${name}`, name)
    for (const [how, src, plain] of spellings(name)) {
      expect(await gets(holders.reader, ROOT, src, bytes, plain), how).toBe(true)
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
    await file(null, `outside ${name}`, name)
    for (const [how, said, plain] of spellings(name)) {
      for (const src of [said, `../${said}`, `/${said}`, `..%2F${said}`, `%2E%2E/${said}`, `C/../../${said}`]) {
        expect(await gets(holders.friend, ROOT, src, undefined, plain), `${how}: ${src}`).toBe(false)
        expect(await gets(holders.guest, ROOT, src, undefined, plain), `${how}: ${src}`).toBe(false)
      }
    }
    expect(await gets(owner, ROOT, `../${encodeTarget(name)}`)).toBe(true)
  })
  test('a name and an address that read alike each find their own file', async () => {
    const whole = await file(folderA, 'whole', '100%.png')
    const written = await file(folderA, 'written', '100%25.png')
    expect(await gets(holders.reader, ROOT, '100%25.png', whole.bytes)).toBe(true)
    expect(await gets(holders.reader, ROOT, '100%25.png', written.bytes, true)).toBe(true)
    expect(await gets(holders.reader, ROOT, '100%2525.png', written.bytes)).toBe(true)
    expect(await gets(holders.reader, ROOT, '100%.png', whole.bytes, true)).toBe(true)
  })
  test('an open file is found past a shut one of the same name', async () => {
    await file(null, 'shut', '50% x.png')
    const open = await file(folderA, 'open', '50% x.png')
    for (const plain of [true, false]) {
      expect(await gets(holders.reader, 'A/C/C.md', '50% x.png', open.bytes, plain)).toBe(true)
    }
  })
})
describe('new notes in a shared folder', () => {
  const notesLike = (path: string) =>
    env.db.prepare('select path from notes where path like ?').all(path) as { path: string }[]
  test.each(['friend', 'guest'] as const)('the %s with write makes one that the others see', async (who) => {
    const answer = await makes(holders[who], ROOT, 'C/New.md')
    expect(answer.status, answer.text).toBe(201)
    expect([answer.json.note.path, answer.json.path]).toEqual(['A/C/New.md', 'C/New.md'])
    const read = async (token: string) => (await ask(token, 'GET', `/v1/notes/${answer.json.note.id}`)).status
    const { alone, stranger, ...inside } = holders
    for (const token of [owner, ...Object.values(inside)]) expect(await read(token)).toBe(200)
    for (const token of [alone, stranger]) expect(await read(token)).toBe(404)
    expect((await treeOf(holders.reader, ROOT)).notes.map((one) => one.path)).toContain('C/New.md')
  })
  test('someone holding a subnote makes one in its folder only', async () => {
    expect((await makes(holders.sub, 'A/C/C.md', 'E.md')).json.note.path).toBe('A/C/E.md')
    expect((await makes(holders.sub, ROOT, 'E.md')).status).toBe(404)
    expect((await makes(holders.sub, 'A/C/C.md', '../E.md')).status).toBe(400)
  })
  test('reading only, a stranger and a note shared alone make nothing', async () => {
    for (const [who, via, status] of [
      ['reader', ROOT, 403],
      ['stranger', ROOT, 404],
      ['alone', 'B.md', 403],
      ['friend', 'AB/AB.md', 404],
      ['friend', 'other:A/A.md', 404],
    ] as const) {
      expect((await makes(holders[who], via, 'New.md')).status, `${who} ${via}`).toBe(status)
    }
    expect(notesLike('%New.md')).toEqual([])
  })
  test.each(['../X.md', '../../X.md', '/X.md', 'C/../../AB/X.md', '', 'C/', 'x.pdf', 'run.term', 'a//b.md'])(
    'a path that leaves the folder or is no note is refused: %s',
    async (path) => {
      expect((await makes(holders.friend, ROOT, path)).status).toBe(400)
      expect(notesLike('%X.md')).toEqual([])
    },
  )
  test('a taken place, and a taken back share, are refused', async () => {
    expect((await makes(holders.friend, ROOT, 'B.md')).status).toBe(409)
    await takeBack()
    expect((await makes(holders.friend, ROOT, 'Later.md')).status).toBe(404)
  })
})
const shownBy = (id: string) => env.db.prepare('select hash from note_pictures where note_id = ?').all(id)
describe('an attachment a recipient names', () => {
  async function write(token: string, content: string): Promise<void> {
    const { path, version } = (await ask(token, 'GET', `/v1/notes/${at(ROOT)}`)).json.note
    const written = await ask(token, 'PUT', `/v1/notes/${at(ROOT)}`, { path, content, baseVersion: version })
    expect(written.status, written.text).toBe(200)
  }
  test.each(['friend', 'guest'] as const)(
    'gives the %s nothing when they write its name into a note themselves, nor once the owner saves it again',
    async (who) => {
      await write(holders[who], `See [it](${hidden()}).\n`)
      expect(shownBy(at(ROOT))).toContainEqual({ hash: kept('hidden').hash })
      for (const save of [() => Promise.resolve(), () => write(owner, `# Plan\n\nSee [it](${hidden()}).\n`)]) {
        await save()
        for (const token of [holders.friend, holders.reader, holders.guest]) {
          expect(await gets(token, ROOT, hidden())).toBe(false)
        }
        expect(await gets(owner, ROOT, hidden())).toBe(true)
      }
    },
  )
  test('opens when the owner puts it in, stays open through a recipient edit, and shuts once taken out', async () => {
    await write(owner, `See [it](${hidden()}).\n`)
    expect(await gets(holders.reader, ROOT, hidden(), kept('hidden').bytes)).toBe(true)
    await write(holders.friend, `Still [it](${hidden()}).\n`)
    expect(await gets(holders.reader, ROOT, hidden())).toBe(true)
    await write(owner, '# Gone\n')
    await write(holders.friend, `Back [it](${hidden()}).\n`)
    expect(await gets(holders.reader, ROOT, hidden())).toBe(false)
  })
  test('opens to the recipient whose own file it is, and to nobody else through them', async () => {
    env.db
      .prepare('update notes set made_by = (select id from users where email = ?) where id = ?')
      .run(FRIEND, kept('hidden').id)
    await write(holders.friend, `Mine [it](${hidden()}).\n`)
    expect(await gets(holders.friend, ROOT, hidden(), kept('hidden').bytes)).toBe(true)
    expect(await gets(holders.reader, ROOT, hidden())).toBe(false)
    expect(await gets(holders.guest, ROOT, hidden())).toBe(false)
  })
  test('gives nothing when the name comes in through a new note a recipient makes', async () => {
    const planted = await makes(holders.friend, ROOT, 'Planted.md', `![](${hidden()})\n`)
    expect(planted.status, planted.text).toBe(201)
    expect(await gets(holders.friend, planted.json.note.id, hidden())).toBe(false)
    expect(await gets(holders.reader, planted.json.note.id, hidden())).toBe(false)
  })
})
describe('one room, the owner and a recipient typing together', () => {
  class Device {
    readonly doc = new Y.Doc()
    readonly awareness = new Awareness(this.doc)
    readonly socket = new FakeSocket()
    constructor(readonly id: string) {}
    async type(words: string): Promise<void> {
      const before = Y.encodeStateVector(this.doc)
      const text = this.doc.getText(TEXT)
      text.insert(text.length, words)
      await this.say(syncUpdate(Y.encodeStateAsUpdate(this.doc, before)))
    }
    async say(message: Uint8Array): Promise<void> {
      const { room, state } = rooms.of(this.id)
      const send = async (bytes: Uint8Array) => {
        await room.webSocketMessage(this.socket as unknown as WebSocket, bytes.slice().buffer)
        await state.idle()
      }
      await send(message)
      for (let round = 0; round < 12; round++) {
        const said = this.socket.take()
        if (!said.length) return
        for (const one of said) {
          const answer = receive(one, this.doc, this.awareness, 'room')
          if (answer) await send(answer)
        }
      }
    }
  }
  async function enter(who: 'owner' | 'friend', id = at(ROOT)): Promise<Device> {
    const device = new Device(id)
    await rooms
      .of(id)
      .room.enter(
        device.socket as unknown as WebSocket,
        { noteId: id, spaceId: space, kind: 'words' },
        { writes: true, who, epoch: 1, ...(who === 'friend' && { item: true }) },
      )
    await device.say(syncStep1(device.doc))
    return device
  }
  const link = () => `[it](${hidden()})`
  const mine = () => `../${asset('sibling')}`
  const staysShut = async (id = at(ROOT)) => {
    await rooms.settle()
    expect(shownBy(id)).toContainEqual({ hash: kept('hidden').hash })
    expect(await gets(holders.reader, id, hidden())).toBe(false)
    expect(await gets(holders.friend, id, hidden())).toBe(false)
  }
  test('each picture is judged by whose socket put it in', async () => {
    const [ours, theirs] = [await enter('owner'), await enter('friend')]
    await ours.type(`\nMine ![](${mine()})\n`)
    await theirs.type(`\nTheirs ${link()}\n`)
    await staysShut()
    expect(await gets(holders.reader, ROOT, mine(), kept('sibling').bytes)).toBe(true)
    expect(await gets(holders.friend, ROOT, mine())).toBe(true)
  })
  test('a name typed one letter at a time is still the recipient’s', async () => {
    const [ours, theirs] = [await enter('owner'), await enter('friend')]
    for (const letter of `\n${link()}\n`) await theirs.type(letter)
    await ours.type(`\n![](${mine()})\n`)
    await staysShut()
    expect(await gets(holders.reader, ROOT, mine())).toBe(true)
  })
  test('quick turns between the two keep the recipient’s name shut, typed again by the owner too', async () => {
    const [ours, theirs] = [await enter('owner'), await enter('friend')]
    await ours.type('a')
    await theirs.type('b')
    await ours.type('c')
    await theirs.type(link())
    await ours.type(`d\nalso ${link()}\n`)
    await staysShut()
  })
  test('a name a recipient typed stays theirs when the room is put to sleep before it saves', async () => {
    const id = at(ROOT)
    await (await enter('friend')).type(`\n${link()}\n`)
    const nothing = new Y.Doc()
    const [base, update] = [Y.encodeStateVector(nothing), Y.encodeStateAsUpdateV2(nothing)]
    const docs = [{ id, push: 'behind', epoch: 1, seq: 0, base, update, at: 1 }]
    const behind = await framed<PushResponse>(env, '/v2/docs/push', owner, { docs })
    expect(behind.value.docs[0]).toHaveProperty('moved')
    const { state } = rooms.of(id)
    state.takeAlarm()
    state.aborted = 'evicted'
    await (await enter('owner')).type('\nmore\n')
    await staysShut()
  })
  test('in a long note, typing does not read the whole note for pictures on every letter', async () => {
    const line = (nth: number) =>
      `Line ${nth} with some words to carry it ![](https://orden.so/i/${nth.toString(16).padStart(64, '0')}.png)`
    const words = Array.from({ length: 500 }, (_, nth) => line(nth)).join('\n')
    const id = await note('A/Long.md', words.padEnd(50_000, ' filler words'))
    const [ours, theirs] = [await enter('owner', id), await enter('friend', id)]
    const before = scans.count
    for (let nth = 0; nth < 200; nth++) await ours.type('x')
    expect(scans.count - before).toBe(0)
    await theirs.type(link())
    for (let nth = 0; nth < 200; nth++) await theirs.type('y')
    expect(scans.count - before).toBeLessThanOrEqual(2)
    await staysShut(id)
  })
})
