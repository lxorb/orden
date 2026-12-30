import { unmarked } from '../web/reads'
import { shaped } from '../web/store'
import { nameOf, saysTook, utf8Of as words } from '../../../platform/src/api'
import { parentsOf } from './difference'
import type { At, InternalBytes, InternalFolder, InternalWorld, Piece, Stood } from './folder'
import { stoodOf } from './log'
import { mountRoot, unmount } from './roots'
import { internalRows } from './rows'

export function mountFolder(root: string, web: string, folder: InternalFolder): () => void {
  mountRoot({ root, web, folder, rows: internalRows(folder, web), from: null })
  return () => void unmount(root)
}
const bytesOf = (held: string | Uint8Array) => (typeof held === 'string' ? new TextEncoder().encode(held) : held)
const standsAt = (held: string | Uint8Array | null, was: Stood | null) =>
  JSON.stringify(held === null ? null : stoodOf(bytesOf(held))) === JSON.stringify(was)
export class MemoryBytes implements InternalBytes {
  readonly blobs = new Map<string, Uint8Array>()
  index: string | null = null
  readonly slots: (string | null)[] = [null, null]
  readonly locked = new Set<number>()
  writes = 0
  failSlots = false
  readText(key: string) {
    const blob = this.blobs.get(key)
    const text = blob ? words(blob) : null
    return Promise.resolve(text === null ? null : unmarked(text))
  }
  readTexts(keys: readonly string[]) {
    return Promise.all(keys.map((key) => this.readText(key)))
  }
  async rewrite(from: string, key: string, text: string) {
    const content = words(this.blobs.get(from) ?? new Uint8Array())
    if (content === null) return null
    const bytes = new TextEncoder().encode(shaped({ content }, text))
    await this.write(key, bytes)
    return bytes.byteLength
  }
  read(key: string, { start = 0, most = Infinity }: Piece = {}) {
    return Promise.resolve(this.blobs.get(key)?.subarray(start, start + most) ?? null)
  }
  write(key: string, bytes: Uint8Array) {
    this.writes += 1
    this.blobs.set(key, bytes)
    return Promise.resolve()
  }
  remove(key: string) {
    this.blobs.delete(key)
    return Promise.resolve()
  }
  log() {
    return Promise.resolve(this.index === null ? null : bytesOf(this.index))
  }
  slot(at: 0 | 1) {
    if (this.locked.has(at)) return Promise.reject(new Error('the file is in use'))
    const text = this.slots[at]
    return Promise.resolve(text == null ? null : bytesOf(text))
  }
  private at(one: At) {
    return one === 'log' ? this.index : (this.slots[one] ?? null)
  }
  private put(one: At, text: string | null) {
    if (one === 'log') this.index = text
    else this.slots[one] = text
  }
  stands(was: Stood | null, one: At = 'log') {
    return Promise.resolve(standsAt(this.at(one), was))
  }
  land(line: Uint8Array, was: Stood | null, whole: boolean, one: At = 'log') {
    if (this.failSlots) return Promise.reject(new Error('the disk is full'))
    const held = this.at(one)
    if (!standsAt(held, was)) return Promise.resolve(false)
    this.put(one, `${whole ? '' : held}${new TextDecoder().decode(line)}`)
    return Promise.resolve(true)
  }
  drop(one: At) {
    this.put(one, null)
    return Promise.resolve()
  }
  where(key: string) {
    return `/spaces/.orden/one/entries/${key}`
  }
}
export function sharedWindows(late = false) {
  let lock: Promise<unknown> = Promise.resolve()
  const all = new Set<{ read: () => unknown }>()
  const waiting: (() => unknown)[] = []
  let keys = 0
  let clock = 1000
  return {
    world(): Partial<InternalWorld> {
      const own = { read: (): unknown => undefined }
      return {
        now: () => (clock += 1),
        key: () => `k${String((keys += 1))}`,
        exclusive<T>(_name: string, then: () => Promise<T>): Promise<T> {
          const turn = lock.then(then, then)
          lock = turn.catch(() => undefined)
          return turn
        },
        windows: {
          ring() {
            for (const one of all) if (one !== own) waiting.push(() => one.read())
            if (!late) for (const bell of waiting.splice(0)) bell()
          },
          reads(_bell, read) {
            own.read = () => Promise.resolve(read()).catch(() => undefined)
            all.add(own)
            return () => all.delete(own)
          },
        },
      }
    },
    async settled() {
      await Promise.all(waiting.splice(0).map((bell) => bell()))
    },
    lost() {
      waiting.length = 0
      return Promise.resolve()
    },
    async woken() {
      waiting.length = 0
      await Promise.all([...all].map((one) => one.read()))
    },
  }
}
type Args = Record<string, unknown>
type Held = string | Uint8Array | null
interface Node {
  name: string
  path: string
  is_dir: boolean
  unlisted: boolean
  children: Node[]
}
const under = (root: string, path: string) => path === root || path.startsWith(`${root}/`)
export const spotsAt = (path: string) => (counter: number) => ({
  path: counter === 1 ? path : `${path} ${String(counter)}`,
  clear: [],
})
export async function insideOf(folder: InternalFolder): Promise<Record<string, string | null>> {
  const all = await folder.list()
  const text = async (path: string) => new TextDecoder().decode((await folder.read(path)) ?? undefined)
  const told = all.map(async ({ path, entry }) => [path, entry.key ? await text(path) : null] as const)
  return Object.fromEntries(await Promise.all(told))
}
function named(path: string, was: unknown) {
  if (!was) throw new Error(`${path} came without what was read there`)
}
export class MemoryCrate {
  readonly files = new Map<string, string | Uint8Array>()
  readonly dirs = new Set<string>()
  readonly shut = new Set<string>()
  private readonly ids = new Map<string, string>()
  readonly times = new Map<string, { modified: number; created: number }>()
  readonly calls: { command: string; args: Args }[] = []
  readonly trash: { id: string; kind: string; name: string; from: string; trashedAt: number }[] = []
  before: ((command: string, args: Args) => unknown) | null = null
  constructor(private readonly root: string) {}
  readonly invoke = async (command: string, args: Args = {}): Promise<unknown> => {
    this.calls.push({ command, args })
    try {
      return this.answer(command, ((await this.before?.(command, args)) as Args | undefined) ?? args)
    } catch (error) {
      if (!saysTook(command)) throw error
      return { took: null, now: this.now(String(args.path)), why: (error as Error).message }
    }
  }
  async during<T>(before: NonNullable<MemoryCrate['before']>, run: () => Promise<T>): Promise<T> {
    this.before = before
    try {
      return await run()
    } finally {
      this.before = null
    }
  }
  clear() {
    for (const held of [this.files, this.dirs, this.shut, this.times, this.ids]) held.clear()
    for (const held of [this.calls, this.trash]) held.length = 0
  }
  put(path: string, what: Held) {
    for (const at of parentsOf(path)) {
      if (this.files.has(at)) throw new Error(`${at} is a file`)
      this.dirs.add(at)
    }
    if (what === null) this.dirs.add(path)
    else this.files.set(path, what)
  }
  fill(root: string, all: Record<string, Held>) {
    this.put(root, null)
    for (const [path, what] of Object.entries(all)) this.put(`${root}/${path}`, what)
  }
  has(path: string) {
    return this.files.has(path) || this.dirs.has(path)
  }
  inside(folder: string): Record<string, string | null> {
    const all = [...this.dirs, ...this.files.keys()].filter((one) => one.startsWith(`${folder}/`)).sort()
    const told = all.map((one) => [one.slice(folder.length + 1), this.dirs.has(one) ? null : this.words(one)] as const)
    return Object.fromEntries(told)
  }
  private now(path: string) {
    const held = this.files.get(path)
    if (held === undefined) return { kind: this.dirs.has(path) ? 'unread' : 'gone' }
    const text = words(bytesOf(held))
    return { ...(text === null ? { kind: 'unread' } : { kind: 'text', text }), token: this.words(path) }
  }
  private changed(path: string) {
    return this.times.get(path)?.modified ?? 1
  }
  private words(path: string) {
    return new TextDecoder().decode(bytesOf(this.files.get(path) ?? ''))
  }
  private children(folder: string) {
    return [...this.dirs, ...this.files.keys()].filter((one) => parentsOf(one)[0] === folder).sort()
  }
  private tree(path: string, hidden: boolean): Node {
    const unlisted = this.shut.has(path)
    const shown = unlisted ? [] : this.children(path).filter((one) => hidden || !nameOf(one).startsWith('.'))
    const children = shown.map((one) => this.tree(one, hidden))
    return { name: nameOf(path), path, is_dir: this.dirs.has(path), unlisted, children }
  }
  private drop(path: string) {
    for (const held of [this.files, this.dirs, this.times, this.ids])
      for (const one of [...held.keys()]) if (under(path, one)) held.delete(one)
  }
  private copy(from: string, to: string) {
    if (this.has(to)) throw new Error('something already lives there')
    for (const one of [...this.dirs]) if (under(from, one)) this.put(`${to}${one.slice(from.length)}`, null)
    for (const [one, held] of [...this.files]) if (under(from, one)) this.put(`${to}${one.slice(from.length)}`, held)
  }
  private move(from: string, to: string) {
    const times = [...this.times].filter(([one]) => under(from, one))
    const ids = [...this.ids].filter(([one]) => under(from, one))
    this.copy(from, to)
    this.drop(from)
    for (const [one, when] of times) this.times.set(`${to}${one.slice(from.length)}`, when)
    for (const [one, id] of ids) this.ids.set(`${to}${one.slice(from.length)}`, id)
  }
  private answer(command: string, args: Args): unknown {
    const [path, from, to] = [args.path, args.from, args.to] as [string, string, string]
    const held = this.files.get(path)
    const was = args.was as 'none' | { token?: string } | undefined
    if (
      was &&
      command !== 'land_own' &&
      (held === undefined ? 'none' : this.words(path)) !== (was === 'none' ? was : was.token)
    )
      return { took: false, now: this.now(path) }
    switch (command) {
      case 'start_without_former':
        return 'this start'
      case 'spaces_root':
        return this.root
      case 'list_spaces': {
        const folders = this.children(this.root).filter((one) => this.dirs.has(one) && !nameOf(one).startsWith('.'))
        return folders.map((one) => ({ name: nameOf(one), path: one }))
      }
      case 'read_tree': {
        const root = args.root as string
        if (!this.dirs.has(root)) throw new Error(`${root} is not a folder`)
        return this.tree(root, (args.options as { showHidden?: boolean }).showHidden === true)
      }
      case 'kept_spaces': {
        const home = `${this.root}/.orden`
        const ask = async (command: string, args: Args) => this.invoke(command, args)
        const look = (path: string) => ask('look_note', { path }).catch(() => ({ kind: 'unread' }))
        return (async () => {
          if (!this.has(home)) return { folders: [], retired: { kind: 'gone' } }
          const tree = (await ask('read_tree', { root: home, options: { every: true } })) as Node
          if (tree.unlisted) throw new Error(`${home} could not be read`)
          const folders = tree.children.filter((one) => one.is_dir)
          const read = folders.map(async (folder) => ({
            folder,
            converting: this.has(`${folder.path}/.converting`),
            from: await look(`${folder.path}/.from`),
          }))
          return { folders: await Promise.all(read), retired: await look(`${home}/.retired`) }
        })()
      }
      case 'write_note':
      case 'write_bytes':
        named(path, was)
        this.put(path, (args.content ?? args.bytes) as Held)
        return { took: true, now: { kind: 'unread', token: this.words(path) } }
      case 'write_own':
        this.put(path, args.bytes as Uint8Array)
        break
      case 'land_own': {
        if (!standsAt(held ?? null, args.was as Stood | null)) return false
        if ((args.bytes as Uint8Array).length)
          this.put(path, `${args.whole ? '' : this.words(path)}${words(args.bytes as Uint8Array) ?? ''}`)
        return true
      }
      case 'rewrite_own': {
        const content = words(bytesOf(this.files.get(from) ?? ''))
        if (content === null) return null
        this.put(to, shaped({ content }, args.content as string))
        return { size: bytesOf(this.files.get(to) ?? '').length, reads_as_sent: this.words(to) === args.content }
      }
      case 'look_note':
        return this.now(path)
      case 'read_words':
        return (args.paths as string[]).map((one) => {
          const there = this.files.get(`${String(args.root)}/${one}`)
          return there === undefined ? null : words(bytesOf(there))
        })
      case 'read_file':
        if (held === undefined) throw new Error('no such file')
        return bytesOf(held).slice().buffer
      case 'file_stamp':
        return held === undefined
          ? null
          : { modified: 1, created: 2, ...this.times.get(path), len: bytesOf(held).length }
      case 'set_file_times':
        this.times.set(path, { modified: args.modified as number, created: args.created as number })
        break
      case 'root_identity':
        if (!this.dirs.has(path)) return null
        this.ids.set(path, this.ids.get(path) ?? crypto.randomUUID())
        return this.ids.get(path)
      case 'working_scan': {
        const root = `${String(args.root)}/`
        const listed = [...this.dirs, ...this.files.keys()]
          .filter((one) => one.startsWith(root))
          .map((one) => ({
            path: one,
            dir: this.dirs.has(one),
            size: this.words(one).length,
            mtime: this.changed(one),
            id: one,
          }))
        ;(args.listing as { onmessage: (said: unknown) => void }).onmessage({ listed, done: true })
        break
      }
      case 'unshown_in':
        return this.children(path)
          .filter((one) => this.files.has(one) && nameOf(one).startsWith('.'))
          .map((one) => ({ name: nameOf(one), size: 0, mtime: this.changed(one), hidden: true }))
      case 'path_taken':
      case 'file_there':
        return this.has(path)
      case 'gone_from':
        return (args.names as string[]).filter((name) => !this.has(`${path}/${name}`))
      case 'create_folder':
        this.put(path, null)
        break
      case 'remove_empty_folder':
        if (this.children(path).length) return 'filled'
        this.drop(path)
        break
      case 'delete_note':
        named(path, was)
        this.drop(path)
        return { took: true, now: this.now(path) }
      case 'delete_own':
      case 'delete_folder':
        this.drop(path)
        break
      case 'copy_path':
        this.copy(from, to)
        break
      case 'rename_note':
        this.move(from, to)
        break
      case 'trash_item': {
        const entry = {
          id: crypto.randomUUID(),
          kind: args.kind as string,
          name: nameOf(path),
          from: path,
          trashedAt: 1,
        }
        const listing = args.held as Record<string, number> | undefined
        const known = (one: string) =>
          this.dirs.has(`${path}/${one}`)
            ? listing?.[`${one}/`] !== undefined
            : listing?.[one] === this.changed(`${path}/${one}`)
        if (listing && Object.keys(this.inside(path)).every(known)) {
          this.drop(path)
          return { took: true, now: this.now(path), made: null }
        }
        this.move(path, `${this.root}/.trash/${entry.id}/${entry.name}`)
        this.trash.push(entry)
        return { took: true, now: this.now(path), made: entry }
      }
      case 'list_trash':
        return [...this.trash]
      case 'restore_trash': {
        const entry = this.trash.find((one) => one.id === args.id)
        if (!entry) return null
        this.trash.splice(this.trash.indexOf(entry), 1)
        this.move(`${this.root}/.trash/${entry.id}/${entry.name}`, entry.from)
        this.drop(`${this.root}/.trash/${entry.id}`)
        return entry.from
      }
      case 'copy_trash':
        this.copy(`${this.root}/.trash/${String(args.id)}`, to)
        break
      case 'purge_trash':
        for (const id of args.ids as string[]) {
          this.drop(`${this.root}/.trash/${id}`)
          this.trash.splice(0, Infinity, ...this.trash.filter((one) => one.id !== id))
        }
        break
    }
    return null
  }
}
