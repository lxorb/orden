import type { SharedDoc } from '@orden/editor'
import { setPeers } from '@orden/editor/carets'
import { readSync, syncStep1Of, syncStep2Of, take, TEXT } from '@orden/rooms'
import { DEVICE_PROTOCOL, NEW_EPOCH, roomNews, ROOM_V2 } from '@orden/sync-core'
import * as Y from 'yjs'
import type { InkStroke } from '@orden/markdown/canvas'
import type { PlaneSurface, Point } from '@orden/markdown/plane'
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
  acked(seq: number, sv: Uint8Array, gone?: Uint8Array): void
  isOn?(epoch: number): boolean
  live?(on: boolean): void
  parted?(): void
}
interface Meeting {
  judged: boolean
  knew: Uint8Array
  asked?: Uint8Array
  answer?: Uint8Array
  waiting: Uint8Array[]
}
class CarryingDoor extends RoomDoor {
  private meeting: Meeting | null = null
  constructor(
    opening: Opening,
    private readonly carrying: Carrying,
  ) {
    const { doc, device } = carrying
    super(opening, doc, [ROOM_V2, ...(device === undefined ? [] : [`${DEVICE_PROTOCOL}${device}`])])
  }
  protected override question(): Uint8Array {
    const judged = this.carrying.pending()
    const knew = judged ? this.carrying.confirmedSv() : Y.encodeStateVector(this.doc)
    this.meeting = { judged, knew, waiting: [] }
    return syncStep1Of(knew)
  }
  protected override sending(): boolean {
    return !this.meeting && this.speaks()
  }
  protected override hear(message: Uint8Array): boolean {
    const news = roomNews(message)
    if (news?.t === 'ack') this.carrying.acked(news.seq, news.sv, news.gone)
    if (news?.t === 'epoch' && this.carrying.isOn?.(news.epoch) === false) this.went(NEW_EPOCH)
    if (news) return false
    const { meeting } = this
    const sync = meeting && readSync(message)
    if (!sync) return super.hear(message)
    if (sync.kind === 'update') meeting.waiting.push(sync.update)
    else if (sync.kind === 'step1') meeting.asked = sync.sv
    else meeting.answer ??= sync.update
    return !!meeting.asked && !!meeting.answer
  }
  protected override async meets(): Promise<boolean> {
    const { judged, asked, answer } = this.meeting ?? {}
    if (judged && asked && answer) return (await this.carrying.met(answer, asked, this.reads)) === 'go'
    if (answer) take(this.doc, answer, ROOM)
    return true
  }
  protected override together() {
    const { meeting } = this
    if (meeting) {
      for (const update of meeting.waiting) take(this.doc, update, ROOM)
      this.line.send(syncStep2Of(Y.encodeStateAsUpdate(this.doc, meeting.asked), meeting.knew))
    }
    this.carrying.live?.(true)
    this.meeting = null
    super.together()
  }
  protected override apart() {
    this.carrying.live?.(false)
  }
  protected override dropped() {
    this.carrying.parted?.()
  }
}
export interface Carried extends Entering {
  note: Pick<SharedDoc, 'announce'>
  carrying: Carrying
  holds: () => boolean
}
export class CarriedRoom extends JoinedRoom {
  constructor(private readonly carried: Carried) {
    super(carried, (opening) => new CarryingDoor(opening, carried.carrying))
  }
  moved(anchor: number, head: number) {
    if (!this.shows()) return
    const text = this.door.doc.getText(TEXT)
    this.cursor.moved('caret', () => ({ anchor: relative(text, anchor), head: relative(text, head) }))
  }
  shown() {
    this.showPresent()
  }
  private shows(): boolean {
    return !this.left && this.carried.holds()
  }
  protected nobody() {
    this.carried.note.announce([setPeers.of([])])
  }
  protected showPresent() {
    const { carets, people } = peersIn(this.awareness, this.door.doc, this.scheme, this.theirs)
    this.carried.note.announce([setPeers.of(this.shows() ? carets : [])])
    this.carried.onPeers(people)
  }
}
export interface CarriedPlane extends Entering {
  surface: PlaneSurface
  carrying: Carrying
}
export class CarriedPlaneRoom extends JoinedRoom {
  private readonly hands = new Hands(this.awareness, this.door.doc, this.cursor, this.theirs)
  constructor(private readonly carried: CarriedPlane) {
    super(carried, (opening) => new CarryingDoor(opening, carried.carrying))
  }
  hand(at: Point | null, drawing: InkStroke | null) {
    this.hands.moved(at, drawing)
  }
  moved() {
    return undefined
  }
  protected nobody() {
    this.carried.surface.handsAre([])
  }
  protected showPresent() {
    const { hands, people } = this.hands.seen(this.scheme)
    this.carried.surface.handsAre(hands)
    this.carried.onPeers(people)
  }
}
