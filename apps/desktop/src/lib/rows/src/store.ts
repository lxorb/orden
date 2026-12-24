import type { Row } from '@orden/bases'
import type { Cause } from '@orden/contracts'
import type { ScannedNote } from '@orden/scan/note'
import { insideSpace, isMarkdownPath, pathKey, samePath, within } from '../../platform/src/api'
import { rowsOf, type SpaceAt } from '@orden/bases/rows'
import { noteRowsOf, readOf } from '@orden/scan/rows'

export { noteRowsOf }
export interface RowsChange {
  root: string
  path: string | null
  removed: readonly Row[]
  added: readonly Row[]
}
export interface OwnChange extends RowsChange {
  path: string
  from?: { root: string; path: string; rows: readonly Row[] } | undefined
  cause?: Cause | null | undefined
}
export type RowsListener = (change: RowsChange) => void
export interface Host {
  read(root: string): Promise<unknown>
  notes(root: string): readonly ScannedNote[] | null
  breathe(): Promise<void>
  meta?(root: string, path: string): Readonly<Record<string, string>> | null
}
const CHUNK = 250
interface Made {
  key: string
  note: ScannedNote
  rows: Row[]
}
interface Held extends SpaceAt {
  files: Map<string, Made>
  flat: Row[] | null
  known: boolean
}
export class RowsStore {
  private readonly spaces = new Map<string, Held>()
  private readonly listeners = new Set<RowsListener>()
  private own: ((change: OwnChange) => void) | null = null
  private readonly queue: Held[] = []
  private draining: Promise<void> | null = null
  constructor(private readonly host: Host) {}
  of(root?: string): readonly Row[] {
    if (root === undefined) return [...this.spaces.values()].flatMap((held) => this.flat(held))
    const held = this.spaces.get(pathKey(root))
    return held ? this.flat(held) : []
  }
  openOf(root: string | undefined, locked: (path: string) => boolean): readonly Row[] {
    return this.of(root).filter((row) => !locked(insideSpace(row.root, row.path)))
  }
  at(path: string): readonly Row[] {
    const held = this.holding(path)
    if (!held) return []
    const relative = within(held.root, path, held.root)
    return relative === null ? [] : (held.files.get(pathKey(relative, held.root))?.rows ?? [])
  }
  get ready(): boolean {
    return [...this.spaces.values()].every((one) => one.known)
  }
  whenRead(): Promise<void> {
    return this.draining ?? Promise.resolve()
  }
  watch(listener: RowsListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  watchOwn(listener: (change: OwnChange) => void) {
    this.own = listener
  }
  settled(listener: () => void): () => void {
    let due = false
    let live = true
    const stop = this.watch(() => {
      if (due) return
      due = true
      queueMicrotask(() => {
        due = false
        if (live) listener()
      })
    })
    return () => {
      live = false
      stop()
    }
  }
  spacesAre(spaces: readonly SpaceAt[]) {
    for (const [key, held] of this.spaces) {
      if (!spaces.some((one) => samePath(one.root, held.root))) this.forget(key)
    }
    for (const space of spaces) {
      const held = this.spaces.get(pathKey(space.root))
      if (!held) {
        this.add(space)
        continue
      }
      if (held.name !== space.name || held.root !== space.root) this.place(held, space)
    }
  }
  shown(root: string) {
    const held = this.spaces.get(pathKey(root))
    const notes = held?.known ? this.host.notes(held.root) : null
    if (held && notes) for (const change of this.take(held, notes)) this.tell(change)
  }
  changedHere(
    root: string,
    note: ScannedNote,
    was?: ScannedNote | null,
    cause?: OwnChange['cause'],
    from?: OwnChange['from'],
  ) {
    const held = this.spaces.get(pathKey(root))
    if (!held || (was === undefined && !held.known)) return
    const known = was ? this.rowsIn(held, was) : (held.files.get(pathKey(note.path, held.root))?.rows ?? [])
    const change = { root: held.root, path: note.path, removed: was === null ? [] : known, from, cause }
    this.own?.({ ...change, added: this.rowsIn(held, note, from) })
  }
  moving(from: string, to: string, own: Pick<OwnChange, 'cause'> | null): boolean {
    const space = this.spaces.get(pathKey(from))
    if (space) {
      this.spaces.delete(pathKey(from))
      this.place(space, { root: to, name: space.name })
      return true
    }
    const [was, now] = [this.holding(from), this.holding(to)]
    const at = was && within(was.root, from, was.root)
    const into = now && within(now.root, to, now.root)
    if (!was || !now || at === null || into === null) return false
    const moved = [...was.files.values()].flatMap(({ note, rows }) => {
      const rest = within(at, note.path, was.root)
      const path = rest ? `${into}/${rest}` : into
      return rest === null || !path || !isMarkdownPath(path) ? [] : [{ note, rows, path }]
    })
    if (own)
      for (const { note, rows, path } of moved)
        this.changedHere(now.root, { ...note, path }, undefined, own.cause, { root: was.root, path: note.path, rows })
    return moved.length > 0
  }
  described(path: string) {
    const held = this.holding(path)
    const key = held && pathKey(within(held.root, path, held.root) ?? '', held.root)
    const made = key === null ? undefined : held?.files.get(key)
    if (!held || !made) return
    const removed = made.rows
    made.rows = this.rowsIn(held, made.note)
    held.flat = null
    this.tell({ root: held.root, path: made.note.path, removed, added: made.rows })
  }
  private take(held: Held, notes: readonly ScannedNote[]): RowsChange[] {
    const { root, files: before } = held
    const same = new Map(Array.from(before.values(), (made) => [made.note, made]))
    const added: RowsChange[] = []
    held.files = new Map()
    held.flat = null
    for (const note of notes) {
      if (!isMarkdownPath(note.path)) continue
      const known = same.get(note)
      const key = known?.key ?? pathKey(note.path, root)
      const was = known ?? before.get(key)
      before.delete(key)
      const made = known ?? { key, note, rows: this.rowsIn(held, note) }
      held.files.set(key, made)
      if (known) continue
      added.push({ root, path: note.path, removed: was?.rows ?? [], added: made.rows })
    }
    const gone = Array.from(before.values(), ({ note, rows }) => ({ root, path: note.path, removed: rows, added: [] }))
    return [...gone, ...added]
  }
  private flat(held: Held): Row[] {
    held.flat ??= Array.from(held.files.values(), (one) => one.rows).flat()
    return held.flat
  }
  private rowsIn(held: Held, note: ScannedNote, from?: OwnChange['from']): Row[] {
    const kept = this.host.meta?.(held.root, note.path) ?? (from && this.host.meta?.(from.root, from.path))
    return rowsOf(held, { ...readOf(note), tasks: [], meta: kept ?? null })
  }
  private holding(path: string): Held | null {
    for (const held of this.spaces.values()) {
      if (within(held.root, path, held.root) !== null) return held
    }
    return null
  }
  private tell(change: RowsChange) {
    for (const listener of this.listeners) listener(change)
  }
  private add({ root, name }: SpaceAt) {
    const held: Held = { root, name, files: new Map(), flat: null, known: false }
    this.spaces.set(pathKey(root), held)
    this.queue.push(held)
    this.draining ??= this.drained()
  }
  private forget(key: string) {
    const held = this.spaces.get(key)
    if (!held) return
    this.spaces.delete(key)
    this.tell({ root: held.root, path: null, removed: this.flat(held), added: [] })
  }
  private place(held: Held, { root, name }: SpaceAt) {
    const removed = this.flat(held)
    held.root = root
    held.name = name
    held.files = new Map(
      Array.from(held.files.values(), ({ note }) => {
        const key = pathKey(note.path, root)
        return [key, { key, note, rows: this.rowsIn(held, note) }]
      }),
    )
    held.flat = null
    this.spaces.set(pathKey(root), held)
    this.tell({ root, path: null, removed, added: this.flat(held) })
    this.host.read(root).catch(() => undefined)
  }
  private async drained() {
    for (let held = this.queue.shift(); held; held = this.queue.shift()) {
      await this.read(held).catch(() => undefined)
      held.known = true
      if (this.spaces.get(pathKey(held.root)) !== held) continue
      this.take(held, this.host.notes(held.root) ?? [])
      this.tell({ root: held.root, path: null, removed: [], added: this.flat(held) })
      await this.host.breathe()
    }
    this.draining = null
  }
  private async read(held: Held) {
    let root: string
    do {
      root = held.root
      await this.host.read(root)
    } while (root !== held.root)
    const notes = () => this.host.notes(held.root) ?? []
    for (let many = CHUNK; many < notes().length; many += CHUNK) {
      this.take(held, notes().slice(0, many))
      await this.host.breathe()
    }
  }
}
