import type { Read } from '@orden/contracts'
import { type Absent, absentFrom, lookedAt, type RootId, RootLeft, UNTOLD_ROOT } from '../../platform/src/api'
import type { Blobs } from './files'
import type { Disk, FileKind, World } from './world'

export const LEFT: Read = { kind: 'unread' }
export type Bare = Pick<World, 'disk' | 'blobs' | 'list' | 'drives' | 'rootIdentity'>
export type Diskless = Omit<World, keyof Bare> & { blobs?: Omit<Blobs, 'read' | 'write' | 'size'> }
interface Rooted {
  readonly row: { readonly root: string }
  readonly rootId: RootId | null
}
export class RootDisk implements Required<Disk> {
  constructor(
    private readonly bare: Bare,
    private readonly space: Rooted,
    private readonly only: RootId | null = null,
  ) {}
  private get id(): RootId | null {
    return this.only ?? this.space.rootId
  }
  private now(): Promise<RootId | null> {
    return this.bare.rootIdentity?.(this.space.row.root) ?? Promise.resolve(UNTOLD_ROOT)
  }
  async here(id = this.id): Promise<boolean> {
    if (!this.bare.drives && this.only === null) return true
    return id !== null && (await this.now()) === id
  }
  private async told<T>(ask: () => Promise<T>, left: T): Promise<T> {
    const { id } = this
    const said = await ask()
    return (await this.here(id)) ? said : left
  }
  private async does(act: () => Promise<unknown>): Promise<void> {
    const { id } = this
    const stands = async () => {
      if (!(await this.here(id))) throw new RootLeft(`${this.space.row.root} is not there`)
    }
    await stands()
    await act().finally(stands)
  }
  lookedAt<T>(
    look: (disk: RootDisk, now: RootId) => Promise<T | null>,
  ): Promise<{ now: RootId; disk: RootDisk; seen: T } | null> {
    return lookedAt(
      () => this.now(),
      async (now) => {
        const disk = new RootDisk(this.bare, this.space, now)
        const seen = await look(disk, now)
        return seen === null ? null : { disk, seen }
      },
    )
  }
  list(): Promise<{ path: string; dir: boolean }[] | null> {
    return this.told(async () => (this.bare.list ? await this.bare.list(this.space.row.root) : []), null)
  }
  async absent(path: string): Promise<Absent | null> {
    const look = await this.lookedAt(async () => ((await this.bare.disk.exists(path)) ? null : true))
    return look && absentFrom(this.id, look.now)
  }
  look(path: string): Promise<Read> {
    return this.told(() => this.bare.disk.look(path), LEFT)
  }
  exists(path: string): Promise<boolean> {
    return this.told(() => this.bare.disk.exists(path), true)
  }
  holds(folder: string): Promise<readonly string[] | null> {
    return this.told(async () => (await this.bare.disk.holds?.(folder)) ?? null, null)
  }
  folder(path: string): Promise<boolean> {
    return this.told(async () => (await this.bare.disk.folder?.(path)) ?? false, false)
  }
  readBytes(path: string): Promise<Uint8Array | null> {
    return this.told(async () => (await this.bare.blobs?.read(path)) ?? null, null)
  }
  sizeOf(path: string): Promise<number | null> {
    return this.told(async () => (await this.bare.blobs?.size?.(path)) ?? null, null)
  }
  evicted(path: string): Promise<boolean> {
    return this.bare.disk.evicted(path)
  }
  keep(path: string, text: string): Promise<unknown> {
    return this.bare.disk.keep(path, text)
  }
  write(path: string, text: string, was: Read): Promise<void> {
    return this.does(() => this.bare.disk.write(path, text, was))
  }
  writeBytes(path: string, bytes: Uint8Array, as: 'new' | 'over'): Promise<void> {
    return this.does(async () => this.bare.blobs?.write(path, bytes, as))
  }
  move(from: string, to: string, kind: FileKind): Promise<void> {
    return this.does(() => this.bare.disk.move(from, to, kind))
  }
  remove(path: string, was: Read | 'folder'): Promise<void> {
    return this.does(() => this.bare.disk.remove(path, was))
  }
  mkdir(path: string): Promise<void> {
    return this.does(() => this.bare.disk.mkdir(path))
  }
}
