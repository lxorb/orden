import { OWN_FILE as INBOX_PATH, syncDeletes } from '@orden/sync-core'
import { api, BASE } from '../../accounts/src/api'
import {
  BYTES_WITHIN,
  fetchInTime,
  fileBytes,
  fileHash,
  fileThere,
  look as lookOnDisk,
  sha256,
  deviceName,
  iCloud,
  isPictureCopy,
  onDisk,
  type Standing,
  answered,
  oneLandingAt,
  oneWriteAt,
  readDisk,
  removedOver,
  rootIdentity,
  versionKept,
  writeArrivedOver,
  writeBytesOver,
} from '../../platform/src/api'
import { ancestry } from '../../sync-left/src/api'
import { keptMounts, webInvoke } from '../../web-backend/src/api'
import { links } from '../../link-index/src/api'
import { isBaseTarget } from '@orden/markdown/links'
import { holderOf } from '@orden/markdown/pages'
import { scanSpace } from '../../crate/src/api'
import { windowsPath } from './places'
import { invoke, isDesktop, isNative, joinPath, platform, workspace } from './ports'
import { classifier } from './classify'
import { madeDeviceId } from './made-device'
import { accountOver, type Reading, readingOver, remoteFiles } from './transport'
import { type Read, sentWas, type SyncSignIn, wasOf } from '@orden/contracts'
import { ChangedSince, type Disk, type FileKind, type InList, type World } from './world'

export interface Telling {
  holdingWrites(from: string, run: () => Promise<void>, stalled: () => Promise<void>): Promise<void>
  shows?(from: string, to: string): () => void
  moved(from: string, to: string, kind: FileKind): Promise<void>
  gone(path: string, kind: FileKind, back?: string): Promise<void>
  written(path: string, fresh: boolean): void
  landing?(path: string, run: () => Promise<void>): Promise<void>
  said?(path: string, text: string): void
  left: (path: string) => Promise<boolean>
}
function parentOf(path: string): string {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return at > 0 ? path.slice(0, at) : path
}
const raw = () => (isNative() ? {} : { raw: true })
const standing = (path: string): Promise<Standing> => onDisk(path, !isNative())
const thereOrUnsure = async (path: string): Promise<boolean> =>
  isNative() ? fileThere(path) : (await standing(path)) !== 'gone'
async function look(path: string): Promise<Read> {
  const seen = await lookOnDisk(path, !isNative())
  if (!isNative() || seen.kind !== 'unread' || seen.token) return seen
  await invoke('put_back_note', { path }).catch(() => undefined)
  return lookOnDisk(path)
}
const bringing = (telling: Telling, path: string, was: Read, run: () => Promise<void>): Promise<void> =>
  was.kind === 'gone' && telling.landing ? telling.landing(path, run) : run()
function diskOf(telling: Telling): Disk {
  const acting = <T>(path: string, act: () => Promise<T>, then: (done: T) => unknown) =>
    telling.holdingWrites(
      path,
      async () => {
        await then(await act())
      },
      () => Promise.reject(new Error(`${path} has a write that has not answered`)),
    )
  return {
    look,
    async write(path, text, was) {
      const turnFor = was.kind === 'gone' ? oneLandingAt : oneWriteAt
      let now = was
      await acting(
        path,
        () =>
          bringing(telling, path, was, () =>
            turnFor(path, async (turn) => {
              now = await turn.write(() => writeArrivedOver(path, text, wasOf(was), raw()))
              telling.said?.(path, text)
            }),
          ),
        () => {
          links.noteSaved(path, text, 'arrived')
          telling.written(path, was.kind === 'gone')
        },
      )
      return now
    },
    keep: versionKept,
    async move(from, to, kind) {
      await invoke('create_folder', { path: parentOf(to), arrived: true }).catch(() => undefined)
      const hold = kind === 'file' && holderOf(to) !== null
      await acting(
        from,
        async () => {
          const back = telling.shows?.(from, to)
          try {
            await answered([from, to], () =>
              invoke('rename_note', { from, to, alone: true, arrived: true, ...(hold ? { hold } : {}), ...raw() }),
            )
          } catch (error) {
            back?.()
            throw error
          }
        },
        () => telling.moved(from, to, kind),
      )
    },
    async remove(path, was) {
      const to = syncDeletes(path, 'file') ? 'gone' : 'bin'
      await acting(
        path,
        () => answered([path], () => removedOver(path, was, to, { alone: true, arrived: true })),
        (binned) => (binned ? telling.gone(path, 'file', binned.id) : telling.gone(path, 'file')),
      )
    },
    async rmdir(path) {
      await acting(
        path,
        async () => {
          const left = await answered([path], () => invoke('remove_empty_folder', { path }))
          if (left === 'filled') throw new ChangedSince(path)
        },
        () => telling.gone(path, 'folder'),
      )
    },
    async mkdir(path) {
      await invoke('create_folder', { path, arrived: true })
    },
    holds,
    folder,
    exists: thereOrUnsure,
    goneFrom: (path, names) => invoke('gone_from', { path, names: [...names], ...raw() }).catch(() => []),
    evicted: async (path) => (await iCloud()).evictedHere(path),
  }
}
export const lettingGo = {
  drop: (path: string, was: Read) => webInvoke<boolean>('let_go_note', { path, was: sentWas(wasOf(was)) }),
}
interface Listed {
  path: string
  is_dir: boolean
  unlisted?: boolean
  children?: Listed[]
}
async function folder(path: string): Promise<boolean> {
  const tree = await invoke('read_tree', { root: path, options: { showHidden: true }, ...raw() }).catch(() => null)
  if (!tree || tree.unlisted || !tree.is_dir) return false
  if (isNative() || tree.children.length) return true
  return (await standing(joinPath(path, '.keep'))) === 'there'
}
async function holds(folder: string): Promise<readonly string[] | null> {
  const tree = await invoke('read_tree', {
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
async function listed(root: string): Promise<InList[] | null> {
  const found = await listedAll(root)
  return found?.filter((one) => one.dir || !isPictureCopy(one.path)) ?? null
}
async function listedAll(root: string): Promise<InList[] | null> {
  const slashed = (path: string) => (windowsPath(root) ? path.replace(/\\/g, '/') : path)
  const base = slashed(root).replace(/\/+$/, '')
  const inside = (path: string): string | null => {
    const at = slashed(path)
    return at.startsWith(`${base}/`) ? at.slice(base.length + 1) : null
  }
  const kept = await (await keptMounts()).listedUnder(root)
  if (kept) return kept
  if (isDesktop()) {
    return (await scanSpace(root)).flatMap((one) => {
      const path = inside(one.path)
      return path === null ? [] : [{ path, dir: one.dir, unlisted: one.unlisted }]
    })
  }
  const tree = await invoke('read_tree', {
    root,
    options: { showHidden: false, papers: true },
    ...raw(),
  }).catch(() => null)
  const out: InList[] = []
  const walk = (node: Listed) => {
    for (const child of node.children ?? []) {
      const path = inside(child.path)
      if (path === null) continue
      out.push({ path, dir: child.is_dir, unlisted: child.unlisted })
      if (child.is_dir) walk(child)
    }
  }
  if (!tree || tree.unlisted) return null
  walk(tree)
  const inbox = `${base}/${INBOX_PATH}`
  if (out.some((one) => one.path === INBOX_PATH)) return out
  const stands = await standing(inbox)
  if (stands === 'there') out.push({ path: INBOX_PATH, dir: false })
  return stands === 'unread' ? null : out
}
const BYTES = /^\/v2\/(blobs|files)\//
function reachingOf(signIn: () => SyncSignIn | null, device = () => madeDeviceId(null)) {
  return {
    base: BASE,
    signIn,
    device,
    fetch: (request: Request) =>
      fetchInTime(request, {}, BYTES.test(new URL(request.url).pathname) ? BYTES_WITHIN : undefined),
  }
}
export function readingFor(signIn: () => SyncSignIn | null, device?: () => string): Reading {
  return readingOver(reachingOf(signIn, device))
}
export function appWorld(signIn: () => SyncSignIn | null, telling: Telling, device?: () => string): World {
  const os = platform()
  const reaching = reachingOf(signIn, device)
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
    rootIdentity,
    left: telling.left,
    theirs: (path) => workspace().carried(path),
    carries: (from, to) => workspace().carries(from, to),
    unshownIn: (path) => invoke('unshown_in', { path }).catch(() => null),
    drives: isDesktop(),
    blobs: {
      async read(path, most) {
        return await fileBytes(path, most).catch(() => null)
      },
      async size(path) {
        const read = await readDisk('file_stamp', { path }, invoke)
        return read.kind === 'there' ? read.value.len : null
      },
      async write(path, bytes, was) {
        await bringing(telling, path, was, () =>
          writeBytesOver(invoke, path, bytes, wasOf(was), { arrived: true, ...raw() }).then(() => undefined),
        )
        if (isBaseTarget(path)) {
          const text = new TextDecoder().decode(bytes)
          telling.said?.(path, text)
          links.noteSaved(path, text, 'arrived')
        }
        telling.written(path, was.kind === 'gone')
      },
      hash: (bytes) => sha256(bytes),
      hashOf: (path) => fileHash(path).catch(() => null),
      ...remoteFiles(reaching),
    },
    async said(copies) {
      const session = signIn()
      return session ? (await ancestry()).behind(session, copies).catch(() => null) : null
    },
    async ancestor(id, hash) {
      const session = signIn()
      if (!session) return null
      const { versions } = await api.noteVersions(session, id).catch(() => ({ versions: [] }))
      for (const version of versions.slice(0, 20)) {
        const body = await api.noteVersion(session, id, version.at).catch(() => null)
        if (body && (await sha256(body.content.replace(/\r\n?/g, '\n'))) === hash) return body.content
        if (body && (await sha256(body.content)) === hash) return body.content
      }
      return null
    },
  }
}
