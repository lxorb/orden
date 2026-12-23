import { OwnCursor, TheirCursors } from './cursor'
import { type Opening, RoomDoor, type Who, type Worn } from './door'
import type { Seen } from './peers'

export interface Entering {
  noteId: string
  token: string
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
  constructor(private readonly entering: Entering) {
    this.scheme = entering.scheme
    this.door = this.opened(entering, {
      noteId: entering.noteId,
      token: entering.token,
      who: entering.who,
      caughtUp: () => this.together(),
      inTouch: (now) => this.inTouch(now),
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
  protected opened(_entering: Entering, opening: Opening): RoomDoor {
    return new RoomDoor(opening)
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
  protected inTouch(_now: boolean): void {
    return undefined
  }
  protected rebuilt(): void {
    // Nothing for a room that keeps nothing across a rebuild.
  }
  protected abstract together(): Promise<void> | void
  protected abstract showPresent(): void
}
