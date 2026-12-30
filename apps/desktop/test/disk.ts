import { freePath } from '@orden/markdown/paths'
import { scanNote, scanShortcut } from '@orden/scan/note'
import { freshOf, mustBeOwn, tokenOf, withLook } from './look'
export interface Entry {
  name: string
  path: string
  is_dir: boolean
  modified: number
  created: number
  children: Entry[]
}
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const latin = (bytes: Uint8Array) => String.fromCharCode(...bytes)
export class Disk {
  readonly files = new Map<string, string>()
  readonly folders = new Set<string>()
  readonly unreadable = new Set<string>()
  readonly sent: string[] = []
  readonly versions = new Map<string, string>()
  drive = 'disk'
  spaces: readonly string[] | null = null
  readonly trash = new Map<string, { path: string; files: [string, string][]; folders: string[] }>()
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
  asked(command: string): string[] {
    return this.sent.filter((one) => one.startsWith(`${command} `)).map((one) => one.slice(command.length + 1))
  }
  reset() {
    this.files.clear()
    this.folders.clear()
    this.unreadable.clear()
    this.trash.clear()
    this.sent.length = 0
    this.versions.clear()
    this.drive = 'disk'
  }
  invoke = withLook((command: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    const path = text(args.path)
    if (command !== 'write_log') this.sent.push(`${command} ${path || text(args.from) || text(args.root)}`)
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
    const fresh = freshOf(args)
    if (!fresh) {
      if (this.overWas(path, args.was) === 'changed') return 'changed'
      this.files.set(this.spelled(path) ?? path, words)
      return null
    }
    const folder = fresh.slice(0, fresh.lastIndexOf('/'))
    const held = (name: string) =>
      [...this.files.keys(), ...this.folders].some((one) => this.under(one, `${folder}/${name}`))
    const asked = fresh.slice(folder.length + 1)
    if (mustBeOwn(args) && held(asked)) return null
    const name = freePath(asked, held)
    this.files.set(`${folder}/${name}${path.slice(fresh.length)}`, words)
    return `${name}${path.slice(fresh.length)}`
  }
  private trashFollows(from: string, to: string) {
    const now = (one: string) => (one.startsWith(`${from}/`) ? to + one.slice(from.length) : one)
    for (const [id, { path, files, folders }] of this.trash)
      this.trash.set(id, {
        path: now(path),
        files: files.map(([one, words]) => [now(one), words]),
        folders: folders.map(now),
      })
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
      case 'snapshot_note':
        return void this.versions.set(path, text(args.content))
      case 'write_note': {
        const crlf = /^[^\n]*\r\n/.test(this.files.get(this.spelled(path) ?? '') ?? '')
        const words = text(args.content)
        return this.written(path, args, crlf ? words.replace(/\r?\n/g, '\r\n') : words)
      }
      case 'write_bytes':
        return this.written(path, args, args.bytes instanceof Uint8Array ? latin(args.bytes) : atob(text(args.base64)))
      case 'save_asset': {
        const kept = `${text(args.folder)}/${text(args.name)}`
        this.files.set(`${text(args.notePath).replace(/\/[^/]*$/, '')}/${kept}`, latin(args.bytes as Uint8Array))
        return kept
      }
      case 'create_space':
        this.folders.add(`/spaces/${text(args.name)}`)
        return { name: args.name, path: `/spaces/${text(args.name)}` }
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
        this.trashFollows(from, to)
        return undefined
      }
      case 'copy_path': {
        const [from, to] = [text(args.from), text(args.to)]
        if (this.holdsUnder(to)) throw new Error('something already lives there')
        const goes = (one: string) => (this.under(one, from) ? [to + one.slice(from.length)] : [])
        for (const [one, words] of [...this.files]) for (const at of goes(one)) this.files.set(at, words)
        for (const one of [...this.folders]) for (const at of goes(one)) this.folders.add(at)
        return undefined
      }
      case 'delete_note':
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
        const listed = args.held as Record<string, number> | undefined
        const whole = listed && files.every(([one]) => one.slice(at.length + 1) in listed)
        if (!whole) this.trash.set(id, { path: at, files, folders })
        for (const [one] of files) this.files.delete(one)
        for (const one of folders) this.folders.delete(one)
        return whole ? null : { id }
      }
      case 'trash_follows':
        this.trashFollows(text(args.from), text(args.to))
        return undefined
      case 'list_trash':
        return [...this.trash].map(([id, kept]) => ({ id, from: kept.path }))
      case 'restore_trash': {
        const kept = this.trash.get(text(args.id))
        if (!kept) return null
        const above = kept.path.split('/').slice(1, -1)
        for (const n of above.keys()) this.folders.add(`/${above.slice(0, n + 1).join('/')}`)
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
        const notes = inside.flatMap(([one, words]) => {
          const scan = one.endsWith('.md') ? scanNote : one.endsWith('.url') ? scanShortcut : null
          return scan ? [scan(one.slice(root.length), words)] : []
        })
        const files = inside.map(([one]) => one.slice(root.length)).filter((one) => !one.endsWith('.md'))
        return { notes, files }
      }
      case 'root_there':
        return !this.files.has(this.spelled(path) ?? '') && this.holdsUnder(path)
      case 'root_identity':
        return !this.files.has(path) && this.holdsUnder(path) ? this.drive : null
      case 'web_downloads':
        return []
      case 'own_place':
        return args.which === 'scratchpad' ? '/app/Scratchpad.md' : undefined
      case 'spaces_root':
        return '/spaces'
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
export function freshAnswer(args?: Record<string, unknown>): string | undefined {
  const fresh = freshOf(args)
  return fresh === undefined ? undefined : String(args?.path).slice(fresh.lastIndexOf('/') + 1)
}
