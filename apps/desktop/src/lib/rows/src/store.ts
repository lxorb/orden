import type { Row } from '@orden/bases'
import { type ScannedNote, type SpaceLinks, scanNote } from '@orden/scan/note'
import { insideSpace, isMarkdownPath, pathKey, samePath, within } from '../../platform/src/api'
import { scanRows } from '@orden/bases/scan'
import { type FileOp } from '../../file-ops/src/api'
import type { Saved } from '../../link-index/src/api'
import { movedRows, type NoteRead, rowsOf, type SpaceAt } from '@orden/bases/rows'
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
}
interface Own {
  from?: OwnChange['from']
  was?: readonly Row[]
  now?: readonly Row[]
}
export type RowsListener = (change: RowsChange) => void
export interface Host {
  scan(root: string): Promise<SpaceLinks | null>
  read(path: string): Promise<string | null>
  open(): { root: string | null; scanned(): Promise<void>; notes(): readonly ScannedNote[] }
  breathe(): Promise<void>
  now(): number
  stamp?(path: string): Promise<OnDisk | null>
  vault(root: string): Promise<boolean>
  list?(root: string, path: string): boolean
  meta?(root: string, path: string): Readonly<Record<string, string>> | null
}
export interface OnDisk {
  mtime: number
  ctime: number
}
const CHUNK = 250
const encoder = new TextEncoder()
const bytesOf = (text: string): number => encoder.encode(text).length
interface Held extends SpaceAt {
  files: Map<string, Row[]>
  flat: Row[] | null
  reading: boolean
  known: boolean
  since: ((files: Map<string, Row[]>) => void)[]
  vault: boolean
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
    return relative === null ? [] : (held.files.get(pathKey(relative, held.root)) ?? [])
  }
  get ready(): boolean {
    return [...this.spaces.values()].every((one) => !one.reading) && !this.queue.length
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
  saved(path: string, content: string, by: Saved = 'arrived', onDisk: OnDisk | null = null) {
    const held = this.holding(path)
    if (!held) return
    const relative = within(held.root, path, held.root)
    if (relative === null || !isMarkdownPath(relative)) return
    const key = pathKey(relative, held.root)
    const now = this.host.now()
    const rowsSaying = (words: string, before = held.files.get(key)) => {
      const known = onDisk && onDisk.ctime > 0 ? onDisk.ctime : (before?.[0]?.file.ctime ?? 0)
      const ctime = known > 0 ? known : now
      const stamp = { size: bytesOf(words), mtime: onDisk && onDisk.mtime > 0 ? onDisk.mtime : now, ctime }
      return this.rowsIn(held, readOf({ ...scanNote(relative, words), ...scanRows(words), stamp }))
    }
    const typed = typeof by === 'object' && {
      was: by.before === null ? [] : rowsSaying(by.before),
      now: rowsSaying(by.after),
    }
    this.edit(
      held,
      key,
      (before) => rowsSaying(content, before),
      typed || (by === 'here' && held.known ? {} : undefined),
    )
  }
  indexed(root: string, scans: readonly ScannedNote[]) {
    const held = this.spaces.get(pathKey(root))
    if (!held) return
    for (const scan of scans) {
      if (!isMarkdownPath(scan.path) || scan.tasks === undefined) continue
      this.edit(held, pathKey(scan.path, held.root), () => this.rowsIn(held, readOf(scan)))
    }
  }
  follow(op: FileOp): Promise<void> | undefined {
    if (op.op === 'removed') {
      if (op.kind === 'space') this.forget(pathKey(op.path))
      else this.gone(op.path)
      return undefined
    }
    if (op.op === 'moved') {
      if (op.kind === 'space') this.spaceMoved(op.from, op.to)
      else if (this.moved(op.from, op.to, !op.arrived)) return undefined
      else return this.came(op.to, op)
      return undefined
    }
    return this.came(op.path, op)
  }
  private came(path: string, { kind, arrived }: FileOp): Promise<void> {
    return kind === 'folder' ? this.folderCame(path, !arrived) : this.fileCame(path, arrived ? 'arrived' : 'here')
  }
  private flat(held: Held): Row[] {
    held.flat ??= [...held.files.values()].flat()
    return held.flat
  }
  private rowsIn(held: Held, read: NoteRead): Row[] {
    const meta = this.host.meta?.(held.root, read.path) ?? null
    const rows = rowsOf(held, {
      ...read,
      tasks: (this.host.list?.(held.root, read.path) ?? true) ? read.tasks : [],
      meta,
    })
    if (held.vault) for (const row of rows) if (row.task) row.task.dueReads = 'deadline'
    return rows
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
  private edit(held: Held, key: string, next: (before: Row[] | undefined) => Row[] | null, own?: Own) {
    const change = (files: Map<string, Row[]>) => {
      const rows = next(files.get(key))
      if (!rows?.length) files.delete(key)
      else files.set(key, rows)
    }
    if (held.reading) held.since.push(change)
    const before = held.files.get(key) ?? []
    change(held.files)
    held.flat = null
    const after = held.files.get(key) ?? []
    const path = after[0]?.path ?? before[0]?.path ?? key
    this.tell({ root: held.root, path, removed: before, added: after })
    if (own) this.own?.({ root: held.root, path, removed: own.was ?? before, added: own.now ?? after, from: own.from })
  }
  private add({ root, name }: SpaceAt) {
    const held: Held = {
      root,
      name,
      files: new Map(),
      flat: null,
      reading: true,
      known: false,
      since: [],
      vault: false,
    }
    this.spaces.set(pathKey(root), held)
    this.queue.push(held)
    this.drain()
  }
  private forget(key: string) {
    const held = this.spaces.get(key)
    if (!held) return
    this.spaces.delete(key)
    const removed = this.flat(held)
    this.tell({ root: held.root, path: null, removed, added: [] })
  }
  private place(held: Held, { root, name }: SpaceAt) {
    const removed = this.flat(held)
    held.root = root
    held.name = name
    held.files = placedIn(held.files, held)
    held.flat = null
    this.spaces.set(pathKey(root), held)
    this.tell({ root, path: null, removed, added: this.flat(held) })
  }
  private spaceMoved(from: string, to: string) {
    const held = this.spaces.get(pathKey(from))
    if (!held) return
    this.spaces.delete(pathKey(from))
    this.place(held, { root: to, name: held.name })
  }
  private gone(path: string) {
    const held = this.holding(path)
    if (!held) return
    const at = within(held.root, path, held.root)
    if (at === null) return
    if (held.reading) {
      held.since.push((files) => {
        for (const [key, rows] of files) {
          const under = rows[0]?.path
          if (under !== undefined && within(at, under, held.root) !== null) files.delete(key)
        }
      })
    }
    for (const key of this.keysUnder(held, at)) this.edit(held, key, () => null)
  }
  private moved(from: string, to: string, own: boolean): boolean {
    const was = this.holding(from)
    const now = this.holding(to)
    if (!was) return !now
    const at = within(was.root, from, was.root)
    const there = now ? within(now.root, to, now.root) : null
    if (at === null) return true
    if (was.reading || now?.reading) {
      this.gone(from)
      return !now
    }
    for (const key of this.keysUnder(was, at)) {
      const rows = was.files.get(key) ?? []
      const path = rows[0]?.path
      this.edit(was, key, () => null)
      if (!now || there === null || path === undefined) continue
      const rest = within(at, path, was.root) ?? ''
      const moved = rest ? (there ? `${there}/${rest}` : rest) : there
      this.edit(
        now,
        pathKey(moved, now.root),
        (saved) => (saved?.length ? bornWhen(saved, rows) : movedRows(rows, moved, now)),
        own ? { from: { root: was.root, path, rows } } : undefined,
      )
    }
    return true
  }
  private keysUnder(held: Held, at: string): string[] {
    const keys: string[] = []
    for (const [key, rows] of held.files) {
      const path = rows[0]?.path
      if (path !== undefined && within(at, path, held.root) !== null) keys.push(key)
    }
    return keys
  }
  again(root: string) {
    const held = this.spaces.get(pathKey(root))
    if (!held || held.reading) return
    held.reading = true
    this.queue.push(held)
    this.drain()
  }
  described(path: string): void {
    void this.fileCame(path)
  }
  private async fileCame(path: string, by: Saved = 'arrived') {
    const held = this.holding(path)
    if (!held || !isMarkdownPath(path)) return
    const [content, onDisk] = await Promise.all([
      this.host.read(path),
      this.host.stamp?.(path).catch(() => null) ?? null,
    ])
    if (content !== null) this.saved(path, content, by, onDisk)
  }
  private async folderCame(path: string, own: boolean) {
    const held = this.holding(path)
    if (!held) return
    const at = within(held.root, path, held.root)
    const found = await this.host.scan(path)
    if (!found || at === null || this.spaces.get(pathKey(held.root)) !== held) return
    for (const note of found.notes) {
      const relative = at ? `${at}/${note.path}` : note.path
      if (!isMarkdownPath(relative)) continue
      this.edit(
        held,
        pathKey(relative, held.root),
        () => this.rowsIn(held, readOf({ ...note, path: relative })),
        own && held.known ? {} : undefined,
      )
    }
  }
  private drain() {
    if (this.queue.length) this.draining ??= this.drained()
  }
  private async drained() {
    try {
      for (let held = this.queue.shift(); held; held = this.queue.shift()) {
        await this.read(held).catch(() => undefined)
        held.reading = false
        await this.host.breathe()
      }
    } finally {
      this.draining = null
    }
  }
  private async read(held: Held) {
    held.vault = await this.host.vault(held.root).catch(() => false)
    const notes = await this.notesOf(held)
    if (this.spaces.get(pathKey(held.root)) !== held) return
    const files = new Map<string, Row[]>()
    let counted = 0
    for (const note of notes) {
      if (!isMarkdownPath(note.path)) continue
      if (note.tasks === undefined) {
        const content = await this.host.read(insideSpace(held.root, note.path))
        if (content !== null) {
          const stamp = { size: bytesOf(content), mtime: this.host.now(), ctime: this.host.now() }
          files.set(pathKey(note.path, held.root), this.rowsIn(held, readOf({ ...note, ...scanRows(content), stamp })))
        }
      } else {
        files.set(pathKey(note.path, held.root), this.rowsIn(held, readOf(note)))
      }
      if (++counted % CHUNK === 0) await this.host.breathe()
    }
    if (this.spaces.get(pathKey(held.root)) !== held) return
    for (const change of held.since) change(files)
    held.since = []
    const removed = this.flat(held)
    held.files = placedIn(files, held)
    held.flat = null
    held.reading = false
    held.known = true
    this.tell({ root: held.root, path: null, removed, added: this.flat(held) })
  }
  private async notesOf(held: Held): Promise<readonly ScannedNote[]> {
    const open = this.host.open()
    if (samePath(open.root, held.root)) {
      await open.scanned()
      const now = this.host.open()
      if (samePath(now.root, held.root)) return now.notes()
    }
    return (await this.host.scan(held.root))?.notes ?? []
  }
}
function placedIn(files: ReadonlyMap<string, Row[]>, at: SpaceAt): Map<string, Row[]> {
  const placed = (rows: Row[]) => {
    const [row] = rows
    return !row || (row.root === at.root && row.file.space === at.name) ? rows : movedRows(rows, row.path, at)
  }
  return new Map([...files].map(([key, rows]) => [key, placed(rows)]))
}
function bornWhen(saved: readonly Row[], had: readonly Row[]): Row[] {
  const first = saved[0]
  const ctime = had[0]?.file.ctime
  if (!first || ctime === undefined || first.file.ctime === ctime) return [...saved]
  const file = { ...first.file, ctime }
  return saved.map((row) => ({ ...row, file }))
}
