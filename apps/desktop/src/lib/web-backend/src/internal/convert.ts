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
  VAULT_MARK,
} from '../../../platform/src/api'
import { invoke as crate } from '../../../crate/src/api'
import { arrivingFrom, contents, folderBytes, freeIn } from './bytes'
import { type Coming, InternalFolder, parentsOf } from './folder'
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
interface Stamp {
  modified: number
  len: number
}
const VAULT = [VAULT_MARK, '.obsidian/app.json', '.obsidian/workspace.json', '.obsidian/core-plugins.json']
async function coming(
  root: string,
  only: ReadonlySet<string> | null,
  stamps: Map<string, Stamp | null>,
  told: Told = quiet,
): Promise<Coming[]> {
  const all = (await contents(root, VAULT)).filter((one) => !only || only.has(one.path))
  const total = all.filter((one) => !one.dir).length
  return all.map(({ path, dir }) => ({
    rest: path,
    take: dir
      ? null
      : async () => {
          const at = joinPath(root, path)
          stamps.set(path, await mustRead('file_stamp', { path: at }, crate))
          const arriving = await arrivingFrom(at)
          told.progress(stamps.size, total)
          return arriving
        },
  }))
}
async function backedUp(from: string, name: string): Promise<string> {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', ' ')
  const backups = joinPath(joinPath(await crate<string>('spaces_root'), KEPT_HOME), '.backups')
  const at = await freeIn(backups, `${name} ${stamp}`)
  await crate('copy_path', { from, to: at })
  return at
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
async function begun(from: string): Promise<{ taken: string[]; half: string | null; backup: string | null }> {
  const found = { taken: [] as string[], half: null as string | null, backup: null as string | null }
  for (const { name, path } of await keptFolders()) {
    const said = await lookThrough(crate, joinPath(path, CONVERTING))
    const [was, backup] = said.kind === 'text' ? said.text.split('\n') : []
    if (was !== from) found.taken.push(name)
    else Object.assign(found, { half: path, backup: backup?.trim() ?? null })
  }
  return found
}
async function converting(ws: HoldsSpaces, id: string, told: Told): Promise<boolean> {
  const space = ws.spaces.find((one) => one.id === id)
  if (!space || mountOf(space.root)) return false
  const from = space.root
  if ((await keptFrom()).includes(from)) return false
  if ((await contents(from, VAULT).catch(() => null))?.every((one) => one.dir)) {
    log('warn', `${space.name} stays a folder: it shows no file, as a drive that is not connected does`)
    return false
  }
  const home = joinPath(await crate<string>('spaces_root'), KEPT_HOME)
  const found = await begun(from)
  const taken = [...found.taken, ...ws.spaces.filter((one) => one !== space).map((one) => one.name)]
  let backup = found.backup
  try {
    if (!backup || !(await crate<boolean>('path_taken', { path: backup }).catch(() => false)))
      backup = await backedUp(from, space.name)
    if (found.half) await crate('delete_folder', { path: found.half })
  } catch (error) {
    const reason = `it could not be made ready: ${String(error)}`
    log('error', `${space.name} stays a folder: ${reason}`)
    told.failed(reason)
    return false
  }
  let name: string
  let folder: string
  do {
    name = freeName(space.name, taken)
    folder = joinPath(home, name)
    taken.push(name)
  } while (await crate<boolean>('path_taken', { path: folder }))
  const marker = joinPath(folder, CONVERTING)
  await crate('write_note', { path: marker, content: `${from}\n${backup}\n` })
  const world = { now: () => Date.now(), key: () => crypto.randomUUID(), foldsCase: foldsCase() }
  const into = await InternalFolder.open(folder, folderBytes(folder), world)
  try {
    const before = await rootIdentity(from)
    const stamps = new Map<string, Stamp | null>()
    await into.bring('', await coming(from, null, stamps, told))
    const known = stamps.size ? before : null
    const done = { converted: false }
    await ws.holdingUnder(from, async () => {
      const now = await contents(from, VAULT)
      const changed = new Set<string>()
      for (const one of now) {
        if (one.dir) continue
        const was = stamps.get(one.path)
        const is = await mustRead('file_stamp', { path: joinPath(from, one.path) }, crate)
        if (!is || is.modified !== was?.modified || is.len !== was.len) changed.add(one.path)
      }
      for (const one of now) if (one.dir && (await into.at(one.path))?.key !== null) changed.add(one.path)
      const there = new Set(now.flatMap(({ path }) => [path, ...parentsOf(path)]))
      const lost = (await into.list()).map((one) => one.path).filter((path) => !there.has(path))
      const missed = { lost: lost.length, of: stamps.size }
      if ((lost.length || !stamps.size) && !absentFrom(known, await rootIdentity(from), missed)) {
        throw new Error(`${from} no longer shows what was read from it`)
      }
      for (const path of [...lost, ...changed]) await into.remove(path)
      await into.bring('', await coming(from, changed, stamps))
      into.close()
      const root = await mountKept(folder, name, from)
      await crate('delete_note', { path: marker })
      ws.changeSpaces((all) => all.map((one) => (one.id === space.id ? { ...one, name, root } : one)))
      await ws.fileMoved(from, root, 'space')
      await crate('rehome_snapshots', { from, to: root }).catch(() => 0)
      done.converted = true
    })
    if (!done.converted) return false
    ws.persist()
    await ws.loadTree()
    return true
  } catch (error) {
    into.close()
    await crate('delete_folder', { path: folder }).catch(() => undefined)
    log('error', `${space.name} stays a folder: ${String(error)}`)
    told.failed(String(error))
    return false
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
