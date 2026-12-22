import { PDF_SIDECAR } from '@orden/markdown/links'
import { joinPath, normalise } from '../../../platform/src/api'
import type { Trashed } from '../web/store'
import type { Piece } from './folder'
import { type Mounted, mountOf, mounts as mounted, PATH_ARGS } from './roots'

async function crate<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('../../../crate/src/api')
  return invoke<T>(command, args)
}
async function web<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { webInvoke } = await import('../web/commands')
  return webInvoke<T>(command, args)
}
function outOf(mount: Mounted, path: string): string {
  const at = normalise(path)
  if (at === mount.web) return mount.root
  if (!at.startsWith(`${mount.web}/`)) return path
  return joinPath(mount.root, at.slice(mount.web.length + 1))
}
interface Entry {
  name: string
  path: string
  children?: Entry[]
}
function treeOut(mount: Mounted, entry: Entry, top: boolean): Entry {
  return {
    ...entry,
    ...(top && normalise(entry.path) === mount.web
      ? {
          name:
            mount.root
              .replace(/[\\/]+$/, '')
              .split(/[\\/]/)
              .pop() ?? entry.name,
        }
      : {}),
    path: outOf(mount, entry.path),
    ...(entry.children ? { children: entry.children.map((one) => treeOut(mount, one, false)) } : {}),
  }
}
function trashedOut(entry: Trashed, mounts: readonly Mounted[]): Trashed {
  for (const mount of mounts) {
    const from = outOf(mount, entry.from)
    if (from !== entry.from) return { ...entry, from }
  }
  return entry
}
async function trash<T>(command: string, args: Record<string, unknown>, mounts: readonly Mounted[]): Promise<T> {
  const kept = (await web<Trashed[]>('list_trash')).map((one) => trashedOut(one, mounts))
  if (command === 'list_trash') {
    const all = [...(await crate<Trashed[]>('list_trash')), ...kept]
    return all.sort((a, b) => b.trashedAt - a.trashedAt) as T
  }
  if (command === 'purge_trash_older_than') {
    const [here, there] = await Promise.all([crate<number>(command, args), web<number>(command, args)])
    return (here + there) as T
  }
  if (!kept.some((one) => one.id === args.id)) return crate<T>(command, args)
  const answer = await web<unknown>(command, args)
  if (command !== 'restore_trash' || typeof answer !== 'string') return answer as T
  for (const mount of mounts) {
    const back = outOf(mount, answer)
    if (back !== answer) return back as T
  }
  return answer as T
}
async function what(path: string): Promise<{ rest: string; dir: boolean }[]> {
  const kept = mountOf(path)
  const beside = [PDF_SIDECAR, '.pdf', `.pdf${PDF_SIDECAR}`]
  if (kept) {
    const top = kept.inside
    const out: { rest: string; dir: boolean }[] = []
    for (const { path: one, entry } of await kept.mount.folder.list()) {
      const rest = one === top ? '' : one.startsWith(`${top}/`) ? one.slice(top.length) : null
      if (rest !== null) out.push({ rest, dir: !entry.key })
      else if (entry.key && beside.some((end) => one === `${top}${end}`)) {
        out.push({ rest: one.slice(top.length), dir: false })
      }
    }
    return out
  }
  if (await crate<unknown>('file_stamp', { path }).catch(() => null)) {
    const out = [{ rest: '', dir: false }]
    for (const end of beside) {
      if (await crate<unknown>('file_stamp', { path: `${path}${end}` }).catch(() => null)) {
        out.push({ rest: end, dir: false })
      }
    }
    return out
  }
  const tree = await crate<Listed>('read_tree', {
    root: path,
    options: { every: true, papers: true, showHidden: true },
  }).catch(() => null)
  if (!tree) return []
  const out: { rest: string; dir: boolean }[] = [{ rest: '', dir: true }]
  const base = path.replace(/\\/g, '/').replace(/\/+$/, '')
  const walk = (node: Listed) => {
    for (const child of node.children ?? []) {
      out.push({ rest: child.path.replace(/\\/g, '/').slice(base.length), dir: child.is_dir })
      if (child.is_dir) walk(child)
    }
  }
  walk(tree)
  return out
}
interface Listed {
  path: string
  is_dir: boolean
  children?: Listed[]
}
function addressed(path: string): { kept: boolean; at: string } {
  const found = mountOf(path)
  if (!found) return { kept: false, at: path }
  return { kept: true, at: found.inside ? `${found.mount.web}/${found.inside}` : found.mount.web }
}
async function across<T>(command: string, args: Record<string, unknown>): Promise<T> {
  if (command !== 'rename_note' && command !== 'copy_path') {
    throw new Error(`${command} cannot reach a space Orden keeps and a folder at once`)
  }
  const from = String(args.from)
  const to = String(args.to)
  const going = (await what(from)).sort((a, b) => a.rest.length - b.rest.length)
  if (!going.length) throw new Error(`nothing is at ${from}`)
  if ((await what(to)).length || (await keptHolds(to))) {
    throw new Error('something already lives there')
  }
  const source = addressed(from)
  const target = addressed(to)
  const join = (base: string, rest: string, kept: boolean) =>
    !rest ? base : kept || !rest.startsWith('/') ? `${base}${rest}` : joinPath(base, rest.slice(1))
  const read = (one: { rest: string }) =>
    source.kept
      ? keptBytes(from, one.rest)
      : crate<ArrayBuffer>('read_file', { path: join(from, one.rest, false) }).then((bytes) => new Uint8Array(bytes))
  const words = new Map<string, Uint8Array>()
  if (target.kept) {
    const { readsAsText } = await import('../web/commands')
    for (const one of going) {
      if (one.dir || !readsAsText(`${to}${one.rest}`)) continue
      const bytes = await read(one)
      if (!isUtf8(bytes)) throw new Error(`${from}${one.rest} is not UTF-8 text`)
      words.set(one.rest, bytes)
    }
  }
  for (const one of going) {
    const into = join(target.at, one.rest, target.kept)
    if (one.dir) {
      await (target.kept ? web : crate)('create_folder', { path: into })
      continue
    }
    const bytes = words.get(one.rest) ?? (await read(one))
    const wrote = await (target.kept ? web : crate)('write_bytes', { path: into, bytes, was: 'none' })
    if (wrote === 'changed') throw new Error('something already lives there')
  }
  if (command === 'copy_path') return undefined as T
  const remove = (call: string, path: string) => (source.kept ? web : crate)(call, { path })
  if (going[0]?.dir && source.kept) {
    await remove('delete_folder', source.at)
    return undefined as T
  }
  if (going[0]?.dir) {
    for (const one of going.filter((each) => !each.dir)) {
      await crate('delete_note', { path: join(from, one.rest, false) })
    }
    const folders = going.filter((each) => each.dir).reverse()
    for (const one of folders) {
      await crate('remove_empty_folder', { path: join(from, one.rest, false) }).catch(() => undefined)
    }
    return undefined as T
  }
  await remove('delete_note', source.at)
  for (const one of going.slice(1)) {
    await remove('delete_note', join(source.at, one.rest, source.kept)).catch(() => undefined)
  }
  return undefined as T
}
const strict = new TextDecoder('utf-8', { fatal: true })
function isUtf8(bytes: Uint8Array): boolean {
  try {
    strict.decode(bytes)
    return true
  } catch {
    return false
  }
}
async function keptHolds(path: string): Promise<boolean> {
  const found = mountOf(path)
  if (!found) return false
  for (const end of ['', PDF_SIDECAR, '.pdf', `.pdf${PDF_SIDECAR}`]) {
    if (await found.mount.folder.holds(`${found.inside}${end}`)) return true
  }
  return false
}
async function keptBytes(path: string, rest: string): Promise<Uint8Array> {
  const found = mountOf(path)
  const bytes = found ? await found.mount.folder.read(`${found.inside}${rest}`) : null
  if (!bytes) throw new Error(`nothing is at ${path}${rest}`)
  return bytes
}
const SPACE_COMMANDS = new Set(['list_spaces', 'create_space', 'rename_space', 'delete_space'])
async function spaces(
  command: string,
  args: Record<string, unknown>,
): Promise<{ done: true; value: unknown } | { done: false }> {
  const kept = await import('./spaces')
  const own = (path: unknown) => typeof path === 'string' && mountOf(path)?.inside === ''
  switch (command) {
    case 'list_spaces':
      return {
        done: true,
        value: await kept.listedWith(await crate<{ name: string; path: string }[]>(command)),
      }
    case 'create_space':
      return { done: true, value: await kept.makeKept(String(args.name)) }
    case 'rename_space':
      if (!own(args.from)) return { done: false }
      return {
        done: true,
        value: await kept.renameKept(String(args.from), String(args.name)),
      }
    case 'delete_space':
    case 'trash_item':
      if (!own(args.path)) return { done: false }
      if (command === 'trash_item' && args.was !== undefined && args.was !== null) return { done: false }
      return {
        done: true,
        value: await kept.removeKept(String(args.path), command === 'delete_space'),
      }
    default:
      return { done: false }
  }
}
export async function internalInvoke<T>(
  command: string,
  args: Record<string, unknown> = {},
  mounts: readonly Mounted[] = mounted(),
): Promise<T> {
  if (command === 'pty_spawn') {
    const asked = typeof args.folder === 'string' ? args.folder : null
    if (asked === null) return crate<T>(command, { ...args, folder: null })
    const { workingFolder } = await import('./work')
    const folder = await workingFolder(asked).catch(() => null)
    return crate<T>(command, { ...args, folder })
  }
  if (command === 'same_pdf') return null as T
  if (
    command === 'list_trash' ||
    command === 'restore_trash' ||
    command === 'purge_trash' ||
    command === 'purge_trash_older_than'
  ) {
    return trash<T>(command, args, mounts)
  }
  if (SPACE_COMMANDS.has(command) || (command === 'trash_item' && args.kind === 'space')) {
    const answer = await spaces(command, args)
    if (answer.done) return answer.value as T
  }
  const inWeb: Record<string, unknown> = { ...args }
  const named = new Set<Mounted | null>()
  for (const key of PATH_ARGS) {
    const value = args[key]
    if (typeof value !== 'string') continue
    const found = mountOf(value)
    named.add(found?.mount ?? null)
    if (found) inWeb[key] = found.inside ? `${found.mount.web}/${found.inside}` : found.mount.web
  }
  if (named.size > 1) {
    if (named.has(null)) return across<T>(command, args)
    return web<T>(command, inWeb)
  }
  const [mount] = [...named]
  if (!mount) return crate<T>(command, args)
  const pathArg = typeof args.path === 'string' ? args.path : args.root
  const at = (typeof pathArg === 'string' ? mountOf(pathArg)?.inside : undefined) ?? ''
  switch (command) {
    case 'read_file': {
      const { start, most } = args as Piece
      const bytes = await mount.folder.read(at, { start, most })
      if (!bytes) throw new Error(`no file at ${String(args.path)}`)
      return bytes.slice().buffer as T
    }
    case 'file_stamp': {
      const entry = await mount.folder.at(at)
      return (entry?.key ? { modified: entry.modified, created: entry.made, len: entry.size } : null) as T
    }
    case 'set_file_times': {
      const { modified, created } = args as { modified: number; created?: number }
      await mount.folder.stamp(at, modified, created)
      return undefined as T
    }
    case 'file_there':
      return (!at || (await mount.folder.at(at)) !== null) as T
    case 'held_at':
      return ((await mount.folder.at(at))?.key ? { root: mount.root, written: mount.root, path: args.path } : null) as T
    case 'root_there':
      return (!at || (await mount.folder.at(at))?.key === null) as T
    case 'root_identity':
      return (at ? null : await mount.folder.identity()) as T
    case 'read_tree': {
      const entry = await mount.folder.at(at)
      if (at && (!entry || entry.key)) throw new Error(`${String(args.root)} is not a folder`)
      const tree = await web<Entry>(command, inWeb)
      return treeOut(mount, tree, true) as T
    }
    case 'trash_item':
    case 'trash_words': {
      const entry = await web<Trashed | 'changed'>(command, inWeb)
      return (entry === 'changed' ? entry : { ...entry, from: outOf(mount, entry.from) }) as T
    }
    default:
      return web<T>(command, inWeb)
  }
}
