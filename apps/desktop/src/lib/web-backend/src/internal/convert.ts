import { uncounted } from '@orden/markdown/paths'
import { busy } from '../../../ui-kit/src/api'
import {
  absentFrom,
  mustRead,
  rootIdentity,
  locksHere,
  locksWork,
  log,
  joinPath,
  KEPT_HOME,
  lookThrough,
  nameOf,
  type RootId,
  samePath,
  VAULT_MARK,
} from '../../../platform/src/api'
import { invoke as crate } from '../../../crate/src/api'
import { arrivingFrom, below, contents, folderBytes, freeIn, fromDisk, notRead, whole } from './bytes'
import { InternalFolder, parentsOf } from './folder'
import { mountOf } from './roots'
import { CONVERTING, foldsCase, freeName, keptFolders, keptFrom, mountKept } from './spaces'

interface Space {
  id: string
  name: string
  root: string
}
export interface HoldsSpaces {
  readonly spaces: readonly Space[]
  changeSpaces(make: (all: Space[]) => Space[]): void
  holdingUnder(path: string, run: () => Promise<void>): Promise<void>
  fileMoved(from: string, to: string, kind: 'space'): Promise<void>
  persist(): void
  loadTree(): Promise<void>
}
interface Told {
  progress(done: number, total: number): void
  failed(reason: string): void
}
const quiet: Told = { progress: () => undefined, failed: () => undefined }
const FAILED_SHOWN = 20000
const VAULT = [VAULT_MARK, '.obsidian/app.json', '.obsidian/workspace.json', '.obsidian/core-plugins.json']
const AT_ONCE = 500
async function carry(from: string, into: InternalFolder, told: Told, known?: RootId | null): Promise<void> {
  const all = whole(await contents(from, VAULT))
  const had = (await into.list()).map((one) => one.path)
  const keep = new Set<string>()
  for (const { path, dir } of all) {
    const there = into.spelled(path) === path ? into.atNow(path) : null
    const is = there?.key && !dir ? await mustRead('file_stamp', { path: joinPath(from, path) }, crate) : null
    const reads = async () => (await fromDisk(joinPath(from, path))).byteLength
    const same = dir
      ? there?.key === null
      : is && is.modified === there?.modified && (is.len === there.size || (await reads()) === there.size)
    if (same) for (const one of [path, ...parentsOf(path)]) keep.add(one)
  }
  if (known !== undefined) {
    const now = new Set(all.flatMap(({ path }) => [path, ...parentsOf(path)]))
    const [lost, of] = [had.filter((path) => !now.has(path)).length, had.filter((path) => into.atNow(path)?.key).length]
    if (!of || (lost && !absentFrom(known, await rootIdentity(from), { lost, of })))
      throw new Error(`${from} no longer shows what was read from it`)
  }
  const files = all.filter((one) => !one.dir)
  const coming = all.filter(({ path }) => !keep.has(path))
  const gone = had.filter((path) => !keep.has(path))
  let done = files.filter(({ path }) => keep.has(path)).length
  const take = async (path: string) => {
    const arriving = await arrivingFrom(joinPath(from, path))
    told.progress((done += 1), files.length)
    return arriving
  }
  while (coming.length || gone.length) {
    const some = coming.splice(0, AT_ONCE).map(({ path, dir }) => ({ rest: path, take: dir ? null : () => take(path) }))
    await into.bring('', some, gone.splice(0))
  }
}
let turn: Promise<unknown> = Promise.resolve()
const CONVERTING_LOCK = 'orden:converting'
export function convertSpace(ws: HoldsSpaces, id: string, told: Told = quiet): Promise<boolean> {
  const locked = async (): Promise<boolean> => {
    const locks = locksHere()
    if (locks && (await locksWork(locks))) return locks.request(CONVERTING_LOCK, () => converting(ws, id, told))
    log('warn', `${id} stays a folder for now: another window could be moving it in, and no lock would tell`)
    return false
  }
  const mine = turn.then(locked, locked)
  turn = mine.catch(() => undefined)
  return mine
}
interface Half {
  folder: string
  backup: string
  why: string
}
const noted = (from: string, { folder, backup, why }: Half) =>
  crate('write_note', { path: joinPath(folder, CONVERTING), content: `${from}\n${backup}\n${why}\n` })
async function begun(space: Space, ws: HoldsSpaces): Promise<Half> {
  const home = joinPath(await crate<string>('spaces_root'), KEPT_HOME)
  const taken = ws.spaces.filter((one) => one !== space).map((one) => one.name)
  const unread: string[] = []
  for (const { name, path, children } of await keptFolders()) {
    const marker = joinPath(path, CONVERTING)
    const said = await lookThrough(crate, marker)
    if (said.kind === 'unread' && name.startsWith(uncounted(space.name))) unread.push(marker)
    const [from, backup = '', why = ''] = said.kind === 'text' ? said.text.split('\n') : []
    if (from && backup && samePath(from, space.root)) return { folder: path, backup, why }
    if (!from || ws.spaces.some((one) => samePath(one.root, from)) || children?.some((one) => one.name === name))
      taken.push(name)
    else await crate('delete_folder', { path }).catch(() => taken.push(name))
  }
  if (unread.length) throw notRead(unread)
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', ' ')
  const backup = await freeIn(joinPath(home, '.backups'), `${space.name} ${stamp}`)
  for (;;) {
    const free = freeName(space.name, taken)
    taken.push(free)
    const half = { folder: joinPath(home, free), backup, why: '' }
    if (await crate<boolean>('path_taken', { path: half.folder })) continue
    await noted(space.root, half)
    return half
  }
}
async function backedUp(from: string, backup: string): Promise<void> {
  if (await crate<boolean>('path_taken', { path: backup })) return
  const part = `${backup}.part`
  await crate('delete_folder', { path: part })
  await crate('copy_path', { from, to: part })
  await crate('rename_note', { from: part, to: backup })
}
async function converting(ws: HoldsSpaces, id: string, told: Told): Promise<boolean> {
  const space = ws.spaces.find((one) => one.id === id)
  if (!space || mountOf(space.root)) return false
  const from = space.root
  if ((await keptFrom()).includes(from)) return false
  let into: InternalFolder | null = null
  let half: Half | null = null
  const done = { converted: false }
  try {
    const seen = contents(from, VAULT).then(whole)
    if ((await seen.catch(() => null))?.every((one) => one.dir)) {
      log('warn', `${space.name} stays a folder: it shows no file, as a drive that is not connected does`)
      return false
    }
    half = await begun(space, ws)
    await seen
    await backedUp(from, half.backup)
    const { folder } = half
    const name = nameOf(folder)
    const bytes = folderBytes(folder)
    const world = { now: () => Date.now(), key: () => crypto.randomUUID(), foldsCase: foldsCase() }
    into = await InternalFolder.open(folder, bytes, world)
    if (into.now.kind === 'unreadable') {
      into.close()
      for (const one of [0, 1]) await crate('delete_note', { path: joinPath(folder, `.index.${String(one)}.json`) })
      into = await InternalFolder.open(folder, bytes, world)
    }
    const named = new Set((await into.list()).map((one) => one.entry.key))
    const landed = await below(joinPath(folder, '.entries'), true).catch(() => ({ all: [] }))
    if ('all' in landed) for (const { path } of landed.all) if (!named.has(path)) await bytes.remove(path)
    const before = await rootIdentity(from)
    await carry(from, into, told)
    const filling = into
    await ws.holdingUnder(from, async () => {
      await carry(from, filling, quiet, before)
      filling.close()
      const root = await mountKept(folder, name, from)
      done.converted = true
      ws.changeSpaces((all) => all.map((one) => (one.id === space.id ? { ...one, name, root } : one)))
      await ws.fileMoved(from, root, 'space')
      await crate('rehome_snapshots', { from, to: root }).catch(() => 0)
    })
    if (!done.converted) return false
    ws.persist()
    await ws.loadTree()
    return true
  } catch (error) {
    if (done.converted) {
      log('error', `${space.name} was moved, and then: ${String(error)}`)
      return true
    }
    log('error', `${space.name} stays a folder: ${String(error)}`)
    const why = String(error)
      .replace(/\s+/g, ' ')
      .replace(/(\.entries[\\/])\S+/g, '$1')
    if (half?.why === why) return false
    if (half) await noted(from, { ...half, why }).catch(() => undefined)
    told.failed(why)
    return false
  } finally {
    into?.close()
  }
}
export async function convertAll(ws: HoldsSpaces): Promise<void> {
  const done = new Set(await keptFrom())
  const failed: string[] = []
  for (const space of [...ws.spaces]) {
    if (mountOf(space.root) || done.has(space.root)) continue
    const name = space.name
    await busy.run(`Moving ${name} into Orden’s storage`, () =>
      convertSpace(ws, space.id, {
        progress: (did, total) => busy.tell(`${did} of ${total}`),
        failed: () => failed.push(name),
      }),
    )
    busy.tell(null)
  }
  if (failed.length) {
    busy.failed(
      `Could not move ${failed.join(', ')} into Orden’s storage yet. Nothing was lost: they stay folders for now, and Orden tries again the next time it starts.`,
      FAILED_SHOWN,
    )
  }
}
