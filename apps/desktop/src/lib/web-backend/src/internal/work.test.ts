import type { Read } from '@orden/contracts'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SpaceChange, SpaceNews } from '../../../crate/src/api'
import { settleUp, stillWriting, written } from '../../../parting/src/api'
import { InternalFolder } from './folder'
import { MemoryBytes } from './memory'
import { carried, Mirror, type WorkDisk, workFolderOf } from './work'
import { nameKey } from '@orden/sync-core'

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
  seenUnread = false
  loadSeen(): Promise<Read> {
    if (this.seenUnread) return Promise.resolve({ kind: 'unread' })
    return Promise.resolve(this.seen === null ? { kind: 'gone' } : { kind: 'text', text: this.seen })
  }
  saveSeen(words: string) {
    this.seen = words
    return Promise.resolve()
  }
}
type Going = 'before its removals are read' | 'while its removals are read'
class Watched extends Disk {
  refuses = false
  readonly unreadable = new Set<string>()
  private afterRead: { rel: string; then: () => void } | null = null
  whenRead(rel: string, then: () => void) {
    this.afterRead = { rel, then }
  }
  override read(rel: string) {
    const bytes = this.unreadable.has(rel) ? Promise.resolve(null) : super.read(rel)
    const after = this.afterRead
    if (after?.rel === rel) {
      this.afterRead = null
      after.then()
    }
    return bytes
  }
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
  private stamping: { rel: string; left: number; then: () => void } | null = null
  whenStamped(rel: string, nth: number, then: () => void) {
    this.stamping = { rel, left: nth, then }
  }
  override stamp(rel: string) {
    const due = this.stamping
    if (due?.rel === rel && (due.left -= 1) === 0) {
      this.stamping = null
      due.then()
    }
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
class Capped extends MemoryBytes {
  override write(key: string, bytes: Uint8Array) {
    return this.writes > 40 ? Promise.reject(new Error('written 40 times')) : super.write(key, bytes)
  }
  override writeText(key: string, words: string) {
    return this.writes > 40 ? Promise.reject(new Error('written 40 times')) : super.writeText(key, words)
  }
}
class Folded<T> extends Map<string, T> {
  private spelling(rel: string) {
    return [...this.keys()].find((one) => nameKey(one) === nameKey(rel)) ?? rel
  }
  override get(rel: string) {
    return super.get(this.spelling(rel))
  }
  override has(rel: string) {
    return super.has(this.spelling(rel))
  }
  override delete(rel: string) {
    return super.delete(this.spelling(rel))
  }
  override set(rel: string, value: T) {
    return super.set(this.spelling(rel), value)
  }
}
class FoldingDisk extends Watched {
  override readonly files = new Folded<{ bytes: Uint8Array; mtime: number }>()
}
async function store(bytes = new MemoryBytes(), foldsCase = false, asked: () => void = () => undefined) {
  let keys = 0
  let clock = 1000
  let turns: Promise<unknown> = Promise.resolve()
  const folder = await InternalFolder.open('/spaces/.orden/Notes', bytes, {
    now: () => (clock += 1),
    key: () => `k${String((keys += 1))}`,
    foldsCase,
    exclusive(_name, then) {
      asked()
      const run = () => then({ write: (work) => work() })
      const turn = turns.then(run, run)
      turns = turn.catch(() => undefined)
      return turn
    },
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
  test('what it has seen is written when the app goes, not lost inside the wait', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'one')
    const disk = new Disk()
    disk.saveSeen = (words) =>
      Promise.resolve().then(() => {
        disk.seen = words
      })
    const { mirror } = await started(folder, disk)
    expect(disk.seen).toBeNull()
    settleUp()
    expect([stillWriting(), disk.seen]).toEqual([true, null])
    await written()
    expect(stillWriting()).toBe(false)
    expect(Object.keys(JSON.parse(disk.seen ?? '{}') as object)).toEqual(['Plan.md'])
    await mirror.stop()
  })
  test.each([
    ['will not read', (disk: Disk) => (disk.seenUnread = true)],
    ['is not JSON', (disk: Disk) => (disk.seen = 'not json')],
  ])(
    'a kept record that %s is merged without: nothing is deleted on either side, and it is written anew (lxorb/orden-issues#2240)',
    async (_, spoil) => {
      const folder = await store()
      await folder.write('Gone.md', 'one')
      await folder.write('Changed.md', 'one')
      const first = await started(folder)
      await first.mirror.stop()
      const disk = first.disk
      disk.files.delete('Gone.md')
      disk.put('Changed.md', 'edited in a terminal', false)
      spoil(disk)
      const again = await started(folder, disk)
      await again.mirror.stop()
      disk.seenUnread = false
      expect(await folder.at('Gone.md')).not.toBeNull()
      expect(disk.files.has('Gone.md')).toBe(true)
      const merged = [...disk.files.keys()].sort()
      expect(merged).toHaveLength(3)
      expect(Object.keys(JSON.parse(disk.seen ?? '{}') as object).sort()).toEqual(merged)
      const third = await started(folder, disk)
      await third.mirror.stop()
      expect([...disk.files.keys()].sort()).toEqual(merged)
    },
  )
  test('a file deleted there while nothing watched is deleted in the store, unless the app changed it since or all of them went', async () => {
    const folder = await store()
    await folder.write('Kept.md', 'kept')
    await folder.write('Quiet.md', 'one')
    await folder.write('Busy.md', 'one')
    const first = await started(folder)
    await first.mirror.stop()
    first.disk.drop('Quiet.md', false)
    first.disk.drop('Busy.md', false)
    await folder.write('Busy.md', 'two')
    const second = await started(folder, first.disk)
    expect(await folder.at('Quiet.md')).toBeNull()
    expect(await folder.readText('Busy.md')).toBe('two')
    expect(text(first.disk.files.get('Busy.md')?.bytes)).toBe('two')
    await second.mirror.stop()
    first.disk.drop('Kept.md', false)
    first.disk.drop('Busy.md', false)
    await started(folder, first.disk)
    expect(await folder.readText('Kept.md')).toBe('kept')
    expect([...first.disk.files.keys()].sort()).toEqual(['Busy.md', 'Kept.md'])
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
  test('an older copy put over a file while nothing watched does not replace the newer version the store has', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const first = await started(folder)
    await first.mirror.stop()
    await folder.write('Plan.md', 'newer, from another device')
    first.disk.put('Plan.md', 'an old backup copied back', false)
    await started(folder, first.disk)
    expect(await folder.readText('Plan.md')).toBe('newer, from another device')
    expect(await folder.readText('Plan copy.md')).toBe('an old backup copied back')
  })
  test('an older copy put over a file while the store changes too does not replace the newer version', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    const release = disk.hold()
    await folder.write('Plan.md', 'newer, from another device')
    disk.put('Plan.md', 'an old backup copied back')
    release()
    await mirror.settled()
    expect(await folder.readText('Plan.md')).toBe('newer, from another device')
    await mirror.stop()
  })
  test('with no record of either side, a file that differs is kept both ways, the store version in place', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'the store words')
    const disk = new Disk()
    disk.put('Plan.md', 'the working folder words', false)
    await started(folder, disk)
    expect(await folder.readText('Plan.md')).toBe('the store words')
    expect(await folder.readText('Plan copy.md')).toBe('the working folder words')
    expect(text(disk.files.get('Plan.md')?.bytes)).toBe('the store words')
    expect(text(disk.files.get('Plan copy.md')?.bytes)).toBe('the working folder words')
  })
  test('a picture changed on both sides is kept both ways', async () => {
    const folder = await store()
    await folder.write('cat.png', new Uint8Array([1]))
    const first = await started(folder)
    await first.mirror.stop()
    await folder.write('cat.png', new Uint8Array([2]))
    first.disk.files.set('cat.png', { bytes: new Uint8Array([3]), mtime: 9_000 })
    await started(folder, first.disk)
    expect(await folder.read('cat.png')).toEqual(new Uint8Array([2]))
    expect(await folder.read('cat copy.png')).toEqual(new Uint8Array([3]))
  })
  test('the same words copied back over a file are no change, and the store version goes out', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const first = await started(folder)
    await first.mirror.stop()
    await folder.write('Plan.md', 'newer, from another device')
    first.disk.put('Plan.md', 'first', false)
    await started(folder, first.disk)
    expect(await folder.readText('Plan.md')).toBe('newer, from another device')
    expect(text(first.disk.files.get('Plan.md')?.bytes)).toBe('newer, from another device')
    expect(await folder.at('Plan copy.md')).toBeNull()
  })
  test('a file only touched while the store changes is no change, and the store version goes out', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    const release = disk.hold()
    await folder.write('Plan.md', 'newer, from another device')
    disk.put('Plan.md', 'first')
    release()
    await mirror.settled()
    expect(await folder.readText('Plan.md')).toBe('newer, from another device')
    expect(await folder.at('Plan copy.md')).toBeNull()
    await mirror.stop()
  })
  test('a copy kept beside before a stop is taken as the copy, not made again', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const first = await started(folder)
    await first.mirror.stop()
    await folder.write('Plan.md', 'newer, from another device')
    await folder.write('Plan copy.md', 'an old backup copied back')
    first.disk.put('Plan.md', 'an old backup copied back', false)
    await started(folder, first.disk)
    expect(await folder.readText('Plan.md')).toBe('newer, from another device')
    expect(await folder.readText('Plan copy.md')).toBe('an old backup copied back')
    expect(await folder.at('Plan copy 2.md')).toBeNull()
    expect(text(first.disk.files.get('Plan copy.md')?.bytes)).toBe('an old backup copied back')
  })
  test('a copy beside that holds other words is left alone, and the next free name takes the kept one', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const first = await started(folder)
    await first.mirror.stop()
    await folder.write('Plan.md', 'newer, from another device')
    first.disk.put('Plan.md', 'an old backup copied back', false)
    first.disk.put('Plan copy.md', 'a copy the person made', false)
    await started(folder, first.disk)
    expect(await folder.readText('Plan copy.md')).toBe('a copy the person made')
    expect(await folder.readText('Plan copy 2.md')).toBe('an old backup copied back')
    expect(await folder.readText('Plan.md')).toBe('newer, from another device')
  })
  test('a file in the working folder at the copy name, not yet in the store, is not written over', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    disk.put('Plan copy.md', 'a copy the person made', false)
    const release = disk.hold()
    await folder.write('Plan.md', 'newer, from another device')
    disk.put('Plan.md', 'an old backup copied back')
    release()
    await mirror.settled()
    expect(text(disk.files.get('Plan copy.md')?.bytes)).toBe('a copy the person made')
    expect(await folder.readText('Plan copy 2.md')).toBe('an old backup copied back')
    await mirror.stop()
  })
  test('a record from before the hash still tells an unchanged side by its stamp', async () => {
    const folder = await store()
    await folder.write('One.md', 'one')
    await folder.write('Two.md', 'two')
    const first = await started(folder)
    await first.mirror.stop()
    const old = JSON.parse(first.disk.seen ?? '{}') as Record<string, Record<string, unknown>>
    for (const one of Object.values(old)) Reflect.deleteProperty(one, 'hash')
    first.disk.seen = JSON.stringify(old)
    first.disk.put('One.md', 'one, edited in a terminal', false)
    await folder.write('Two.md', 'two, edited in the app')
    first.disk.put('Two.md', 'two, edited in a terminal', false)
    await started(folder, first.disk)
    expect(await folder.readText('One.md')).toBe('one, edited in a terminal')
    expect(await folder.at('One copy.md')).toBeNull()
    expect(await folder.readText('Two.md')).toBe('two, edited in the app')
    expect(await folder.readText('Two copy.md')).toBe('two, edited in a terminal')
  })
  test('a file that cannot be read is left as it is on both sides', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    await (await started(folder, disk)).mirror.stop()
    await folder.write('Plan.md', 'newer, from another device')
    disk.put('Plan.md', 'a large file being synced', false)
    disk.unreadable.add('Plan.md')
    await started(folder, disk)
    expect(await folder.readText('Plan.md')).toBe('newer, from another device')
    expect(text(disk.files.get('Plan.md')?.bytes)).toBe('a large file being synced')
    expect(await folder.at('Plan copy.md')).toBeNull()
  })
  test('words saved while both versions are being kept are kept too', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    const release = disk.hold()
    await folder.write('Plan.md', 'newer, from another device')
    disk.put('Plan.md', 'an old backup copied back')
    disk.whenRead('Plan.md', () => disk.put('Plan.md', 'the latest words, saved meanwhile'))
    release()
    await vi.waitFor(async () =>
      expect(await folder.readText('Plan copy 2.md')).toBe('the latest words, saved meanwhile'),
    )
    await mirror.settled()
    expect(await folder.readText('Plan.md')).toBe('newer, from another device')
    expect(await folder.readText('Plan copy.md')).toBe('an old backup copied back')
    await mirror.stop()
  })
  test('words saved while the store version goes out are not written over', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    disk.whenRead('Plan.md', () => disk.put('Plan.md', 'the latest words, saved meanwhile'))
    await folder.write('Plan.md', 'newer, from another device')
    await vi.waitFor(async () =>
      expect(await folder.readText('Plan copy.md')).toBe('the latest words, saved meanwhile'),
    )
    await mirror.settled()
    expect(await folder.readText('Plan.md')).toBe('newer, from another device')
    await mirror.stop()
  })
  test('words saved while a file goes into the store are not taken as already carried', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    disk.whenStamped('Plan.md', 2, () => disk.put('Plan.md', 'the latest words, saved meanwhile'))
    disk.put('Plan.md', 'edited in a terminal')
    await vi.waitFor(async () => expect(await folder.readText('Plan.md')).toBe('the latest words, saved meanwhile'))
    await mirror.settled()
    expect(await folder.at('Plan copy.md')).toBeNull()
    await mirror.stop()
  })
  test('a store version written while a file goes into the store still goes out', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    let once = true
    const stop = folder.heard(() => {
      if (!once) return
      once = false
      void folder.write('Plan.md', 'newer, written in the app meanwhile')
    })
    disk.put('Plan.md', 'edited in a terminal')
    await vi.waitFor(async () => expect(await folder.readText('Plan.md')).toBe('newer, written in the app meanwhile'))
    await mirror.settled()
    stop()
    expect(text(disk.files.get('Plan.md')?.bytes)).not.toBe('edited in a terminal')
    await mirror.stop()
  })
  test('words written in the app while a file goes into the store are kept, and the file beside them', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    disk.whenStamped('Plan.md', 2, () => void folder.write('Plan.md', 'newer, written in the app meanwhile'))
    disk.put('Plan.md', 'edited in a terminal')
    await vi.waitFor(async () => expect(await folder.readText('Plan copy.md')).toBe('edited in a terminal'))
    await mirror.settled()
    expect(await folder.readText('Plan.md')).toBe('newer, written in the app meanwhile')
    expect(text(disk.files.get('Plan.md')?.bytes)).toBe('newer, written in the app meanwhile')
    await mirror.stop()
  })
  test('words written in the app while a removal in the working folder is carried are not removed', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    disk.whenStamped('Plan.md', 2, () => void folder.write('Plan.md', 'newer, written in the app meanwhile'))
    disk.drop('Plan.md')
    await vi.waitFor(() => expect(text(disk.files.get('Plan.md')?.bytes)).toBe('newer, written in the app meanwhile'))
    await mirror.settled()
    expect(await folder.readText('Plan.md')).toBe('newer, written in the app meanwhile')
    await mirror.stop()
  })
  test('a file renamed on either side keeps what it was, so a touch after it is no change', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    await folder.write('Idea.md', 'idea')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    await folder.move('Plan.md', 'Roadmap.md')
    await mirror.settled()
    disk.move('Idea.md', 'Thought.md')
    await vi.waitFor(async () => expect(await folder.readText('Thought.md')).toBe('idea'))
    await mirror.stop()
    await folder.write('Roadmap.md', 'roadmap, edited in the app')
    disk.put('Roadmap.md', 'first', false)
    await folder.write('Thought.md', 'thought, edited in the app')
    disk.put('Thought.md', 'idea', false)
    await started(folder, disk)
    expect(await folder.at('Roadmap copy.md')).toBeNull()
    expect(await folder.at('Thought copy.md')).toBeNull()
    expect(text(disk.files.get('Roadmap.md')?.bytes)).toBe('roadmap, edited in the app')
    expect(text(disk.files.get('Thought.md')?.bytes)).toBe('thought, edited in the app')
  })
  test('a file renamed and changed in one go on either side carries the change', async () => {
    const folder = await store()
    await folder.write('Plan.md', 'first')
    await folder.write('Idea.md', 'idea')
    const disk = new Watched()
    const { mirror } = await started(folder, disk)
    disk.put('Idea.md', 'idea, edited as it was renamed', false)
    disk.move('Idea.md', 'Thought.md')
    await vi.waitFor(async () => expect(await folder.readText('Thought.md')).toBe('idea, edited as it was renamed'))
    const release = disk.hold()
    await folder.move('Plan.md', 'Roadmap.md')
    await folder.write('Roadmap.md', 'roadmap, edited as it was renamed')
    release()
    await vi.waitFor(() => expect(text(disk.files.get('Roadmap.md')?.bytes)).toBe('roadmap, edited as it was renamed'))
    await mirror.settled()
    expect(await folder.at('Idea.md')).toBeNull()
    expect(disk.files.has('Plan.md')).toBe(false)
    expect(await folder.at('Thought copy.md')).toBeNull()
    expect(await folder.at('Roadmap copy.md')).toBeNull()
    await mirror.stop()
  })
  test('the inbox changed on both sides keeps the working folder version as a note anyone can see', async () => {
    const folder = await store()
    await folder.write('.Inbox.md', '- [ ] milk\n')
    const first = await started(folder)
    await first.mirror.stop()
    await folder.write('.Inbox.md', '- [ ] milk\n- [ ] eggs\n')
    first.disk.put('.Inbox.md', '- [ ] milk\n- [ ] bread\n', false)
    await started(folder, first.disk)
    expect(await folder.readText('.Inbox.md')).toBe('- [ ] milk\n- [ ] eggs\n')
    expect(await folder.readText('Inbox copy.md')).toBe('- [ ] milk\n- [ ] bread\n')
    expect(text(first.disk.files.get('Inbox copy.md')?.bytes)).toBe('- [ ] milk\n- [ ] bread\n')
  })
})
describe('a file left, touched, put back, changed or removed on either side while nothing watched', () => {
  const acts = ['left', 'touched', 'put back', 'changed', 'removed'] as const
  type Act = (typeof acts)[number]
  const changes = (act: Act) => act === 'changed' || act === 'removed'
  test('loses no version, keeps a copy only when both sides changed, and brings back nothing removed', async () => {
    for (const inStore of acts) {
      for (const inFolder of acts) {
        const said = `the store ${inStore}, the folder ${inFolder}`
        const folder = await store()
        await folder.write('Plan.md', 'first')
        const first = await started(folder)
        await first.mirror.stop()
        const disk = first.disk
        if (inStore === 'touched') await folder.write('Plan.md', 'first')
        if (inStore === 'put back') {
          await folder.write('Plan.md', 'between')
          await folder.write('Plan.md', 'first')
        }
        if (inStore === 'changed') await folder.write('Plan.md', 'store words')
        if (inStore === 'removed') await folder.remove('Plan.md')
        if (inFolder === 'touched') disk.put('Plan.md', 'first', false)
        if (inFolder === 'put back') {
          disk.put('Plan.md', 'between', false)
          disk.put('Plan.md', 'first', false)
        }
        if (inFolder === 'changed') disk.put('Plan.md', 'folder words', false)
        if (inFolder === 'removed') disk.drop('Plan.md', false)
        await started(folder, disk)
        const kept = await folder.readText('Plan.md')
        const out = text(disk.files.get('Plan.md')?.bytes)
        const copy = await folder.readText('Plan copy.md')
        const storeWords = inStore === 'changed' ? 'store words' : inStore === 'removed' ? null : 'first'
        const folderWords = inFolder === 'changed' ? 'folder words' : inFolder === 'removed' ? null : 'first'
        if (!changes(inStore) && !changes(inFolder)) {
          expect([kept, out, copy], said).toEqual(['first', 'first', null])
        } else if (changes(inStore) && changes(inFolder) && storeWords && folderWords) {
          expect([kept, out, copy], said).toEqual([storeWords, storeWords, folderWords])
        } else {
          const won =
            changes(inStore) && changes(inFolder)
              ? (storeWords ?? folderWords)
              : changes(inStore)
                ? storeWords
                : folderWords
          expect([kept, out, copy], said).toEqual([won, won, null])
        }
      }
    }
  })
  test('a note whose bytes are not words keeps them, on both sides, when the store is only saved again', async () => {
    const folder = await store()
    const disk = new Disk()
    const latin = new Uint8Array([0x23, 0x20, 0xe9, 0x74, 0xe9, 0x0a])
    disk.files.set('Plan.md', { bytes: latin, mtime: 9_000 })
    const first = await started(folder, disk)
    await first.mirror.stop()
    expect(await folder.read('Plan.md')).toEqual(latin)
    await folder.write('Plan.md', latin)
    await (await started(folder, disk)).mirror.stop()
    expect(disk.files.get('Plan.md')?.bytes).toEqual(latin)
    expect(await folder.read('Plan.md')).toEqual(latin)
  })
  test('a note whose bytes are not words, changed in the working folder, goes into the store with no copy', async () => {
    const folder = await store()
    const disk = new Disk()
    disk.files.set('Plan.md', { bytes: new Uint8Array([0x23, 0x20, 0xe9, 0x0a]), mtime: 9_000 })
    const first = await started(folder, disk)
    await first.mirror.stop()
    await folder.write('Plan.md', new Uint8Array([0x23, 0x20, 0xe9, 0x0a]))
    disk.files.set('Plan.md', { bytes: new Uint8Array([0x23, 0x20, 0xe9, 0xe9, 0x0a]), mtime: 9_100 })
    await (await started(folder, disk)).mirror.stop()
    expect(await folder.read('Plan.md')).toEqual(new Uint8Array([0x23, 0x20, 0xe9, 0xe9, 0x0a]))
    expect(await folder.at('Plan copy.md')).toBeNull()
  })
  test('a note that starts with a byte order mark is carried once, mark and all, with no copy', async () => {
    const folder = await store(new Capped())
    const disk = new Watched()
    const marked = new TextEncoder().encode('\uFEFF# Plan\r\nwords\r\n')
    disk.files.set('Plan.md', { bytes: marked, mtime: 9_000 })
    const { mirror } = await started(folder, disk)
    disk.rescan()
    await mirror.settled()
    expect((await folder.list()).map((one) => one.path)).toEqual(['Plan.md'])
    expect(await folder.read('Plan.md')).toEqual(marked)
    expect(await folder.readText('Plan.md')).toBe('# Plan\r\nwords\r\n')
    await mirror.stop()
  })
  test('a store that gives back other bytes than it was handed is left with no copy, start after start', async () => {
    class Changing extends Capped {
      override async read(key: string) {
        const bytes = await super.read(key)
        return bytes && new Uint8Array([...bytes, 0x21])
      }
      override async readText(key: string) {
        const text = await super.readText(key)
        return text === null ? null : `${text}!`
      }
    }
    const folder = await store(new Changing())
    await folder.write('Plan.md', 'from the app')
    const disk = new Watched()
    disk.put('Plan.md', 'from a terminal', false)
    for (let start = 0; start < 3; start += 1) await (await started(folder, disk)).mirror.stop()
    expect((await folder.list()).map((one) => one.path)).toEqual(['Plan.md'])
    expect([...disk.files.keys()]).toEqual(['Plan.md'])
    expect(text(disk.files.get('Plan.md')?.bytes)).toBe('from a terminal')
  })
  test('a copy another writer puts at the copy name first is kept, and this copy takes the next name', async () => {
    class Gated extends MemoryBytes {
      gate = Promise.resolve()
      open: () => void = () => undefined
      override async writeText(key: string, words: string) {
        await this.gate
        return super.writeText(key, words)
      }
    }
    const bytes = new Gated()
    const folder = await store(bytes, false, () => {
      bytes.open()
    })
    await folder.write('Plan.md', 'first')
    const disk = new Watched()
    await (await started(folder, disk)).mirror.stop()
    await folder.write('Plan.md', 'newer, from the app')
    disk.put('Plan.md', 'newer, from a terminal', false)
    disk.whenStamped('Plan copy.md', 1, () => {
      bytes.gate = new Promise<void>((open) => {
        bytes.open = () => {
          bytes.open = open
        }
      })
      void folder.write('Plan copy.md', 'a copy from another device')
    })
    await (await started(folder, disk)).mirror.stop()
    expect(await folder.readText('Plan copy.md')).toBe('a copy from another device')
    expect(await folder.readText('Plan copy 2.md')).toBe('newer, from a terminal')
    expect(await folder.readText('Plan.md')).toBe('newer, from the app')
  })
  test('a disk and a store that fold names find one file under any case of its name, keeping the spelling it was made with, as keyOf folds', async () => {
    const disk = new FoldingDisk()
    disk.put('Plan.md', 'plan', false)
    disk.put('plan.md', 'plan, again', false)
    expect([...disk.files.keys()]).toEqual(['Plan.md'])
    expect(text(disk.files.get('PLAN.md')?.bytes)).toBe('plan, again')
    const folder = await store(new MemoryBytes(), true)
    await folder.write('Plan.md', 'plan')
    expect(await folder.readText('plan.md')).toBe('plan')
    expect(folder.keyOf('Café.md')).toBe(folder.keyOf('CAFE\u0301.md'))
  })
  test('a name whose case alone is changed in the working folder is renamed in the store, and what is written after it goes in', async () => {
    const folder = await store(new MemoryBytes(), true)
    await folder.write('Plan.md', 'first')
    await folder.write('Idea.md', 'idea')
    const disk = new FoldingDisk()
    const { mirror } = await started(folder, disk)
    disk.move('Plan.md', 'plan.md')
    disk.put('plan.md', 'edited after the rename')
    await vi.waitFor(async () => expect(await folder.readText('plan.md')).toBe('edited after the rename'))
    await mirror.stop()
    disk.files.delete('Idea.md')
    disk.files.set('idea.md', { bytes: new TextEncoder().encode('idea, edited while closed'), mtime: 9_000 })
    await (await started(folder, disk)).mirror.stop()
    expect((await folder.list()).map((one) => one.path).sort()).toEqual(['idea.md', 'plan.md'])
    expect(await folder.readText('idea.md')).toBe('idea, edited while closed')
    expect([...disk.files.keys()].sort()).toEqual(['idea.md', 'plan.md'])
  })
  test('a name that comes back in another Unicode form is the same note, not one removed and one new', async () => {
    const folder = await store()
    await folder.write('Café.md', 'menu')
    const first = await started(folder)
    await first.mirror.stop()
    first.disk.files.delete('Café.md')
    first.disk.files.set('Cafe\u0301.md', { bytes: new TextEncoder().encode('menu, edited'), mtime: 9_000 })
    await (await started(folder, first.disk)).mirror.stop()
    expect((await folder.list()).map((one) => one.path)).toEqual(['Cafe\u0301.md'])
    expect(await folder.readText('Café.md')).toBe('menu, edited')
    expect([...first.disk.files.keys()]).toEqual(['Cafe\u0301.md'])
  })
  test('a file the store will not read, or the working folder will not take, leaves the files after it to be carried', async () => {
    class Unread extends MemoryBytes {
      refused = ''
      override read(key: string) {
        return key === this.refused ? Promise.reject(new Error('too large to read')) : super.read(key)
      }
    }
    class Narrow extends Disk {
      override write(rel: string, bytes: Uint8Array) {
        return rel.startsWith('Long') ? Promise.reject(new Error('the name is too long')) : super.write(rel, bytes)
      }
    }
    const bytes = new Unread()
    const folder = await store(bytes)
    for (const name of ['Big.md', 'Long.md', 'Z.md']) await folder.write(name, 'first')
    const disk = new Narrow()
    await (await started(folder, disk)).mirror.stop()
    await folder.write('Big.md', 'bigger')
    await folder.write('Long.md', 'longer')
    await folder.write('Z.md', 'last, edited in the app')
    bytes.refused = folder.atNow('Big.md')?.key ?? ''
    await (await started(folder, disk)).mirror.stop()
    expect(text(disk.files.get('Z.md')?.bytes)).toBe('last, edited in the app')
    expect(text(disk.files.get('Big.md')?.bytes)).toBe('first')
  })
})
