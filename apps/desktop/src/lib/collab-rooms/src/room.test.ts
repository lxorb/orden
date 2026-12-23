import { describe, expect, test, vi } from 'vitest'
import { signedIn } from '../../../../test/signed-in'
import { SharedDoc, setPeers } from '@orden/editor'
import { awarenessUpdate, readingFrame, receive, TEXT } from '@orden/rooms'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import type { Settling } from './apart'
import * as sockets from '../../../../test/room-sockets'

vi.mock('./socket', async () => ({
  RoomSocket: (await import('../../../../test/room-sockets')).FakeSocket,
}))
const { Room } = await import('./room')
class Server {
  readonly doc = new Y.Doc()
  private readonly awareness = new Awareness(this.doc)
  constructor(words: string) {
    if (words) this.doc.getText(TEXT).insert(0, words)
  }
  answer(message: Uint8Array): Uint8Array | null {
    return receive(message, this.doc, this.awareness, 'socket')
  }
  somebodyAt(at: number): Uint8Array {
    const text = this.doc.getText(TEXT)
    const place = Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, at))
    this.awareness.setLocalState({
      who: { name: 'iPad', accent: 'orange' },
      caret: { anchor: place, head: place },
    })
    return awarenessUpdate(this.awareness, [this.doc.clientID])
  }
  get words(): string {
    return this.doc.getText(TEXT).toJSON()
  }
  whoIsHere(): unknown[] {
    return [...this.awareness.getStates()]
      .filter(([id]) => id !== this.doc.clientID)
      .map(([, state]) => (state as { who?: unknown }).who)
  }
}
function joining(
  file: string,
  words: string,
  { held = file, answer = 'offer' }: { held?: string; answer?: Settling } = {},
) {
  const note = new SharedDoc(file)
  const server = new Server(words)
  const asked: string[] = []
  const room = new Room({
    noteId: 'n1',
    signIn: signedIn('session'),
    note,
    hash: held,
    who: { name: 'Mac', accent: 'blue' },
    scheme: 'dark',
    onPeers: () => undefined,
    digest: (text: string) => Promise.resolve(text),
    holds: () => true,
    apart: (theirs: string) => {
      asked.push(theirs)
      return Promise.resolve(answer)
    },
    gone: () => undefined,
    refused: () => undefined,
    shut: () => undefined,
  })
  return { note, room, server, asked, socket: sockets.latest() }
}
function settled(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
type Joining = ReturnType<typeof joining>
function talk({ socket, server }: Joining): Uint8Array[] {
  const said = socket.take()
  for (const message of said) {
    const back = server.answer(message)
    if (back) socket.wire.heard(back)
  }
  return said
}
async function met(joined: Joining, typed?: Parameters<SharedDoc['edit']>[0]) {
  joined.socket.arrive()
  if (typed) joined.note.edit(typed)
  talk(joined)
  await settled()
  talk(joined)
}
function peersShown(note: SharedDoc): unknown[][] {
  const shown: unknown[][] = []
  const announce = note.announce.bind(note)
  note.announce = (effects) => {
    for (const effect of effects) if (effect.is(setPeers)) shown.push([...effect.value])
    announce(effects)
  }
  return shown
}
const TYPED = [{ from: 4, to: 4, insert: 'typed here\n' }]
const MOVED_ON = 'one\ntwo from elsewhere\n'
describe('a note typed in while the room is still answering', () => {
  test.each([
    ['keeps what was typed', 'one\n', TYPED, 'one\ntyped here\n'],
    ['keeps a deletion', 'one\ntwo\n', [{ from: 0, to: 4, insert: '' }], 'two\n'],
  ])('%s, and the room ends up holding it', async (_what, words, typed, kept) => {
    const joined = joining(words, words)
    await met(joined, typed)
    expect(joined.note.text.toString()).toBe(kept)
    expect(joined.server.words).toBe(kept)
    expect(joined.asked).toEqual([])
    joined.room.leave()
  })
  test.each([
    ['offer', 'one\ntyped here\n', 'one\ntyped here\n', true],
    ['wait', 'one\ntyped here\n', MOVED_ON, false],
    ['take', MOVED_ON, MOVED_ON, true],
  ] as const)('asks the rule when the room has moved on as well: %s', async (answer, here, there, joins) => {
    const joined = joining('one\n', MOVED_ON, { answer })
    await met(joined, TYPED)
    expect(joined.asked).toEqual([MOVED_ON])
    expect(joined.note.text.toString()).toBe(here)
    expect(joined.server.words).toBe(there)
    expect(joined.room.settled).toBe(joins)
    joined.room.leave()
  })
  test("shows nobody's caret while it waits, and says nothing of its own (#542)", async () => {
    const joined = joining('one\n', MOVED_ON, { answer: 'wait' })
    const { note, room, server, socket } = joined
    const shown = peersShown(note)
    await met(joined, TYPED)
    socket.wire.heard(server.somebodyAt(server.words.length))
    room.working(1)
    room.moved(3, 3)
    await settled()
    expect(room.settled).toBe(false)
    expect(shown.at(-1)).toEqual([])
    expect(shown.flat()).toEqual([])
    const said = socket.take().map((one) => server.answer(one))
    expect(said.every((one) => one === null)).toBe(true)
    room.leave()
  })
  test("shows the others' carets once the note is joined to the room", async () => {
    const joined = joining('one\n', 'one\n')
    const { note, room, server, socket } = joined
    const shown = peersShown(note)
    await met(joined)
    socket.wire.heard(server.somebodyAt(1))
    expect(shown.at(-1)).toEqual([])
    socket.wire.heard(server.somebodyAt(2))
    expect(room.settled).toBe(true)
    expect(shown.at(-1)).toMatchObject([{ name: 'iPad', head: 2 }])
    room.leave()
  })
})
describe('a room whose connection has gone', () => {
  test('is not one the file sync may leave the note to', async () => {
    const joined = joining('one\n', 'one\n')
    const { room, socket } = joined
    await met(joined)
    expect(room.settled).toBe(true)
    socket.went(1006)
    expect(room.settled).toBe(false)
    socket.arrive()
    expect(room.settled).toBe(false)
    talk(joined)
    await settled()
    expect(room.settled).toBe(true)
    room.leave()
  })
})
describe('a note nobody touched while the room was answering', () => {
  test.each([
    ['takes the room’s words', 'one\n'],
    ['takes them too when its file was written with Windows line endings', 'one\r\n'],
  ])('%s', async (_what, held) => {
    const joined = joining('one\n', MOVED_ON, { held })
    await met(joined)
    expect(joined.asked).toEqual([])
    expect(joined.note.text.toString()).toBe(MOVED_ON)
    expect(joined.server.words).toBe(MOVED_ON)
    joined.room.leave()
  })
})
describe('who the others see in the room', () => {
  test('wears the account’s picture once it is known, after the room was joined', () => {
    const joined = joining('one\n', 'one\n')
    const { room, server, socket } = joined
    socket.arrive()
    talk(joined)
    const face = 'a'.repeat(64)
    room.rename('Ada', { id: 'u1', face })
    talk(joined)
    expect(server.whoIsHere()).toEqual([{ name: 'Mac', accent: 'blue', person: 'Ada', id: 'u1', face }])
    room.leave()
  })
})
describe('what the room hears of who is here (lxorb/orden-issues#1893)', () => {
  const presence = (said: readonly Uint8Array[]) => said.filter((one) => one[0] === 1)
  test('nothing at all from a note the room says may only be read, while the others still show', async () => {
    const joined = joining('one\n', 'one\n')
    const { note, room, server, socket } = joined
    const shown = peersShown(note)
    const said: Uint8Array[] = []
    socket.arrive()
    socket.wire.heard(readingFrame())
    said.push(...talk(joined))
    await settled()
    said.push(...talk(joined))
    expect(room.settled).toBe(true)
    room.working(1)
    room.moved(1, 3)
    room.rename('Ada', { id: 'u1', face: 'a'.repeat(64) })
    await new Promise((resolve) => setTimeout(resolve, 60))
    said.push(...talk(joined))
    socket.went(1006)
    socket.arrive()
    socket.wire.heard(readingFrame())
    said.push(...talk(joined))
    await new Promise((resolve) => setTimeout(resolve, 60))
    said.push(...talk(joined))
    expect(said.length).toBeGreaterThan(0)
    expect(presence(said)).toEqual([])
    expect(server.whoIsHere()).toEqual([])
    socket.wire.heard(server.somebodyAt(1))
    expect(shown.at(-1)).toEqual([])
    socket.wire.heard(server.somebodyAt(2))
    expect(shown.at(-1)).toMatchObject([{ name: 'iPad', head: 2 }])
    room.leave()
  })
  test('nothing before the room has answered, then who it is and where its caret is', async () => {
    const joined = joining('one\n', 'one\n')
    const { room, server, socket } = joined
    const said: Uint8Array[] = []
    socket.arrive()
    room.rename('Ada')
    expect(presence(socket.take())).toEqual([])
    socket.went(1006)
    socket.arrive()
    said.push(...talk(joined))
    await settled()
    room.working(1)
    room.moved(1, 3)
    await new Promise((resolve) => setTimeout(resolve, 60))
    said.push(...talk(joined))
    expect(presence(said).length).toBeGreaterThan(0)
    expect(server.whoIsHere()).toEqual([{ name: 'Mac', accent: 'blue', person: 'Ada' }])
    room.leave()
  })
})
