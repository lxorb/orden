import type { Entry, Took } from '@orden/contracts'
import { freePath } from '@orden/markdown/paths'
import {
  HALF_SPACE,
  folderOf,
  joinPath,
  log,
  movedTo,
  mustRead,
  nameOf,
  normalise,
  placed,
  samePath,
} from '../../../platform/src/api'
import type { Invoke } from '../../../crate/src/api'
import type { Listing, Trashed } from '../web/store'
import type { Piece } from './folder'
import { type Mounted, mountOf, mounts, PATH_ARGS, rootAt, TRASH_COMMANDS } from './roots'

async function crate<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { asked } = await import('../../../crate/src/api')
  return asked<T>(command, args)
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
function treeOut(mount: Mounted, entry: Entry): Entry {
  return {
    ...entry,
    ...(normalise(entry.path) === mount.web ? { name: nameOf(mount.root) } : {}),
    path: outOf(mount, entry.path),
    children: entry.children.map((one) => treeOut(mount, one)),
  }
}
const outOfAny = (path: string) => mounts().reduce((at, mount) => outOf(mount, at), path)
async function movedIn(): Promise<(path: string) => string | undefined> {
  const { keptCameFrom } = await import('./spaces')
  const came = await keptCameFrom()
  return (path) => came.flatMap(({ root, from }) => (samePath(path, from) ? [] : (movedTo(path, from, root) ?? [])))[0]
}
async function whereKept(entries: readonly Trashed[]): Promise<Trashed[]> {
  const [home, now] = await Promise.all([crate<string>('spaces_root'), movedIn()])
  return entries.map((one) => ({
    ...one,
    from: now(placed(one.from) ? one.from : joinPath(home, one.from)) ?? one.from,
  }))
}
async function putBack(args: Record<string, unknown>): Promise<string> {
  const now = await movedIn()
  const from = await crate<string>('restore_trash', args)
  const lay = now(from)
  if (!lay) return from
  const to = freePath(lay, (path) => {
    const at = mountOf(path)
    return !!at?.mount.folder.atNow(at.inside)
  })
  const { across } = await import('./across')
  return across('rename_note', { from, to }).then(
    () => to,
    (error: unknown) => {
      log('warn', `${from} is back, and not in the space Orden keeps - ${String(error)}`)
      return from
    },
  )
}
async function trash<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const kept = (await web<Trashed[]>('list_trash')).map((one) => ({ ...one, from: outOfAny(one.from) }))
  if (command === 'list_trash') {
    const all = [...(await whereKept((await mustRead('list_trash', undefined, crate as Invoke)) ?? [])), ...kept]
    return all.sort((a, b) => b.trashedAt - a.trashedAt) as T
  }
  if (command !== 'restore_trash') {
    await Promise.all([crate(command, args), web(command, args)])
    return undefined as T
  }
  if (!kept.some((one) => one.id === args.id)) return (await putBack(args)) as T
  const answer = await web<unknown>(command, args)
  return (typeof answer === 'string' ? outOfAny(answer) : answer) as T
}
export async function internalInvoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  if (command === 'pty_spawn') {
    const asked = typeof args.folder === 'string' ? args.folder : null
    if (asked === null) return crate<T>(command, { ...args, folder: null })
    const { workingFolder } = await import('./work')
    const folder = await workingFolder(asked).catch(() => null)
    return crate<T>(command, { ...args, folder })
  }
  if (command === 'same_pdf') return null as T
  if (TRASH_COMMANDS.has(command)) return trash<T>(command, args)
  const spaces = () => import('./spaces')
  if (command === 'list_spaces') return (await spaces()).listedWith(await crate(command)) as T
  if (command === 'create_space') return (await spaces()).makeKept(String(args.name)) as T
  if (HALF_SPACE.test(String(args.path))) {
    if (command === 'create_folder') return (await spaces()).makeHalf(String(args.path)) as T
    if (command === 'delete_folder') return (await spaces()).dropHalf(String(args.path)) as T
  }
  const own = [args.from, args.path].find((path): path is string => typeof path === 'string' && rootAt(path) !== null)
  if (own !== undefined) {
    if (command === 'rename_space') return (await spaces()).renameKept(own, String(args.name)) as T
    if (command === 'trash_item' && args.kind === 'space' && (args.was ?? null) === null)
      return (await spaces()).removeKept(own, args.held as Listing | undefined) as T
  }
  const inWeb: Record<string, unknown> = { ...args }
  const named = new Set<Mounted | null>()
  for (const key of PATH_ARGS) {
    const value = args[key]
    if (typeof value !== 'string') continue
    const found = mountOf(value)
    named.add(found?.mount ?? null)
    if (found) inWeb[key] = found.web
  }
  if (named.size > 1) {
    const { across } = await import('./across')
    await across(command, args)
    return undefined as T
  }
  const [mount] = [...named]
  if (!mount) return crate<T>(command, args)
  const { fresh } = (args.was ?? {}) as { fresh?: unknown }
  if (typeof fresh === 'string') inWeb.was = { ...(args.was as object), fresh: mountOf(fresh)?.web ?? fresh }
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
    case 'held_at':
      return ((await mount.folder.at(at))?.key ? { root: mount.root, written: mount.root, path: args.path } : null) as T
    case 'unshown_in':
      return (await mount.folder.list()).flatMap(({ path, entry: { key, size, modified } }) =>
        key && folderOf(path) === at ? [{ name: nameOf(path), size, mtime: modified, hidden: false }] : [],
      ) as T
    case 'root_there':
      return (!at || (await mount.folder.at(at))?.key === null) as T
    case 'root_identity':
      return (at ? null : await mount.folder.identity()) as T
    case 'read_tree':
      return treeOut(mount, await web<Entry>(command, inWeb)) as T
    case 'fresh_folder':
      return outOf(mount, await web<string>(command, inWeb)) as T
    case 'trash_item': {
      const answer = await web<Took<Trashed>>(command, inWeb)
      return (answer.made ? { ...answer, made: { ...answer.made, from: outOf(mount, answer.made.from) } } : answer) as T
    }
    case 'trash_words': {
      const entry = await web<Trashed>(command, inWeb)
      return { ...entry, from: outOf(mount, entry.from) } as T
    }
    default:
      return web<T>(command, inWeb)
  }
}
