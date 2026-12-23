import { describe, expect, test, vi } from 'vitest'
import { signedIn } from '../../../../test/signed-in'
import { receive, syncStep1, syncUpdate } from '@orden/rooms'
import { readPlane, seedPlane } from '@orden/rooms/plane'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { type Canvas, type CanvasNode, emptyCanvas } from '@orden/markdown/canvas'
import type { Hand, PlaneSurface, Reachable, SharedPlane } from '@orden/markdown/plane'
import * as sockets from '../../../../test/room-sockets'

vi.mock('./socket', async () => ({
  RoomSocket: (await import('../../../../test/room-sockets')).FakeSocket,
}))
const { CarriedPlaneRoom, LentPlane } = await import('./api')
class Server {
  readonly doc = new Y.Doc()
  private readonly awareness = new Awareness(this.doc)
  constructor(canvas: Canvas) {
    this.doc.transact(() => seedPlane(this.doc, canvas), 'room')
  }
  answer(message: Uint8Array): Uint8Array | null {
    return receive(message, this.doc, this.awareness, 'socket')
  }
  elsewhere(canvas: Canvas, socket: sockets.FakeSocket) {
    const before = Y.encodeStateVector(this.doc)
    this.doc.transact(() => seedPlane(this.doc, canvas), 'socket')
    socket.wire.heard(syncUpdate(Y.encodeStateAsUpdate(this.doc, before)))
  }
  get plane(): Canvas {
    return readPlane(this.doc)
  }
}
class Surface implements PlaneSurface {
  canvas: Canvas
  shared: SharedPlane | null = null
  hands: readonly Hand[] = []
  reachable: Reachable = { undo: false, redo: false }
  arrivals = 0
  constructor(canvas: Canvas) {
    this.canvas = canvas
  }
  arrived(canvas: Canvas) {
    this.canvas = canvas
    this.arrivals++
  }
  handsAre(hands: readonly Hand[]) {
    this.hands = hands
  }
  historyIs(reachable: Reachable) {
    this.reachable = reachable
  }
}
function card(id: string, x = 0): CanvasNode {
  return { id, type: 'text', x, y: 0, width: 250, height: 60, text: id }
}
function drawn(...nodes: CanvasNode[]): Canvas {
  return { ...emptyCanvas(), nodes }
}
function carry(socket: sockets.FakeSocket, server: Server) {
  for (const message of socket.take()) {
    const back = server.answer(message)
    if (back) socket.wire.heard(back)
  }
}
function joining(file: Canvas, theirs: Canvas) {
  const surface = new Surface(file)
  const server = new Server(theirs)
  const carrying = new LentPlane(null, { stored: () => undefined, again: () => undefined })
  const room = new CarriedPlaneRoom({
    carrying,
    noteId: 'c1',
    signIn: signedIn('session'),
    surface,
    who: { name: 'Mac', accent: 'blue' },
    scheme: 'dark',
    onPeers: () => undefined,
    gone: () => undefined,
    refused: () => undefined,
    shut: () => undefined,
    holds: () => true,
  })
  carrying.on(surface)
  return {
    surface,
    server,
    room,
    socket: sockets.latest(),
  }
}
function settled(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
async function inTheRoom(file: Canvas, room: Canvas) {
  const held = joining(file, room)
  held.socket.arrive()
  held.socket.wire.heard(syncStep1(held.server.doc))
  carry(held.socket, held.server)
  await settled()
  carry(held.socket, held.server)
  return held
}
function ids(canvas: Canvas): string[] {
  return canvas.nodes.map((node) => node.id)
}
describe('a room answering after the tab has moved on', () => {
  test('a room that has been left carries nothing at all', async () => {
    const held = joining(drawn(card('mine')), drawn(card('theirs')))
    held.socket.arrive()
    held.socket.wire.heard(syncStep1(held.server.doc))
    held.room.leave()
    carry(held.socket, held.server)
    await settled()
    carry(held.socket, held.server)
    expect(ids(held.server.plane)).toEqual(['theirs'])
    expect(held.surface.shared).toBeNull()
  })
})
describe('a canvas whose tab has not moved on', () => {
  test('merges both planes, keeping what each side had', async () => {
    const held = await inTheRoom(drawn(card('mine')), drawn(card('theirs', 400)))
    expect(ids(held.surface.canvas).sort()).toEqual(['mine', 'theirs'])
    expect(held.surface.shared).not.toBeNull()
  })
  test('and what another device draws reaches the surface', async () => {
    const held = await inTheRoom(drawn(card('a')), drawn(card('a')))
    held.server.elsewhere(drawn(card('a'), card('theirs', 400)), held.socket)
    carry(held.socket, held.server)
    expect(ids(held.surface.canvas).sort()).toEqual(['a', 'theirs'])
  })
})
