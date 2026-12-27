import { nameKey, syncDeletes } from '@orden/sync-core'
import { iCloud, isReserved } from '../../platform/src/api'
import { folderOf, nameOf } from './places'
import { type Read, tokenFor } from '@orden/contracts'
import { ChangedSince, type Disk, type World } from './world'

const bare = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path)
function settled<T>(run: () => T): Promise<T> {
  try {
    return Promise.resolve(run())
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)))
  }
}
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
function wordsOf(bytes: Uint8Array): string | null {
  try {
    return strict.decode(bytes)
  } catch {
    return null
  }
}
export class MemoryDisk implements Disk {
  readonly files = new Map<string, string>()
  readonly bytes = new Map<string, Uint8Array>()
  readonly folders = new Set<string>()
  hashed = (bytes: Uint8Array): string => `h-${new TextDecoder('latin1').decode(bytes)}`
  constructor(readonly platform: World['platform'] = 'mac') {}
  readBytes(path: string): Promise<Uint8Array | null> {
    return settled(() => this.bytes.get(this.found(path) ?? path) ?? null)
  }
  readonly ids = new Map<string, number>()
  private made = 0
  readonly times = new Map<string, number>()
  clock = { at: 0 }
  private lookedAt(path: string, was: Read): Read {
    const now = this.lookNow(path)
    const read = was.kind === 'gone' ? now.kind === 'gone' : now.kind !== 'gone' && now.token === was.token
    if (!read || (was.kind !== 'gone' && was.token === undefined)) throw new ChangedSince(path)
    return now
  }
  writeBytes(path: string, bytes: Uint8Array, was?: Read): Promise<void> {
    return settled(() => {
      if (was) this.lookedAt(path, was)
      const at = this.placed(path)
      this.files.delete(at)
      this.bytes.set(at, bytes)
    })
  }
  read(path: string): Promise<string | null> {
    return settled(() => this.files.get(this.found(path) ?? path) ?? null)
  }
  look(path: string): Promise<Read> {
    return settled(() => this.lookNow(path))
  }
  private lookNow(path: string): Read {
    const at = this.found(path) ?? path
    const bytes = this.bytes.get(at)
    const raw = this.files.get(at)
    const text = raw ?? (bytes ? wordsOf(bytes) : null)
    const token = tokenFor(String(this.ids.get(at)), this.hashed(bytes ?? new TextEncoder().encode(raw)))
    if (text !== null) return { kind: 'text', text: text.replace(/^\uFEFF/, ''), token, modified: this.times.get(at) }
    if (bytes) return { kind: 'unread', token }
    return this.folders.has(at) ? { kind: 'unread' } : { kind: 'gone' }
  }
  write(path: string, text: string, was: Read): Promise<Read> {
    return settled(() => {
      if (this.lookedAt(path, was).kind === 'unread') this.bin(this.found(path) ?? path)
      this.typedNow(path, text)
      return this.lookNow(path)
    })
  }
  typed(path: string, text: string, modified?: number): Promise<void> {
    return settled(() => this.typedNow(path, text, modified))
  }
  private typedNow(path: string, text: string, modified = ++this.clock.at) {
    const at = this.placed(path)
    this.bytes.delete(at)
    this.files.set(at, text)
    this.times.set(at, modified)
  }
  private placed(path: string): string {
    const at = this.filePlace(path)
    if (!this.files.has(at) && !this.bytes.has(at)) this.ids.set(at, ++this.made)
    return at
  }
  readonly kept: { path: string; text: string }[] = []
  keep(path: string, text: string): Promise<boolean> {
    this.kept.push({ path, text })
    return Promise.resolve(true)
  }
  move(from: string, to: string): Promise<void> {
    return settled(() => this.moveNow(from, to))
  }
  private moveNow(from: string, to: string) {
    const source = this.found(from)
    if (source === undefined) throw new Error(`nothing is at ${from}`)
    const folder = folderOf(bare(to))
    const target = folder ? `${this.spelled(folder)}/${nameOf(bare(to))}` : bare(to)
    const there = this.found(target)
    if (there !== undefined && there !== source) throw new Error(`something already lives at ${there}`)
    if (target === source) return
    if (target.startsWith(`${source}/`)) throw new Error(`${source} cannot go inside itself`)
    this.mkdirNow(folderOf(target))
    this.legal(target)
    const moved = (path: string) =>
      path === source || path.startsWith(`${source}/`) ? `${target}${path.slice(source.length)}` : null
    for (const held of [this.files, this.bytes, this.ids, this.times] as Map<string, unknown>[]) {
      for (const [path, what] of [...held]) {
        const next = moved(path)
        if (next === null) continue
        held.delete(path)
        held.set(next, what)
      }
    }
    for (const path of [...this.folders]) {
      const next = moved(path)
      if (next === null) continue
      this.folders.delete(path)
      this.folders.add(next)
    }
  }
  readonly trashed: { path: string; text: string; bytes?: Uint8Array }[] = []
  private bin(at: string) {
    const bytes = this.bytes.get(at)
    this.trashed.push({ path: at, text: this.files.get(at) ?? '', ...(bytes ? { bytes } : {}) })
    this.removeNow(at)
  }
  remove(path: string, was?: Read): Promise<void> {
    return settled(() => {
      const at = this.found(path) ?? path
      const now = this.lookNow(path)
      if (now.kind === 'gone') throw new Error(`nothing is at ${path}`)
      const read = was ?? now
      const unjudged = read.kind === 'unread' && read.token === undefined
      if (read.kind === 'gone' || (!unjudged && read.token !== now.token)) throw new ChangedSince(path)
      if (read.kind === 'text' && read.text.trim()) this.kept.push({ path: at, text: read.text })
      if (read.kind === 'unread' || !syncDeletes(at, 'file')) this.bin(at)
      else this.removeNow(at)
    })
  }
  rmdir(path: string): Promise<void> {
    return settled(() => {
      const at = this.found(path) ?? path
      if (this.files.has(at) || this.bytes.has(at) || this.all().some((one) => one.startsWith(`${at}/`)))
        throw new ChangedSince(path)
      this.removeNow(at)
    })
  }
  private removeNow(path: string) {
    const at = this.found(path) ?? path
    const inside = (one: string) => one === at || one.startsWith(`${at}/`)
    for (const held of [this.files, this.bytes, this.ids, this.times] as Map<string, unknown>[]) {
      for (const one of [...held.keys()]) if (inside(one)) held.delete(one)
    }
    for (const one of [...this.folders]) if (inside(one)) this.folders.delete(one)
  }
  folder(path: string): Promise<boolean> {
    return Promise.resolve(this.folders.has(this.found(path) ?? path))
  }
  holds(folder: string): Promise<readonly string[] | null> {
    const at = this.found(folder) ?? folder
    if (this.files.has(at) || this.bytes.has(at)) return Promise.resolve(null)
    return Promise.resolve(this.all().filter((one) => one.startsWith(`${at}/`)))
  }
  mkdir(path: string): Promise<void> {
    return settled(() => this.mkdirNow(path))
  }
  async evicted(path: string): Promise<boolean> {
    const { placeholderOf } = await iCloud()
    return this.exists(placeholderOf(path))
  }
  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.found(path) !== undefined)
  }
  goneFrom(folder: string, names: readonly string[]): Promise<readonly string[]> {
    return Promise.resolve(names.filter((name) => this.found(`${folder}/${name}`) === undefined))
  }
  folderAt(path: string): boolean {
    const at = this.found(path)
    return at !== undefined && this.folders.has(at)
  }
  private all(): string[] {
    return [...this.files.keys(), ...this.bytes.keys(), ...this.folders]
  }
  private found(given: string): string | undefined {
    const path = bare(given)
    if (this.files.has(path) || this.bytes.has(path) || this.folders.has(path)) return path
    if (this.platform === 'other') return undefined
    const key = nameKey(path)
    return this.all().find((one) => nameKey(one) === key)
  }
  private spelled(given: string): string {
    const found = this.found(given)
    if (found !== undefined) return found
    const path = bare(given)
    const folder = folderOf(path)
    return folder ? `${this.spelled(folder)}/${nameOf(path)}` : path
  }
  private filePlace(path: string): string {
    const at = this.spelled(path)
    this.mkdirNow(folderOf(at))
    if (this.folders.has(at)) throw new Error(`a folder is at ${at}`)
    this.legal(at)
    return at
  }
  private mkdirNow(path: string) {
    const at = this.spelled(path)
    const above: string[] = []
    for (let one = at; one && one !== '/'; one = folderOf(one)) above.push(one)
    const file = above.find((one) => this.files.has(one) || this.bytes.has(one))
    if (file !== undefined) throw new Error(`a file is at ${file}`)
    for (const one of above) {
      if (this.folders.has(one)) continue
      this.legal(one)
      this.folders.add(one)
    }
  }
  private legal(path: string) {
    const name = nameOf(path)
    const bad =
      name.includes('\0') ||
      (this.platform === 'windows' &&
        (Array.from(name).some((char) => char < ' ' || '<>:"\\|?*'.includes(char)) ||
          /[. ]$/.test(name) ||
          isReserved(name)))
    if (bad) throw new Error(`${name} cannot be a name here`)
  }
}
