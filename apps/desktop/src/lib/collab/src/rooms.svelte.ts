import { door } from '@orden/markdown/door'
import { untrack } from 'svelte'
import { documentOf, type EditorView } from '@orden/editor'
import { account } from '../../accounts/src/api'
import type { PlaneSurface } from '@orden/markdown/plane'
import { busy } from '../../ui-kit/src/api'
import { sha256, whenQuiet, without } from '../../platform/src/api'
import { demoted as demotedFrom, TOO_LARGE_FOR_A_ROOM } from './demoted'
import { roomKindOf } from './kind'
import type { CarriedPlaneRoom, CarriedRoom, LentPlane, LentWords, Room, Seen, Worn } from '../../collab-rooms/src/api'
import { deviceName, ownAccent, personFace, personName } from './who'
import { type Scheme, theme } from '../../theme/src/api'
import type { NoteDoc } from '../../documents/src/api'

interface Open {
  key: string
  noteId: string
  note: NoteDoc
  hash: string | null
  version: number
}
export function inRooms(
  open: readonly { key: string; path: string; note: NoteDoc }[],
  tracked: ((path: string) => { id: string; version: number; hash: string | null } | null) | null,
): Open[] {
  return open.flatMap(({ key, path, note }) => {
    const held = note.shared ? { id: note.shared, version: 0, hash: null } : tracked?.(path)
    return held ? [{ key, note, noteId: held.id, hash: held.hash, version: held.version }] : []
  })
}
type Joined = {
  noteId: string
  token: string
  note: NoteDoc
  hash: string | null
} & ({ kind: 'words'; room: Room } | { kind: 'lent'; room: CarriedRoom } | { kind: 'plane'; room: CarriedPlaneRoom })
interface Engine {
  Room: typeof Room
  CarriedPlaneRoom: typeof CarriedPlaneRoom
  CarriedRoom: typeof CarriedRoom
  LentPlane: typeof LentPlane
  LentWords: typeof LentWords
}
function kindOf(note: NoteDoc) {
  const kind = roomKindOf(note)
  return kind === 'words' && note.lent ? 'lent' : kind
}
const A_MINUTE = 60_000
const A_BEAT = 10_000
const roomsCode = door(() => import('../../collab-rooms/src/api'))
class Rooms {
  present = $state.raw<Record<string, number>>({})
  seen = $state.raw<Record<string, Seen>>({})
  surfaces = $state.raw<ReadonlyMap<string, PlaneSurface>>(new Map())
  heard(key: string, count: number, seen?: Seen) {
    this.present = count ? { ...this.present, [key]: count } : without(this.present, key)
    this.seen = count && seen ? { ...this.seen, [key]: seen } : without(this.seen, key)
  }
  private engine: Engine | null = null
  private readonly held = new Map<string, Joined>()
  private readonly lent = new WeakMap<NoteDoc, LentWords>()
  private readonly lentPlanes = new WeakMap<NoteDoc, LentPlane>()
  private readonly shut = new Map<string, { noteId: string; token: string }>()
  readonly planes = new Map<string, PlaneSurface>()
  drawn: (() => void) | null = null
  private open: readonly Open[] = []
  readonly carried = new Map<
    string,
    {
      live: unknown
      room: Pick<Room, 'moved' | 'working' | 'repaint' | 'rename' | 'leave'>
      shown?: () => void
    }
  >()
  carries(noteId: string): boolean {
    for (const one of this.held.values()) {
      if (one.noteId === noteId && one.room.settled) return true
    }
    return false
  }
  wordsOf(noteId: string): string | null {
    for (const one of this.held.values()) {
      if (one.noteId === noteId && one.room.settled) return one.room.words
    }
    return null
  }
  letGoUnreached(noteId: string): void {
    let left = false
    for (const [key, joined] of this.held) {
      if (joined.noteId !== noteId || joined.kind !== 'words') continue
      if (!joined.room.bound || joined.room.settled) continue
      joined.room.leave()
      this.held.delete(key)
      this.heard(key, 0)
      left = true
    }
    if (left) this.follow(this.open)
  }
  follow(open: readonly Open[]) {
    const token = account.token
    untrack(() => this.followAs(open, token))
  }
  private followAs(open: readonly Open[], token: string | null) {
    this.open = open
    const wanted = new Map(token ? open.map((one) => [one.key, one]) : [])
    for (const [key, out] of this.shut) {
      if (wanted.get(key)?.noteId !== out.noteId || out.token !== token) this.shut.delete(key)
    }
    for (const [key, joined] of this.held) {
      const still = wanted.get(key)
      if (
        still?.noteId === joined.noteId &&
        joined.token === token &&
        kindOf(still.note) === joined.kind &&
        this.ready(still) &&
        !this.answered(joined, still)
      ) {
        continue
      }
      joined.room.leave()
      this.held.delete(key)
      this.heard(key, 0)
    }
    if (!token) return
    if (!this.engine) {
      void this.reach().catch(() => undefined)
      return
    }
    for (const [key, one] of wanted) {
      if (!this.held.has(key) && !this.shut.has(key) && this.ready(one)) this.join(key, one, token)
    }
  }
  reach(): Promise<void> {
    return roomsCode().then(({ Room, CarriedPlaneRoom, CarriedRoom, LentPlane, LentWords }) => {
      if (this.engine) return
      this.engine = { Room, CarriedPlaneRoom, CarriedRoom, LentPlane, LentWords }
      this.follow(this.open)
    })
  }
  drawing(key: string, surface: PlaneSurface | null) {
    untrack(() => {
      if (surface) this.planes.set(key, surface)
      else this.planes.delete(key)
      this.surfaces = new Map(this.planes)
      this.drawn?.()
      this.follow(this.open)
    })
  }
  clear() {
    this.follow([])
    for (const one of this.carried.values()) one.room.leave()
    this.carried.clear()
  }
  moved(view: EditorView) {
    const shared = documentOf(view)
    if (!shared) return
    for (const joined of this.held.values()) {
      if (joined.note.live !== shared || joined.kind === 'plane') continue
      const at = view.state.selection.main
      joined.room.moved(at.anchor, at.head)
    }
    for (const one of this.carried.values()) {
      const at = view.state.selection.main
      if (one.live === shared) one.room.moved(at.anchor, at.head)
    }
  }
  private active: string | null = null
  private readonly rests = whenQuiet(() => this.worksIn(null), A_MINUTE)
  worksIn(key: string | null) {
    this.active = key
    if (key === null) this.rests.cancel()
    else this.rests()
    const beat = Math.floor(Date.now() / A_BEAT)
    for (const [one, { room }] of this.held) room.working(one === key ? beat : null)
    for (const [one, { room }] of this.carried) room.working(one === key ? beat : null)
  }
  inFront(key: string | null) {
    if (this.active !== key) untrack(() => this.worksIn(null))
  }
  repaint(scheme: Scheme) {
    untrack(() => {
      for (const joined of this.held.values()) joined.room.repaint(scheme)
      for (const one of this.carried.values()) one.room.repaint(scheme)
    })
  }
  rename(person: string | undefined, worn?: Worn) {
    untrack(() => {
      for (const joined of this.held.values()) joined.room.rename(person, worn)
      for (const one of this.carried.values()) one.room.rename(person, worn)
    })
  }
  private ready(open: Open): boolean {
    return kindOf(open.note) !== 'plane' || this.planes.has(open.key)
  }
  private answered(joined: Joined, still: Open): boolean {
    return joined.kind === 'words' && joined.room.waiting && still.hash !== joined.hash
  }
  private rebuild(key: string) {
    if (!this.letGo(key)) return
    this.follow(this.open)
  }
  private letGo(key: string): boolean {
    const joined = this.held.get(key)
    if (!joined) return false
    joined.room.leave()
    this.held.delete(key)
    this.heard(key, 0)
    return true
  }
  private lentTo(key: string, note: NoteDoc) {
    return {
      stored: (all: boolean) => {
        if (!note.lent) return
        if (all) note.landedAt(note.revision)
        else note.unlanded()
      },
      again: () => this.rebuild(key),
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
  private lentPlane({ key, note }: Open, engine: Engine, holds: () => boolean): LentPlane {
    if (!note.lent) return new engine.LentPlane(null, this.lentTo(key, note), holds)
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
  private join(key: string, open: Open, token: string) {
    const engine = this.engine
    if (!engine) return
    const onPeers = (count: number, seen?: Seen) => {
      this.heard(key, count, seen)
    }
    const who = {
      name: deviceName('Browser'),
      accent: ownAccent(),
      person: personName(),
      ...personFace(),
    }
    const gone = () => this.rebuild(key)
    const refused = () => {
      this.letGo(key)
      this.shut.set(key, { noteId: open.noteId, token })
      busy.failed(TOO_LARGE_FOR_A_ROOM)
    }
    const shut = (signedOut: boolean) => {
      this.letGo(key)
      this.shut.set(key, { noteId: open.noteId, token })
      if (signedOut) void account.recheck()
    }
    const demoted = () => {
      void demotedFrom(
        open.note,
        () => this.letGo(key),
        () => this.follow(this.open),
      )
    }
    const arrivals = open.note.arrivals
    const holds = () => open.note.arrivals === arrivals
    const shape = {
      noteId: open.noteId,
      token,
      who,
      scheme: theme.current,
      onPeers,
      gone,
      refused,
      shut,
      demoted,
      holds,
    }
    const kind = kindOf(open.note)
    const surface = this.planes.get(key)
    if (kind === 'plane' && surface) {
      const carrying = this.lentPlane(open, engine, holds)
      const room = new engine.CarriedPlaneRoom({ ...shape, surface, carrying })
      carrying.hand = room.hand.bind(room)
      carrying.on(surface)
      this.held.set(key, {
        room,
        noteId: open.noteId,
        token,
        note: open.note,
        hash: open.hash,
        kind,
      })
      return
    }
    if (kind === 'lent') {
      const lent = this.lentWords(open, engine)
      this.held.set(key, {
        room: new engine.CarriedRoom({ ...shape, holds: () => lent.joined, note: open.note.live, carrying: lent }),
        noteId: open.noteId,
        token,
        note: open.note,
        hash: open.hash,
        kind,
      })
      return
    }
    const room = new engine.Room({
      ...shape,
      note: open.note.live,
      hash: open.hash,
      digest: sha256,
      apart: async (theirs) => {
        const [{ apart }, { modes }] = await Promise.all([
          import('../../collab-rooms/src/api'),
          import('../../modes/src/api'),
        ])
        return await apart(
          modes.conflicts,
          { path: open.note.path ?? '', id: open.noteId, version: open.version },
          theirs,
        )
      },
    })
    this.held.set(key, {
      room,
      noteId: open.noteId,
      token,
      note: open.note,
      hash: open.hash,
      kind: 'words',
    })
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
