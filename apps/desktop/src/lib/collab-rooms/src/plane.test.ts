import { describe, expect, test, vi } from 'vitest'
import { syncStep1, syncUpdate } from '@orden/rooms'
import { pushPlane, readPlane, seedPlane } from '@orden/rooms/plane'
import { mergedOn } from '@orden/sync-core'
import * as Y from 'yjs'
import { type Canvas, type CanvasNode, emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-stamp'
import type { Hand, PlaneSurface, Reachable, SharedPlane } from '@orden/markdown/plane'
import * as sockets from '../../../../test/room-sockets'

vi.mock('../../platform/src/late', async () => ({
  Line: (await import('../../../../test/room-sockets')).FakeSocket,
}))
const { CarriedPlaneRoom, LentPlane } = await import('./api')
class Server extends sockets.Server {
  constructor(canvas: Canvas) {
    super()
    this.doc.transact(() => seedPlane(this.doc, canvas), 'room')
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
  follow() {
    return undefined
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
function card(id: string, x = 0, text = id): CanvasNode {
  return { id, type: 'text', x, y: 0, width: 250, height: 60, text }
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
const to = { stored: () => undefined, again: () => undefined, keeps: () => false }
function joining(file: Canvas, theirs: Canvas, read = '') {
  const surface = new Surface(file)
  const server = new Server(theirs)
  const carrying = new LentPlane({ read }, to)
  const room = new CarriedPlaneRoom({
    carrying,
    ...sockets.entering(),
    surface,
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
async function inTheRoom(...asked: Parameters<typeof joining>) {
  const held = joining(...asked)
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
describe('a canvas whose document the server began anew', () => {
  const START = 'Meeting at 10'
  const HERE = [START, 'Meeting at 11', 'Meeting at 1', 'Meeting at', 'Meeting at 10 sharp', '']
  const THERE = [START, 'Meeting at 12', 'Lunch at 10', '']
  const now = Date.now()
  const start = stamped(emptyCanvas(), drawn(card('a', 0, START), card('b')), now)
  const said = (text: string, at: number) => stamped(start, { ...start, nodes: [card('a', 0, text), card('b')] }, at)
  const roomOf = (canvas: Canvas) => {
    const doc = new Y.Doc()
    pushPlane(doc, emptyCanvas(), canvas)
    return doc
  }
  const meets = (lent: InstanceType<typeof LentPlane>, room: Y.Doc) =>
    lent.met(Y.encodeStateAsUpdate(room), Y.encodeStateVector(room), false)
  async function left(mine: string, late: boolean) {
    const [surface, room, owed] = [new Surface(start), roomOf(start), vi.fn()]
    const lent = new LentPlane({ read: '' }, { ...to, stored: owed })
    lent.on(surface)
    await meets(lent, room)
    Y.applyUpdate(room, Y.encodeStateAsUpdate(lent.doc))
    const ack = () => {
      const sv = Y.encodeStateVector(room)
      lent.acked(1, sv, Y.encodeStateAsUpdateV2(room, sv))
    }
    ack()
    expect(owed).toHaveBeenLastCalledWith(true)
    const before = surface.canvas
    if (mine !== START) {
      surface.canvas = stamped(before, { ...before, nodes: [card('a', 0, mine), card('b')] }, now + 20)
      surface.shared?.push(before, surface.canvas)
      if (late) ack()
      expect(owed).toHaveBeenLastCalledWith(false)
    }
    return { surface, lent }
  }
  const words = (canvas: Canvas) => canvas.nodes.map((one) => 'text' in one && one.text)
  async function begins(lent: InstanceType<typeof LentPlane>, surface: Surface, there: string, at: number) {
    const anew = roomOf(said(there, at))
    expect(await meets(lent, anew)).toBe('hold')
    lent.on(surface)
    expect(await meets(lent, anew)).toBe('go')
    expect(words(readPlane(lent.doc))).toEqual(words(surface.canvas))
    return words(surface.canvas)
  }
  test.each(HERE.flatMap((mine) => THERE.map((there) => [mine, there] as const)))(
    'tells "%s" here and "%s" there from what both once held',
    async (mine, there) => {
      for (const late of [false, true]) {
        for (const at of [now + 10, now + 30]) {
          const { surface, lent } = await left(mine, late)
          const [one = '', other = ''] = [mine, there].sort()
          expect(await begins(lent, surface, there, at)).toEqual([mergedOn(START, one, other), 'b'])
          const again = await left(mine, late)
          if (mine === START) continue
          const kept = new Surface(again.surface.canvas)
          const back = new LentPlane(again.lent.unsent(), to)
          back.on(kept)
          const [text] = await begins(back, kept, there, at)
          expect(text).toContain(there)
          if (!START.startsWith(mine)) expect(text).toContain(mine)
        }
      }
    },
  )
})
describe('one card written in on both sides', () => {
  const was = drawn(card('a', 0, 'plan'))
  const said = (text: string, now: number) => stamped(was, drawn(card('a', 0, text)), now)
  const words = (canvas: Canvas) => canvas.nodes.map((one) => 'text' in one && one.text)
  test('keeps the words of both when the room answers, and those of neither twice', async () => {
    const held = await inTheRoom(said('plan here', 1), said('plan there', 2), writeCanvas(was))
    expect(words(held.surface.canvas)).toEqual(['plan here there'])
    expect(words(held.server.plane)).toEqual(['plan here there'])
  })
  test('keeps the words of both when nothing says what they began as', async () => {
    const held = await inTheRoom(said('plan here', 1), said('other', 2))
    expect(words(held.server.plane)).toEqual([expect.stringContaining('plan here')])
    expect(words(held.server.plane)).toEqual([expect.stringContaining('other')])
  })
})
