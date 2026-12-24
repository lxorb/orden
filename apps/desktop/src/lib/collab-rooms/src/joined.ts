import type { Awareness } from 'y-protocols/awareness'
import { OwnCursor, TheirCursors } from './cursor'
import type { Opening, RoomDoor, Worn } from './door'
import type { Seen } from './peers'

export interface Entering extends Omit<Opening, 'present'> {
  scheme: 'dark' | 'light'
  onPeers: (present: number, seen?: Seen) => void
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
    opened: (opening: Opening) => RoomDoor,
  ) {
    this.scheme = entering.scheme
    this.door = opened({ ...entering, present: () => this.showPresent() })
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
  protected abstract nobody(): void
  protected abstract showPresent(): void
}
