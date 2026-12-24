import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { emptyPages } from '@orden/markdown/pages'
import { awarenessUpdate, receive, syncStep1 } from '@orden/rooms'
import { readPlane } from '@orden/rooms/plane'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import Canvas from '../../src/lib/canvas/src/Canvas.svelte'
import Pages from '../../src/lib/pages/src/Pages.svelte'
import { CanvasStore } from '../../src/lib/canvas/src/store.svelte'
import { tools } from '../../src/lib/canvas/src/tools.svelte'
import { inRooms, rooms } from '../../src/lib/collab/src/api'
import { account } from '../../src/lib/accounts/src/api'
import { NoteDoc, Tab } from '../../src/lib/documents/src/api'
import { sharedWithYou } from '../../src/lib/sharing/src/api'
import { idle } from './settle'
import * as sockets from '../room-sockets'

vi.mock('../../src/lib/platform/src/late', async () => ({
  Line: (await import('../room-sockets')).FakeSocket,
}))
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.hasPointerCapture = () => false
type Socket = sockets.FakeSocket
const surfaces = {
  canvas: { shown: Canvas, text: writeCanvas(emptyCanvas()) },
  pages: { shown: Pages, text: writeCanvas(emptyPages('a4')) },
} as const
let host: HTMLElement
let close = () => undefined
beforeAll(async () => {
  vi.spyOn(sharedWithYou, 'mayWrite').mockReturnValue(true)
  await rooms.reach()
})
beforeEach(() => {
  tools.choose('draw')
  sockets.opened.length = 0
  account.token = 'session'
  account.user = { id: 'drawer', email: 'drawer@example.com', name: null }
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  close()
  rooms.clear()
  host.remove()
  account.user = null
  account.token = null
})
function carry(socket: Socket, doc: Y.Doc, awareness: Awareness) {
  for (const message of socket.take()) {
    const back = receive(message, doc, awareness, 'socket')
    if (back) socket.wire.heard(back)
  }
}
async function onThePlane(kind: keyof typeof surfaces) {
  const { shown, text } = surfaces[kind]
  const lent = { id: 'plane-1', to: 'drawer' }
  const note = new NoteDoc({ kind, path: null, name: kind, text, dirty: false, lent }, () => undefined)
  const tab = new Tab(note, 'pane')
  rooms.follow(inRooms([{ key: note.key, note }]))
  const mounted = mount(shown, { target: host, props: { tab, focused: true } })
  close = () => void unmount(mounted)
  flushSync()
  const socket = sockets.latest()
  const doc = new Y.Doc()
  const server = new Awareness(doc)
  socket.arrive()
  socket.wire.heard(syncStep1(doc))
  carry(socket, doc, server)
  await vi.waitFor(() => expect(rooms.carries('plane-1'), 'the room to catch up').toBe(true), {
    timeout: 10_000,
  })
  const phone = new Awareness(new Y.Doc())
  phone.setLocalState({ who: { name: 'Phone', accent: 'blue' } })
  socket.wire.heard(awarenessUpdate(phone, [phone.clientID]))
  phone.setLocalStateField('hand', { x: 40, y: 60 })
  socket.wire.heard(awarenessUpdate(phone, [phone.clientID]))
  flushSync()
  return { socket, tab, doc, server }
}
function handsOn(tab: Tab): string[] {
  return (CanvasStore.drawing(tab.note, [tab])?.plane.hands ?? []).map((one) => one.name)
}
const card = (id: string) => ({ id, type: 'text' as const, text: id, x: 0, y: 0, width: 200, height: 80 })
const lay = (tab: Tab, id: string) =>
  CanvasStore.drawing(tab.note, [tab])!.edit((was) => ({ ...was, nodes: [...was.nodes, card(id)] }))
const cards = (doc: Y.Doc) => readPlane(doc).nodes.flatMap((one) => (one.type === 'text' ? one.id : []))
test.each([
  ['a canvas', 'canvas'],
  ['a notebook', 'pages'],
] as const)(
  '%s open twice is one drawing, and stays in its room whichever of the two is closed first (lxorb/orden-issues#2997)',
  async (_, kind) => {
    const { socket, tab, doc, server } = await onThePlane(kind)
    const other = new Tab(tab.note, 'beside')
    const beside = mount(surfaces[kind].shown, { target: host, props: { tab: other, focused: false } })
    flushSync()
    lay(other, 'b')
    expect(CanvasStore.drawing(tab.note, [tab])?.canvas).toBe(CanvasStore.drawing(tab.note, [other])?.canvas)
    close()
    close = () => void unmount(beside)
    flushSync()
    expect([sockets.opened.length, socket.stopped]).toEqual([1, false])
    lay(other, 'c')
    carry(socket, doc, server)
    expect(cards(doc).sort()).toEqual(['b', 'c'])
    expect(handsOn(other)).toEqual(['Phone'])
  },
)
test.each([
  ['a canvas', 'canvas'],
  ['a notebook', 'pages'],
] as const)(
  '%s stays in its room, still showing the other device’s hand, when the account is read again',
  async (_, kind) => {
    const { socket, tab } = await onThePlane(kind)
    expect(handsOn(tab)).toEqual(['Phone'])
    account.user = { id: 'drawer', email: 'drawer@example.com', name: null }
    flushSync()
    await idle(5)
    flushSync()
    expect(sockets.opened).toHaveLength(1)
    expect(socket.stopped).toBe(false)
    expect(handsOn(tab)).toEqual(['Phone'])
    expect(host.querySelector('svg.hands text')?.textContent).toBe('Phone')
  },
)
