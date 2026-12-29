import { inWords, type InWords, setPeers } from '@orden/editor'
import { take, TEXT } from '@orden/rooms'
import { fold } from '@orden/rooms/fold'
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { roomKindOf, rooms } from '../../collab/src/api'
import {
  bind,
  Hands,
  OwnCursor,
  peersIn,
  PlaneBinding,
  relative,
  TheirCursors,
  type Who,
} from '../../collab-rooms/src/api'
import { writeCanvas } from '@orden/markdown/canvas'
import type { PlaneSurface } from '@orden/markdown/plane'
import type { Scheme } from '../../theme/src/api'
import { askedLast, baseOf, givenLast, type Handed, planeBase } from './binding'
import { MINE } from './docs'
import type { Landing } from './ingest'
import { turn } from './kinds'
import type { LiveNote } from './ports'

const LEADER = 'leader'
export interface Line {
  say(kind: string, what: Record<string, unknown>): void
  ask(what: string, args: Record<string, unknown>): Promise<unknown>
  who(): Who
  scheme(): Scheme
}
interface Down {
  gen?: number
  update?: Uint8Array
  aware?: Uint8Array
  file?: string
}
interface AwarenessChange {
  added: number[]
  updated: number[]
  removed: number[]
}
function metOf(value: unknown): { gen: number; whole: Uint8Array } | null {
  if (typeof value !== 'object' || value === null) return null
  const { gen, whole } = value as Record<string, unknown>
  return typeof gen === 'number' && whole instanceof Uint8Array ? { gen, whole } : null
}
function downOf(said: Record<string, unknown>): Down {
  return {
    ...(typeof said.gen === 'number' ? { gen: said.gen } : {}),
    ...(said.update instanceof Uint8Array ? { update: said.update } : {}),
    ...(said.aware instanceof Uint8Array ? { aware: said.aware } : {}),
    ...(typeof said.file === 'string' ? { file: said.file } : {}),
  }
}
export interface Joined {
  readonly free: Promise<void>
  landing(disk: string | null, words: string | null): Promise<Landing>
}
export interface Apart {
  readonly free: Promise<void>
  hands(): Promise<Handed>
}
type Shown =
  { note: InWords<LiveNote>; surface?: never; of?: never } | { surface: PlaneSurface; of: LiveNote; note?: never }
const lanes = new WeakMap<LiveNote, Promise<unknown>>()
function inTurn<T>(note: LiveNote, run: () => Promise<T>): Promise<T> {
  const mine = (lanes.get(note) ?? Promise.resolve()).then(run)
  const settled = mine.catch(() => undefined)
  lanes.set(note, settled)
  return mine
}
export class Mirror {
  readonly doc = new Y.Doc()
  readonly awareness = new Awareness(this.doc)
  readonly note: InWords<LiveNote> | null
  readonly surface: PlaneSurface | null
  private unbind: (() => void) | null = null
  private gen: number | null = null
  private waiting: Down[] = []
  private left = false
  private asking = false
  private scheme: Scheme
  private readonly cursor = new OwnCursor((field, value) => this.awareness.setLocalStateField(field, value()))
  private readonly theirs = new TheirCursors(() => this.showPresent())
  private readonly hands = new Hands(this.awareness, this.doc, this.cursor, this.theirs)
  constructor(
    readonly key: string,
    readonly id: string,
    readonly shown: Shown,
    private readonly line: Line,
    private readonly settled: () => void,
    private readonly leader: object,
  ) {
    this.note = shown.note ?? null
    this.surface = shown.surface ?? null
    this.scheme = line.scheme()
    this.awareness.setLocalStateField('who', line.who())
    this.doc.on('update', this.sendUpdate)
    this.awareness.on('update', this.sendAware)
    rooms.mirrored(key, shown.note?.live ?? shown.surface, this)
  }
  holds(shown: Shown): boolean {
    return (shown.note ?? null) === this.note && (shown.surface ?? null) === this.surface
  }
  get joined(): boolean {
    return this.unbind !== null
  }
  waits = false
  landing(disk: string | null, words: string | null): Promise<Landing> {
    return this.line.ask('live-file', { id: this.id, gen: this.gen, disk, words }).then((said) => {
      if (said === 'go' || said === 'again' || said === 'asked' || said === 'unread') return said
      throw new Error('the syncing window did not answer')
    })
  }
  get pending(): boolean {
    return this.asking && !this.joined
  }
  async meet(): Promise<void> {
    if (this.asking || this.joined) return
    this.asking = true
    try {
      await (this.note ? inTurn(this.note, () => this.meeting()) : this.meeting())
    } finally {
      this.asking = false
      this.waiting = []
    }
    if (!this.gone()) this.settled()
  }
  private gone(): boolean {
    return this.left
  }
  private async meeting(): Promise<void> {
    if (this.gone()) return
    if (this.shown.surface) {
      await this.meetPlane(this.shown.surface, this.shown.of)
      return
    }
    const note = this.note
    if (!note) return
    const mine = note.text
    const disk = note.onDisk
    const said = await this.line.ask('live-meet', { id: this.id, mine, ...baseOf(note, this.leader, this.id) })
    const met = metOf(said)
    this.waits = said === 'asked' || said === 'waits'
    if (said === 'asked') askedLast.set(note, { disk, words: mine })
    if (this.gone() || !met) return
    askedLast.delete(note)
    givenLast.delete(note)
    this.metWith(met)
    turn('words', this.doc, mine, note.text, MINE)
    const text = this.doc.getText(TEXT)
    const change = fold(note.text, text.toJSON())
    if (change) note.live.arrived([change])
    this.unbind = bind(note.live, text)
    this.present()
  }
  private async meetPlane(surface: PlaneSurface, of: LiveNote): Promise<void> {
    const met = metOf(await this.line.ask('live-meet', { id: this.id, plane: true }))
    if (this.gone() || !met) return
    this.metWith(met)
    const disk = of.onDisk
    const said = await this.landing(disk, null).catch(() => null)
    if (this.gone() || !said) return
    const was = planeBase(of, surface, this.leader, this.id, disk, said)
    const binding = new PlaneBinding(this.doc, surface, (at, drawing) => this.hands.moved(at, drawing), was)
    givenLast.delete(of)
    this.unbind = () => binding.part()
    this.present()
  }
  private metWith(met: { gen: number; whole: Uint8Array }) {
    this.gen = met.gen
    Y.applyUpdate(this.doc, met.whole, LEADER)
    for (const one of this.waiting.splice(0)) this.take(one)
  }
  private present() {
    this.awareness.setLocalState(this.awareness.getLocalState())
    this.showPresent()
  }
  heard(said: Record<string, unknown>) {
    const down = downOf(said)
    if (this.gen !== null) this.take(down)
    else if (this.asking) this.waiting.push(down)
  }
  hello() {
    if (this.joined) this.awareness.setLocalState(this.awareness.getLocalState())
  }
  moved(anchor: number, head: number) {
    if (!this.joined || !this.note) return
    const text = this.doc.getText(TEXT)
    this.cursor.moved('caret', () => ({
      anchor: relative(text, anchor),
      head: relative(text, head),
    }))
  }
  working(beat: number | null) {
    this.cursor.working(beat)
  }
  repaint(scheme: Scheme) {
    if (scheme === this.scheme) return
    this.scheme = scheme
    this.showPresent()
  }
  rename(person: string | undefined) {
    this.awareness.setLocalStateField('who', { ...this.line.who(), person })
  }
  leave() {
    if (this.left) return
    this.left = true
    this.unbind?.()
    this.unbind = null
    this.awareness.destroy()
    this.awareness.off('update', this.sendAware)
    this.doc.off('update', this.sendUpdate)
    this.doc.destroy()
    this.note?.live.announce([setPeers.of([])])
    rooms.letGo(this.key)
  }
  private take(down: Down) {
    if (down.gen !== undefined && down.gen !== this.gen) return
    if (down.update) take(this.doc, down.update, LEADER)
    if (down.aware) applyAwarenessUpdate(this.awareness, down.aware, LEADER)
    if (down.file !== undefined && this.note) this.note.onDisk = down.file
  }
  private readonly sendUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === LEADER || this.gen === null) return
    this.line.say('live-up', { id: this.id, gen: this.gen, update })
  }
  private readonly sendAware = ({ added, updated, removed }: AwarenessChange, origin: unknown) => {
    if (origin !== 'local') {
      this.showPresent()
      return
    }
    const changed = [...added, ...updated, ...removed]
    if (!changed.length || this.gen === null) return
    this.line.say('live-up', {
      id: this.id,
      gen: this.gen,
      client: this.doc.clientID,
      aware: encodeAwarenessUpdate(this.awareness, changed),
    })
  }
  private showPresent() {
    if (this.left) return
    if (this.surface) {
      const { present, hands, seen } = this.hands.seen(this.scheme)
      if (this.joined) this.surface.handsAre(hands)
      rooms.heard(this.key, present, seen)
      return
    }
    const { present, carets, seen } = peersIn(this.awareness, this.doc, this.scheme, this.theirs)
    this.note?.live.announce([setPeers.of(this.joined ? carets : [])])
    rooms.heard(this.key, present, seen)
  }
}
export class Mirrors {
  private readonly held = new Map<string, Mirror>()
  private said = ''
  constructor(private readonly line: Line) {}
  follow(
    open: readonly { key: string; path: string | null; note: LiveNote }[],
    idOf: (path: string) => string | null,
    surfaces: ReadonlyMap<string, PlaneSurface> = rooms.planes,
  ) {
    const wanted = new Map<string, { id: string; shown: Shown }>()
    for (const one of open) {
      if (!one.path || one.note.shared !== null) continue
      const shown = shownOf(one.note, surfaces.get(one.key))
      const id = shown && idOf(one.path)
      if (shown && id) wanted.set(one.key, { id, shown })
    }
    for (const [key, mirror] of this.held) {
      const still = wanted.get(key)
      if (still?.id === mirror.id && mirror.holds(still.shown)) continue
      const { id, joined, shown } = mirror
      if (joined) {
        const words = shown.surface ? writeCanvas(shown.surface.canvas) : shown.note.text
        givenLast.set(shown.of ?? shown.note, { to: this.leader, id, words })
      }
      mirror.leave()
      this.held.delete(key)
    }
    for (const [key, one] of wanted) {
      if (this.held.has(key)) continue
      this.join(key, one.id, one.shown)
    }
    this.tell()
  }
  again(id: string) {
    for (const [key, mirror] of this.held) {
      if (mirror.id !== id) continue
      mirror.leave()
      this.join(key, id, mirror.shown)
    }
    this.tell()
  }
  unjoined() {
    for (const mirror of this.held.values()) void mirror.meet()
  }
  joined(note: LiveNote): Joined | null {
    const mirror = this.held.get(note.key)
    if (mirror?.waits) return this.waiting(mirror.id, note)
    return mirror?.joined ? { free: this.freed(mirror.id), landing: (...file) => mirror.landing(...file) } : null
  }
  waiting(id: string, note: LiveNote, saves = () => this.line.say('live-saves', { id })): Joined {
    return {
      free: this.freed(id),
      landing: (disk) => {
        if (disk !== note.onDisk) return Promise.resolve('asked')
        saves()
        return Promise.resolve('go')
      },
    }
  }
  apart(id: string, hands: () => Promise<Handed>): Apart {
    return { free: this.freed(id), hands }
  }
  away(id: string, note: LiveNote): Apart {
    const hand = async (): Promise<Handed> => {
      if (this.held.get(note.key)?.joined) return 'taken'
      const [to, mine] = [this.leader, note.text]
      const said = await this.line.ask('live-hand', { id, mine, ...baseOf(note, to, id) })
      if (said === 'taken') givenLast.set(note, { to, id, words: mine })
      if (said === 'taken' || said === 'waits' || said === 'none') return said
      throw new Error('the syncing window did not answer')
    }
    return this.apart(id, () => inTurn(note, hand))
  }
  private leader = {}
  private readonly questions = new Map<string, { freed: Promise<void>; free: () => void }>()
  freed(id: string): Promise<void> {
    const known = this.questions.get(id)
    if (known) return known.freed
    let free: () => void = () => undefined
    const freed = new Promise<void>((go) => (free = go))
    this.questions.set(id, { freed, free })
    return freed
  }
  free(id: string) {
    this.questions.get(id)?.free()
    this.questions.delete(id)
    for (const mirror of this.held.values()) if (mirror.id === id) void mirror.meet()
  }
  heard(said: Record<string, unknown>) {
    for (const mirror of this.held.values()) if (mirror.id === said.id) mirror.heard(said)
  }
  hello(id: unknown) {
    for (const mirror of this.held.values()) if (mirror.id === id) mirror.hello()
  }
  restart() {
    this.leader = {}
    for (const [key, mirror] of this.held) {
      mirror.leave()
      this.join(key, mirror.id, mirror.shown)
    }
    this.said = ''
    this.tell()
  }
  clear() {
    this.leader = {}
    for (const mirror of this.held.values()) mirror.leave()
    this.held.clear()
    for (const id of [...this.questions.keys()]) this.free(id)
    this.said = ''
  }
  private join(key: string, id: string, shown: Shown) {
    const settled = () => {
      if (mirror.joined) this.free(id)
      this.tell(true)
    }
    const mirror = new Mirror(key, id, shown, this.line, settled, this.leader)
    this.held.set(key, mirror)
    void mirror.meet()
  }
  private tell(always = false) {
    const all = [...this.held.values()]
    const ids = [...new Set(all.filter((one) => one.joined).map((one) => one.id))].sort()
    const meeting = [...new Set(all.filter((one) => one.pending && !ids.includes(one.id)).map((one) => one.id))].sort()
    const said = `${ids.join(',')}|${meeting.join(',')}`
    if (said === this.said && !always) return
    this.said = said
    this.line.say('live-want', { ids, meeting })
  }
}
function shownOf(note: LiveNote, surface: PlaneSurface | undefined): Shown | null {
  const kind = roomKindOf(note)
  if (kind === 'words') return inWords(note) ? { note } : null
  return kind === 'plane' && surface ? { surface, of: note } : null
}
