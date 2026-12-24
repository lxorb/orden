import { type SyncSignIn, unawaited } from '@orden/contracts'
import {
  awarenessUpdate,
  forget,
  isCatchUp,
  receive,
  saysReading,
  syncStep1,
  syncUpdate,
  touchesRows,
} from '@orden/rooms'
import { NEW_EPOCH, NOW_READS, shutOut, SIGNED_OUT } from '@orden/sync-core'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { BASE } from '../../accounts/src/api'
import { Line } from '../../platform/src/late'

const SAY_DELAY = 40
export const ROOM = 'room'
export const HERE = 'here'
const REBUILT = 1012
const TOO_LARGE = 1009
export interface Who {
  name: string
  accent: string
  person?: string | undefined
  id?: string | undefined
  face?: string | undefined
}
export type Worn = Pick<Who, 'id' | 'face'>
export interface Opening {
  noteId: string
  signIn: SyncSignIn
  who: Who
  caughtUp: () => Promise<void> | void
  present: () => void
  gone: (otherRole: boolean) => void
  refused: () => void
  shut: (signedOut: boolean) => void
  reads: (on: boolean) => void
}
interface Visit {
  at: 'asked' | 'answered' | 'meeting' | 'together'
  reads: boolean
}
export class RoomDoor {
  readonly awareness: Awareness
  private who: Who
  protected readonly line: Line
  private visit: Visit | null = null
  private saying = new Map<string, () => unknown>()
  private timer: ReturnType<typeof setTimeout> | null = null
  constructor(
    protected readonly opening: Opening,
    readonly doc: Y.Doc = new Y.Doc(),
    offers: readonly string[] = [],
  ) {
    const own = new Y.Doc()
    own.clientID = this.doc.clientID
    this.awareness = new Awareness(own)
    this.who = opening.who
    this.line = new Line(
      { url: `${BASE}/rooms/${encodeURIComponent(opening.noteId)}`, signIn: opening.signIn, offers },
      {
        opened: () => this.greet(),
        heard: (message) => typeof message !== 'string' && this.came(message),
        closed: (code) => this.went(code),
      },
    )
    this.awareness.setLocalStateField('who', this.who)
    this.doc.on('update', this.sendOut)
    this.awareness.on('update', ({ added, updated, removed }: Record<'added' | 'updated' | 'removed', number[]>) => {
      const changed = [...added, ...updated, ...removed]
      if (changed.length && this.speaks()) this.line.send(awarenessUpdate(this.awareness, changed))
      this.opening.present()
    })
  }
  get caughtUp(): boolean {
    return this.visit?.at === 'together' && this.line.open
  }
  announce(field: string, value: () => unknown) {
    if (this.reads) return
    this.saying.set(field, value)
    this.sayLater()
  }
  rename(person: string | undefined, worn: Worn = {}) {
    const { name, accent } = this.who
    const who: Who = person === undefined ? { name, accent } : { name, accent, person, ...worn }
    if (who.person === this.who.person && who.id === this.who.id && who.face === this.who.face) {
      return
    }
    this.who = who
    this.awareness.setLocalStateField('who', this.who)
  }
  leave() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.close()
    this.awareness.destroy()
    this.doc.off('update', this.sendOut)
    this.dropped()
  }
  protected dropped() {
    this.doc.destroy()
  }
  private readonly sendOut = (update: Uint8Array, origin: unknown, _doc: Y.Doc, turn: Y.Transaction) => {
    if (origin === ROOM || !this.sending()) return
    this.line.send(syncUpdate(update, touchesRows(turn) ? Y.encodeStateVector(turn.beforeState) : undefined))
  }
  protected sending(): boolean {
    return true
  }
  private sayLater() {
    if (this.timer || this.visit?.at !== 'together' || !this.saying.size) return
    this.timer = setTimeout(() => {
      this.timer = null
      const waiting = this.saying
      this.saying = new Map()
      for (const [name, held] of waiting) this.awareness.setLocalStateField(name, held())
    }, SAY_DELAY)
  }
  private greet() {
    this.visit = { at: 'asked', reads: false }
    this.line.send(this.question())
  }
  protected speaks(): boolean {
    return this.visit !== null && this.visit.at !== 'asked' && !this.reads
  }
  private came(message: Uint8Array) {
    const { visit } = this
    if (!visit) return
    if (saysReading(message)) {
      visit.reads = true
      this.opening.reads(true)
      return
    }
    if (visit.at === 'asked') {
      visit.at = 'answered'
      const here = this.awareness.getLocalState()
      if (here) this.awareness.setLocalState(here)
    }
    if (this.hear(message) && visit.at === 'answered') unawaited(this.enter(visit))
  }
  private async enter(visit: Visit) {
    visit.at = 'meeting'
    const joins = await this.meets()
    if (this.visit !== visit) return
    if (!joins) {
      this.close()
      this.alone()
      return
    }
    visit.at = 'together'
    this.together()
  }
  private close() {
    this.visit = null
    this.line.close()
    this.apart()
  }
  protected went(code: number) {
    this.visit = null
    this.apart()
    this.alone()
    const over = this.overBy(code)
    if (!over) return
    this.line.close()
    over()
  }
  private overBy(code: number): (() => void) | null {
    const { gone, shut, refused } = this.opening
    if (code === REBUILT || code === NEW_EPOCH) return () => gone(false)
    if (shutOut(code)) return () => shut(code === SIGNED_OUT)
    if (code === NOW_READS) return () => gone(true)
    return code === TOO_LARGE ? refused : null
  }
  private alone() {
    const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID)
    forget(this.awareness, others, 'gone')
  }
  protected question(): Uint8Array {
    return syncStep1(this.doc)
  }
  protected hear(message: Uint8Array): boolean {
    const answer = receive(message, this.doc, this.awareness, ROOM)
    if (answer) this.line.send(answer)
    return isCatchUp(message)
  }
  protected get reads(): boolean {
    return this.visit?.reads === true
  }
  protected async meets(): Promise<boolean> {
    await this.opening.caughtUp()
    return true
  }
  protected together() {
    if (!this.reads) this.opening.reads(false)
    this.sayLater()
    this.opening.present()
  }
  protected apart(): void {
    return undefined
  }
}
