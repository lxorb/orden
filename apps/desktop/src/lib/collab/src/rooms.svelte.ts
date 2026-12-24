import { workspaceView } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { untrack } from 'svelte'
import { documentOf, type EditorView } from '@orden/editor'
import { account, type SignIn } from '../../accounts/src/api'
import type { PlaneSurface } from '@orden/markdown/plane'
import { busy } from '../../ui-kit/src/api'
import { log, sha256, whenQuiet, without } from '../../platform/src/api'
import { roomKindOf } from './kind'
import type {
  CarriedPlaneRoom,
  CarriedRoom,
  Carrying,
  LentPlane,
  LentWords,
  Room,
  Seen,
  Worn,
} from '../../collab-rooms/src/api'
import { ownAccent, whoHere } from './who'
import { type Scheme, theme } from '../../theme/src/api'
import type { NoteDoc } from '../../documents/src/api'

interface Open {
  key: string
  noteId: string
  note: NoteDoc
  hash: string
  version: number
}
export function inRooms(
  open: readonly { key: string; path: string; note: NoteDoc }[],
  tracked: ((path: string) => { id: string; version: number; hash: string } | null) | null,
): Open[] {
  return open.flatMap(({ key, path, note }) => {
    const held = note.shared ? { id: note.shared, version: 0, hash: '' } : tracked?.(path)
    return held ? [{ key, note, noteId: held.id, hash: held.hash, version: held.version }] : []
  })
}
type Standing = Pick<Room, 'moved' | 'working' | 'repaint' | 'rename' | 'leave'>
type Joined =
  { kind: 'words'; room: Room } | { kind: 'carried'; room: CarriedRoom } | { kind: 'plane'; room: CarriedPlaneRoom }
interface Place {
  live: unknown
  opened: { noteId: string; signIn: SignIn; hash: string } | null
  joined: Joined | { kind: 'mirror'; room: Standing } | null
  note?: { reads: boolean } | null
}
interface Carry {
  noteId: string
  on: { note: Pick<NoteDoc, 'live' | 'reads'>; surface?: PlaneSurface } | { relay: true }
  carrying: Carrying
  gone: () => void
  holds: () => boolean
}
function kindOf(note: NoteDoc) {
  const kind = roomKindOf(note)
  return kind === 'words' && note.lent ? 'carried' : kind
}
const TOO_LARGE_FOR_A_ROOM = 'This note is as large as a note in a room may get.'
const A_MINUTE = 60_000
const A_BEAT = 10_000
const roomsCode = door(() => import('../../collab-rooms/src/api'))
type Engine = Awaited<ReturnType<typeof roomsCode>>
const NOBODY = { announce: () => undefined }
class Rooms {
  present = $state.raw<Record<string, number>>({})
  seen = $state.raw<Record<string, Seen>>({})
  surfaces = $state.raw<ReadonlyMap<string, PlaneSurface>>(new Map())
  heard(key: string, count: number, seen?: Seen) {
    this.present = count ? { ...this.present, [key]: count } : without(this.present, key)
    this.seen = count && seen ? { ...this.seen, [key]: seen } : without(this.seen, key)
  }
  private engine: Engine | null = null
  private readonly places = new Map<string, Place>()
  private readonly lent = new WeakMap<NoteDoc, LentWords>()
  private readonly lentPlanes = new WeakMap<NoteDoc, LentPlane>()
  get planes(): ReadonlyMap<string, PlaneSurface> {
    return untrack(() => this.surfaces)
  }
  drawn: (() => void) | null = null
  private open: readonly Open[] = []
  has(key: string): boolean {
    return this.places.has(key)
  }
  carries(noteId: string): boolean {
    return this.wordsOf(noteId) !== null
  }
  wordsOf(noteId: string): string | null {
    for (const { opened, joined } of this.places.values()) {
      if (opened?.noteId !== noteId || !joined || joined.kind === 'mirror') continue
      if (joined.room.settled) return joined.room.words
    }
    return null
  }
  letGoUnreached(noteId: string): void {
    for (const [key, { opened, joined }] of this.places) {
      if (opened?.noteId !== noteId || joined?.kind !== 'words') continue
      if (joined.room.bound && !joined.room.settled) this.rebuild(key)
    }
  }
  follow(open: readonly Open[]) {
    const { signIn } = account
    untrack(() => this.followAs(open, signIn))
  }
  private followAs(open: readonly Open[], signIn: SignIn | null) {
    this.open = open
    const wanted = new Map(signIn ? open.map((one) => [one.key, one]) : [])
    for (const [key, place] of this.places) if (!this.stays(place, wanted.get(key))) this.letGo(key)
    if (!signIn) return
    if (!this.engine) {
      void this.reach().catch(() => undefined)
      return
    }
    for (const [key, one] of wanted) {
      if (!this.has(key) && this.ready(one)) this.join(key, one, signIn)
    }
  }
  reach(): Promise<void> {
    return roomsCode().then((engine) => {
      if (this.engine) return
      this.engine = engine
      this.follow(this.open)
    })
  }
  drawing(key: string, surface: PlaneSurface | null) {
    untrack(() => {
      const others = [...this.surfaces].filter(([one]) => one !== key)
      this.surfaces = new Map(surface ? [...others, [key, surface]] : others)
      this.drawn?.()
      this.follow(this.open)
    })
  }
  clear() {
    this.open = []
    for (const key of this.places.keys()) this.letGo(key)
  }
  moved(view: Pick<EditorView, 'state'>) {
    const shared = documentOf(view)
    if (!shared) return
    const { anchor, head } = view.state.selection.main
    for (const { live, joined } of this.places.values()) if (live === shared) joined?.room.moved(anchor, head)
  }
  private active: string | null = null
  private readonly rests = whenQuiet(() => this.worksIn(null), A_MINUTE)
  worksIn(key: string | null) {
    this.active = key
    if (key === null) this.rests.cancel()
    else this.rests()
    const beat = Math.floor(Date.now() / A_BEAT)
    for (const [one, { joined }] of this.places) joined?.room.working(one === key ? beat : null)
  }
  inFront(key: string | null) {
    if (this.active !== key) untrack(() => this.worksIn(null))
  }
  repaint(scheme: Scheme) {
    untrack(() => {
      for (const { joined } of this.places.values()) joined?.room.repaint(scheme)
    })
  }
  rename(person: string | undefined, worn?: Worn) {
    untrack(() => {
      for (const { joined } of this.places.values()) joined?.room.rename(person, worn)
    })
  }
  private ready(open: Open): boolean {
    return kindOf(open.note) !== 'plane' || this.planes.has(open.key)
  }
  private stays({ opened, joined }: Place, still: Open | undefined): boolean {
    if (!opened) return true
    if (still?.noteId !== opened.noteId || !opened.signIn.stands()) return false
    if (!joined) return true
    if (kindOf(still.note) !== joined.kind || !this.ready(still)) return false
    return joined.kind !== 'words' || !joined.room.waiting || still.hash === opened.hash
  }
  private rebuild(key: string) {
    if (!this.places.get(key)?.joined) return
    this.letGo(key)
    this.follow(this.open)
  }
  letGo(key: string) {
    const place = this.places.get(key)
    if (!place) return
    this.places.delete(key)
    if (place.note) place.note.reads = false
    place.joined?.room.leave()
    this.heard(key, 0)
  }
  mirrored(key: string, live: unknown, room: Standing) {
    this.letGo(key)
    this.places.set(key, { live, opened: null, joined: { kind: 'mirror', room } })
  }
  shown(key: string) {
    const joined = this.places.get(key)?.joined
    if (joined?.kind === 'carried') joined.room.shown()
  }
  async carry(key: string, { noteId, on, carrying, gone, holds }: Carry) {
    const { signIn } = account
    if (!signIn || this.has(key)) return null
    const { note, surface } = 'note' in on ? on : { note: null }
    const live = surface ?? note?.live ?? NOBODY
    const place: Place = { live, opened: null, joined: null, note }
    this.places.set(key, place)
    const stands = () => this.places.get(key) === place
    await this.reach().catch(() => undefined)
    if (!stands()) return null
    if (!this.engine || !signIn.stands()) {
      this.letGo(key)
      throw new Error('its room did not open')
    }
    const entering = {
      ...this.entering(key, place, { noteId, signIn }, note, gone),
      who: whoHere(),
      holds,
      carrying: {
        ...carrying,
        met: async (...asked: Parameters<Carrying['met']>) => {
          const met = await carrying.met(...asked)
          if (met === 'hold' && stands()) {
            this.letGo(key)
            gone()
          }
          return met
        },
      },
    }
    if (surface) {
      const room = new this.engine.CarriedPlaneRoom({ ...entering, surface })
      place.joined = { kind: 'plane', room }
      return { hand: room.hand.bind(room), awareness: room.awareness }
    }
    const room = new this.engine.CarriedRoom({ ...entering, note: note?.live ?? NOBODY })
    place.joined = { kind: 'carried', room }
    return { awareness: room.awareness }
  }
  private lentTo(key: string, note: NoteDoc) {
    return {
      stored: (all: boolean) => {
        if (!note.lent) return
        if (all) note.landedAt(note.revision)
        else note.unlanded()
      },
      again: () => this.rebuild(key),
      keeps: () => note.shared !== null && workspaceView().keepOwn(note.shared, 'can only be read by you now'),
    }
  }
  private lentWords({ key, note }: Open, engine: Engine): LentWords {
    const held = this.lent.get(note)
    if (held) return held
    const lent = new engine.LentWords(note.live, note.unsent(), this.lentTo(key, note))
    note.unsent = () => lent.unsent()
    this.lent.set(note, lent)
    return lent
  }
  private lentPlane({ key, note }: Open, engine: Engine): LentPlane {
    if (!note.lent) return new engine.LentPlane(null, this.lentTo(key, note))
    const held = this.lentPlanes.get(note)
    if (held) return held
    const lent = new engine.LentPlane(note.unsent(), this.lentTo(key, note))
    note.unsent = () => lent.unsent()
    const { onChange } = note.live
    note.live.onChange = (doc, arrived) => {
      onChange?.(doc, arrived)
      lent.settle()
    }
    this.lentPlanes.set(note, lent)
    return lent
  }
  private join(key: string, open: Open, signIn: SignIn) {
    if (!this.engine) return
    const { note, noteId, hash } = open
    const place: Place = { live: note.live, opened: { noteId, signIn, hash }, joined: null, note }
    this.places.set(key, place)
    place.joined = this.enter(key, place, open, signIn, this.engine)
  }
  private entering(
    key: string,
    place: Place,
    { noteId, signIn }: { noteId: string; signIn: SignIn },
    note: { reads: boolean } | null,
    again: () => void,
  ) {
    const reads = (on: boolean) => {
      if (note) note.reads = on
    }
    const shutOut = (why: string) => {
      log('info', `live: ${noteId} ${why}`)
      this.letGo(key)
      this.places.set(key, { ...place, joined: null })
    }
    return {
      noteId,
      signIn,
      scheme: theme.current,
      onPeers: (count: number, seen?: Seen) => this.heard(key, count, seen),
      reads,
      gone: (otherRole: boolean) => {
        log('info', `live: ${noteId} left its room to start again${otherRole ? ' in another role' : ''}`)
        this.letGo(key)
        reads(otherRole)
        if (otherRole)
          void account
            .loadSpaces()
            .catch(() => undefined)
            .then(again)
        else again()
      },
      refused: () => {
        shutOut('is too large for a room')
        busy.failed(TOO_LARGE_FOR_A_ROOM)
      },
      shut: (signedOut: boolean) => {
        shutOut(`was shut out of its room${signedOut ? ', signed out' : ''}`)
        if (signedOut) void account.recheck()
      },
    }
  }
  private enter(key: string, place: Place, open: Open, signIn: SignIn, engine: Engine): Joined {
    const { note, noteId, hash } = open
    const shape = {
      ...this.entering(key, place, { noteId, signIn }, note, () => this.follow(this.open)),
      who: whoHere(ownAccent()),
    }
    const surface = this.planes.get(key)
    const kind = kindOf(note)
    if (kind === 'plane' && surface) {
      const carrying = this.lentPlane(open, engine)
      const room = new engine.CarriedPlaneRoom({ ...shape, surface, carrying })
      carrying.hand = room.hand.bind(room)
      carrying.on(surface)
      return { kind, room }
    }
    if (kind === 'carried') {
      const carrying = this.lentWords(open, engine)
      const room = new engine.CarriedRoom({ ...shape, holds: () => carrying.joined, note: note.live, carrying })
      return { kind, room }
    }
    const apart = async (theirs: string) => {
      const { modes } = await import('../../modes/src/api')
      return await engine.apart(modes.conflicts, { path: note.path ?? '', id: noteId, version: open.version }, theirs)
    }
    return { kind: 'words', room: new engine.Room({ ...shape, note: note.live, hash, digest: sha256, apart }) }
  }
}
export const rooms = new Rooms()
const DOING = ['keydown', 'beforeinput', 'pointerdown', 'pointerup']
const PASSING = ['pointermove', 'wheel']
export function working(node: HTMLElement, note: () => string | null) {
  const off = new AbortController()
  const did = ({ type }: Event) => {
    const key = note()
    if (key === null || (type === 'pointermove' && !rooms.planes.has(key))) return
    if (DOING.includes(type) || document.hasFocus()) rooms.worksIn(key)
  }
  for (const type of [...DOING, ...PASSING]) {
    node.addEventListener(type, did, { capture: true, passive: true, signal: off.signal })
  }
  window.addEventListener('blur', () => rooms.worksIn(null), { signal: off.signal })
  return { destroy: () => off.abort() }
}
