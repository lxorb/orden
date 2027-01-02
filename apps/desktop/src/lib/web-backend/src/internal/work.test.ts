import { ChangedSince, type Read } from '@orden/contracts'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'
import type { SpaceChange, SpaceNews } from '../../../crate/src/api'
import { sha256 } from '../../../platform/src/api'
import { InternalFolder } from './folder'
import { insideOf, MemoryBytes, mountFolder } from './memory'
import {
  carried,
  letGoWorking,
  Mirror,
  onlyWorkingFolder,
  ownWork,
  type There,
  type WorkDisk,
  workFolders,
  workingFolder,
  workingPath,
} from './work'
import { nameKey } from '@orden/sync-core'

const invoke = vi.hoisted(() => vi.fn((_command: string): Promise<unknown> => Promise.resolve(null)))
vi.mock('../../../crate/src/native', () => ({ invoke }))
const ROOT = '/spaces/.orden/.work/Notes'
const encode = (words: string) => new TextEncoder().encode(words)
const text = (bytes: Uint8Array | null | undefined) => (bytes ? new TextDecoder().decode(bytes) : null)
type Op = 'list' | 'identity' | 'look' | 'read' | 'write' | 'remove' | 'rename' | 'save'
class Disk implements WorkDisk {
  readonly root = ROOT
  readonly dirs = new Set<string>()
  readonly unread = new Set<string>()
  readonly inUse = new Set<string>()
  seen: string | null = null
  since: string | null = null
  seenUnread = false
  sinceUnread = false
  there = true
  id = crypto.randomUUID()
  writes = 0
  before: ((op: Op, rel: string) => unknown) | null = null
  private clock = 5000
  private heard: ((news: SpaceNews) => void) | null = null
  readonly files = new Map<string, { bytes: Uint8Array; mtime: number; mark?: string }>()
  constructor(private readonly folds = false) {}
  private at(rel: string) {
    if (!this.folds) return rel
    const names = [...this.dirs, ...this.files.keys()]
    return rel.split('/').reduce((above, part) => {
      const path = above ? `${above}/${part}` : part
      const real = names.find((one) => nameKey(`${one}/`).startsWith(nameKey(`${path}/`)))
      return real?.slice(0, path.length) ?? path
    }, '')
  }
  private tell(...changes: SpaceChange[]) {
    const heard = this.heard
    if (heard) queueMicrotask(() => heard({ root: ROOT, changes, scan: false, gone: false }))
  }
  rescan() {
    this.heard?.({ root: ROOT, changes: [], scan: true, gone: false })
  }
  private listed(rel: string) {
    const file = this.files.get(rel)
    const [size, mtime] = [file?.bytes.byteLength ?? 0, file?.mtime ?? 0]
    return { path: `${ROOT}/${rel}`, dir: !file, size, mtime, ...(file?.mark ? { mark: file.mark } : {}), id: null }
  }
  inside(): Record<string, string | null> {
    const dirs = [...this.dirs].map((rel) => [rel, null] as const)
    return Object.fromEntries([...dirs, ...[...this.files].map(([rel, { bytes }]) => [rel, text(bytes)] as const)])
  }
  put(path: string, words: string, told = true) {
    const rel = this.at(path)
    const kind = this.files.has(rel) ? 'modified' : 'created'
    this.files.set(rel, { bytes: encode(words), mtime: (this.clock += 7) })
    if (told) this.tell({ kind, ...this.listed(rel) })
  }
  drop(rel: string, told = true) {
    this.files.delete(this.at(rel))
    if (told) this.tell({ kind: 'removed', path: `${ROOT}/${rel}`, dir: false, id: null })
  }
  shut(rel: string) {
    this.unread.add(rel)
    this.tell({ kind: 'modified', ...this.listed(rel) })
  }
  move(from: string, to: string) {
    this.moved(from, to)
    this.tell({ kind: 'renamed', from: `${ROOT}/${from}`, ...this.listed(to) })
  }
  vanish() {
    const changes = [...this.files.keys()].map((rel) => ({ path: `${ROOT}/${rel}`, dir: false, id: null }))
    this.files.clear()
    this.dirs.clear()
    this.tell(...changes.map((one) => ({ kind: 'removed' as const, ...one })))
  }
  hold(): () => void {
    let release: () => void = () => undefined
    const held = new Promise<void>((done) => (release = done))
    this.before = (op) => (op === 'look' || op === 'read' ? held : undefined)
    return () => {
      this.before = null
      release()
    }
  }
  private hidden(rel: string) {
    return [...this.unread].some((one) => rel.startsWith(`${one}/`))
  }
  async list() {
    await this.before?.('list', '')
    const shown = [...this.dirs, ...this.files.keys()].filter((rel) => !this.hidden(rel))
    return shown.map((rel) => ({ ...this.listed(rel), ...(this.unread.has(rel) ? { unlisted: true as const } : {}) }))
  }
  silent = false
  unshownIn(folder: string) {
    if (this.silent) return Promise.resolve(null)
    const inIt = [...this.files].filter(([rel]) => rel.slice(0, Math.max(rel.lastIndexOf('/'), 0)) === folder)
    const named = inIt.map(([rel, { bytes, mtime }]) => ({
      rel,
      name: rel.slice(rel.lastIndexOf('/') + 1),
      bytes,
      mtime,
    }))
    const hidden = named.filter(({ name }) => name.startsWith('.'))
    return Promise.resolve(
      hidden.map(({ name, bytes, mtime }) => ({ name, size: bytes.byteLength, mtime, hidden: true })),
    )
  }
  async read(rel: string) {
    await this.before?.('read', rel)
    return this.files.get(this.at(rel))?.bytes ?? null
  }
  private async holding(path: string, over: string | null) {
    const rel = this.at(path)
    const file = this.files.get(rel)
    const hash = file ? await sha256(file.bytes) : null
    if (hash !== over || this.files.get(rel) !== file) throw new ChangedSince(rel)
  }
  async write(path: string, bytes: Uint8Array, over: string | null) {
    await this.before?.('write', path)
    const rel = this.at(path)
    await this.holding(rel, over)
    this.writes += 1
    this.files.set(rel, { bytes, mtime: (this.clock += 7) })
    this.tell({ kind: over === null ? 'created' : 'modified', ...this.listed(rel) })
  }
  async look(path: string): Promise<There> {
    await this.before?.('look', path)
    const rel = this.at(path)
    const file = this.files.get(rel)
    if (this.hidden(rel)) return 'unread'
    if (file) return { size: file.bytes.byteLength, mtime: file.mtime, mark: file.mark }
    return this.dirs.has(rel) ? 'dir' : null
  }
  async identity() {
    await this.before?.('identity', '')
    return this.there ? this.id : null
  }
  mkdir(rel: string) {
    if (rel) this.dirs.add(this.at(rel))
    else this.there = true
    return Promise.resolve()
  }
  async remove(rel: string, over: string | null) {
    await this.before?.('remove', rel)
    if (this.inUse.has(nameKey(rel))) throw new Error('in use')
    await this.holding(rel, over)
    this.drop(rel)
  }
  rmdir(path: string) {
    const rel = this.at(path)
    const filled = [...this.dirs, ...this.files.keys()].some((one) => one.startsWith(`${rel}/`))
    if (filled || this.inUse.has(nameKey(rel))) return Promise.reject(new ChangedSince(rel))
    this.dirs.delete(rel)
    return Promise.resolve()
  }
  async rename(from: string, to: string) {
    await this.before?.('rename', from)
    this.moved(from, to)
  }
  private moved(was: string, now: string) {
    const from = this.at(was)
    const own = now.lastIndexOf('/') + 1
    const to = (own ? `${this.at(now.slice(0, own - 1))}/` : '') + now.slice(own)
    const under = (rel: string) => rel === from || rel.startsWith(`${from}/`)
    for (const [rel, file] of [...this.files]) {
      if (!under(rel) || !this.files.delete(rel)) continue
      this.files.set(`${to}${rel.slice(from.length)}`, file)
    }
    for (const rel of [...this.dirs])
      if (under(rel) && this.dirs.delete(rel)) this.dirs.add(`${to}${rel.slice(from.length)}`)
  }
  watch(heard: (news: SpaceNews) => void) {
    this.heard = heard
    return Promise.resolve(() => {
      this.heard = null
    })
  }
  loadSeen(): Promise<Read> {
    if (this.seenUnread) return Promise.resolve({ kind: 'unread' })
    return Promise.resolve(this.seen === null ? { kind: 'gone' } : { kind: 'text', text: this.seen })
  }
  async saveSeen(words: string) {
    await this.before?.('save', '')
    this.seen = words
  }
  loadSince(): Promise<Read> {
    if (this.sinceUnread) return Promise.resolve({ kind: 'unread' })
    return Promise.resolve(this.since === null ? { kind: 'gone' } : { kind: 'text', text: this.since })
  }
  async saveSince(words: string) {
    await this.before?.('save', '')
    this.since = words
  }
}
const open: InternalFolder[] = []
afterEach(() => {
  for (const one of open.splice(0)) one.close()
})
async function store(bytes = new MemoryBytes(), foldsCase = false) {
  let keys = 0
  let clock = 1000
  const folder = await InternalFolder.open('/spaces/.orden/Notes', bytes, {
    now: () => (clock += 1),
    key: () => `k${String((keys += 1))}`,
    foldsCase,
    formerGoes: () => Promise.resolve(true),
  })
  open.push(folder)
  return folder
}
async function idle(mirror: Mirror) {
  await mirror.settled()
  await settle()
  await mirror.settled()
}
async function started(folder: InternalFolder, disk = new Disk()) {
  const mirror = new Mirror(folder, disk)
  await mirror.start()
  await idle(mirror)
  return { mirror, disk }
}
async function seeded(files: Record<string, string>, disk = new Disk(), folder?: InternalFolder) {
  const into = folder ?? (await store())
  for (const [rel, words] of Object.entries(files)) await into.write(rel, words)
  return { folder: into, ...(await started(into, disk)) }
}
type World = Awaited<ReturnType<typeof seeded>>
async function whileClosed(files: Record<string, string>, change: (world: World) => unknown, disk?: Disk) {
  const world = await seeded(files, disk)
  await world.mirror.stop()
  await change(world)
  await (await started(world.folder, world.disk)).mirror.stop()
  return world
}
async function alike({ folder, disk }: Pick<World, 'folder' | 'disk'>, want: Record<string, string | null>, said = '') {
  expect(await insideOf(folder), `the store ${said}`).toEqual(want)
  expect(disk.inside(), `the folder ${said}`).toEqual(want)
}
function failOnce(disk: Disk, what: Op) {
  disk.before = (op) => {
    if (op !== what) return undefined
    disk.before = null
    return Promise.reject(new Error('sharing violation'))
  }
}
const recorded = (disk: Disk) => JSON.parse(disk.seen ?? '{}') as Record<string, Record<string, unknown>>
const paths = (disk: Disk) =>
  Object.keys(recorded(disk))
    .filter((rel) => rel !== '.root')
    .sort()
function nameless(disk: Disk) {
  const old = recorded(disk)
  Reflect.deleteProperty(old, '.root')
  disk.seen = JSON.stringify(old)
}
describe("a kept space's working folder", () => {
  test('sits beside the kept folder, under the name of the space and an end only it has', async () => {
    const folder = await store()
    const end = String(await folder.identity()).slice(0, 8)
    expect(await ownWork(folder, '/spaces/.orden/Notes')).toBe(`/spaces/.orden/.work/Notes-${end}`)
    expect(await ownWork(folder, 'C:\\Orden\\.orden\\Notes')).toBe(`C:\\Orden\\.orden\\.work\\Notes-${end}`)
    expect(await workFolders('/elsewhere/Notes')).toEqual(['/elsewhere/Notes'])
  })
  test('is let go of only once its last write has ended, though another window kept it first (lxorb/orden-issues#2176)', async () => {
    const folder = await store()
    const unmount = mountFolder('/spaces/.orden/Notes/Notes', '/web', folder)
    let leave = (): void => undefined
    const other = new Promise<void>((done) => (leave = done))
    const kept = navigator.locks.request(`orden:working:${folder.name}`, () => other)
    await workingPath('/spaces/.orden/Notes/Notes')
    expect(invoke).not.toHaveBeenCalledWith('create_folder', expect.anything())
    let ended = false
    let end = (): void => undefined
    invoke.mockImplementation((command) =>
      command === 'create_folder' ? new Promise<null>((done) => (end = () => done(null))) : Promise.resolve(null),
    )
    leave()
    await kept
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('create_folder', expect.anything()))
    const going = letGoWorking(folder.name).then(() => (ended = true))
    await folder.identity()
    expect(ended).toBe(false)
    end()
    await going
    unmount()
  })
  test('is given for a folder of the space that is there, and for no other when only that one will do', async () => {
    const folder = await store()
    await folder.write('Plans/Plan.md', 'ship it')
    invoke.mockResolvedValue(null)
    const root = '/spaces/.orden/Plain/Plain'
    const unmount = mountFolder(root, '/web', folder)
    const own = await onlyWorkingFolder(root)
    expect(await onlyWorkingFolder(`${root}/Plans`)).toBe(`${own}/Plans`)
    for (const path of [`${root}/Gone`, `${root}/Plans/Plan.md`]) {
      expect(await workingFolder(path)).toBe(own)
      await expect(onlyWorkingFolder(path)).rejects.toThrow('is not a folder here')
    }
    await letGoWorking(folder.name)
    unmount()
    await expect(onlyWorkingFolder(root)).rejects.toThrow('is not a folder here')
  })
  test("holds the space's files and its inbox, and nothing else of Orden's", async () => {
    const folder = await store()
    await folder.mkdir('Empty')
    const held = { 'Lists/Plan.md': 'ship it', 'cat.png': '\u0001\u0002', '.Inbox.md': '- [ ] milk\n' }
    const { disk } = await seeded({ ...held, '.obsidian/app.json': '{}' }, new Disk(), folder)
    expect(disk.inside()).toEqual({ ...held, Lists: null, Empty: null })
    expect(carried('.obsidian/app.json')).toBe(false)
    expect(carried('Lists/~$Plan.docx')).toBe(false)
  })
  test('what a terminal writes there comes into the store, and what the app writes goes out, once', async () => {
    const bytes = new MemoryBytes()
    const { folder, mirror, disk } = await seeded({ 'Plan.md': 'one' }, new Disk(), await store(bytes))
    disk.put('Plan.md', 'two')
    await idle(mirror)
    expect(await folder.readText('Plan.md')).toBe('two')
    const [out, into] = [disk.writes, bytes.writes]
    await folder.write('Plan.md', 'three')
    await idle(mirror)
    expect(disk.inside()).toEqual({ 'Plan.md': 'three' })
    expect([disk.writes, bytes.writes]).toEqual([out + 1, into + 1])
  })
  test('a file made, renamed and removed there is made, moved under its key and removed in the store', async () => {
    const { folder, mirror, disk } = await seeded({})
    disk.put('Draft.md', 'words')
    await idle(mirror)
    const key = (await folder.at('Draft.md'))?.key
    expect(await insideOf(folder)).toEqual({ 'Draft.md': 'words' })
    disk.move('Draft.md', 'Done/Final.md')
    await idle(mirror)
    expect(await insideOf(folder)).toEqual({ Done: null, 'Done/Final.md': 'words' })
    expect((await folder.at('Done/Final.md'))?.key).toBe(key)
    disk.drop('Done/Final.md')
    await idle(mirror)
    expect(await folder.at('Done/Final.md')).toBeNull()
  })
  test('a folder renamed, copied or removed in the app takes all it holds along there, though the disk will not rename it', async () => {
    const { folder, mirror, disk } = await seeded({ 'Work/Plan.md': 'plan', 'Work/Deep/Idea.md': 'idea', 'Z.md': 'z' })
    const { writes } = disk
    await folder.move('Work', 'Done')
    await idle(mirror)
    expect(disk.writes).toBe(writes)
    const moved = { Done: null, 'Done/Plan.md': 'plan', 'Done/Deep': null, 'Done/Deep/Idea.md': 'idea' }
    expect(disk.inside()).toMatchObject({ ...moved, 'Z.md': 'z' })
    expect([...disk.files.keys()].filter((rel) => rel.startsWith('Work'))).toEqual([])
    disk.rename = () => Promise.reject(new Error('in use'))
    await folder.move('Done', 'Last')
    await folder.copy('Last', 'Copy')
    await idle(mirror)
    expect(disk.inside()).toMatchObject({ 'Last/Plan.md': 'plan', 'Last/Deep/Idea.md': 'idea', 'Copy/Plan.md': 'plan' })
    const at = async (rel: string) => (await folder.at(`Last/${rel}`))?.modified ?? 0
    const held = { 'Plan.md': await at('Plan.md'), 'Deep/': 0, 'Deep/Idea.md': await at('Deep/Idea.md') }
    expect(await folder.removeFolder('Last', held)).toBe(true)
    await idle(mirror)
    expect([...disk.files.keys()].sort()).toEqual(['Copy/Deep/Idea.md', 'Copy/Plan.md', 'Z.md'])
  })
  test('a folder deleted in the app goes there with all its folders, and one that cannot go yet comes back only with a new file (lxorb/orden-issues#3249)', async () => {
    const beside = { Trips: null, 'Trips/Idea.md': 'idea' }
    const kept = { 'Trip/Days/One/Plan.md': 'plan', 'Trips/Idea.md': 'idea' }
    const blocks: Record<string, (disk: Disk) => unknown> = {
      'a hidden file': (disk) => disk.put('Trip/.venv/python', ''),
      'a file in use': (disk) => disk.inUse.add('trip/days/one/plan.md'),
      'a folder in use': (disk) => disk.inUse.add('trip/days'),
    }
    const acts: Record<string, [(world: World) => unknown, Record<string, string | null>]> = {
      'only a restart': [() => undefined, {}],
      'an empty folder made in it': [({ disk }) => disk.mkdir('Trip/New'), {}],
      'its case changed': [({ disk }) => disk.move('Trip', 'trip'), {}],
      'a new file in it': [({ disk }) => disk.put('Trip/New.md', 'new'), { Trip: null, 'Trip/New.md': 'new' }],
      'made again in the app': [({ folder }) => folder.mkdir('Trip'), { Trip: null }],
    }
    for (const [block, hold] of Object.entries(blocks)) {
      for (const [act, [change, want]] of Object.entries(acts)) {
        const said = `${block}, then ${act}`
        const world = await seeded(kept, new Disk(true), await store(new MemoryBytes(), true))
        const { folder, disk } = world
        hold(disk)
        await folder.remove('Trip')
        await idle(world.mirror)
        await world.mirror.stop()
        const again = await started(folder, disk)
        expect(await insideOf(folder), said).toEqual(beside)
        expect([...disk.dirs], said).toContain('Trip')
        await change(world)
        await idle(again.mirror)
        await again.mirror.stop()
        await (await started(folder, disk)).mirror.stop()
        expect(await insideOf(folder), said).toEqual({ ...beside, ...want })
      }
    }
    const { folder, mirror, disk } = await seeded(kept)
    await folder.remove('Trip')
    await idle(mirror)
    await alike({ folder, disk }, beside)
  })
  test('empty folders a program removes and makes again at once stay (lxorb/orden-issues#3249)', async () => {
    const folder = await store()
    await folder.mkdir('A/B/C')
    const { mirror, disk } = await started(folder)
    const remove = folder.remove.bind(folder)
    folder.remove = async (...args) => {
      folder.remove = remove
      for (const one of ['A', 'A/B', 'A/B/C']) await disk.mkdir(one)
      return remove(...args)
    }
    for (const one of ['A/B/C', 'A/B', 'A']) await disk.rmdir(one)
    disk.rescan()
    await idle(mirror)
    disk.rescan()
    await idle(mirror)
    await alike({ folder, disk }, { A: null, 'A/B': null, 'A/B/C': null })
  })
  test('a folder made again in the app goes when a program removes it after a crash (lxorb/orden-issues#3249)', async () => {
    const folder = await store()
    await folder.mkdir('Trip')
    const { mirror, disk } = await started(folder)
    await folder.remove('Trip')
    await folder.mkdir('Trip')
    await idle(mirror)
    const { seen, since } = disk
    await mirror.stop()
    Object.assign(disk, { seen, since })
    await disk.rmdir('Trip')
    await started(folder, disk)
    await alike({ folder, disk }, {})
  })
  test('nothing is written or removed there while the record of it cannot be kept', async () => {
    const { folder, mirror, disk } = await seeded({ 'Plan.md': 'one', 'Old.md': 'old' })
    disk.before = (op) => op === 'save' && Promise.reject(new Error('the disk is full'))
    await folder.write('Plan.md', 'two')
    await folder.remove('Old.md')
    await idle(mirror)
    expect(disk.inside()).toEqual({ 'Plan.md': 'one', 'Old.md': 'old' })
    disk.before = null
    await folder.write('New.md', 'new')
    await idle(mirror)
    await alike({ folder, disk }, { 'Plan.md': 'two', 'New.md': 'new' })
  })
  test('one save of the record that fails at the start leaves nothing out of the folder', async () => {
    const files = { 'a.md': 'a', 'b.md': 'b' }
    const folder = await store()
    await folder.mkdir('Empty')
    for (const [rel, words] of Object.entries(files)) await folder.write(rel, words)
    const disk = new Disk()
    failOnce(disk, 'save')
    await started(folder, disk)
    await alike({ folder, disk }, { ...files, Empty: null })
  })
  test('a file that could not be written once is written when the next note is saved', async () => {
    const { folder, mirror, disk } = await seeded({ 'a.md': 'a', 'b.md': 'b' })
    failOnce(disk, 'write')
    await folder.write('a.md', 'a2')
    await idle(mirror)
    await folder.write('b.md', 'b2')
    await idle(mirror)
    await alike({ folder, disk }, { 'a.md': 'a2', 'b.md': 'b2' })
  })
  test('a folder renamed while a file in it is still to be written gets that file, and is then a folder like any other', async () => {
    const { folder, mirror, disk } = await seeded({ 'Dir/a.md': 'a', 'Dir/b.md': 'b' })
    failOnce(disk, 'write')
    await folder.write('Dir/a.md', 'a2')
    await idle(mirror)
    await folder.move('Dir', 'New')
    await idle(mirror)
    await alike({ folder, disk }, { New: null, 'New/a.md': 'a2', 'New/b.md': 'b' })
    await folder.move('New', 'Far')
    await idle(mirror)
    disk.drop('Far/b.md')
    await idle(mirror)
    await alike({ folder, disk }, { Far: null, 'Far/a.md': 'a2' })
  })
  test('a note saved again while its words are being recorded is laid only once the newer words are recorded', async () => {
    const { folder, disk } = await seeded({ 'Plan.md': 'one' })
    let step: 'record' | 'lay' | 'laid' = 'record'
    await new Promise<void>((stopped) => {
      disk.before = async (op) => {
        if (op === 'write') step = 'laid'
        else if (op === 'save' && step === 'record') {
          step = 'lay'
          await folder.write('Plan.md', 'three')
        } else if (op === 'save' && step === 'laid') {
          stopped()
          await new Promise(() => undefined)
        }
      }
      void folder.write('Plan.md', 'two')
    })
    disk.before = null
    await folder.write('Plan.md', 'four')
    await started(folder, disk)
    await alike({ folder, disk }, { 'Plan.md': 'four' })
  })
  test('a save of a note keeps a line about that note, and the whole record only when many have changed', async () => {
    const files = Object.fromEntries(Array.from({ length: 100 }, (_, at) => [`${String(at)}.md`, 'one']))
    const { folder, mirror, disk } = await seeded(files)
    const whole = disk.seen
    for (const words of ['two', 'three', 'four']) {
      await folder.write('1.md', words)
      await idle(mirror)
    }
    expect(disk.seen).toBe(whole)
    expect(Object.keys(JSON.parse(disk.since ?? '') as object)).toEqual(['.root', '1.md'])
    for (const rel of Object.keys(files)) await folder.write(rel, 'five')
    await idle(mirror)
    expect(disk.seen).not.toBe(whole)
  })
  test('the lines kept since an older whole record say nothing about a newer one', async () => {
    const world = await seeded({ 'Plan.md': 'one' })
    const { folder, disk } = world
    await folder.write('Plan.md', 'two')
    await idle(world.mirror)
    await world.mirror.stop()
    const { since } = disk
    for (const words of ['three', 'four']) {
      await folder.write('Plan.md', words)
      await (await started(folder, disk)).mirror.stop()
      expect(disk.since).toBe(since)
    }
    await alike(world, { 'Plan.md': 'four' })
  })
  test('a store whose index will not read at the start is carried out once it reads', async () => {
    const bytes = new MemoryBytes()
    await (await store(bytes)).write('Plan.md', 'ship it')
    bytes.locked.add(0).add(1)
    const { folder, mirror, disk } = await seeded({}, new Disk(), await store(bytes))
    expect(disk.inside()).toEqual({})
    bytes.locked.clear()
    await folder.list()
    await idle(mirror)
    await alike({ folder, disk }, { 'Plan.md': 'ship it' })
  })
  test('a file that took the place of another of its size and time is brought over, with a mark or without one before (lxorb/orden-issues#3192)', async () => {
    const over = (disk: Disk, words: string, mark: string) =>
      disk.files.set('Plan.md', { mtime: 1, ...disk.files.get('Plan.md'), bytes: encode(words), mark })
    const world = await whileClosed({ 'Plan.md': 'one' }, ({ disk }) => over(disk, 'one', 'a'))
    over(world.disk, 'two', 'b')
    await (await started(world.folder, world.disk)).mirror.stop()
    await alike(world, { 'Plan.md': 'two' })
  })
  test('a file renamed on either side keeps what it was, so a touch after it is no change', async () => {
    const { folder, mirror, disk } = await seeded({ 'Plan.md': 'first', 'Idea.md': 'idea' })
    await folder.move('Plan.md', 'Roadmap.md')
    await mirror.settled()
    disk.move('Idea.md', 'Thought.md')
    await idle(mirror)
    await mirror.stop()
    await folder.write('Roadmap.md', 'roadmap, edited in the app')
    disk.put('Roadmap.md', 'first')
    await folder.write('Thought.md', 'thought, edited in the app')
    disk.put('Thought.md', 'idea')
    await started(folder, disk)
    const want = { 'Roadmap.md': 'roadmap, edited in the app', 'Thought.md': 'thought, edited in the app' }
    await alike({ folder, disk }, want)
  })
  test('a file renamed and changed in one go on either side carries the change', async () => {
    const { folder, mirror, disk } = await seeded({ 'Plan.md': 'first', 'Idea.md': 'idea' })
    disk.put('Idea.md', 'idea, edited as it was renamed', false)
    disk.move('Idea.md', 'Thought.md')
    await idle(mirror)
    const release = disk.hold()
    await folder.move('Plan.md', 'Roadmap.md')
    await folder.write('Roadmap.md', 'roadmap, edited as it was renamed')
    release()
    await idle(mirror)
    const want = {
      'Roadmap.md': 'roadmap, edited as it was renamed',
      'Thought.md': 'idea, edited as it was renamed',
    }
    await alike({ folder, disk }, want)
  })
  test('a name whose case alone is changed there is renamed in the store, and what is written after it goes in', async () => {
    const into = await store(new MemoryBytes(), true)
    const { folder, mirror, disk } = await seeded({ 'Plan.md': 'first', 'Idea.md': 'idea' }, new Disk(true), into)
    disk.move('Plan.md', 'plan.md')
    disk.put('plan.md', 'edited after the rename')
    await idle(mirror)
    await mirror.stop()
    disk.move('Idea.md', 'idea.md')
    disk.put('idea.md', 'idea, edited while closed')
    await (await started(folder, disk)).mirror.stop()
    await alike({ folder, disk }, { 'plan.md': 'edited after the rename', 'idea.md': 'idea, edited while closed' })
  })
  test('the case of a name changed there and changed back in the app is carried each time, with no start between', async () => {
    const into = await store(new MemoryBytes(), true)
    const { folder, mirror, disk } = await seeded({ 'Plan.md': 'one' }, new Disk(true), into)
    disk.move('Plan.md', 'plan.md')
    await idle(mirror)
    await alike({ folder, disk }, { 'plan.md': 'one' })
    await folder.move('plan.md', 'Plan.md')
    await idle(mirror)
    await alike({ folder, disk }, { 'Plan.md': 'one' })
  })
  test('a folder whose accents alone are written another way carries what was edited in it in the same pass', async () => {
    const [was, now] = ['Cafe\u0301', 'Caf\u00e9']
    const world = await whileClosed({ [`${was}/Plan.md`]: 'one' }, async ({ folder }) => {
      await folder.move(was, now)
      await folder.write(`${now}/Plan.md`, 'two')
    })
    await alike(world, { [now]: null, [`${now}/Plan.md`]: 'two' })
  })
})
describe('a working folder that does not show its files deletes nothing in the store', () => {
  const HELD = { 'Plan.md': 'ship it', 'Lists/Milk.md': 'milk' }
  const ALL = { ...HELD, Lists: null }
  test.each<[string, (disk: Disk) => void]>([
    ['will not list', (disk) => (disk.before = (op) => op === 'list' && Promise.reject(new Error('would not list')))],
    [
      'is gone before its removals are read',
      (disk) => {
        disk.vanish()
        disk.there = false
      },
    ],
    [
      'goes while its removals are read',
      (disk) => {
        disk.vanish()
        disk.before = (op) => op === 'look' && (disk.there = false)
      },
    ],
  ])('when it %s, watched or at a start', async (_, goes) => {
    const { folder, mirror, disk } = await seeded(HELD)
    goes(disk)
    disk.rescan()
    await idle(mirror)
    expect(await insideOf(folder)).toEqual(ALL)
    await mirror.stop()
    await (await started(folder, disk)).mirror.stop()
    expect(await insideOf(folder)).toEqual(ALL)
  })
  test('when it is gone, its record left behind, and is filled again', async () => {
    const goes = ({ disk }: World) => {
      disk.vanish()
      disk.there = false
    }
    const world = await whileClosed(HELD, goes)
    await alike(world, ALL)
    expect(world.disk.there).toBe(true)
  })
  test('when a folder in it cannot be read, at the start or when it is heard', async () => {
    const all = { Deep: null, 'Deep/Plan.md': 'ship it', 'Deep/Inner': null, 'Deep/Inner/Eggs.md': 'eggs' }
    const files = { 'Deep/Plan.md': 'ship it', 'Deep/Inner/Eggs.md': 'eggs' }
    const { folder, disk } = await whileClosed(files, (world) => world.disk.unread.add('Deep'))
    expect(await insideOf(folder)).toEqual(all)
    disk.unread.clear()
    const { mirror } = await started(folder, disk)
    disk.shut('Deep/Inner')
    await idle(mirror)
    expect(await insideOf(folder)).toEqual(all)
    disk.unread.clear()
    disk.drop('Deep/Inner/Eggs.md')
    await idle(mirror)
    expect(await folder.at('Deep/Inner/Eggs.md')).toBeNull()
    expect(await folder.readText('Deep/Plan.md')).toBe('ship it')
  })
  test('when it is another one now, writes over nothing, and is filled again', async () => {
    const { folder, mirror, disk } = await seeded({ ...HELD, 'Old.md': 'old' })
    disk.drop('Lists/Milk.md', false)
    disk.drop('Old.md', false)
    disk.put('Plan.md', 'shipped', false)
    const release = disk.hold()
    await folder.write('Old.md', 'old, changed here')
    disk.id = crypto.randomUUID()
    disk.rescan()
    release()
    await idle(mirror)
    await alike({ folder, disk }, { ...ALL, 'Plan copy.md': 'shipped', 'Old.md': 'old, changed here' })
    disk.drop('Old.md')
    await idle(mirror)
    expect(await folder.at('Old.md')).toBeNull()
  })
  test.each([
    ['the folder is another one', (disk: Disk) => (disk.id = crypto.randomUUID()), 'ship it'],
    ['the record is from before it named its folder', nameless, 'shipped'],
  ])('at a start where %s, and the next one missing is deleted', async (_, meanwhile, plan) => {
    const files = { 'Plan.md': 'ship it', 'Old.md': 'ship it', 'Later.md': 'ship it' }
    const { folder, disk } = await whileClosed(files, ({ disk }) => {
      disk.drop('Old.md')
      disk.put('Plan.md', 'shipped')
      meanwhile(disk)
    })
    expect(await insideOf(folder)).toMatchObject({ ...files, 'Plan.md': plan })
    expect(disk.inside()).toMatchObject({ 'Old.md': 'ship it' })
    disk.drop('Later.md')
    await started(folder, disk)
    expect(await folder.at('Later.md')).toBeNull()
  })
  test.each([0, 1, 2])('when its fill was cut short after %i files, and the next start ends it', async (filled) => {
    const files = { 'A.md': 'a', 'B.md': 'b', 'C.md': 'c' }
    const { folder, disk } = await whileClosed(files, ({ disk }) => {
      disk.vanish()
      disk.id = crypto.randomUUID()
      let left = filled
      disk.before = (op) => op === 'write' && left-- <= 0 && Promise.reject(new Error('the power went'))
    })
    expect(disk.files.size).toBe(filled)
    disk.before = null
    disk.dirs.add('Shut')
    disk.unread.add('Shut')
    await started(folder, disk)
    await alike({ folder, disk }, { ...files, Shut: null })
  })
  test.each([
    ['will not read', (disk: Disk) => (disk.seenUnread = true)],
    ['is not JSON', (disk: Disk) => (disk.seen = 'not json')],
    ['has later lines that will not read', (disk: Disk) => (disk.sinceUnread = true)],
    ['has later lines that are not JSON', (disk: Disk) => (disk.since = 'not json')],
  ])(
    'when its record %s: both sides are merged, and it is written anew (lxorb/orden-issues#2240)',
    async (_, spoil) => {
      const world = await whileClosed({ 'Gone.md': 'one', 'Changed.md': 'one' }, ({ disk }) => {
        disk.drop('Gone.md')
        disk.put('Changed.md', 'edited in a terminal')
        spoil(disk)
      })
      const { folder, disk } = world
      disk.seenUnread = disk.sinceUnread = false
      const merged = { 'Gone.md': 'one', 'Changed.md': 'one', 'Changed copy.md': 'edited in a terminal' }
      await alike(world, merged)
      expect(paths(disk)).toEqual(Object.keys(merged).sort())
      await started(folder, disk)
      await alike(world, merged)
    },
  )
})
describe('what changed on either side while nothing watched', () => {
  const long = 'é'.repeat(126)
  const newer = 'newer, from another device'
  const cases: Record<string, [Record<string, string>, (world: World) => unknown, Record<string, string>]> = {
    'a name as long as a disk takes has its copy cut to fit, its ending kept': [
      { [`${long}.md`]: 'first' },
      async ({ folder, disk }) => {
        await folder.write(`${long}.md`, newer)
        disk.put(`${long}.md`, 'newer, from a terminal')
      },
      { [`${long}.md`]: newer, [`${'é'.repeat(123)} copy.md`]: 'newer, from a terminal' },
    ],
    'the inbox has its copy as a note anyone can see': [
      { '.Inbox.md': '- [ ] milk\n' },
      async ({ folder, disk }) => {
        await folder.write('.Inbox.md', '- [ ] eggs\n')
        disk.put('.Inbox.md', '- [ ] bread\n')
      },
      { '.Inbox.md': '- [ ] eggs\n', 'Inbox copy.md': '- [ ] bread\n' },
    ],
    'with no record of either side, both are kept, the store version in place': [
      { 'Plan.md': 'the store words' },
      ({ disk }) => {
        disk.seen = null
        disk.put('Plan.md', 'the working folder words')
      },
      { 'Plan.md': 'the store words', 'Plan copy.md': 'the working folder words' },
    ],
    'a record from before the hash still tells an unchanged side by its stamp': [
      { 'One.md': 'one', 'Two.md': 'two' },
      async ({ folder, disk }) => {
        const old = recorded(disk)
        for (const one of Object.values(old)) Reflect.deleteProperty(one, 'hash')
        disk.seen = JSON.stringify(old)
        disk.put('One.md', 'one, edited in a terminal')
        await folder.write('Two.md', 'two, edited in the app')
        disk.put('Two.md', 'two, edited in a terminal')
      },
      {
        'One.md': 'one, edited in a terminal',
        'Two.md': 'two, edited in the app',
        'Two copy.md': 'two, edited in a terminal',
      },
    ],
    'a file deleted there is deleted in the store, unless the app changed it since': [
      { 'Kept.md': 'kept', 'Quiet.md': 'one', 'Busy.md': 'one' },
      async ({ folder, disk }) => {
        disk.drop('Quiet.md')
        disk.drop('Busy.md')
        await folder.write('Busy.md', 'two')
      },
      { 'Kept.md': 'kept', 'Busy.md': 'two' },
    ],
    'files that are all gone at once are brought back': [
      { 'Kept.md': 'kept', 'Busy.md': 'two' },
      ({ disk }) => disk.vanish(),
      { 'Kept.md': 'kept', 'Busy.md': 'two' },
    ],
    'a name that comes back in another Unicode form is the same note': [
      { 'Caf\u00e9.md': 'menu' },
      ({ disk }) => {
        disk.move('Caf\u00e9.md', 'Cafe\u0301.md')
        disk.put('Cafe\u0301.md', 'menu, edited')
      },
      { 'Cafe\u0301.md': 'menu, edited' },
    ],
  }
  test.each(Object.entries(cases))('%s', async (_, [files, change, want]) => {
    await alike(await whileClosed(files, change), want)
  })
  test('loses no version, keeps a copy only when both sides changed, and brings back nothing removed', async () => {
    const acts = { left: [], touched: ['first'], 'put back': ['between', 'first'], changed: ['new'], removed: [null] }
    for (const [inStore, ours] of Object.entries(acts)) {
      for (const [inFolder, theirs] of Object.entries(acts)) {
        const world = await whileClosed({ 'Plan.md': 'first' }, async ({ folder, disk }) => {
          for (const words of ours) {
            if (words === null) await folder.remove('Plan.md')
            else await folder.write('Plan.md', words === 'new' ? 'store words' : words)
          }
          for (const words of theirs) {
            if (words === null) disk.drop('Plan.md')
            else disk.put('Plan.md', words === 'new' ? 'folder words' : words)
          }
        })
        const store = { changed: 'store words', removed: null }[inStore]
        const work = { changed: 'folder words', removed: null }[inFolder]
        const won = store ?? work ?? (store === null || work === null ? null : 'first')
        const want = { ...(won && { 'Plan.md': won }), ...(store && work && { 'Plan copy.md': work }) }
        await alike(world, want, `${inStore}, the folder ${inFolder}`)
      }
    }
  })
  test('a copy goes beside a name with a dot in it, numbered at its end, though the disk will not read any copy name', async () => {
    const disk = new Disk()
    disk.put('Dr. Who', 'from a terminal')
    const look = disk.look.bind(disk)
    disk.look = (rel) => (rel.includes(' copy') ? Promise.resolve('unread') : look(rel))
    const { folder } = await seeded({ 'Dr. Who': 'first', 'Dr. Who copy': 'a copy the person made' }, disk)
    expect(await insideOf(folder)).toEqual({
      'Dr. Who': 'first',
      'Dr. Who copy': 'a copy the person made',
      'Dr. Who copy 2': 'from a terminal',
    })
  })
  test('a file in the working folder at the copy name, not yet in the store, is not written over', async () => {
    const { folder, mirror, disk } = await seeded({ 'Plan.md': 'first' })
    disk.put('Plan copy.md', 'a copy the person made', false)
    const release = disk.hold()
    await folder.write('Plan.md', newer)
    disk.put('Plan.md', 'an old backup copied back')
    release()
    await mirror.settled()
    expect(disk.inside()).toMatchObject({ 'Plan copy.md': 'a copy the person made' })
    expect(await folder.readText('Plan copy 2.md')).toBe('an old backup copied back')
  })
  test.each([
    ['other words is kept, and this copy takes the next name', 'a copy from another device', 'newer, from a terminal'],
    ['the same words is this copy', 'newer, from a terminal', undefined],
  ])('a copy another writer puts at the copy name first with %s', async (_, theirs, next) => {
    const { folder } = await whileClosed({ 'Plan.md': 'first' }, async ({ folder, disk }) => {
      await folder.write('Plan.md', newer)
      disk.put('Plan.md', 'newer, from a terminal')
      disk.before = (op, rel) => {
        if (op === 'look' && rel === 'Plan copy.md') void folder.write(rel, theirs, null)
      }
    })
    const want = { 'Plan.md': newer, 'Plan copy.md': theirs, ...(next && { 'Plan copy 2.md': next }) }
    expect(await insideOf(folder)).toEqual(want)
  })
  test('a file that cannot be read, or not be written, is left as it is on both sides, and those after it are carried', async () => {
    class Unread extends MemoryBytes {
      refused = ''
      override read(key: string) {
        return key === this.refused ? Promise.reject(new Error('too large to read')) : super.read(key)
      }
    }
    const bytes = new Unread()
    const files = { 'Big.md': 'first', 'Long.md': 'first', 'Synced.md': 'first', 'Z.md': 'first' }
    const { folder, mirror, disk } = await seeded(files, new Disk(), await store(bytes))
    await mirror.stop()
    for (const rel of Object.keys(files)) await folder.write(rel, 'changed in the app')
    disk.put('Synced.md', 'a large file being synced')
    bytes.refused = folder.atNow('Big.md')?.key ?? ''
    disk.before = (op, rel) => op === 'write' && rel === 'Long.md' && Promise.reject(new Error('the name is too long'))
    const read = disk.read.bind(disk)
    disk.read = (rel) => (rel === 'Synced.md' ? Promise.resolve(null) : read(rel))
    await (await started(folder, disk)).mirror.stop()
    const out = { 'Synced.md': 'a large file being synced', 'Z.md': 'changed in the app' }
    expect(disk.inside()).toEqual({ ...files, ...out })
    expect((await folder.list()).map((one) => one.path)).toEqual(Object.keys(files))
    expect(await folder.readText('Synced.md')).toBe('changed in the app')
  })
  test('a note that starts with a byte order mark is carried once, mark and all, with no copy', async () => {
    const disk = new Disk()
    disk.put('Plan.md', '\uFEFF# Plan\r\nwords\r\n')
    const { folder, mirror } = await seeded({}, disk)
    disk.rescan()
    await mirror.settled()
    expect((await folder.list()).map((one) => one.path)).toEqual(['Plan.md'])
    expect(await folder.read('Plan.md')).toEqual(encode('\uFEFF# Plan\r\nwords\r\n'))
    expect(await folder.readText('Plan.md')).toBe('# Plan\r\nwords\r\n')
  })
})
describe('a note whose file there gets a name Orden does not show (lxorb/orden-issues#3234)', () => {
  const FILES = { 'Plan.md': 'ship it', 'Old.md': 'old', 'Z.md': 'z' }
  test.each(['open', 'closed'])(
    'stays in the store, and goes on under its name once that is back, with Orden %s',
    async (when) => {
      const { folder, mirror, disk } = await seeded(FILES)
      let now = mirror
      const act = async (change: () => unknown) => {
        if (when === 'closed') await now.stop()
        await change()
        if (when === 'closed') now = (await started(folder, disk)).mirror
        await idle(now)
      }
      await act(() => disk.move('Plan.md', '.Plan.md'))
      expect(await insideOf(folder)).toEqual(FILES)
      await act(() => {
        disk.put('.Plan.md', 'ship it now')
        disk.drop('Old.md')
      })
      await act(() => folder.write('Z.md', 'zz'))
      expect(await insideOf(folder)).toEqual({ 'Plan.md': 'ship it', 'Z.md': 'zz' })
      expect(disk.inside()).toEqual({ '.Plan.md': 'ship it now', 'Z.md': 'zz' })
      await act(() => disk.move('.Plan.md', 'Plan.md'))
      await alike({ folder, disk }, { 'Plan.md': 'ship it now', 'Z.md': 'zz' })
      await act(() => disk.drop('Plan.md'))
      await alike({ folder, disk }, { 'Z.md': 'zz' })
    },
  )
  test('stays when it was edited just before, and when the folder does not say what else is in it', async () => {
    const { folder, mirror, disk } = await seeded(FILES)
    disk.put('Plan.md', 'ship it today')
    disk.move('Plan.md', '.Plan.md')
    disk.silent = true
    disk.drop('Old.md')
    await idle(mirror)
    expect(Object.keys(await insideOf(folder))).toEqual(['Old.md', 'Plan.md', 'Z.md'])
    disk.silent = false
    disk.rescan()
    await idle(mirror)
    expect(Object.keys(await insideOf(folder))).toEqual(['Plan.md', 'Z.md'])
    disk.move('.Plan.md', 'Plan.md')
    await idle(mirror)
    await alike({ folder, disk }, { 'Plan.md': 'ship it today', 'Z.md': 'z' })
    disk.drop('Plan.md')
    await idle(mirror)
    await alike({ folder, disk }, { 'Z.md': 'z' })
  })
  test('goes when the file goes into a folder Orden does not show, or takes the name of the inbox', async () => {
    const { folder } = await whileClosed(FILES, ({ disk }) => {
      disk.move('Plan.md', '.trash/Plan.md')
      disk.move('Old.md', '.Inbox.md')
    })
    expect(await insideOf(folder)).toEqual({ '.Inbox.md': 'old', 'Z.md': 'z' })
  })
})
test('a save on either side at any step of a pass is kept, with every version but the one it replaced, and both sides end alike', async () => {
  const changes = {
    'written in the app': ['newer, from the app', null],
    'removed in the app': [undefined, null],
    'written in the folder': [null, 'newer, from a terminal'],
    'removed in the folder': [null, undefined],
    'written on both sides': ['newer, from the app', 'newer, from a terminal'],
  } as const
  for (const [change, [inApp, inFolder]] of Object.entries(changes)) {
    for (const saver of ['the app', 'the folder']) {
      for (let step = 1; ; step += 1) {
        const said = `${change}, saved in ${saver} at step ${String(step)}`
        const { folder, mirror, disk } = await seeded({ 'Plan.md': 'first' })
        let replaced: string | null | undefined
        let left = step
        disk.before = (op) => {
          if (op === 'list' || (left -= 1) !== 0) return
          if (saver === 'the folder') {
            replaced = text(disk.files.get('Plan.md')?.bytes)
            disk.put('Plan.md', 'saved meanwhile')
          } else {
            void folder.write('Plan.md', 'saved meanwhile', async (there) => {
              replaced = there?.key ? text(await folder.bytes.read(there.key)) : null
              return true
            })
          }
        }
        if (inFolder) disk.put('Plan.md', inFolder)
        if (inFolder === undefined) disk.drop('Plan.md')
        if (inApp) await folder.write('Plan.md', inApp)
        if (inApp === undefined) await folder.remove('Plan.md')
        await idle(mirror)
        disk.before = null
        await mirror.stop()
        if (replaced === undefined) {
          expect(step, said).toBeGreaterThan(5)
          break
        }
        const kept = await insideOf(folder)
        const versions = ['saved meanwhile', inApp, inFolder].filter((one) => one && one !== replaced)
        expect(Object.values(kept), said).toEqual(expect.arrayContaining(versions))
        expect(disk.inside(), said).toEqual(kept)
      }
    }
  }
})
describe('a stop at any step leaves no copy of words Orden wrote, and loses none a program wrote before the stop or after it', () => {
  type Act = (folder: InternalFolder, disk: Disk) => unknown
  const app =
    (words: string, rel = 'Plan.md'): Act =>
    async (folder) =>
      (await folder.at(rel)) && folder.write(rel, words)
  const writes: Act = (_, disk) => disk.put('Plan.md', 'from a program')
  const removes: Act = (_, disk) => disk.drop('Plan.md')
  const acts: Record<string, Act[]> = {
    'the note stays': [],
    'the note is written twice': [app('second'), app('third')],
    'the note takes its words back': [app('second'), app('first')],
    'the note is removed': [app('second'), (folder) => folder.remove('Plan.md')],
    'the note is renamed and written': [
      app('second'),
      (folder) => folder.move('Plan.md', 'Road.md'),
      app('third', 'Road.md'),
    ],
    'the note is renamed and removed': [
      app('second'),
      (folder) => folder.move('Plan.md', 'Road.md'),
      (folder) => folder.remove('Road.md'),
    ],
    'the note has the case of its name changed and is written': [
      app('second'),
      (folder) => folder.move('Plan.md', 'plan.md'),
      app('third', 'plan.md'),
    ],
    'the note is in a folder that is renamed and emptied': [
      (folder) => folder.move('Plan.md', 'Old/Plan.md'),
      (folder) => folder.move('Old', 'New'),
      (folder) => folder.remove('New/Plan.md'),
    ],
    'the note is renamed and removed, and another has its name and words': [
      app('second'),
      (folder) => folder.move('Plan.md', 'Road.md'),
      (folder) => folder.remove('Road.md'),
      (folder) => folder.write('Plan.md', 'second'),
    ],
    'the file is renamed and the note written': [
      app('second'),
      (_, disk) => disk.files.has('Plan.md') && disk.move('Plan.md', 'Road.md'),
      app('third', 'Road.md'),
    ],
  }
  const programs: [string, Act | null, 'before' | 'after'][] = [
    ['no program', null, 'after'],
    ['a program writing before the stop', writes, 'before'],
    ['a program writing after the stop', writes, 'after'],
    ['a program removing before the stop', removes, 'before'],
    ['a program removing after the stop', removes, 'after'],
  ]
  test.each(Object.entries(acts))('%s', async (change, inApp) => {
    for (const [who, program, when] of programs) {
      for (let [step, stopped] = [0, true]; stopped; step += 1) {
        const said = `${change}, ${who}, stopped after step ${String(step)}`
        const folds = change.includes('the case')
        const folder = await store(new MemoryBytes(), folds)
        await folder.write('Plan.md', 'first')
        const disk = new Disk(folds)
        const words = () => [...disk.files.values()].map((file) => text(file.bytes))
        const notes = async () => Object.values(await insideOf(folder)).filter((one) => one !== null)
        const mirror = new Mirror(folder, disk)
        stopped = false
        let left = step
        const stop = new Promise<void>((done) => {
          disk.before = () => {
            if (left-- > 0) return undefined
            stopped = true
            done()
            return new Promise(() => undefined)
          }
        })
        await Promise.race([mirror.start(), stop])
        for (const act of inApp) {
          await act(folder, disk)
          await Promise.race([idle(mirror), stop])
        }
        const laid = words()
        const sure = typeof recorded(disk)['Plan.md']?.hash === 'string'
        if (when === 'before') {
          await program?.(folder, disk)
          await Promise.race([idle(mirror), stop])
        }
        const noted = await notes()
        const unheard = change.startsWith('the file') && disk.files.has('Road.md') && !(await folder.at('Road.md'))
        if (when === 'after') await program?.(folder, disk)
        disk.before = null
        await (await started(folder, disk)).mirror.stop()
        const kept = await notes()
        expect(disk.inside(), said).toEqual(await insideOf(folder))
        expect(recorded(disk)['.root']?.laying, said).toEqual({})
        const own = noted.filter((one) => one !== 'from a program')
        const unlaid = own.filter((one) => !laid.includes(one))
        const must = [...(program ? unlaid : noted), ...(program === writes ? ['from a program'] : [])]
        const may = [...own, ...must, ...(unheard ? laid : [])]
        expect(kept, said).toEqual(expect.arrayContaining(must))
        expect(may, said).toEqual(expect.arrayContaining(kept))
        if (!unheard) expect(new Set(kept).size, said).toBe(kept.length)
        if (sure && !inApp.length) expect(kept, said).toEqual(program ? must : noted)
      }
    }
  })
  test('a note renamed and named back goes once a program removes its file', async () => {
    for (let [step, stopped] = [0, false]; step === 0 || stopped; step += 1) {
      const { folder, mirror, disk } = await seeded({ 'Plan.md': 'one' })
      stopped = false
      let left = step
      const stop = new Promise<void>((done) => {
        disk.before = () => {
          if (left-- > 0) return undefined
          stopped = true
          done()
          return new Promise(() => undefined)
        }
      })
      await folder.move('Plan.md', 'Road.md')
      await Promise.race([idle(mirror), stop])
      await folder.move('Road.md', 'Plan.md')
      await Promise.race([idle(mirror), stop])
      disk.before = null
      const again = await started(folder, disk)
      disk.drop('Plan.md')
      await idle(again.mirror)
      await again.mirror.stop()
      await alike({ folder, disk }, {}, `stopped after step ${String(step)}`)
      expect(recorded(disk)['.root']?.laying).toEqual({})
    }
  })
})
describe('a note goes once a program removes its file, whatever became of the case of its name before', () => {
  const cases = ['Dir', 'Dir/Plan.md'].flatMap((from) =>
    ['the app', 'a program'].flatMap((who) => ['a stop', 'a file in use'].map((fault) => [from, who, fault] as const)),
  )
  test.each(cases)('%s is put in lower case by %s, with %s at any step', async (from, who, fault) => {
    const to = from.toLowerCase()
    for (const typed of [false, true]) {
      for (const spelling of ['Dir/Plan.md', 'dir/plan.md']) {
        for (let [step, met] = [0, true]; met; step += 1) {
          const said = `${typed ? 'typed on, ' : ''}removed as ${spelling}, step ${String(step)}`
          const into = await store(new MemoryBytes(), true)
          await into.mkdir('Dir')
          const { folder, mirror, disk } = await seeded({ 'Dir/Plan.md': 'one', 'Z.md': 'z' }, new Disk(true), into)
          met = false
          let wait = step
          const stop = new Promise<void>((done) => {
            disk.before = (op) => {
              if (wait-- > 0) return undefined
              met = true
              if (fault === 'a file in use') return wait > -3 && Promise.reject(new Error(`${op}: in use`))
              done()
              return new Promise(() => undefined)
            }
          })
          if (who === 'the app') await folder.move(from, to)
          else disk.move(from, to)
          if (typed) await folder.write('Dir/Plan.md', 'two')
          await Promise.race([idle(mirror), stop])
          if (fault === 'a stop') disk.before = null
          const again = fault === 'a stop' ? (await started(folder, disk)).mirror : mirror
          disk.before = null
          const newest = typed ? 'two' : 'one'
          const laid = Object.values(disk.inside()).includes(newest)
          const top = from === 'Dir' ? to : 'Dir'
          const name = `${top}${folder.spelled('Dir/Plan.md').slice(top.length)}`
          disk.drop(spelling)
          await idle(again)
          await again.stop()
          await (await started(folder, disk)).mirror.stop()
          const left = { [top]: null, 'Z.md': 'z' }
          await alike({ folder, disk }, laid ? left : { ...left, [name]: newest }, said)
          expect(recorded(disk)['.root']?.laying, said).toEqual({})
        }
      }
    }
  })
})
