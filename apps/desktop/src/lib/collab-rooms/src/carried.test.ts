import { describe, expect, test, vi } from 'vitest'
import { SharedDoc } from '@orden/editor'
import { awarenessUpdate, forget, readingFrame, readSync, receive, syncStep1, TEXT, unattended } from '@orden/rooms'
import { ackFrame, epochFrame, NEW_EPOCH } from '@orden/sync-core'
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness'
import * as Y from 'yjs'
import type { Carrying } from './carried'
import { relative } from './peers'
import * as sockets from '../../../../test/room-sockets'

vi.mock('../../platform/src/late', async () => ({
  Line: (await import('../../../../test/room-sockets')).FakeSocket,
}))
const { CarriedRoom, CarriedPlaneRoom } = await import('./carried')
const { entering, Server } = sockets
type Server = sockets.Server
function seeded(words: string): Uint8Array {
  const doc = new Y.Doc()
  doc.clientID = 1
  doc.getText(TEXT).insert(0, words)
  return Y.encodeStateAsUpdate(doc)
}
interface Device {
  doc: Y.Doc
  confirmed: Uint8Array
  pending: boolean
  verdict: 'go' | 'hold' | Promise<'go'>
  met: Uint8Array[]
  acks: [number, Uint8Array][]
  epoch: number
  live: boolean[]
  gone: number
}
function carrying(device: Device): Carrying {
  return {
    doc: device.doc,
    device: 'laptop-device',
    pending: () => device.pending,
    confirmedSv: () => Y.encodeStateVectorFromUpdate(device.confirmed),
    met: async (update) => {
      device.met.push(update)
      const verdict = await device.verdict
      if (verdict === 'go') Y.applyUpdate(device.doc, update, 'pulled')
      return verdict
    },
    acked: (seq, sv) => device.acks.push([seq, sv]),
    isOn: (epoch) => epoch === device.epoch,
    live: (on) => device.live.push(on),
  }
}
function join(device: Device) {
  const note = new SharedDoc(device.doc.getText(TEXT).toJSON())
  const room = new CarriedRoom({
    ...entering(),
    gone: () => (device.gone += 1),
    holds: () => true,
    note,
    carrying: carrying(device),
  })
  const socket = sockets.latest()
  return { room, socket }
}
type Joined = ReturnType<typeof join>
function device(account: Uint8Array, typed?: string): Device {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, account)
  doc.clientID = 77
  if (typed) doc.getText(TEXT).insert(doc.getText(TEXT).length, typed)
  return {
    doc,
    confirmed: account,
    pending: !!typed,
    verdict: 'go',
    met: [],
    acks: [],
    epoch: 1,
    live: [],
    gone: 0,
  }
}
async function greet(server: Server, socket: sockets.FakeSocket) {
  socket.wire.heard(syncStep1(server.doc))
  for (const message of socket.take()) {
    const answer = server.answer(message)
    if (answer) socket.wire.heard(answer)
  }
  await new Promise((resolve) => setTimeout(resolve, 0))
  for (const message of socket.take()) server.answer(message)
}
describe('a room carrying the engine’s document', () => {
  test('offers orden.v2 and the device, and with nothing pending meets the room as v1 does', async () => {
    const account = seeded('We ship on Monday.')
    const server = new Server()
    Y.applyUpdate(server.doc, account)
    server.doc.getText(TEXT).insert(0, 'Room: ')
    const one = device(account)
    const { socket } = join(one)
    expect(socket.offers).toEqual(['orden.v2', 'orden.device.laptop-device'])
    socket.arrive()
    await greet(server, socket)
    expect(one.doc.getText(TEXT).toJSON()).toBe('Room: We ship on Monday.')
    expect(one.met).toEqual([])
    expect(one.live).toEqual([true])
  })
  test('with pending edits, opens with the confirmed state and sends nothing until it is met', async () => {
    const account = seeded('We ship on Monday.')
    const server = new Server()
    Y.applyUpdate(server.doc, account)
    server.doc.getText(TEXT).insert(0, 'Room: ')
    const one = device(account, ' Laptop.')
    const { socket } = join(one)
    socket.arrive()
    const [question] = socket.take()
    const read = question ? readSync(question) : null
    expect(read?.kind).toBe('step1')
    expect(read && 'sv' in read ? [...read.sv] : []).toEqual([...Y.encodeStateVectorFromUpdate(account)])
    one.doc.getText(TEXT).insert(0, '>')
    expect(socket.take()).toEqual([])
    socket.wire.heard(syncStep1(server.doc))
    const answer = server.answer(question ?? new Uint8Array())
    if (answer) socket.wire.heard(answer)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(one.met).toHaveLength(1)
    for (const message of socket.take()) server.answer(message)
    expect(server.words).toBe('>Room: We ship on Monday. Laptop.')
    expect(one.doc.getText(TEXT).toJSON()).toBe('>Room: We ship on Monday. Laptop.')
    expect(one.live).toEqual([true])
  })
  test('a note held for the question stays out, reading and sending nothing', async () => {
    const account = seeded('We ship on Monday.')
    const server = new Server()
    Y.applyUpdate(server.doc, account)
    server.doc.getText(TEXT).insert(0, 'Room: ')
    const one = device(account, ' Laptop.')
    one.verdict = 'hold'
    const { socket } = join(one)
    socket.arrive()
    await greet(server, socket)
    expect(one.met).toHaveLength(1)
    expect(socket.stopped).toBe(true)
    expect(one.doc.getText(TEXT).toJSON()).toBe('We ship on Monday. Laptop.')
    expect(server.words).toBe('Room: We ship on Monday.')
    expect(one.live).not.toContain(true)
  })
  async function judged(ends: (joined: Joined) => void) {
    const account = seeded('We ship on Monday.')
    const server = new Server()
    Y.applyUpdate(server.doc, account)
    const one = device(account, ' Laptop.')
    let judge: (verdict: 'go') => void = () => undefined
    one.verdict = new Promise((resolve) => (judge = resolve))
    const joined = join(one)
    joined.socket.arrive()
    await greet(server, joined.socket)
    ends(joined)
    one.verdict = 'go'
    judge('go')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(one.live).not.toContain(true)
    return { server, one, socket: joined.socket }
  }
  test.each([
    ['left', ({ room }: Joined) => room.leave()],
    ['lost', ({ socket }: Joined) => socket.went(1006)],
  ])('a room %s while the engine still judges is not joined by that answer', async (_how, ends) => {
    expect((await judged(ends)).one.live).toEqual([false])
  })
  test('a connection opened again while the engine still judges is judged anew', async () => {
    const { server, one, socket } = await judged((joined) => {
      joined.socket.went(1006)
      joined.socket.arrive()
    })
    await greet(server, socket)
    expect(one.met).toHaveLength(2)
    expect(one.live.at(-1)).toBe(true)
    expect(server.words).toBe('We ship on Monday. Laptop.')
  })
  test('shows and sends carets only while the note is bound to the document (#542)', async () => {
    const account = seeded('We ship on Monday.')
    const server = new Server()
    Y.applyUpdate(server.doc, account)
    const one = device(account)
    let bound = false
    const told: unknown[] = []
    const room = new CarriedRoom({
      ...entering(),
      holds: () => bound,
      note: { announce: (effects) => told.push(...effects.map((effect) => effect.value)) },
      carrying: carrying(one),
    })
    const socket = sockets.latest()
    socket.arrive()
    await greet(server, socket)
    const phone = new Awareness(new Y.Doc())
    const text = one.doc.getText(TEXT)
    phone.setLocalState({ who: { name: 'Phone', accent: '#f00' } })
    socket.wire.heard(awarenessUpdate(phone, [phone.clientID]))
    phone.setLocalStateField('caret', { anchor: relative(text, 17), head: relative(text, 17) })
    socket.wire.heard(awarenessUpdate(phone, [phone.clientID]))
    expect(told.at(-1)).toEqual([])
    room.working(1)
    room.moved(3, 3)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(room.awareness.getLocalState()?.caret).toBeUndefined()
    bound = true
    room.shown()
    expect(told.at(-1)).toHaveLength(1)
    room.moved(3, 3)
    await vi.waitFor(() => expect(room.awareness.getLocalState()?.caret).toMatchObject({ head: relative(text, 3) }))
    room.leave()
    phone.destroy()
  })
  test('leaves nothing of a room on the engine’s document once it is left', () => {
    const one = device(seeded('We ship.'))
    for (let carried = 0; carried < 3; carried++) join(one).room.leave()
    expect(one.doc._observers.has('destroy')).toBe(false)
  })
  test('is seen at once by whoever stayed in the room when the room greets its socket again', () => {
    const one = device(seeded('We ship.'))
    const { room, socket } = join(one)
    const hall = new Awareness(new Y.Doc())
    unattended(hall)
    const stayed = new Awareness(new Y.Doc())
    hall.on('update', ({ added, updated, removed }: Record<'added' | 'updated' | 'removed', number[]>) => {
      const message = awarenessUpdate(hall, [...added, ...updated, ...removed])
      receive(message, stayed.doc, stayed, 'room')
    })
    const speak = () => {
      for (const said of socket.take()) receive(said, hall.doc, hall, 'socket')
    }
    socket.arrive()
    socket.wire.heard(syncStep1(hall.doc))
    speak()
    expect(stayed.getStates().has(one.doc.clientID)).toBe(true)
    socket.went(1006)
    forget(hall, [one.doc.clientID], 'socket')
    expect(stayed.getStates().has(one.doc.clientID)).toBe(false)
    socket.arrive()
    socket.wire.heard(syncStep1(hall.doc))
    speak()
    expect(stayed.getStates().has(one.doc.clientID)).toBe(true)
    room.leave()
    stayed.destroy()
    hall.destroy()
  })
  test('hears the room’s acknowledgement, and lets go on 4001', async () => {
    const account = seeded('We ship.')
    const server = new Server()
    Y.applyUpdate(server.doc, account)
    const one = device(account)
    const { socket } = join(one)
    socket.arrive()
    one.doc.getText(TEXT).insert(0, 'at once: ')
    socket.wire.heard(epochFrame(1, 'base'))
    const asked = socket.take()
    one.doc.getText(TEXT).insert(0, 'Typed ')
    expect(socket.take()).toEqual([])
    for (const message of asked) socket.send(message)
    await greet(server, socket)
    expect(server.words).toBe('Typed at once: We ship.')
    expect(one.live).toEqual([true])
    const sv = Y.encodeStateVector(server.doc)
    socket.wire.heard(ackFrame(7, sv))
    expect(one.acks).toEqual([[7, sv]])
    socket.went(NEW_EPOCH)
    expect(one.gone).toBe(1)
    expect(one.live.at(-1)).toBe(false)
  })
  test('leaves a room on another document before a word passes either way', async () => {
    const server = new Server()
    Y.applyUpdate(server.doc, seeded('The same note, begun again.'))
    const one = device(seeded('We ship.'))
    const { socket } = join(one)
    socket.arrive()
    one.doc.getText(TEXT).insert(0, 'Typed at once: ')
    for (const message of socket.take()) server.answer(message)
    socket.wire.heard(epochFrame(2, 'base'))
    await greet(server, socket)
    expect(one.gone).toBe(1)
    expect(one.doc.getText(TEXT).toJSON()).toBe('Typed at once: We ship.')
    expect(server.words).toBe('The same note, begun again.')
    expect(one.live).not.toContain(true)
  })
  test('a canvas’s room carries its document and says where this hand is', async () => {
    const account = seeded('')
    const server = new Server()
    Y.applyUpdate(server.doc, account)
    const one = device(account)
    const hands: unknown[] = []
    const room = new CarriedPlaneRoom({
      ...entering(),
      surface: {
        canvas: { nodes: [], edges: [], ink: [], at: {}, gone: {} },
        shared: null,
        follow: () => undefined,
        arrived: () => undefined,
        handsAre: (said) => hands.push(said),
        historyIs: () => undefined,
      },
      carrying: carrying(one),
    })
    const socket = sockets.latest()
    expect(socket.offers).toEqual(['orden.v2', 'orden.device.laptop-device'])
    socket.arrive()
    await greet(server, socket)
    expect(room.settled).toBe(true)
    room.working(1)
    room.hand({ x: 10, y: 20 }, null)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(socket.take().length).toBeGreaterThan(0)
    room.leave()
    expect(hands.at(-1)).toEqual([])
  })
})
describe('a carried room for a note the room says may only be read (lxorb/orden-issues#1893)', () => {
  test('sends no hand, no name and nothing another window of this app hands it', async () => {
    const account = seeded('')
    const server = new Server()
    Y.applyUpdate(server.doc, account)
    const one = device(account)
    const room = new CarriedPlaneRoom({
      ...entering(),
      surface: {
        canvas: { nodes: [], edges: [], ink: [], at: {}, gone: {} },
        shared: null,
        follow: () => undefined,
        arrived: () => undefined,
        handsAre: () => undefined,
        historyIs: () => undefined,
      },
      carrying: carrying(one),
    })
    const socket = sockets.latest()
    const said: Uint8Array[] = []
    const take = socket.take.bind(socket)
    socket.take = () => {
      const taken = take()
      said.push(...taken)
      return taken
    }
    socket.arrive()
    socket.wire.heard(readingFrame())
    await greet(server, socket)
    expect(room.settled).toBe(true)
    room.working(1)
    room.hand({ x: 10, y: 20 }, null)
    const elsewhere = new Awareness(new Y.Doc())
    elsewhere.setLocalStateField('who', { name: 'Second window', accent: '#fff' })
    applyAwarenessUpdate(room.awareness, encodeAwarenessUpdate(elsewhere, [elsewhere.clientID]), 'relayed')
    await new Promise((resolve) => setTimeout(resolve, 50))
    socket.take()
    expect(said.length).toBeGreaterThan(0)
    expect(said.filter((message) => message[0] === 1)).toEqual([])
    room.leave()
  })
})
