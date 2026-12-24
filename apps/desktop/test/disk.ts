import { freePath } from '@orden/markdown/paths'
import { scanNote } from '@orden/scan/note'
import { tokenOf, withLook } from './look'
export interface Entry {
  name: string
  path: string
  is_dir: boolean
  modified: number
  created: number
  children: Entry[]
}
const text = (value: unknown) => (typeof value === 'string' ? value : '')
export class Disk {
  readonly files = new Map<string, string>()
  readonly folders = new Set<string>()
  readonly unreadable = new Set<string>()
  readonly sent: string[] = []
  drive = 'disk'
  spaces: readonly string[] | null = null
  private readonly trash = new Map<string, { path: string; files: [string, string][]; folders: string[] }>()
  constructor(public folds = false) {}
  spelled(path: string): string | null {
    if (this.files.has(path) || this.folders.has(path)) return path
    if (!this.folds) return null
    const wanted = path.toLowerCase()
    for (const one of [...this.files.keys(), ...this.folders]) {
      if (one.toLowerCase() === wanted) return one
    }
    return null
  }
  private under(one: string, root: string): boolean {
    const a = this.folds ? one.toLowerCase() : one
    const b = this.folds ? root.toLowerCase() : root
    return a === b || a.startsWith(`${b}/`)
  }
  reset() {
    this.files.clear()
    this.folders.clear()
    this.unreadable.clear()
    this.trash.clear()
    this.sent.length = 0
    this.drive = 'disk'
  }
  invoke = withLook((command: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    const path = text(args.path)
    this.sent.push(`${command} ${path || text(args.from) || text(args.root)}`)
    try {
      return Promise.resolve(this.answer(command, args, path))
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
  private overWas(path: string, was: unknown): 'changed' | null {
    const at = this.spelled(path)
    if (was === 'none') {
      if (at !== null) return 'changed'
      const folder = path.slice(0, path.lastIndexOf('/'))
      if (!this.holdsUnder(folder)) throw new Error(`could not create ${path}: no folder ${folder}`)
      return null
    }
    const token = (was as { token?: unknown }).token
    const held = at === null ? undefined : this.files.get(at)
    return held !== undefined && typeof token === 'string' && token === tokenOf(held) ? null : 'changed'
  }
  private written(path: string, args: Record<string, unknown>, words: string): string | null | undefined {
    if (args.was !== undefined && args.was !== null) {
      if (this.overWas(path, args.was) === 'changed') return 'changed'
      this.files.set(this.spelled(path) ?? path, words)
      return null
    }
    const fresh = text(args.fresh)
    if (!fresh) {
      this.files.set(this.spelled(path) ?? path, words)
      return undefined
    }
    const folder = fresh.slice(0, fresh.lastIndexOf('/'))
    const held = (name: string) =>
      [...this.files.keys(), ...this.folders].some((one) => this.under(one, `${folder}/${name}`))
    const asked = fresh.slice(folder.length + 1)
    if (args.taken === 'refuse' && held(asked)) return null
    const name = freePath(asked, held)
    this.files.set(`${folder}/${name}${path.slice(fresh.length)}`, words)
    return `${name}${path.slice(fresh.length)}`
  }
  private holdsUnder(path: string): boolean {
    return [...this.files.keys(), ...this.folders].some((one) => this.under(one, path))
  }
  private answer(command: string, args: Record<string, unknown>, path: string): unknown {
    switch (command) {
      case 'held_at':
        return { root: '', written: '', path }
      case 'read_note': {
        const at = this.spelled(path)
        const held = at === null ? undefined : this.files.get(at)
        if (held === undefined) throw new Error(`no such note: ${path}`)
        if (at !== null && this.unreadable.has(at)) throw new Error(`not words: ${path}`)
        return held
      }
      case 'write_note':
        return this.written(path, args, text(args.content))
      case 'write_bytes':
        return this.written(
          path,
          args,
          args.bytes instanceof Uint8Array ? String.fromCharCode(...args.bytes) : atob(text(args.base64)),
        )
      case 'create_folder':
        this.folders.add(path)
        return undefined
      case 'fresh_folder': {
        let at = path
        for (let number = 2; this.spelled(at) !== null || this.holdsUnder(at); number += 1) at = `${path} ${number}`
        this.folders.add(at)
        return at
      }
      case 'rename_note': {
        const from = this.spelled(text(args.from))
        const to = text(args.to)
        if (from === null) throw new Error('nothing to rename')
        const taken = this.spelled(to)
        if (taken !== null && taken !== from) throw new Error('something already lives there')
        for (const [one, words] of [...this.files]) {
          if (!this.under(one, from)) continue
          this.files.delete(one)
          this.files.set(to + one.slice(from.length), words)
        }
        for (const one of [...this.folders]) {
          if (!this.under(one, from)) continue
          this.folders.delete(one)
          this.folders.add(to + one.slice(from.length))
        }
        return undefined
      }
      case 'delete_note':
      case 'delete_folder':
      case 'remove_empty_folder': {
        if (args.was !== undefined && args.was !== null && this.overWas(path, args.was) === 'changed') return 'changed'
        const at = this.spelled(path) ?? path
        const held = [...this.files.keys(), ...this.folders].some((one) => one !== at && this.under(one, at))
        if (command === 'remove_empty_folder' && held) return 'filled'
        for (const one of [...this.files.keys()]) if (this.under(one, at)) this.files.delete(one)
        for (const one of [...this.folders]) if (this.under(one, at)) this.folders.delete(one)
        return undefined
      }
      case 'trash_item': {
        if (args.was !== undefined && args.was !== null && this.overWas(path, args.was) === 'changed') return 'changed'
        const at = this.spelled(path) ?? path
        const id = `trash-${this.trash.size + 1}`
        const files = [...this.files].filter(([one]) => this.under(one, at))
        const folders = [...this.folders].filter((one) => this.under(one, at))
        this.trash.set(id, { path: at, files, folders })
        for (const [one] of files) this.files.delete(one)
        for (const one of folders) this.folders.delete(one)
        return { id }
      }
      case 'list_trash':
        return [...this.trash].map(([id, kept]) => ({ id, from: kept.path }))
      case 'restore_trash': {
        const kept = this.trash.get(text(args.id))
        if (!kept) throw new Error('not in the trash')
        for (const one of kept.folders) this.folders.add(one)
        for (const [one, words] of kept.files) this.files.set(one, words)
        this.trash.delete(text(args.id))
        return kept.path
      }
      case 'read_tree': {
        const root = text(args.root)
        const folder = this.folders.has(root) || [...this.files.keys()].some((one) => one.startsWith(`${root}/`))
        if (!folder) throw new Error('root is not a directory')
        const options = (args.options ?? {}) as { showHidden?: boolean }
        return this.listing(text(args.root), options.showHidden === true)
      }
      case 'file_stamp':
        return this.files.has(this.spelled(path) ?? '') ? { modified: 1, len: 1 } : null
      case 'path_exists':
      case 'file_there':
        return this.spelled(path) !== null || this.holdsUnder(path)
      case 'list_spaces': {
        const inside = [...this.folders, ...this.files.keys()].flatMap((one) => /^\/spaces\/[^/]+/.exec(one)?.[0] ?? [])
        return (this.spaces ?? [...new Set(inside)]).map((one) => ({
          name: one.slice(one.lastIndexOf('/') + 1),
          path: one,
        }))
      }
      case 'scan_links': {
        const root = `${text(args.root)}/`
        const inside = [...this.files].filter(([one]) => one.startsWith(root))
        const notes = inside.filter(([one]) => one.endsWith('.md'))
        return {
          notes: notes.map(([one, words]) => scanNote(one.slice(root.length), words)),
          files: inside.filter(([one]) => !one.endsWith('.md')).map(([one]) => one.slice(root.length)),
        }
      }
      case 'root_there':
        return !this.files.has(this.spelled(path) ?? '') && this.holdsUnder(path)
      case 'root_identity':
        return this.holdsUnder(path) ? this.drive : null
      default:
        return undefined
    }
  }
  listing(root: string, hidden = true): Entry {
    const entry = (at: string, folder: boolean): Entry => ({
      name: at.slice(at.lastIndexOf('/') + 1),
      path: at,
      is_dir: folder,
      modified: 0,
      created: 0,
      children: [],
    })
    const tree = entry(root, true)
    const at = new Map<string, Entry>([[root, tree]])
    const folderFor = (path: string): Entry => {
      const found = at.get(path)
      if (found) return found
      const made = entry(path, true)
      at.set(path, made)
      folderFor(path.slice(0, path.lastIndexOf('/'))).children.push(made)
      return made
    }
    const shown = (path: string) =>
      hidden ||
      !path
        .slice(root.length + 1)
        .split('/')
        .some((step) => step.startsWith('.'))
    for (const path of [...this.folders].sort()) if (path.startsWith(`${root}/`) && shown(path)) folderFor(path)
    for (const path of [...this.files.keys()].sort()) {
      if (!path.startsWith(`${root}/`)) continue
      if (!shown(path)) continue
      folderFor(path.slice(0, path.lastIndexOf('/'))).children.push(entry(path, false))
    }
    const order = (one: Entry): Entry => ({
      ...one,
      children: [...one.children].sort((a, b) => (a.is_dir === b.is_dir ? 0 : a.is_dir ? -1 : 1)).map(order),
    })
    return order(tree)
  }
}
export function memoryStorage(store = new Map<string, string>(), room = Infinity): Storage {
  const methods: Storage = {
    get length() {
      return store.size
    },
    key: (index) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > room) throw new DOMException('full', 'QuotaExceededError')
      store.set(key, value)
    },
    removeItem: (key) => void store.delete(key),
    clear: () => store.clear(),
  }
  return new Proxy(Object.create(methods) as Storage, {
    ownKeys: () => [...store.keys()],
    getOwnPropertyDescriptor: (_, key) => {
      const value = store.get(String(key))
      return value === undefined ? undefined : { value, writable: true, enumerable: true, configurable: true }
    },
  })
}
export const freshAnswer = (args?: Record<string, unknown>): string | undefined =>
  typeof args?.fresh === 'string' ? String(args.path).slice(args.fresh.lastIndexOf('/') + 1) : undefined
