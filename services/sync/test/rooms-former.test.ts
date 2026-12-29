import { readCanvas, writeCanvas } from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-stamp'
import { receive, syncStep1, syncUpdate, TEXT } from '@orden/rooms'
import { pushPlane, readPlane } from '@orden/rooms/plane'
import { beforeEach, describe, expect, test } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { asBeforeTheTree, call, signIn, type TestEnv, testEnv } from './harness'
import { FakeSocket, join, say } from './room'
import { type Live, live } from './sync2'

let env: TestEnv
let rooms: Live
let token: string
let space: string
beforeEach(async () => {
  env = testEnv()
  rooms = live(env)
  token = await signIn(env, 'former@example.com')
  space = (await call(env, '/v1/spaces', { token, body: { name: 'Former' } })).json.space.id
  asBeforeTheTree(env)
})
interface App {
  id: string
  doc: Y.Doc
  socket: FakeSocket
}
const read = async (id: string) => (await call(env, `/v1/notes/${id}`, { token })).json.content
const paths = () => env.db.prepare('select path from notes where space_id = ? order by path').all(space)
const prepare = () => call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })
const tells = (app: App, message: Uint8Array) => say(rooms.of(app.id).room, rooms.of(app.id).state, app.socket, message)
async function joined(id: string, writes = true): Promise<App> {
  const kind = id === board ? 'plane' : 'words'
  const socket = await join(rooms.of(id).room, { id, spaceId: space, kind }, writes)
  const app = { id, doc: new Y.Doc(), socket }
  await tells(app, syncStep1(app.doc))
  for (const one of socket.take()) receive(one, app.doc, new Awareness(app.doc), 'room')
  return app
}
let board = ''
async function opened(path: string, content: string, writes = true): Promise<App> {
  const made = await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
  if (path.endsWith('.canvas')) board = made.json.note.id
  return await joined(made.json.note.id, writes)
}
function changed(doc: Y.Doc, change: () => void): Uint8Array {
  const before = Y.encodeStateVector(doc)
  doc.transact(change)
  return syncUpdate(Y.encodeStateAsUpdate(doc, before))
}
const typed = ({ doc }: App, at: number, words: string) => changed(doc, () => doc.getText(TEXT).insert(at, words))
const asleep = (id: string) => (rooms.of(id).state.aborted = 'asleep')
describe('an app on the first way of syncing, whose note begins a new document', () => {
  test('has what it typed into the sleeping room, and what was under way when the room let it go', async () => {
    const app = await opened('Plan.md', 'one\n')
    await prepare()
    asleep(app.id)
    await tells(app, typed(app, 4, 'woke it\n'))
    expect(app.socket.closedWith?.code).toBe(1012)
    await tells(app, typed(app, 12, 'under way\n'))
    await tells(app, typed(app, 0, 'zero\n'))
    const said = 'zero\none\nwoke it\nunder way\n'
    expect((await joined(app.id)).doc.getText(TEXT).toJSON()).toBe(said)
    await rooms.settle()
    expect([await read(app.id), paths()]).toEqual([said, [{ path: 'Plan.md' }]])
  })
  test('has what it typed while the room was reading the note', async () => {
    const app = await opened('Plan.md', 'one\n')
    await tells(app, typed(app, 4, 'first\n'))
    await prepare()
    const get = env.NOTES.get.bind(env.NOTES)
    let meanwhile = 0
    env.NOTES.get = async (key: string) => {
      if (app.socket.closed || meanwhile > 1) return await get(key)
      meanwhile += 1
      await tells(app, typed(app, 0, `${String(meanwhile)}\n`))
      return await get(key)
    }
    await rooms.settle()
    env.NOTES.get = get
    expect(meanwhile).toBeGreaterThan(0)
    expect(await read(app.id)).toBe(app.doc.getText(TEXT).toJSON())
  })
  test('has it beside what somebody typed into the new document first', async () => {
    const app = await opened('Plan.md', 'one\ntwo\nthree\n')
    await prepare()
    asleep(app.id)
    const other = await joined(app.id)
    expect(app.socket.closedWith?.code).toBe(1012)
    await tells(other, typed(other, 0, 'theirs\n'))
    await tells(app, typed(app, 14, 'mine\n'))
    await tells(app, typed(app, 19, 'and more\n'))
    await rooms.settle()
    expect(await read(app.id)).toBe('theirs\none\ntwo\nthree\nmine\nand more\n')
    expect(paths()).toEqual([{ path: 'Plan.md' }])
  })
  test('has it where the note began a second new document meanwhile', async () => {
    const app = await opened('Plan.md', 'one\n')
    await prepare()
    asleep(app.id)
    await tells(app, typed(app, 4, 'woke it\n'))
    await rooms.settle()
    env.db.prepare('update notes set epoch = 2, epoch_base = hash where id = ?').run(app.id)
    await rooms
      .of(app.id)
      .room.enter(
        new FakeSocket() as unknown as WebSocket,
        { noteId: app.id, spaceId: space, kind: 'words' },
        { writes: true, who: '', epoch: 2 },
      )
    await tells(app, typed(app, 12, 'under way\n'))
    await rooms.settle()
    expect(await read(app.id)).toBe('one\nwoke it\nunder way\n')
  })
  test('ticks a box once where two of them tick it', async () => {
    const one = await opened('List.md', '- [ ] milk\n')
    const two = await joined(one.id)
    await prepare()
    asleep(one.id)
    const tick = ({ doc }: App) =>
      changed(doc, () => {
        doc.getText(TEXT).delete(3, 1)
        doc.getText(TEXT).insert(3, 'x')
      })
    const ticks = [tick(one), tick(two)] as const
    await tells(one, ticks[0])
    await tells(two, ticks[1])
    await rooms.settle()
    expect(await read(one.id)).toBe('- [x] milk\n')
  })
  test('has what it drew', async () => {
    const card = (id: string) => ({ id, type: 'text' as const, text: id, x: 0, y: 0, width: 90, height: 40 })
    const app = await opened('Board.canvas', writeCanvas({ ...readCanvas(''), nodes: [card('a')] }))
    await prepare()
    asleep(app.id)
    for (const id of ['b', 'c']) {
      const was = readPlane(app.doc)
      const now = stamped(was, { ...was, nodes: [...was.nodes, card(id)] }, 5000)
      await tells(
        app,
        changed(app.doc, () => pushPlane(app.doc, was, now)),
      )
    }
    expect(app.socket.closedWith?.code).toBe(1012)
    await rooms.settle()
    expect(readCanvas(await read(app.id)).nodes.map((one) => one.id)).toEqual(['a', 'b', 'c'])
  })
  test('has nothing taken from it where it may only read', async () => {
    const app = await opened('Plan.md', 'one\n', false)
    await prepare()
    asleep(app.id)
    await tells(app, typed(app, 0, 'not allowed\n'))
    await tells(await joined(app.id), syncStep1(new Y.Doc()))
    await tells(app, typed(app, 0, 'nor this\n'))
    await rooms.settle()
    expect(await read(app.id)).toBe('one\n')
  })
})
