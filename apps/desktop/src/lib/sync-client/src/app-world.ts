import { OWN_FILE as INBOX_PATH, syncDeletes } from '@orden/sync-core'
import { fileBytes, fileThere, sha256, deviceName, iCloud, isPictureCopy, onDisk } from '../../platform/src/api'
import { keptMounts } from '../../web-backend/src/api'
import { links } from '../../link-index/src/api'
import { holderOf } from '@orden/markdown/pages'
import { scanSpace } from '../../crate/src/api'
import { type SpaceState, windowsPath } from './places'
import { spaceThere } from './root-there'
import { invoke, isDesktop, isNative, joinPath, platform, remote } from './ports'
import { classifier } from './classify'
import { accountOver, type Reading, readingOver, remoteFiles } from './transport'
import type { Disk, FileKind, World } from './world'

export interface Telling {
  holdingWrites(from: string, run: () => Promise<void>, stalled: () => Promise<void>): Promise<void>
  moved(from: string, to: string, kind: FileKind): Promise<void>
  gone(path: string, kind: FileKind, back?: string): Promise<void>
  written(path: string, fresh: boolean): void
  writing?(path: string, text: string, write: () => Promise<unknown>): Promise<unknown>
  spaceOf?(path: string): Pick<SpaceState, 'row' | 'mounted'> | null
}
async function into(telling: Telling, path: string): Promise<void> {
  const space = telling.spaceOf?.(path)
  if (space && !(await spaceThere(space))) throw new Error(`${space.row.root} is not there`)
}
function parentOf(path: string): string {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return at > 0 ? path.slice(0, at) : path
}
const raw = () => (isNative() ? {} : { raw: true })
const stamped = (path: string) =>
  isNative()
    ? onDisk(path)
    : invoke<unknown>('path_exists', { path, ...raw() }).then(
        (there) => there === true,
        () => false,
      )
const seen = (path: string): Promise<boolean> =>
  isNative()
    ? invoke<boolean>('file_there', { path }).catch(() => true)
    : invoke<unknown>('path_exists', { path, ...raw() }).then(
        (there) => there === true,
        () => true,
      )
const thereOrUnsure = (path: string): Promise<boolean> => (isNative() ? fileThere(path) : stamped(path))
function diskOf(telling: Telling): Disk {
  const trashed = async (path: string, kind: FileKind) => {
    const { id } = await invoke<{ id: string }>('trash_item', {
      path,
      kind: kind === 'folder' ? 'folder' : 'note',
      alone: true,
      arrived: true,
    })
    await telling.gone(path, kind, id)
  }
  return {
    read: (path) => invoke<string>('read_note', { path, ...raw() }).catch(() => null),
    async look(path) {
      const text = await invoke<string>('read_note', { path, ...raw() }).catch(() => null)
      if (text !== null) return { kind: 'text', text }
      return (await seen(path)) ? { kind: 'unread' } : { kind: 'gone' }
    },
    async write(path, text) {
      await into(telling, path)
      const fresh = !(await stamped(path))
      await invoke('create_folder', { path: parentOf(path), arrived: true }).catch(() => undefined)
      const write = () => invoke('write_note', { path, content: text, arrived: true })
      await (telling.writing ? telling.writing(path, text, write) : write())
      links.noteSaved(path, text, true)
      telling.written(path, fresh)
    },
    keep: (path, text) =>
      invoke('snapshot_note', { path, content: text }).then(
        () => undefined,
        () => undefined,
      ),
    async move(from, to, kind) {
      await into(telling, to)
      await invoke('create_folder', { path: parentOf(to), arrived: true }).catch(() => undefined)
      const hold = kind === 'file' && holderOf(to) !== null
      await telling.holdingWrites(
        from,
        async () => {
          await invoke('rename_note', {
            from,
            to,
            alone: true,
            arrived: true,
            ...(hold ? { hold } : {}),
            ...raw(),
          })
          await telling.moved(from, to, kind)
        },
        () => Promise.reject(new Error(`${from} has a write that has not answered`)),
      )
    },
    async remove(path, kind) {
      await into(telling, path)
      const words = kind === 'file' ? await invoke<string>('read_note', { path, ...raw() }).catch(() => null) : ''
      if (words?.trim()) await invoke('snapshot_note', { path, content: words }).catch(() => undefined)
      if (!syncDeletes(path, kind) || (words === null && (await thereOrUnsure(path)))) {
        await trashed(path, kind)
        return
      }
      await invoke('delete_note', { path })
      await telling.gone(path, kind)
    },
    trash: async (path) => {
      await into(telling, path)
      await trashed(path, 'file')
    },
    async mkdir(path) {
      await into(telling, path)
      await invoke('create_folder', { path, arrived: true })
    },
    holds,
    folder,
    exists: thereOrUnsure,
    evicted: async (path) => (await iCloud()).evictedHere(path),
  }
}
export const lettingGo = {
  drop: (path: string) => invoke('let_go_note', { path }).then(() => undefined),
}
interface Listed {
  path: string
  is_dir: boolean
  unlisted?: boolean
  children?: Listed[]
}
async function folder(path: string): Promise<boolean> {
  const tree = await invoke<Listed>('read_tree', { root: path, options: { showHidden: true }, ...raw() }).catch(
    () => null,
  )
  if (!tree || tree.unlisted || !tree.is_dir) return false
  if (isNative() || tree.children?.length) return true
  return invoke<unknown>('path_exists', { path: joinPath(path, '.keep'), raw: true }).then(
    (there) => there === true,
    () => false,
  )
}
async function holds(folder: string): Promise<readonly string[] | null> {
  const tree = await invoke<Listed>('read_tree', {
    root: folder,
    options: { showHidden: true, papers: true, every: true },
    ...raw(),
  }).catch(() => null)
  if (!tree || tree.unlisted) return null
  const out: string[] = []
  const walk = (node: Listed): boolean =>
    (node.children ?? []).every((child) => {
      out.push(child.path)
      return !child.unlisted && (!child.is_dir || walk(child))
    })
  return walk(tree) ? out : null
}
async function listed(root: string): Promise<{ path: string; dir: boolean }[] | null> {
  const found = await listedAll(root)
  return found?.filter((one) => one.dir || !isPictureCopy(one.path)) ?? null
}
async function listedAll(root: string): Promise<{ path: string; dir: boolean }[] | null> {
  const slashed = (path: string) => (windowsPath(root) ? path.replace(/\\/g, '/') : path)
  const base = slashed(root).replace(/\/+$/, '')
  const inside = (path: string): string | null => {
    const at = slashed(path)
    return at.startsWith(`${base}/`) ? at.slice(base.length + 1) : null
  }
  const kept = await (await keptMounts()).listedUnder(root)
  if (kept) return kept
  if (isDesktop()) {
    const all = await scanSpace(root).catch(() => null)
    if (all) {
      return all.flatMap((one) => {
        const path = inside(one.path)
        return path === null ? [] : [{ path, dir: one.dir }]
      })
    }
  }
  const tree = await invoke<Listed>('read_tree', {
    root,
    options: { showHidden: false, papers: true },
    ...raw(),
  }).catch(() => null)
  const out: { path: string; dir: boolean }[] = []
  const walk = (node: Listed) => {
    for (const child of node.children ?? []) {
      const path = inside(child.path)
      if (path === null) continue
      out.push({ path, dir: child.is_dir })
      if (child.is_dir) walk(child)
    }
  }
  if (!tree || tree.unlisted) return null
  walk(tree)
  const inbox = `${base}/${INBOX_PATH}`
  if (!out.some((one) => one.path === INBOX_PATH) && (await stamped(inbox).catch(() => false))) {
    out.push({ path: INBOX_PATH, dir: false })
  }
  return out
}
const BYTES = /^\/v2\/(blobs|files)\//
function reachingOf(token: () => string | null, deviceId: () => string | null) {
  return {
    base: remote().base,
    token,
    device: deviceName,
    deviceId,
    fetch: (request: Request) =>
      remote().fetchInTime(request, {}, BYTES.test(new URL(request.url).pathname) ? remote().bytesWithin : undefined),
  }
}
export function readingFor(token: () => string | null, deviceId: () => string | null = () => null): Reading {
  return readingOver(reachingOf(token, deviceId))
}
export function appWorld(
  token: () => string | null,
  telling: Telling,
  deviceId: () => string | null = () => null,
): World {
  const os = platform()
  const reaching = reachingOf(token, deviceId)
  return {
    disk: diskOf(telling),
    account: accountOver(reaching),
    name: deviceName(),
    now: () => Date.now(),
    random: () => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) / 0x100000000,
    digest: (text) => sha256(text),
    join: joinPath,
    foldsCase: os === 'windows' || os === 'macos' || os === 'ios' || os === '',
    platform: os === 'windows' ? 'windows' : os === 'macos' || os === 'ios' ? 'mac' : 'other',
    list: listed,
    classify: classifier(),
    lazy: !isNative(),
    ...(isDesktop() ? { there: spaceThere } : {}),
    blobs: {
      async read(path) {
        return await fileBytes(path).catch(() => null)
      },
      async size(path) {
        const stamp = await invoke<{ len: number } | null>('file_stamp', { path }).catch(() => null)
        return stamp?.len ?? null
      },
      async write(path, bytes) {
        await into(telling, path)
        const fresh = !(await stamped(path))
        await invoke('create_folder', { path: parentOf(path), arrived: true }).catch(() => undefined)
        await invoke('write_bytes', { path, bytes })
        telling.written(path, fresh)
      },
      hash: (bytes) => sha256(bytes),
      ...remoteFiles(reaching),
    },
    async ancestor(id, hash) {
      const session = token()
      if (!session) return null
      const { versions } = await remote()
        .noteVersions(session, id)
        .catch(() => ({ versions: [] }))
      for (const version of versions.slice(0, 20)) {
        const body = await remote()
          .noteVersion(session, id, version.at)
          .catch(() => null)
        if (body && (await sha256(body.content.replace(/\r\n?/g, '\n'))) === hash) return body.content
        if (body && (await sha256(body.content)) === hash) return body.content
      }
      return null
    },
  }
}
