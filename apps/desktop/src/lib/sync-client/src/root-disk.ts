import type { Read } from '@orden/contracts'
import {
  type Absent,
  absentFrom,
  iCloud,
  isPictureCopy,
  joinPath,
  lookedAt,
  type Missed,
  type RootId,
  RootLeft,
  UNTOLD_ROOT,
  within,
} from '../../platform/src/api'
import type { Blobs } from './files'
import { folderOf, joined } from './places'
import type { EntryRow } from './store'
import { ChangedSince, type Disk, type FileKind, type InFolder, type InList, type Kept, type World } from './world'

export const ASIDE = 'aside'
export const LEFT: Read = { kind: 'unread' }
export type Bare = Pick<World, 'disk' | 'blobs' | 'list' | 'drives' | 'rootIdentity' | 'left' | 'unshownIn'>
export type Diskless = Omit<World, keyof Bare | 'account'> & { blobs?: Pick<Blobs, 'hash'> }
interface Rooted {
  readonly row: { readonly root: string }
  readonly rootId: RootId | null
  heldAt(path: string): EntryRow | null
  put(entry: EntryRow, to: Partial<EntryRow>): void
  drives(path: string, below: boolean): readonly Pick<EntryRow, 'local_path' | 'written_hash'>[]
}
interface Place {
  known: RootId | null
  now: RootId | null
}
export type Looks = Omit<RootDisk, 'write' | 'writeBytes' | 'move' | 'remove' | 'removeCopy' | 'mkdir'>
export class RootDisk implements Required<Omit<Disk, 'keep' | 'exists' | 'goneFrom'>> {
  constructor(
    private readonly bare: Bare,
    private readonly space: Rooted,
    private readonly only: RootId | null = null,
  ) {}
  private get id(): RootId | null {
    return this.only ?? this.space.rootId
  }
  private now(at = this.space.row.root): Promise<RootId | null> {
    return this.bare.rootIdentity?.(at) ?? Promise.resolve(UNTOLD_ROOT)
  }
  private async placesOf(path: string, known = this.id, below = true): Promise<Place[]> {
    const { root } = this.space.row
    const at = within(root, path)
    const places = [{ known, now: await this.now() }]
    for (const { local_path, written_hash } of at ? this.space.drives(at, below) : [])
      places.push({ known: written_hash, now: await this.now(joinPath(root, local_path)) })
    return places
  }
  async here(path = this.space.row.root, id = this.id, below = true): Promise<boolean> {
    if (!this.bare.drives && this.only === null) return true
    return (await this.placesOf(path, id, below)).every(({ known, now }) => known !== null && known === now)
  }
  private async told<T>(path: string, ask: () => Promise<T>, left: T): Promise<T> {
    const { id } = this
    const said = await ask()
    return (await this.here(path, id)) ? said : left
  }
  private async does<T>(paths: readonly string[], act: () => Promise<T>, below = true): Promise<T> {
    const { id } = this
    const stands = async () => {
      for (const path of paths)
        if (!(await this.here(path, id, below))) throw new RootLeft(`${this.space.row.root} is not there`)
    }
    await stands()
    return await act().finally(stands)
  }
  lookedAt<T>(
    look: (disk: Looks, now: RootId) => Promise<T | null>,
  ): Promise<{ now: RootId; disk: Looks; seen: T } | null> {
    return lookedAt(
      () => this.now(),
      async (now) => {
        const disk = new RootDisk(this.bare, this.space, now)
        const seen = await look(disk, now)
        return seen === null ? null : { disk, seen }
      },
    )
  }
  list(): Promise<InList[] | null> {
    const { root } = this.space.row
    return this.told(root, async () => (this.bare.list ? await this.bare.list(root) : []), null)
  }
  async unshown(folder: string): Promise<(InFolder & { path: string })[] | null> {
    const { root } = this.space.row
    const out = []
    for (const at of [folder, joined(folder, 'assets')]) {
      const files = this.bare.unshownIn ? await this.bare.unshownIn(root, at ? joinPath(root, at) : root) : []
      if (!files) return null
      out.push(...files.map((one) => ({ ...one, path: joined(at, one.name) })))
    }
    return out.filter((one) => one.hidden || isPictureCopy(one.path))
  }
  private async left(path: string, unshown?: () => ReturnType<RootDisk['unshown']>): Promise<boolean> {
    if (await this.bare.left?.(path)) return true
    const at = within(this.space.row.root, path) ?? ''
    const entry = this.space.heldAt(at)
    if (!entry || entry.mark === ASIDE) return entry !== null
    if (entry.kind === 'folder' || entry.mtime === null) return false
    const names = await (unshown?.() ?? this.unshown(folderOf(at)))
    if (names && !names.some(({ size, mtime }) => size === entry.size && mtime === entry.mtime)) return false
    if (names) this.space.put(entry, { mark: ASIDE })
    return true
  }
  async absent(path: string, missed: Missed): Promise<Absent | null> {
    const before = await this.placesOf(path)
    if ((await this.bare.disk.exists(path)) || (await this.left(path))) return null
    const all = [...before, ...(await this.placesOf(path))].map(({ known, now }) => absentFrom(known, now, missed))
    return all.includes(null) ? null : (all[0] ?? null)
  }
  private looked(path: string): Promise<Read> {
    return this.told(path, () => this.bare.disk.look(path), LEFT)
  }
  async look(path: string): Promise<Read> {
    const seen = await this.looked(path)
    return seen.kind === 'gone' && (await this.left(path)) ? LEFT : seen
  }
  lies(path: string): Promise<boolean> {
    return this.told(path, () => this.bare.disk.exists(path), true)
  }
  async gone(path: string): Promise<boolean> {
    return !(await this.lies(path)) && !(await this.left(path))
  }
  async goneOf(files: readonly string[]): Promise<ReadonlySet<string>> {
    const { root } = this.space.row
    const [gone, folders] = [new Set<string>(), new Map<string, string[]>()]
    for (const path of files) {
      const at = path.lastIndexOf('/') + 1
      const [above, name] = [path.slice(0, at), path.slice(at)]
      const beside = folders.get(above)
      if (beside) beside.push(name)
      else folders.set(above, [name])
    }
    for (const [above, names] of folders) {
      const { id } = this
      const folder = above ? joinPath(root, above.slice(0, -1)) : root
      const away = await this.bare.disk.goneFrom(folder, names)
      if (!(await this.here(folder, id, false))) continue
      let read: ReturnType<RootDisk['unshown']> | undefined
      const unshown = () => (read ??= this.unshown(above.slice(0, -1)))
      for (const name of away) if (!(await this.left(joinPath(root, above + name), unshown))) gone.add(above + name)
    }
    return gone
  }
  async there(path: string, untold = false): Promise<Read | null> {
    const sure = (one: Read) => one.kind === 'text' || (one.kind === 'unread' && !!one.token)
    const seen = await (untold ? this.looked(path) : this.look(path))
    if (sure(seen) || (await this.folder(path))) return seen
    const { placeholderOf } = await iCloud()
    const away = await this.look(placeholderOf(path))
    if (sure(away)) return LEFT
    if (seen.kind === 'gone' && away.kind === 'gone') return null
    throw new Error(`whether ${path} is there is not known`)
  }
  holds(folder: string): Promise<readonly string[] | null> {
    return this.told(folder, async () => (await this.bare.disk.holds?.(folder)) ?? null, null)
  }
  folder(path: string): Promise<boolean> {
    return this.told(path, async () => (await this.bare.disk.folder?.(path)) ?? false, false)
  }
  readBytes(path: string, most?: number): Promise<Uint8Array | null> {
    return this.told(path, async () => (await this.bare.blobs?.read(path, most)) ?? null, null)
  }
  hashOf(path: string): Promise<string | null> {
    return this.told(path, async () => (await this.bare.blobs?.hashOf?.(path)) ?? null, null)
  }
  sizeOf(path: string): Promise<number | null> {
    return this.told(path, async () => (await this.bare.blobs?.size?.(path)) ?? null, null)
  }
  evicted(path: string): Promise<boolean> {
    return this.bare.disk.evicted(path)
  }
  async keep(path: string, text: string): Promise<Kept | null> {
    return (await this.bare.disk.keep(path, text)) ? ({ text } as Kept) : null
  }
  write(path: string, text: string, was: Read): Promise<Read> {
    return this.does([path], () => this.bare.disk.write(path, text, was))
  }
  writeBytes(path: string, bytes: Uint8Array, was: Read): Promise<void> {
    return this.does([path], async () => this.bare.blobs?.write(path, bytes, was))
  }
  move(from: string, to: string, kind: FileKind): Promise<void> {
    return this.does([from, to], () => this.bare.disk.move(from, to, kind))
  }
  remove(path: string, was: Read): Promise<void> {
    return this.does([path], () => this.bare.disk.remove(path, was))
  }
  removeCopy(path: string, was: Read, of: string): Promise<void> {
    return this.does([path, of], async () => {
      if (!(await this.there(of)) || (await this.folder(of))) throw new ChangedSince(of)
      await this.bare.disk.remove(path, was)
    })
  }
  rmdir(folder: string): Promise<void> {
    return this.does([folder], () => this.bare.disk.rmdir(folder))
  }
  mkdir(path: string): Promise<void> {
    return this.does([path], () => this.bare.disk.mkdir(path), false)
  }
}
