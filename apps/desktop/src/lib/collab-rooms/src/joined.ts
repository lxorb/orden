import type { SyncSignIn } from '@orden/contracts'
import { setPeers, type SharedDoc } from '@orden/editor'
import { TEXT } from '@orden/rooms'
import type { Awareness } from 'y-protocols/awareness'
import { OwnCursor, TheirCursors } from './cursor'
import { type Opening, RoomDoor, type Who, type Worn } from './door'
import { peersIn, relative, type Seen } from './peers'

export interface Entering {
  noteId: string
  signIn: SyncSignIn
  who: Who
  scheme: 'dark' | 'light'
  onPeers: (present: number, seen?: Seen) => void
  gone: () => void
  refused: (said: string) => void
  shut: (signedOut: boolean) => void
  demoted?: () => void
  holds: () => boolean
}
export abstract class JoinedRoom {
  protected readonly door: RoomDoor
  protected scheme: 'dark' | 'light'
  protected left = false
  protected readonly cursor = new OwnCursor((field, value) => this.door.announce(field, value))
  protected readonly theirs = new TheirCursors(() => {
    if (!this.left) this.showPresent()
  })
  constructor(
    protected readonly entering: Entering,
    opened = (opening: Opening) => new RoomDoor(opening),
  ) {
    this.scheme = entering.scheme
    this.door = opened({
      noteId: entering.noteId,
      signIn: entering.signIn,
      who: entering.who,
      caughtUp: () => this.together(),
      present: () => this.showPresent(),
      gone: () => {
        this.rebuilt()
        entering.gone()
      },
      refused: (said) => entering.refused(said),
      shut: (signedOut) => entering.shut(signedOut),
      demoted: () => {
        this.rebuilt()
        if (entering.demoted) entering.demoted()
        else entering.gone()
      },
    })
  }
  get settled(): boolean {
    return this.door.caughtUp
  }
  get awareness(): Awareness {
    return this.door.awareness
  }
  leave() {
    this.left = true
    this.door.leave()
    this.nobody()
    this.entering.onPeers(0)
  }
  rename(person: string | undefined, worn?: Worn) {
    this.door.rename(person, worn)
  }
  working(beat: number | null) {
    this.cursor.working(beat)
  }
  repaint(scheme: 'dark' | 'light') {
    if (scheme === this.scheme) return
    this.scheme = scheme
    this.showPresent()
  }
  protected holds(): boolean {
    return !this.left && this.entering.holds()
  }
  protected rebuilt(): void {
    // Nothing for a room that keeps nothing across a rebuild.
  }
  protected together(): Promise<void> | void {
    return undefined
  }
  protected abstract nobody(): void
  protected abstract showPresent(): void
}
export abstract class WordsRoom extends JoinedRoom {
  protected abstract readonly note: Pick<SharedDoc, 'announce'>
  protected get text() {
    return this.door.doc.getText(TEXT)
  }
  get words(): string {
    return this.text.toJSON()
  }
  moved(anchor: number, head: number) {
    if (!this.shows()) return
    this.cursor.moved('caret', () => ({
      anchor: relative(this.text, anchor),
      head: relative(this.text, head),
    }))
  }
  shown() {
    this.showPresent()
  }
  protected shows(): boolean {
    return this.holds()
  }
  protected nobody() {
    this.note.announce([setPeers.of([])])
  }
  protected showPresent() {
    const { present, carets, seen } = peersIn(this.awareness, this.door.doc, this.scheme, this.theirs)
    this.note.announce([setPeers.of(this.shows() ? carets : [])])
    this.entering.onPeers(present, seen)
  }
}
