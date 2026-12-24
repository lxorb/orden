import { type PickedFile, untilLoaded } from '@orden/contracts'
import { freePath } from '@orden/markdown/paths'
import { message, prompt } from '../../ui-kit/src/api'
import { fileAsking, fileClipboard, notices, SHARED_TO_READ, workspace } from '../../workspace/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { folderOf, nameOf, invoke, joinPath, within } from '../../platform/src/api'
import type { Outside, OutsideStep, OutsideTicket } from '../../file-undo/src/api'
import {
  type Clash,
  clashesIn,
  deleteForGood,
  type Failed,
  listFolder,
  makeIn,
  peekAt,
  renameTo,
  transfer,
  trashPaths,
  type Trashing,
} from './commands'
import { parentOf } from './crumbs'
import { leftOf } from './follow'
import { jobs, labelled } from './jobs.svelte'
import { inASpace } from './open'
import { crossing } from './renaming'
import { undoOutside } from './undo'
import type { ExplorerView } from './view.svelte'

type Tell = (said: string) => void
const MOST_BROUGHT = 48 * 1024 * 1024
export function record(steps: readonly OutsideStep[]) {
  workspace.undone.record(...steps.map((step) => ({ kind: 'outside' as const, ...step })))
}
const inTrash = (tickets: readonly OutsideTicket[]): OutsideStep[] =>
  tickets.map((ticket) => ({ op: 'trashed', ticket }))
const split = (paths: readonly string[]): { inside: string[]; outside: string[] } => ({
  inside: paths.filter((one) => inASpace(one)),
  outside: paths.filter((one) => !inASpace(one)),
})
function refused(view: ExplorerView, folder: string): string | null {
  if (!canWriteAt(folder)) return SHARED_TO_READ
  if (inASpace(folder)) return null
  return view.listing?.refused.find((one) => within(one.path, folder) !== null)?.said ?? null
}
export const landsIn = (view: ExplorerView, folder: string): boolean => refused(view, folder) === null
export const changeable = (view: ExplorerView): boolean => !!view.listing && landsIn(view, view.listing.path)
export const otherFolder = (others: readonly ExplorerView[]): string | null =>
  others.find((one) => changeable(one))?.listing?.path ?? null
export function takesChanges(view: ExplorerView, folder = view.listing?.path): boolean {
  const said = folder === undefined ? '' : refused(view, folder)
  if (said) view.tell(said)
  return said === null
}
export const takenNames = (names: readonly string[]): Set<string> => new Set(names.map((one) => one.toLowerCase()))
export const freeName = (taken: ReadonlySet<string>, name: string): string =>
  freePath(name, (candidate) => taken.has(candidate.toLowerCase()))
export async function newFolder(view: ExplorerView) {
  const folder = view.listing?.path
  if (!folder || !takesChanges(view)) return
  try {
    let path: string
    if (inASpace(folder)) {
      path = await invoke<string>('fresh_folder', { path: joinPath(folder, 'New folder') })
      workspace.undone.record({ kind: 'create', path, folder: true })
      await workspace.loadTree()
    } else {
      path = await makeIn(folder, 'New folder', false)
      record([{ op: 'made', path }])
    }
    view.pickPath(path, true)
    await view.reload()
  } catch (error) {
    view.tell(message(error, 'could not make the folder'))
  }
}
export async function renamePath(view: ExplorerView, from: string, name: string, tell: Tell = view.tell) {
  const clean = name.trim()
  if (!clean || clean === nameOf(from) || !takesChanges(view)) return
  try {
    if (inASpace(from)) await workspace.rename(from, clean)
    else record([{ op: 'moved', from, to: await renameTo(from, clean) }])
    await view.reload()
  } catch (error) {
    tell(message(error, 'could not rename this'))
  }
}
const stayedSaid = (failed: readonly Failed[]): string => failed.map((one) => one.why).join('; ')
type Verb = 'Move' | 'Copy' | 'Duplicate' | 'Delete'
async function mayChange(view: ExplorerView | null, verb: Verb, paths: readonly string[], to?: string) {
  const { mayChange: may, rowOf } = await fileAsking()
  const folders = new Set(view?.listing?.entries.filter((one) => one.folder).map((one) => view.pathOf(one.name)))
  const from = verb === 'Move' ? commonFolder(paths) : null
  return may(
    verb,
    paths.map((path) => rowOf(path, folders.has(path))),
    { from, ...(to === undefined ? {} : { to }) },
  )
}
function commonFolder(paths: readonly string[]): string | null {
  const [first, ...rest] = new Set(paths.map((path) => folderOf(path)))
  return rest.length ? null : (first ?? null)
}
export async function trash(view: ExplorerView, paths: readonly string[], asked = false, tell: Tell = view.tell) {
  if (!paths.length || !takesChanges(view)) return
  const { inside, outside } = split(paths)
  if (!asked && outside.length && !(await mayChange(view, 'Delete', paths))) return
  await workspace.undone.batch(async () => {
    if (inside.length) await workspace.removeMany(inside, asked || outside.length > 0)
    if (outside.length) await toTrash(outside, tell, !asked)
  })
  await view.reload()
}
async function toTrash(paths: readonly string[], tell: Tell, asks = true): Promise<string[]> {
  try {
    const tickets = await trashPaths(paths)
    record(inTrash(tickets))
    return tickets.map((one) => one.path)
  } catch (error) {
    const { went = [], failed = [], binless = [] } = error as Partial<Trashing>
    record(inTrash(went))
    const asking = asks ? binless : []
    const stayed = failed.filter((one) => !asking.includes(one.path))
    if (stayed.length || !asking.length) tell(stayedSaid(stayed) || message(error, 'could not move this to the trash'))
    const gone = asking.length && (await sureForGood(asking)) ? await goneForGood(asking, tell) : []
    return [...went.map((one) => one.path), ...gone]
  }
}
const sureForGood = (paths: readonly string[]): Promise<boolean> =>
  prompt.confirm({
    title: paths.length === 1 ? 'Delete 1 item for good?' : `Delete ${paths.length} items for good?`,
    detail: 'This cannot be undone.',
    confirmLabel: 'Delete for good',
    danger: true,
  })
async function goneForGood(paths: readonly string[], tell: Tell): Promise<string[]> {
  try {
    const stayed = await deleteForGood(paths)
    if (stayed.length) tell(stayedSaid(stayed))
    const kept = stayed.map((one) => one.path)
    return leftOf(paths, kept)
  } catch (error) {
    tell(message(error, 'could not delete this'))
    return []
  }
}
export async function removeForGood(view: ExplorerView, paths: readonly string[]) {
  if (!paths.length || !takesChanges(view)) return
  const { inside, outside } = split(paths)
  if (outside.length && !(await sureForGood(outside))) return
  await trash(view, inside, outside.length > 0)
  if (!outside.length) return
  await goneForGood(outside, view.tell)
  await view.reload()
}
export async function paste(view: ExplorerView, into?: string) {
  const folder = into ?? view.listing?.path
  const paths = [...fileClipboard.paths]
  if (!folder || !paths.length || !takesChanges(view, folder)) return
  const cut = fileClipboard.cut
  if (cut) fileClipboard.hold([], false)
  const left = await carry(view, paths, folder, cut ? 'move' : 'copy')
  if (cut && left.length && !fileClipboard.paths.length) fileClipboard.hold(left, true)
}
export async function duplicate(view: ExplorerView, paths: readonly string[]) {
  const folder = view.listing?.path
  if (!folder || !paths.length || !takesChanges(view)) return
  if (!(await mayChange(view, 'Duplicate', paths))) return
  const placeOf = (path: string) => (view.search ? parentOf(path) : null) ?? folder
  await workspace.undone.batch(async () => {
    for (const at of new Set(paths.map(placeOf))) {
      const some = paths.filter((path) => placeOf(path) === at)
      await carry(view, some, at, 'copy', { asked: true })
    }
  })
}
const tellAnywhere: Tell = (said) => void untilLoaded(notices).then(({ gateNote }) => gateNote.show(said))
export async function carry(
  view: ExplorerView | null,
  sources: readonly string[],
  folder: string,
  how: 'copy' | 'move',
  {
    fenced = false,
    asked = fenced,
    tell = view?.tell ?? tellAnywhere,
  }: { fenced?: boolean; asked?: boolean; tell?: Tell } = {},
): Promise<string[]> {
  const { inside, outside } = split(sources)
  const into = inASpace(folder)
  const shared = into || how === 'copy' ? [] : inside.filter((one) => !canWriteAt(one))
  if (shared.length && !(await workspace.asksOwnCopy(shared.map((one) => nameOf(one))))) return [...sources]
  const answered = asked || shared.length > 0
  if (!into) {
    try {
      await listFolder(folder)
    } catch (error) {
      tell(message(error, 'could not read this folder'))
      return [...sources]
    }
  }
  const names = into ? [] : await clashesIn([...inside, ...outside], folder).catch(() => [])
  const clash = names.length ? await clashFor(names) : 'keep'
  if (clash === null) return [...sources]
  const mixed = !into || outside.length > 0
  if (!answered && mixed && !names.length) {
    if (!(await mayChange(view, how === 'move' ? 'Move' : 'Copy', sources, folder))) return [...sources]
  }
  const settled = answered || mixed
  const left: string[] = []
  await workspace.undone.batch(async () => {
    if (into) {
      if (inside.length && how === 'move')
        left.push(...(await workspace.moveLeaving(inside, folder, false, settled)).left)
      else if (inside.length) left.push(...(await workspace.copyMany(inside, folder, settled)))
      if (outside.length) left.push(...(await bringInto(outside, folder, how === 'move', tell)))
      return
    }
    const staying = how === 'move' ? inside : []
    const carried = await across([...outside, ...inside], folder, { how, clash, staying, fenced }, tell)
    const going = carried.stayed.filter((one) => canWriteAt(one))
    if (going.length) left.push(...(await workspace.removeMany(going, true)))
    left.push(...carried.left)
  })
  await view?.reload()
  return left
}
interface Carrying {
  how: 'copy' | 'move'
  clash: Clash
  staying: readonly string[]
  fenced: boolean
}
async function across(
  sources: readonly string[],
  folder: string,
  { how, clash, staying, fenced }: Carrying,
  tell: Tell,
): Promise<{ left: string[]; stayed: string[] }> {
  try {
    const { done, replaced, failed } = await jobs.run(labelled(how, sources.length), (id) =>
      transfer(id, sources, folder, how, clash, staying, fenced),
    )
    record([
      ...replaced.map((ticket) => ({ op: 'replaced' as const, ticket })),
      ...done.map(({ from, to, stayed }) => ({
        op: how === 'move' && !stayed ? ('moved' as const) : ('copied' as const),
        from,
        to,
      })),
    ])
    const [first] = failed
    if (first) tell(`${nameOf(first.path)}: ${first.why}`)
    const taken = done.map((one) => one.from)
    return { left: leftOf(sources, taken), stayed: done.flatMap((one) => (one.stayed ? [one.from] : [])) }
  } catch (error) {
    tell(message(error, 'could not copy this'))
    return { left: [...sources], stayed: [] }
  }
}
async function clashFor(names: readonly string[]): Promise<Clash | null> {
  const answer = await prompt.choose({
    title: names.length === 1 ? `${names[0] ?? ''} is already here` : `${names.length} names are already here`,
    options: [
      { id: 'keep', label: 'Keep both', lands: true },
      { id: 'replace', label: 'Replace', danger: true },
      { id: 'skip', label: 'Skip' },
    ],
  })
  return answer === 'keep' || answer === 'replace' || answer === 'skip' ? answer : null
}
async function bringInto(paths: readonly string[], folder: string, moving: boolean, tell: Tell) {
  const brought = new Map<string, PickedFile[]>()
  const partly = new Set<string>()
  const tops = takenNames([])
  for (const path of paths) {
    const top = freeName(tops, nameOf(path))
    tops.add(top.toLowerCase())
    const files: PickedFile[] = []
    if (!(await gather(path, top, files))) partly.add(path)
    brought.set(path, files)
  }
  if (moving) for (const path of partly) tell(`Not all of ${nameOf(path)} could be brought in, so it stays`)
  const every = [...brought.values()].flat()
  if (!every.length) return [...paths]
  const landed = new Set(
    await workspace.bringIn(every, folder, true, moving).catch((error: unknown) => {
      tell(message(error, 'could not copy this'))
      return []
    }),
  )
  const whole = [...brought].flatMap(([path, files]) =>
    !partly.has(path) && files.every((one) => landed.has(one)) ? [path] : [],
  )
  return leftOf(paths, moving && whole.length ? await toTrash(whole, tell) : whole)
}
async function gather(path: string, top: string, into: PickedFile[]): Promise<boolean> {
  const listing = await listFolder(path).catch(() => null)
  if (!listing) {
    into.push(broughtFile(path, top))
    return true
  }
  let all = !listing.cut && listing.entries.length > 0
  for (const one of listing.entries) {
    const inner = joinPath(listing.path, one.name)
    if (one.kind === 'link') all = false
    else if (one.folder) all = (await gather(inner, `${top}/${one.name}`, into)) && all
    else into.push(broughtFile(inner, `${top}/${one.name}`))
  }
  return all
}
const broughtFile = (path: string, under: string): PickedFile => ({
  name: nameOf(under),
  ...(under.includes('/') ? { webkitRelativePath: under } : {}),
  arrayBuffer: async () => {
    const read = await peekAt(path, MOST_BROUGHT)
    if (read.cut) throw new Error('This file is too large to bring into a space.')
    return read.bytes.slice().buffer
  },
})
interface Renaming {
  from: string
  name: string
}
export async function renameMany(view: ExplorerView, pairs: readonly Renaming[]) {
  const moving = pairs.filter(({ from, name }) => nameOf(from) !== name)
  if (!moving.length || !takesChanges(view)) return
  const outside = moving.filter(({ from }) => !inASpace(from))
  const listed = view.listing?.entries.map((one) => one.name) ?? []
  const failed: unknown[] = []
  const keep = (error: unknown) => void failed.push(error)
  await workspace.undone.batch(async () => {
    for (const { from, name } of moving) if (inASpace(from)) await workspace.rename(from, name).catch(keep)
    if (outside.length) await renameOutside(outside, listed).catch(keep)
  })
  if (failed.length) view.tell(message(failed[0], 'could not rename this'))
  await view.reload()
}
async function renameOutside(moving: readonly Renaming[], listed: readonly string[]) {
  const crosses = crossing(moving)
  const taken = takenNames([...listed, ...moving.flatMap(({ from, name }) => [nameOf(from), name])])
  let done: Outside[] = []
  const rename = async (from: string, name: string) => {
    const to = await renameTo(from, name)
    done.push({ kind: 'outside', op: 'moved', from, to })
    return to
  }
  const aside = (from: string) => {
    const name = freeName(taken, nameOf(from))
    taken.add(name.toLowerCase())
    return rename(from, name)
  }
  try {
    const staged: Renaming[] = []
    for (const { from, name } of moving) staged.push({ from: crosses ? await aside(from) : from, name })
    for (const { from, name } of staged) await rename(from, name)
  } catch (error) {
    if (crosses) done = (await undoOutside(done.reverse())).reverse()
    throw error
  } finally {
    workspace.undone.record(...done)
  }
}
