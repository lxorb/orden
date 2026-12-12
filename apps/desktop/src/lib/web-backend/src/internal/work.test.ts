import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SpaceChange, SpaceNews } from '../../../crate/src/api'
import { InternalFolder } from './folder'
import { MemoryBytes } from './memory'
import { carried, Mirror, type WorkDisk, workFolderOf } from './work'

vi.mock('../../../crate/src/native', () => ({ invoke: () => Promise.resolve(null) }))
const ROOT = '/spaces/.orden/.work/Notes'
const text = (bytes: Uint8Array | null | undefined) => (bytes ? new TextDecoder().decode(bytes) : null)
class Disk implements WorkDisk {
  readonly root = ROOT
  readonly files = new Map<string, { bytes: Uint8Array; mtime: number }>()
  readonly dirs = new Set<string>()
  readonly unread = new Set<string>()
  seen: string | null = null
  there = true
  writes = 0
  private clock = 5000
  private heard: ((news: SpaceNews) => void) | null = null
  private tell(changes: SpaceChange[]) {
    const heard = this.heard
    if (heard) queueMicrotask(() => heard({ root: ROOT, changes, scan: false, gone: false }))
  }
  private listed(rel: string) {
    const file = this.files.get(rel)
    return {
      path: `${ROOT}/${rel}`,
      dir: !file,
      size: file?.bytes.byteLength ?? 0,
      mtime: file?.mtime ?? 0,
      id: null,
    }
  }
  put(rel: string, words: string, told = true) {
    const had = this.files.has(rel)
    this.files.set(rel, { bytes: new TextEncoder().encode(words), mtime: (this.clock += 7) })
    if (told) this.tell([{ kind: had ? 'modified' : 'created', ...this.listed(rel) }])
  }
  drop(rel: string, told = true) {
    this.files.delete(rel)
    if (told) this.tell([{ kind: 'removed', path: `${ROOT}/${rel}`, dir: false, id: null }])
  }
  private hidden(rel: string) {
    return [...this.unread].some((one) => rel.startsWith(`${one}/`))
  }
  shut(rel: string) {
    this.unread.add(rel)
    this.tell([{ kind: 'modified', ...this.listed(rel) }])
  }
  move(from: string, to: string) {
    const file = this.files.get(from)
    if (!file) throw new Error(`nothing at ${from}`)
    this.files.delete(from)
    this.files.set(to, file)
    this.tell([{ kind: 'renamed', from: `${ROOT}/${from}`, ...this.listed(to) }])
  }
  list() {
    return Promise.resolve(
      [...this.dirs, ...this.files.keys()]
        .filter((rel) => !this.hidden(rel))
        .map((rel) => ({ ...this.listed(rel), ...(this.unread.has(rel) ? { unlisted: true as const } : {}) })),
    )
  }
  read(rel: string) {
    return Promise.resolve(this.files.get(rel)?.bytes ?? null)
  }
  write(rel: string, bytes: Uint8Array) {
    this.writes += 1
    const had = this.files.has(rel)
    this.files.set(rel, { bytes, mtime: (this.clock += 7) })
    this.tell([{ kind: had ? 'modified' : 'created', ...this.listed(rel) }])
    return this.stamp(rel)
  }
  stamp(rel: string) {
    const file = this.hidden(rel) ? undefined : this.files.get(rel)
    return Promise.resolve(file ? { size: file.bytes.byteLength, mtime: file.mtime } : null)
  }
  maybeThere(rel: string) {
    return Promise.resolve(this.hidden(rel) || this.files.has(rel) || this.dirs.has(rel))
  }
  isDir(rel: string) {
    return Promise.resolve(this.dirs.has(rel) && !this.hidden(rel))
  }
  rootThere() {
    return Promise.resolve(this.there)
  }
  mkdir(rel: string) {
    if (rel) this.dirs.add(rel)
    else this.there = true
    return Promise.resolve()
  }
  remove(rel: string, dir: boolean) {
    if (dir) this.dirs.delete(rel)
    else this.files.delete(rel)
    return Promise.resolve()
  }
  rename(from: string, to: string) {
    const file = this.files.get(from)
    if (file) {
      this.files.delete(from)
      this.files.set(to, file)
    }
    return this.stamp(to)
  }
  watch(heard: (news: SpaceNews) => void) {
    this.heard = heard
    return Promise.resolve(() => {
      this.heard = null
    })
  }
  loadSeen() {
    return Promise.resolve(this.seen)
  }
  saveSeen(words: string) {
    this.seen = words
    return Promise.resolve()
  }
}
type Going = 'before its removals are read' | 'while its removals are read'
class Watched extends Disk {
  refuses = false
  private goes: Going | null = null
  private told: ((news: SpaceNews) => void) | null = null
  override list() {
    if (this.refuses) return Promise.reject(new Error(`${ROOT} would not list`))
    const listed = super.list()
    this.lists += 1
    return this.listing ? this.listing.then(() => listed) : listed
  }
  private listing: Promise<void> | null = null
  lists = 0
  holdListing(): () => void {
    let release: () => void = () => undefined
    this.listing = new Promise((done) => (release = done))
    return () => {
      this.listing = null
      release()
    }
  }
  private held: Promise<void> | null = null
  hold(): () => void {
    let release: () => void = () => undefined
    this.held = new Promise((done) => (release = done))
    return () => {
      this.held = null
      release()
    }
  }
  override stamp(rel: string) {
    const answer = this.held ? this.held.then(() => super.stamp(rel)) : super.stamp(rel)
    if (this.goes === 'while its removals are read') this.there = false
    return answer
  }
  override watch(heard: (news: SpaceNews) => void) {
    this.told = heard
    return super.watch(heard)
  }
  rescan(back = false) {
    this.told?.({ root: ROOT, changes: [], scan: true, gone: false, ...(back ? { back: true as const } : {}) })
  }
  vanish(goes: Going) {
    this.goes = goes
    const changes = [...this.files.keys()].map((rel) => ({
      kind: 'removed' as const,
      path: `${ROOT}/${rel}`,
      dir: false,
      id: null,
    }))
    this.files.clear()
    this.dirs.clear()
    if (goes === 'before its removals are read') this.there = false
    this.told?.({ root: ROOT, changes, scan: false, gone: false })
  }
}
const open: InternalFolder[] = []
afterEach(() => {
  for (const one of open.splice(0)) one.close()
})
async function store(bytes = new MemoryBytes()) {
  let keys = 0
  let clock = 1000
  const folder = await InternalFolder.open('/spaces/.orden/Notes', bytes, {
    now: () => (clock += 1),
    key: () => `k${String((keys += 1))}`,
    foldsCase: false,
  })
  open.push(folder)
  return folder
}
async function idle(mirror: Mirror) {
  for (let turn = 0; turn < 6; turn += 1) {
    await new Promise((later) => setTimeout(later, 0))
    await mirror.settled()
  }
}
async function started(folder: InternalFolder, disk = new Disk()) {
  const mirror = new Mirror(folder, disk)
  await mirror.start()
  await idle(mirror)
  return { mirror, disk }
}
const words = async (folder: InternalFolder, path: string) =>
  (await folder.readText(path)) ?? text(await folder.read(path))
describe("a kept space's working folder", () => {
  test('sits beside the kept folder, named as the space', () => {
    expect(workFolderOf('/spaces/.orden/Notes')).toBe('/spaces/.orden/.work/Notes')
    expect(workFolderOf('C:\\Orden\\.orden\\Notes\\')).toBe('C:\\Orden\\.orden\\.work\\Notes')
  })
  test("holds the space's files and its inbox, and nothing else of Orden's", async () => {
    const folder = await store()
    await folder.write('Lists/Plan.md', 'ship it')
    await folder.write('cat.png', new Uint8Array([1, 2]))
    await folder.write('.Inbox.md', '- [ ] milk\n')
    await folder.write('.obsidian/app.json', '{}')
    await folder.mkdir('Empty')
    const { disk } = await started(folder)
    expect(text(disk.files.get('Lists/Plan.md')?.bytes)).toBe('ship it')
    expect([...(disk.files.get('cat.png')?.bytes ?? [])]).toEqual([1, 2])
    expect(text(disk.files.get('.Inbox.md')?.bytes)).toBe('- [ ] milk\n')
    expect(disk.files.has('.obsidian/app.json')).toBe(false)
    expect(disk.dirs.has('Empty')).toBe(true)
    expect(carried('.obsidian/app.json')).toBe(false)
    expect(carried('Lists/~$Plan.docx')).toBe(false)
  })
  test('what a terminal writes there comes into the store, and what the app writes goes out, once', async () => {
    const bytes = new MemoryBytes()
    const folder = await store(bytes)
    await folder.write('Plan.md', 'one')
    const { mirror, disk } = await started(folder)
    const key = (await folder.at('Plan.md'))?.key
    disk.put('Plan.md', 'two')
    await idle(mirror)
    expect(await folder.readText('Plan.md')).toBe('two')
    expect((await folder.at('Plan.md'))?.key).toBe(key)
    const out = disk.writes
    const into = bytes.writes
    await folder.write('Plan.md', 'three')
    await idle(mirror)
    expect(text(disk.files.get('Plan.md')?.bytes)).toBe('three')
    expect(disk.writes).toBe(out + 1)
    expect(bytes.writes).toBe(into + 1)
  })
  test('a file made, renamed and removed there is made, moved under its key and removed in the store', async () => {
    const folder = await store()
    const { mirror, disk } = await started(folder)
    disk.put('Draft.md', 'words')
    await idle(mirror)
    expect(await folder.readText('Draft.md')).toBe('words')
    const key = (await folder.at('Draft.md'))?.key
    disk.move('Draft.md', 'Done/Final.md')
    await idle(mirror)
    expect(await folder.at('Draft.md')).toBeNull()
    expect((await folder.at('Done/Final.md'))?.key).toBe(key)
    disk.drop('Done/Final.md')
    await idle(mirror)
    expect(await folder.at('Done/Final.md')).toBeNull()
  })
  test('a file the app renames or removes is renamed or removed there', async () => {
    const folder = await store()
    await folder.write('Old.md', 'kept')
    await folder.write('Gone.md', 'bye')
    const { mirror, disk } = await started(folder)
    await folder.move('Old.md', 'New.md')
    await folder.remove('Gone.md')
    await idle(mirror)
    expect([...disk.files.keys()]).toEqual(['New.md'])
    expect(text(disk.files.get('New.md')?.bytes)).toBe('kept')
  })
  test('what changed on either side while nothing watched is carried over at the next start', async () => {
    const folder = await store()
    await folder.write('Mine.md', 'one')
    await folder.write('Theirs.md', 'one')
    await folder.write('Removed.md', 'one')
    const first = await started(folder)
    await first.mirror.stop()
    const disk = first.disk
    disk.put('Mine.md', 'edited in a terminal', false)
    disk.put('Made.md', 'new in a terminal', false)
    await folder.write('Theirs.md', 'edited in the app')
    await folder.remove('Removed.md')
    await started(folder, disk)
    expect(await words(folder, 'Mine.md')).toBe('edited in a terminal')
    expect(await words(folder, 'Made.md')).toBe('new in a terminal')
    expect(text(disk.files.get('Theirs.md')?.bytes)).toBe('edited in the app')
    expect(disk.files.has('Removed.md')).toBe(false)
    expect(await folder.at('Removed.md')).toBeNull()
  })
  test('a file deleted there while nothing watched is deleted in the store, unless the app changed it since', async () => {
    const folder = await store()
    await folder.write('Quiet.md', 'one')
    await folder.write('Busy.md', 'one')
    const first = await started(folder)
    await first.mirror.stop()
    first.disk.drop('Quiet.md', false)
    first.disk.drop('Busy.md', false)
    await folder.write('Busy.md', 'two')
    await started(folder, first.disk)
    expect(await folder.at('Quiet.md')).toBeNull()
    expect(await folder.readText('Busy.md')).toBe('two')
    expect(text(first.disk.files.get('Busy.md')?.bytes)).toBe('two')
  })
  test('a folder there that cannot be read is not taken as deleted, at the start or when it is heard', async () => {
    const folder = await store()
    await folder.write('Deep/Plan.md', 'ship it')
    await folder.write('Deep/Inner/Eggs.md', 'eggs')
    const first = await started(folder)
    await first.mirror.stop()
    first.disk.unread.add('Deep')
    const { mirror, disk } = await started(folder, first.disk)
    expect(await folder.readText('Deep/Plan.md')).toBe('ship it')
    expect(await folder.readText('Deep/Inner/Eggs.md')).toBe('eggs')
    disk.unread.clear()
    disk.shut('Deep/Inner')
    await idle(mirror)
    expect(await folder.readText('Deep/Inner/Eggs.md')).toBe('eggs')
    disk.unread.clear()
    disk.drop('Deep/Inner/Eggs.md')
    await idle(mirror)
    expect(await folder.at('Deep/Inner/Eggs.md')).toBeNull()
    expect(await folder.readText('Deep/Plan.md')).toBe('ship it')
  })
  test('a store whose index will not read at the start is carried out once it reads', async () => {
    const bytes = new MemoryBytes()
    await (await store(bytes)).write('Plan.md', 'ship it')
    bytes.locked.add(0)
    bytes.locked.add(1)
    const folder = await store(bytes)
    const { mirror, disk } = await started(folder)
    expect(disk.files.has('Plan.md')).toBe(false)
    bytes.locked.clear()
    expect((await folder.list()).map((named) => named.path)).toContain('Plan.md')
    await idle(mirror)
    expect(text(disk.files.get('Plan.md')?.bytes)).toBe('ship it')
  })
  test('a working folder that is gone, its record left behind, is filled again and deletes nothing', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'ship it')
    await folder.write('Lists/Milk.md', 'milk')
    const first = await started(folder)
    await first.mirror.stop()
    const gone = new Disk()
    gone.there = false
    gone.seen = first.disk.seen
    await started(folder, gone)
    expect(await folder.readText('Plan.md')).toBe('ship it')
    expect(await folder.readText('Lists/Milk.md')).toBe('milk')
    expect(text(gone.files.get('Plan.md')?.bytes)).toBe('ship it')
    expect(gone.there).toBe(true)
  })
  test('a working folder that will not list deletes nothing in the store, at the start or when it is read again', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'ship it')
    await folder.write('Lists/Milk.md', 'milk')
    const disk = new Watched()
    const first = await started(folder, disk)
    await first.mirror.stop()
    disk.refuses = true
    const mirror = new Mirror(folder, disk)
    await mirror.start()
    expect(await folder.readText('Plan.md')).toBe('ship it')
    expect(await folder.readText('Lists/Milk.md')).toBe('milk')
    disk.rescan()
    await mirror.settled()
    expect(await folder.readText('Plan.md')).toBe('ship it')
    expect(await folder.readText('Lists/Milk.md')).toBe('milk')
    await mirror.stop()
  })
  test('a working folder removed while watched deletes nothing in the store, whether it goes before or while its removals are read', async () => {
    for (const goes of ['before its removals are read', 'while its removals are read'] as const) {
      const folder = await store()
      await folder.write('Plan.md', 'ship it')
      await folder.write('Lists/Milk.md', 'milk')
      const disk = new Watched()
      const { mirror } = await started(folder, disk)
      disk.vanish(goes)
      await mirror.settled()
      expect(disk.there, goes).toBe(false)
      expect(await folder.readText('Plan.md'), goes).toBe('ship it')
      expect(await folder.readText('Lists/Milk.md'), goes).toBe('milk')
      await mirror.stop()
    }
  })
  test('a working folder read when it came back takes in what is there and removes nothing for what is not yet, then or later in the run', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'ship it')
    await folder.write('Lists/Milk.md', 'milk')
    await folder.write('Old.md', 'old')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    disk.drop('Lists/Milk.md', false)
    disk.drop('Old.md', false)
    disk.put('Plan.md', 'shipped', false)
    disk.rescan(true)
    await mirror.settled()
    expect(await folder.readText('Plan.md')).toBe('shipped')
    expect(await folder.readText('Lists/Milk.md')).toBe('milk')
    expect(await folder.readText('Old.md')).toBe('old')
    disk.rescan()
    await mirror.settled()
    expect(await folder.readText('Lists/Milk.md'), 'a whole read later in the run removes nothing').toBe('milk')
    await folder.write('Lists/Milk.md', 'milk, changed here')
    await mirror.settled()
    expect(disk.files.has('Lists/Milk.md'), 'nothing is written for what has not come back').toBe(false)
    const old = (await folder.at('Old.md'))?.key
    disk.put('Old.md', 'old, copied back')
    await vi.waitFor(async () => expect(await folder.readText('Old.md')).toBe('old, copied back'))
    expect((await folder.at('Old.md'))?.key).toBe(old)
    disk.drop('Old.md')
    await vi.waitFor(async () => expect(await folder.at('Old.md')).toBeNull())
  })
  test('a working folder that came back is read without removing what is not back yet when its store opens again', async () => {
    const bytes = new MemoryBytes()
    const first = await store(bytes)
    await first.write('Plan.md', 'ship it')
    await first.write('Old.md', 'old')
    const disk = new Watched()
    await (await started(first, disk)).mirror.stop()
    bytes.locked.add(0)
    const folder = await store(bytes)
    expect(folder.now.kind).toBe('unreadable')
    const mirror = new Mirror(folder, disk)
    await mirror.start()
    disk.drop('Old.md', false)
    disk.rescan(true)
    await mirror.settled()
    bytes.locked.clear()
    await folder.list()
    expect(folder.now.kind).toBe('open')
    await mirror.settled()
    expect(await folder.readText('Old.md')).toBe('old')
    await mirror.stop()
  })
  test('a store change waiting when the folder comes back writes nothing for what is not back', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'ship it')
    await folder.write('Lists/Milk.md', 'milk')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    disk.drop('Lists/Milk.md', false)
    const release = disk.hold()
    await folder.write('Plan.md', 'shipped')
    await folder.write('Lists/Milk.md', 'milk, changed here')
    disk.rescan(true)
    release()
    await mirror.settled()
    expect(disk.files.has('Lists/Milk.md'), 'nothing is written for what has not come back').toBe(false)
    expect(await folder.readText('Lists/Milk.md')).toBe('milk, changed here')
    await mirror.stop()
  })
  test('a read under way when the folder comes back again settles nothing about it', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'ship it')
    await folder.write('Old.md', 'old')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    const release = disk.holdListing()
    const lists = disk.lists
    disk.rescan(true)
    await vi.waitFor(() => expect(disk.lists).toBeGreaterThan(lists))
    disk.drop('Old.md', false)
    await folder.write('Old.md', 'old, changed here')
    disk.rescan(true)
    release()
    await mirror.settled()
    expect(disk.files.has('Old.md'), 'nothing is written for what has not come back').toBe(false)
    expect(await folder.readText('Old.md')).toBe('old, changed here')
    await mirror.stop()
  })
})
