import { setPeers, type SharedDoc } from '@orden/editor'
import { readSync, receive, syncStep1Of, syncStep2Of, take, TEXT } from '@orden/rooms'
import { DEVICE_PROTOCOL, NEW_EPOCH, roomNews, ROOM_V2 } from '@orden/sync-core'
import type { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { type InkStroke, writeCanvas } from '@orden/markdown/canvas'
import { type PlaneSurface, type Point } from '@orden/markdown/plane'
import { readPlane } from '@orden/rooms/plane'
import { type Opening, ROOM, RoomDoor } from './door'
import { Hands } from './hands'
import { type Entering, JoinedRoom } from './joined'
import { peersIn, relative } from './peers'

export interface Carrying {
  doc: Y.Doc
  device?: string
  pending(): boolean
  confirmedSv(): Uint8Array
  met(update: Uint8Array, holds: Uint8Array, reads: boolean): Promise<'go' | 'hold'>
  acked(seq: number, sv: Uint8Array): void
  epoch(epoch: number, base: string): void
  live(on: boolean): void
  parted?(): void
}
class CarryingDoor extends RoomDoor {
  private meeting = false
  private asked: Uint8Array | null = null
  private answer: Uint8Array | null = null
  private waiting: Uint8Array[] = []
  constructor(
    opening: Opening,
    private readonly carrying: Carrying,
  ) {
    const { doc, device } = carrying
    super(opening, doc, [ROOM_V2, ...(device === undefined ? [] : [`${DEVICE_PROTOCOL}${device}`])])
  }
  protected override greet() {
    this.meeting = this.carrying.pending()
    this.asked = null
    this.answer = null
    this.waiting = []
    this.greeted = false
    this.settled = false
    super.greet()
  }
  protected override question(): Uint8Array {
    return this.meeting ? syncStep1Of(this.carrying.confirmedSv()) : super.question()
  }
  protected override sending(): boolean {
    return !this.meeting
  }
  protected override went(code: number, said: string) {
    this.carrying.live(false)
    if (code === NEW_EPOCH) {
      this.socket.stop()
      this.opening.gone()
      return
    }
    super.went(code, said)
  }
  protected override async hear(message: Uint8Array) {
    const news = roomNews(message)
    if (news?.t === 'ack') this.carrying.acked(news.seq, news.sv)
    if (news?.t === 'epoch') this.carrying.epoch(news.epoch, news.epochBase)
    if (news) return
    if (this.meeting) await this.meet(message)
    else await super.hear(message)
  }
  protected override async together() {
    await super.together()
    this.carrying.live(true)
  }
  protected override dropped() {
    this.carrying.live(false)
    this.carrying.parted?.()
  }
  private async meet(message: Uint8Array) {
    const sync = readSync(message)
    if (!sync) {
      receive(message, this.doc, this.awareness, ROOM)
      return
    }
    if (sync.kind === 'update') this.waiting.push(sync.update)
    else if (sync.kind === 'step1') this.asked = sync.sv
    else this.answer ??= sync.update
    if (!this.asked || !this.answer || this.greeted) return
    this.greeted = true
    if ((await this.carrying.met(this.answer, this.asked, this.reads)) === 'hold') {
      this.socket.stop()
      this.alone()
      return
    }
    for (const update of this.waiting) take(this.doc, update, ROOM)
    this.waiting = []
    this.meeting = false
    this.socket.send(syncStep2Of(Y.encodeStateAsUpdate(this.doc, this.asked)))
    await this.together()
  }
}
export interface Carried extends Entering {
  note: Pick<SharedDoc, 'announce'>
  carrying: Carrying
}
export class CarriedRoom extends JoinedRoom {
  constructor(private readonly carried: Carried) {
    super(carried)
  }
  protected override opened(entering: Entering, opening: Opening): RoomDoor {
    return new CarryingDoor(opening, (entering as Carried).carrying)
  }
  get settled(): boolean {
    return this.door.caughtUp
  }
  get words(): string {
    return this.door.doc.getText(TEXT).toJSON()
  }
  get awareness(): Awareness {
    return this.door.awareness
  }
  moved(anchor: number, head: number) {
    if (!this.holds()) return
    const text = this.door.doc.getText(TEXT)
    this.cursor.moved('caret', () => ({
      anchor: relative(text, anchor),
      head: relative(text, head),
    }))
  }
  leave() {
    this.left = true
    this.door.leave()
    this.carried.note.announce([setPeers.of([])])
    this.carried.onPeers(0)
  }
  protected together() {
    return undefined
  }
  shown() {
    this.showPresent()
  }
  protected showPresent() {
    const { present, carets, seen } = peersIn(this.door.awareness, this.door.doc, this.scheme, this.theirs)
    this.carried.note.announce([setPeers.of(this.holds() ? carets : [])])
    this.carried.onPeers(present, seen)
  }
}
export interface CarriedPlane extends Entering {
  surface: PlaneSurface
  carrying: Carrying
}
export class CarriedPlaneRoom extends JoinedRoom {
  private readonly hands = new Hands(this.door.awareness, this.door.doc, this.cursor, this.theirs)
  constructor(private readonly carried: CarriedPlane) {
    super(carried)
  }
  protected override opened(entering: Entering, opening: Opening): RoomDoor {
    return new CarryingDoor(opening, (entering as CarriedPlane).carrying)
  }
  get settled(): boolean {
    return this.door.caughtUp
  }
  get awareness(): Awareness {
    return this.door.awareness
  }
  get words(): string {
    return writeCanvas(readPlane(this.door.doc))
  }
  hand(at: Point | null, drawing: InkStroke | null) {
    this.hands.moved(at, drawing)
  }
  moved() {
    return undefined
  }
  leave() {
    this.left = true
    this.door.leave()
    this.carried.surface.handsAre([])
    this.carried.onPeers(0)
  }
  protected together() {
    return undefined
  }
  protected showPresent() {
    const { present, hands, seen } = this.hands.seen(this.scheme)
    this.carried.surface.handsAre(hands)
    this.carried.onPeers(present, seen)
  }
}
