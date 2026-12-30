import { tookOr, wasOf } from '@orden/contracts'
import { invoke as crate } from '../../../crate/src/api'
import {
  folderOf,
  joinPath,
  log,
  mustRead,
  nameOf,
  normalise,
  quietly,
  refusedOnDisk,
  samePath,
  withinSpace,
} from '../../../platform/src/api'
import { besideOf } from '../web/commands'
import { TAKEN, type Trashed } from '../web/store'
import { arrivingFrom, below, overOwn, whole } from './bytes'
import type { Arriving, Coming } from './folder'
import { type At, mountOf, mounts } from './roots'
import { owedHome } from './spaces'

type Drop = () => Promise<boolean>
interface Side {
  at(rest: string): string
  holds(rest: string): Promise<boolean>
  all(): Promise<{ rest: string; dir: boolean }[]>
  take(rest: string): Promise<Arriving & { drop: Drop }>
  empty(rest: string): Promise<unknown>
  bring(coming: readonly Coming[]): Promise<void>
}
interface Brought {
  path: string
  was: ReturnType<typeof overOwn>
}
const undone = async (one: Brought) => tookOr(await crate('delete_note', one))
function keptSide({ mount: { folder }, inside }: At, named: string): Side {
  return {
    at: (rest) => `${named}${rest}`,
    holds: (rest) => folder.holds(`${inside}${rest}`),
    all: async () =>
      (await folder.list())
        .filter(({ path }) => path === inside || path.startsWith(`${inside}/`))
        .map(({ path, entry }) => ({ rest: path.slice(inside.length), dir: !entry.key })),
    async take(rest) {
      const path = `${inside}${rest}`
      const seen = await folder.at(path)
      const bytes = await folder.read(path)
      if (!seen || !bytes) throw new Error(`${path} cannot be read`)
      return { bytes, modified: seen.modified, made: seen.made, drop: () => folder.remove(path, seen.modified) }
    },
    empty: (rest) => folder.removeFolder(`${inside}${rest}`, {}),
    bring: (coming) => folder.bring(inside, coming),
  }
}
function diskSide(path: string): Side {
  const under = (top: string, rest: string) => (rest.startsWith('/') ? joinPath(top, rest.slice(1)) : `${top}${rest}`)
  const at = (rest: string) => under(path, rest)
  const holds = (rest: string) => crate('file_there', { path: at(rest) })
  return {
    at,
    holds,
    async all() {
      if (await mustRead('file_stamp', { path }, crate)) return [{ rest: '', dir: false }]
      if (!(await holds(''))) return []
      const inside = whole(await below(path, true))
      return [{ rest: '', dir: true }, ...inside.map((one) => ({ rest: `/${one.path}`, dir: one.dir }))]
    },
    async take(rest) {
      const seen = await crate('look_note', { path: at(rest) })
      const was = { token: seen.kind === 'gone' ? undefined : seen.token }
      const drop = async () => tookOr(await crate('delete_note', { path: at(rest), was })) !== null
      return { ...(await arrivingFrom(at(rest))), drop }
    },
    empty: (rest) => crate('remove_empty_folder', { path: at(rest) }),
    async bring(coming) {
      const refused = refusedOnDisk(coming.map(({ rest }) => nameOf(at(rest))))
      if (refused) throw refused
      const folder = !coming[0]?.take
      const top = folder ? joinPath(folderOf(path), `.${crypto.randomUUID()}.orden.tmp`) : path
      const mine: Brought[] = []
      try {
        for (const { rest, take } of folder ? coming : [...coming].reverse()) {
          const one = under(top, rest)
          if (!take) {
            await crate('create_folder', { path: one })
            continue
          }
          const { bytes, modified, made } = await take()
          const wrote = tookOr(await crate('write_bytes', { path: one, bytes, was: 'none' }))
          if (!wrote) throw new Error(TAKEN)
          mine.push({ path: one, was: overOwn(wasOf(wrote.now)) })
          if (modified)
            await crate('set_file_times', { path: one, modified, created: made }).catch((error: unknown) => {
              log('warn', `${one} is there, without the dates it had - ${String(error)}`)
            })
        }
        if (folder) await crate('rename_note', { from: top, to: path })
      } catch (error) {
        if (folder) await crate('delete_folder', { path: top }).catch(() => undefined)
        else for (const one of mine) await undone(one).catch(quietly)
        throw error
      }
    },
  }
}
export async function takenIn(item: Trashed, { mount, inside }: At): Promise<void> {
  const copy = joinPath(await owedHome(), item.id)
  const clear = () => crate('delete_folder', { path: copy })
  const held = async (): Promise<Coming[]> => {
    await clear()
    await crate('copy_trash', { id: item.id, to: copy })
    const found = whole(await below(copy, true)).filter(({ path }) => path.startsWith(item.name))
    if (!found.some(({ path }) => path === item.name)) throw new Error(`nothing is at ${item.from}`)
    const take = async (path: string) => ({ ...(await arrivingFrom(joinPath(copy, path))), made: undefined })
    return found.map(({ path, dir }) => ({ rest: path.slice(item.name.length), take: dir ? null : () => take(path) }))
  }
  await mount.folder.takeIn({ ...item, from: inside }, held).finally(() => clear().catch(quietly))
}
function inNoSpace(path: string): boolean {
  const at = normalise(path)
  const roots = mounts().map(({ root }) => normalise(root))
  if (roots.some((root) => withinSpace(root, at) !== null)) return false
  return roots.some((root) => {
    const orden = folderOf(folderOf(root))
    return samePath(root, at) || withinSpace(orden, at) !== null || samePath(folderOf(at), folderOf(orden))
  })
}
export async function across(command: string, args: Record<string, unknown>) {
  if (command !== 'rename_note' && command !== 'copy_path') {
    throw new Error(`${command} cannot reach a space Orden keeps and a folder at once`)
  }
  const [from, to] = [String(args.from), String(args.to)]
  for (const path of [from, to]) if (inNoSpace(path)) throw new Error(`${path} is not in a space`)
  const [kept, into] = [mountOf(from), mountOf(to)]
  const source = kept ? keptSide(kept, from) : diskSide(from)
  const target = into ? keptSide(into, to) : diskSide(to)
  const going = await source.all()
  if (!going.length) throw new Error(`nothing is at ${from}`)
  for (const rest of going[0]?.dir ? [] : besideOf(from, kept !== null && args.alone === true)) {
    if (await source.holds(rest)) going.push({ rest, dir: false })
  }
  for (const rest of [...going.map((one) => one.rest), ...besideOf(to)]) {
    if (await target.holds(rest)) throw new Error(TAKEN)
  }
  going.sort((a, b) => a.rest.length - b.rest.length)
  const taken = new Map<string, Drop>()
  const take = async (rest: string) => {
    const { drop, ...arriving } = await source.take(rest)
    taken.set(rest, drop)
    return command === 'copy_path' ? { bytes: arriving.bytes } : arriving
  }
  await target.bring(going.map(({ rest, dir }) => ({ rest, take: dir ? null : () => take(rest) })))
  if (command === 'copy_path') return
  for (const { rest, dir } of going.reverse()) {
    if (dir) await source.empty(rest).catch(() => undefined)
    if (dir || besideOf(`${from}${rest}`).some((end) => taken.has(`${rest}${end}`))) continue
    const gone = await taken
      .get(rest)?.()
      .catch((error: unknown) => {
        log('warn', `${source.at(rest)} has moved to ${target.at(rest)} and could not be removed - ${String(error)}`)
      })
    if (gone) taken.delete(rest)
  }
}
