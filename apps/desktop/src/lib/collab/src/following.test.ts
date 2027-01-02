import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { ChangeSet, EditorSelection } from '@orden/editor'
import { type Canvas, emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-stamp'
import { pushPlane, readPlane } from '@orden/rooms/plane'
import { readingFrame, syncStep1, syncUpdate, TEXT } from '@orden/rooms'
import { ackFrame, NOW_READS } from '@orden/sync-core'
import * as Y from 'yjs'
import type { PlaneSurface } from '@orden/markdown/plane'
import { elapse } from '../../../../test/effects/settle'
import { SignIn } from '../../accounts/src/client'
import type { SyncSignIn } from '@orden/contracts'
import * as sockets from '../../../../test/room-sockets'

vi.mock('../../platform/src/late', async () => ({
  Line: (await import('../../../../test/room-sockets')).FakeSocket,
}))
vi.mock('./who', () => ({
  ownAccent: () => 'blue',
  whoHere: (accent: string) => ({ name: 'Windows', accent }),
}))
let ended = false
const session = vi.hoisted(() => ({ signIn: null as SyncSignIn | null, name: null, rechecked: 0 }))
vi.mock('../../accounts/src/account.svelte', () => ({
  account: Object.assign(session, {
    forgetWithSession: () => undefined,
    holdsNoAccount: () => undefined,
    recheck: () => {
      session.rechecked += 1
      return Promise.resolve()
    },
    loadSpaces: () => Promise.resolve(),
  }),
}))
const said: string[] = []
vi.mock('../../ui-kit/src/busy.svelte', () => ({
  busy: {
    failed: (reason: string) => said.push(reason),
  },
}))
const { inRooms, rooms } = await import('./rooms.svelte')
const { NoteDoc } = await import('../../documents/src/api')
type Doc = InstanceType<typeof NoteDoc>
type Unsent = ReturnType<Doc['unsent']>
type Socket = sockets.FakeSocket
class Server extends sockets.Server {
  elsewhere(at: number, words: string, socket: Socket) {
    const before = Y.encodeStateVector(this.doc)
    this.doc.getText(TEXT).insert(at, words)
    socket.wire.heard(syncUpdate(Y.encodeStateAsUpdate(this.doc, before)))
  }
  get hand(): unknown {
    return this.shown('hand')
  }
  get caret(): number | null {
    const head = this.shown('caret')?.head
    return head
      ? (Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(head), this.doc)?.index ?? null)
      : null
  }
  private shown(field: 'hand' | 'caret') {
    const states = [...this.awareness.getStates().values()] as Record<string, Record<string, unknown> | null>[]
    return states.find((one) => one[field])?.[field] ?? null
  }
}
function lentNote(
  text: string,
  { id = 'note-1', kind = 'note', unsent }: { id?: string; kind?: 'note' | 'canvas'; unsent?: Unsent | undefined } = {},
) {
  const lent = { id, to: 'ada' }
  return new NoteDoc({ kind, path: null, name: id, text, dirty: unsent !== undefined, lent, unsent }, () => undefined)
}
const follow = (...notes: Doc[]) => rooms.follow(inRooms(notes.map((note) => ({ key: note.key, note }))))
function surface(): PlaneSurface {
  return {
    canvas: emptyCanvas(),
    shared: null,
    follow: () => undefined,
    arrived: () => undefined,
    handsAre: () => undefined,
    historyIs: () => undefined,
  }
}
async function until(what: () => boolean, said: string): Promise<void> {
  await vi.waitFor(() => expect(what(), said).toBe(true), { interval: 1 })
}
function carry(socket: Socket, server: Server) {
  for (const message of socket.take()) {
    const back = server.answer(message)
    if (back) socket.wire.heard(back)
  }
}
function words(note: Doc): string {
  return note.text
}
function meets(socket: Socket, server: Server) {
  socket.arrive()
  socket.wire.heard(syncStep1(server.doc))
  carry(socket, server)
}
async function joined(server: Server): Promise<Socket> {
  const socket = sockets.latest()
  meets(socket, server)
  await until(() => rooms.carries(socket.noteId), 'the room to catch up')
  carry(socket, server)
  return socket
}
beforeAll(async () => {
  await rooms.reach()
})
beforeEach(() => {
  rooms.clear()
  sockets.opened.length = 0
  ended = false
  session.signIn = new SignIn('session', () => (ended ? null : 'session'))
  session.rechecked = 0
})
describe('a note shared alone', () => {
  function shared(text: string, unsent?: Unsent): Doc {
    const note = lentNote(text, { unsent })
    follow(note)
    return note
  }
  const typed = (note: Doc, insert: string) => note.live!.edit([{ from: 0, to: 0, insert }])
  const stored = (server: Server, socket: Socket) => socket.wire.heard(ackFrame(1, Y.encodeStateVector(server.doc)))
  function restarted(note: Doc): Doc {
    const [kept, unsent] = [words(note), JSON.parse(JSON.stringify(note.unsent())) as Unsent]
    rooms.clear()
    return shared(kept, unsent)
  }
  test.each([
    ['nobody else wrote', '# One\n', 'typed # One\n'],
    ['somebody else wrote since it was read', '# One\ntheirs\n', 'typed # One\ntheirs\n'],
  ])('keeps what was typed before its room answered when %s', async (_when, held, kept) => {
    const note = shared('# One\n')
    const server = new Server(held)
    typed(note, 'typed ')
    note.reads = true
    await joined(server)
    expect(note.reads).toBe(false)
    expect(words(note)).toBe(kept)
    expect(server.words).toBe(kept)
  })
  test('holds words as unsent until the server has stored them, and sends them once after a restart', async () => {
    const note = shared('# One\n')
    const server = new Server('# One\n')
    const socket = await joined(server)
    typed(note, 'taken ')
    carry(socket, server)
    expect(note.dirty).toBe(true)
    stored(server, socket)
    expect(note.dirty).toBe(false)
    typed(note, 'lost ')
    socket.take()
    server.elsewhere(server.words.length, 'theirs\n', socket)
    stored(server, socket)
    expect(note.dirty).toBe(true)
    const back = restarted(note)
    server.doc.getText(TEXT).delete(server.words.indexOf('# '), 2)
    stored(server, await joined(server))
    expect(words(back)).toBe('lost taken One\ntheirs\n')
    expect(server.words).toBe(words(back))
    expect(back.dirty).toBe(false)
  })
  test.each([
    ['rewritten', '11'],
    ['erased', ''],
  ])('keeps a word %s but not yet stored that way when the server begins anew', async (_how, insert) => {
    const note = shared('Meeting at 10\n')
    const first = new Server('Meeting at 10\n')
    const socket = await joined(first)
    const ack = () => {
      const sv = Y.encodeStateVector(first.doc)
      socket.wire.heard(ackFrame(1, sv, Y.encodeStateAsUpdateV2(first.doc, sv)))
    }
    ack()
    expect(note.dirty).toBe(false)
    note.live!.edit([{ from: 11, to: 13, insert }])
    ack()
    expect(note.dirty).toBe(true)
    const anew = new Server('Meeting at 10\n')
    socket.went(1006)
    meets(socket, anew)
    await until(() => sockets.latest() !== socket, 'the room to be joined with a new document')
    await joined(anew)
    expect([words(note), anew.words]).toEqual(Array(2).fill(`Meeting at ${insert}\n`))
  })
  test('puts unsent words once into a document the server began anew', async () => {
    const note = shared('# One\ngone\n')
    const first = new Server('# One\ngone\n')
    const socket = await joined(first)
    typed(note, 'mine ')
    socket.take()
    const back = restarted(note)
    const anew = new Server('# One\ntheirs\n')
    const refused = sockets.latest()
    meets(refused, anew)
    await until(() => sockets.latest() !== refused, 'the room to be joined with a new document')
    await joined(anew)
    expect(words(back)).toBe('mine # One\ntheirs\n')
    expect(anew.words).toBe(words(back))
  })
})
describe('a canvas shared alone', () => {
  const card = (text: string) => ({ id: 'card', type: 'text' as const, text, x: 0, y: 0, width: 90, height: 40 })
  const board = (text: string) => stamped(emptyCanvas(), { ...emptyCanvas(), nodes: [card(text)] }, Date.now())
  function shared(canvas: Canvas, unsent?: Unsent) {
    const note = lentNote(writeCanvas(canvas), { kind: 'canvas', unsent })
    const drawing: PlaneSurface & { canvas: Canvas } = {
      ...surface(),
      canvas,
      arrived: (now) => {
        drawing.canvas = now
        note.replace(writeCanvas(now))
      },
    }
    follow(note)
    expect(sockets.opened.some((one) => !one.stopped)).toBe(false)
    rooms.drawing(note.key, drawing)
    const write = (text: string) => {
      const before = drawing.canvas
      drawing.canvas = stamped(before, { ...before, nodes: [card(text)] }, Date.now())
      drawing.shared?.push(before, drawing.canvas)
      note.replace(writeCanvas(drawing.canvas))
    }
    const change = (text: string, how?: 'aside') => {
      const before = drawing.canvas
      const after = board(text)
      note.replace(writeCanvas(after))
      drawing.canvas = after
      drawing.shared?.push(before, after, how)
    }
    const draws = (shown: boolean) => rooms.drawing(note.key, shown ? drawing : null)
    return { note, write, change, draws, says: () => drawing.canvas.nodes.map((one) => 'text' in one && one.text) }
  }
  const stored = (server: Server, socket: Socket) => socket.wire.heard(ackFrame(1, Y.encodeStateVector(server.doc)))
  test('is unsent until the server has stored it, and keeps the words of a card another deleted meanwhile', async () => {
    const { note, write } = shared(board('plan'))
    const server = new Server('')
    const socket = await joined(server)
    stored(server, socket)
    await until(() => !note.dirty, 'the canvas to be stored')
    write('plan taken')
    carry(socket, server)
    expect(note.dirty).toBe(true)
    stored(server, socket)
    expect(note.dirty).toBe(false)
    note.replace(`${note.text}\n`)
    await until(() => !note.dirty, 'a later writing of the same canvas to count as stored')
    write('plan taken lost')
    socket.take()
    const unsent = JSON.parse(JSON.stringify(note.unsent())) as Unsent
    rooms.clear()
    const there = readPlane(server.doc)
    pushPlane(server.doc, there, stamped(there, { ...there, nodes: [] }, Date.now()))
    const back = shared(board('plan taken lost'), unsent)
    expect(back.note.dirty).toBe(true)
    stored(server, await joined(server))
    await until(() => !back.note.dirty, 'the canvas to be stored')
    expect(back.says()).toEqual([expect.stringContaining('lost')])
    expect(readPlane(server.doc).nodes).toMatchObject([{ id: 'card', text: back.says()[0] }])
  })
  test('puts unsent words once into the card of a document the server began anew', async () => {
    const { write } = shared(board('plan'))
    const first = new Server('')
    const socket = await joined(first)
    carry(socket, first)
    stored(first, socket)
    write('plan mine')
    const anew = new Server('')
    pushPlane(anew.doc, emptyCanvas(), board('plan theirs'))
    socket.went(1006)
    meets(socket, anew)
    await until(() => sockets.latest() !== socket, 'the room to be joined with a new document')
    await joined(anew)
    expect(readPlane(anew.doc).nodes).toMatchObject([{ id: 'card', text: 'plan mine theirs' }])
  })
  test('is unsent as well when its text changed first, drawn or not, until the server has it', async () => {
    const { note, change, draws } = shared(board('plan'))
    const server = new Server('')
    let socket = await joined(server)
    stored(server, socket)
    await until(() => !note.dirty, 'the canvas to be stored')
    change('restored', 'aside')
    expect(note.dirty).toBe(true)
    carry(socket, server)
    stored(server, socket)
    expect(note.dirty).toBe(false)
    draws(false)
    change('pasted while another tab was in front')
    expect(note.dirty).toBe(true)
    draws(true)
    socket = await joined(server)
    expect(note.dirty).toBe(true)
    stored(server, socket)
    expect(note.dirty).toBe(false)
    expect(readPlane(server.doc).nodes).toMatchObject([{ text: 'pasted while another tab was in front' }])
  })
})
describe('a writer made a reader while the note is open in its room', () => {
  test('locks the note at once, before the spaces have been asked again', async () => {
    const note = lentNote('# A\n')
    follow(note)
    const server = new Server('# A\n')
    const socket = await joined(server)
    let answer = (): void => undefined
    const asked = new Promise<void>((done) => {
      answer = done
    })
    const loading = vi
      .spyOn((await import('../../accounts/src/account.svelte')).account, 'loadSpaces')
      .mockImplementation(() => asked)
    try {
      socket.went(NOW_READS)
      expect(note.reads).toBe(true)
      answer()
      await until(() => sockets.opened.length === 2, 'the room joined again')
      expect(note.reads).toBe(true)
      await joined(server)
      expect(note.reads).toBe(false)
    } finally {
      answer()
      loading.mockRestore()
    }
  })
  test('is a reader as soon as the room opens again, when the right went while the device was away, and only while it has a room', async () => {
    const note = lentNote('# A\n')
    follow(note)
    const server = new Server('# A\n')
    const socket = await joined(server)
    socket.went(1006)
    expect(note.reads).toBe(false)
    socket.arrive()
    socket.wire.heard(readingFrame())
    expect(note.reads).toBe(true)
    socket.wire.heard(syncStep1(server.doc))
    carry(socket, server)
    await until(() => rooms.carries('note-1'), 'the room to catch up again')
    expect(note.reads).toBe(true)
    follow()
    expect(note.reads).toBe(false)
  })
})
describe('one person’s cursor over two canvases (lxorb/orden-issues#2473)', () => {
  async function twoOpen() {
    const boards = ['one', 'two'].map((id) => ({
      id,
      note: lentNote('{}', { id, kind: 'canvas' }),
      plane: surface(),
      server: new Server(''),
    }))
    follow(...boards.map(({ note }) => note))
    for (const { note, plane } of boards) rooms.drawing(note.key, plane)
    const open = boards.map((one) => {
      const socket = sockets.opened.find(({ noteId }) => noteId === one.id)
      if (!socket) throw new Error('no socket was opened')
      meets(socket, one.server)
      return { ...one, key: one.note.key, socket }
    })
    await until(() => open.every(({ id }) => rooms.carries(id)), 'both rooms to catch up')
    vi.useFakeTimers()
    const hands = async () => {
      await elapse(50)
      return open.map(({ socket, server }) => {
        carry(socket, server)
        return server.hand
      })
    }
    return { open, hands }
  }
  const HERE = { x: 1, y: 2 }
  afterEach(() => {
    rooms.worksIn(null)
    vi.useRealTimers()
  })
  test('is only ever in the one worked in', async () => {
    const { open, hands } = await twoOpen()
    for (const { plane } of open) plane.shared?.hand(HERE, null)
    expect(await hands()).toEqual([null, null])
    const [one, two] = open.map(({ key }) => key)
    rooms.worksIn(one ?? null)
    expect(await hands()).toMatchObject([HERE, null])
    rooms.worksIn(two ?? null)
    expect(await hands()).toMatchObject([null, HERE])
    rooms.inFront(two ?? null)
    expect(await hands()).toMatchObject([null, HERE])
    rooms.inFront(one ?? null)
    expect(await hands()).toEqual([null, null])
  })
  test('goes after a minute in which nothing was done, and is back with the next thing done', async () => {
    const { open, hands } = await twoOpen()
    const key = open[0]?.key ?? null
    open[0]?.plane.shared?.hand(HERE, null)
    rooms.worksIn(key)
    await elapse(59_000)
    expect(await hands()).toMatchObject([HERE, null])
    rooms.worksIn(key)
    await elapse(59_000)
    expect(await hands()).toMatchObject([HERE, null])
    await elapse(1000)
    expect(await hands()).toEqual([null, null])
    rooms.worksIn(key)
    expect(await hands()).toMatchObject([HERE, null])
  })
})
test('others see one caret of a person, where they or an AI of theirs wrote last (lxorb/orden-issues#3492)', async () => {
  const notes = ['one', 'two'].map((id) => lentNote('# Plan\n', { id }))
  follow(...notes)
  const servers = notes.map(() => new Server('# Plan\n'))
  const lines = [...sockets.opened]
  for (const [at, server] of servers.entries()) meets(lines[at]!, server)
  await until(() => rooms.carries('one') && rooms.carries('two'), 'both rooms to catch up')
  vi.useFakeTimers()
  const carets = async () => {
    await elapse(50)
    return servers.map((server, at) => {
      carry(lines[at]!, server)
      return server.caret
    })
  }
  const [one, two] = notes.map(({ live }) => live!)
  const types = (at: number, insert: string) =>
    one!.local(ChangeSet.of({ from: at, insert }, one!.text.length), EditorSelection.single(at + insert.length), null)
  try {
    types(2, 'My ')
    expect(await carets()).toEqual([5, null])
    two!.edit([{ from: 7, to: 7, insert: 'from the AI' }], { userEvent: 'agent' })
    expect(await carets()).toEqual([null, 18])
    types(5, 'own ')
    expect(await carets()).toEqual([9, null])
  } finally {
    rooms.worksIn(null)
    vi.useRealTimers()
  }
})
describe('a room that will not have this device', () => {
  test.each([
    ['is as large as it may get', 1009, 0, ['This note is as large as a note in a room may get.']],
    ['shut it out', 1008, 0, []],
    ['turned the note away', 4404, 0, []],
    ['ended its session', 4401, 1, []],
  ])('and %s is not dialled again until the note is opened anew', async (_why, code, rechecked, told) => {
    said.length = 0
    const note = lentNote('# A\n')
    follow(note)
    const socket = await joined(new Server('# A\n'))
    socket.went(code)
    follow(note)
    expect(socket.stopped).toBe(true)
    expect(sockets.opened).toHaveLength(1)
    expect(rooms.carries('note-1')).toBe(false)
    expect(session.rechecked).toBe(rechecked)
    expect(said).toEqual(told)
    follow()
    follow(note)
    expect(sockets.opened).toHaveLength(2)
  })
  test('a room is dialled again with the session that took over, not the one it was opened with', async () => {
    const note = lentNote('# A\n')
    follow(note)
    const socket = await joined(new Server('# A\n'))
    ended = true
    session.signIn = new SignIn('upgraded', () => 'upgraded')
    follow(note)
    expect(socket.stopped).toBe(true)
    expect(sockets.latest().signIn).toBe(session.signIn)
  })
})
