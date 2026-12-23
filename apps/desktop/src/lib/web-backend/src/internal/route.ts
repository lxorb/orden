import type { Invoke } from '@orden/contracts'
import { joinPath, mustRead, normalise } from '../../../platform/src/api'
import type { Trashed } from '../web/store'
import type { Piece } from './folder'
import { type Mounted, mountOf, mounts as mounted, PATH_ARGS } from './roots'

const crate: Invoke = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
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
    const all = [...((await mustRead('list_trash', undefined, crate)) ?? []), ...kept]
    return all.sort((a, b) => b.trashedAt - a.trashedAt) as T
  }
  if (command !== 'restore_trash') {
    await Promise.all([crate(command, args), web(command, args)])
    return undefined as T
  }
  if (!kept.some((one) => one.id === args.id)) return crate<T>(command, args)
  const answer = await web<unknown>(command, args)
  if (typeof answer !== 'string') return answer as T
  for (const mount of mounts) {
    const back = outOf(mount, answer)
    if (back !== answer) return back as T
  }
  return answer as T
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
    const { across } = await import('./across')
    await across(command, args, web, crate)
    return undefined as T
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
    case 'fresh_folder':
      return outOf(mount, await web<string>(command, inWeb)) as T
    case 'trash_item':
    case 'trash_words': {
      const entry = await web<Trashed | 'changed'>(command, inWeb)
      return (entry === 'changed' ? entry : { ...entry, from: outOf(mount, entry.from) }) as T
    }
    default:
      return web<T>(command, inWeb)
  }
}
